/**
 * Tenant notices about ledger charges, sent from a small queue.
 *
 * "Other" charge: adding one parks a charge_notices row due 5 minutes later
 * instead of emailing right away, so the operator can still fix a mistake.
 * Deleting the charge cascades the row away (no email); a correction is
 * delete + re-add, which gets its own fresh 5 minutes. Email only.
 *
 * Late fee: the tenant gets an email and a text when one is charged. A fee
 * added by hand (portal or assistant) waits the same 5 minutes; a fee from the
 * automatic monthly run is due at once and goes out in that same cron run.
 * Removing a late fee the tenant was told about (or one from before these
 * notices existed) emails and texts them that it is gone; removing one whose
 * notice has not gone out yet just cancels that notice.
 *
 * Every notice is built from the charge row as it stands at send time.
 * Flushed every minute by pg_cron → /api/cron/charge-notices, and by the
 * daily follow-up cron as a safety net. NY tenants get plain Gmail, everyone
 * else the branded Resend card; texts go from the Zoom number.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { one } from "@/lib/relations";
import { roomLabel } from "@/lib/room-label";
import { todayISO } from "@/lib/date";
import {
  lateFeeSmsText,
  sendLateFeeNotice,
  sendLateFeeNoticeGmail,
  sendOtherChargeNotice,
  sendOtherChargeNoticeGmail,
  type LateFeeNotice,
} from "@/lib/email";
import { sendSms } from "@/lib/sms";

export const CHARGE_NOTICE_DELAY_MS = 5 * 60 * 1000;

type Admin = SupabaseClient<Database>;

function admin(): Admin {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/**
 * Schedules the tenant notice for a just-added Other charge or late fee.
 * `delayMs` is the correction window; 0 sends on the next flush.
 */
export async function scheduleChargeNotice(
  chargeId: string,
  delayMs: number = CHARGE_NOTICE_DELAY_MS,
  supabase: Admin = admin(),
): Promise<void> {
  const { error } = await supabase
    .from("charge_notices")
    .insert({
      charge_id: chargeId,
      send_after: new Date(Date.now() + delayMs).toISOString(),
    });
  if (error) throw new Error(error.message);
}

/** Sends every due notice whose charge still exists. */
export async function flushChargeNotices(
  supabase: Admin = admin(),
): Promise<{ sent: number; skipped: number; failed: number; error?: string }> {
  const { data: due, error } = await supabase.rpc("claim_due_charge_notices");
  if (error) return { sent: 0, skipped: 0, failed: 0, error: error.message };

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  for (const n of due ?? []) {
    try {
      const result = await sendChargeNotice(supabase, n.charge_id);
      if (result.status === "skipped") {
        // Deleted between the claim and now (or nobody to reach): nothing to send.
        await supabase.from("charge_notices").delete().eq("charge_id", n.charge_id);
        skipped++;
        continue;
      }
      await supabase
        .from("charge_notices")
        // `partial` = one of email/text landed and the other failed; it is not
        // retried (that would repeat the one that landed), only recorded.
        .update({ sent_at: new Date().toISOString(), last_error: result.partial ?? null })
        .eq("charge_id", n.charge_id);
      sent++;
    } catch (e) {
      // Leave it claimed; it's retried once the claim goes stale (10 min).
      await supabase
        .from("charge_notices")
        .update({ last_error: e instanceof Error ? e.message : String(e) })
        .eq("charge_id", n.charge_id);
      failed++;
    }
  }
  return { sent, skipped, failed };
}

type NoticeOutcome = { status: "sent" | "skipped"; partial?: string };

type Recipient = {
  email: string | null;
  phone: string | null;
  fullName: string | null;
  unitLabel: string;
  isNewYork: boolean;
};

/** Who a tenancy's charge notice goes to, and how the unit is named in it. */
async function chargeRecipient(supabase: Admin, tenancyId: string): Promise<Recipient> {
  const { data: row, error } = await supabase
    .from("tenancies")
    .select(
      "tenants(full_name, email, phone), rooms(room_number, properties(building_name, street_address, unit_number, is_new_york))",
    )
    .eq("id", tenancyId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const tenant = one(row?.tenants ?? null);
  const room = one(row?.rooms ?? null);
  const prop = one(room?.properties ?? null);
  return {
    email: tenant?.email?.trim() || null,
    phone: tenant?.phone?.trim() || null,
    fullName: tenant?.full_name ?? null,
    unitLabel: prop
      ? `${prop.building_name?.trim() || prop.street_address} Apt ${prop.unit_number}${
          roomLabel(room?.room_number) ? ` · ${roomLabel(room?.room_number)}` : ""
        }`
      : "your unit",
    isNewYork: prop?.is_new_york ?? false,
  };
}

/** "December" for a charge dated 2026-12-07. */
function monthName(isoDate: string): string {
  const [y, m] = isoDate.slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", {
    month: "long",
    timeZone: "UTC",
  });
}

/**
 * Emails and texts one late-fee notice. "sent" when at least one of the two
 * landed; throws when both were tried and neither did, so the caller can
 * retry; "skipped" when the tenant has no email and no textable phone.
 */
async function deliverLateFeeNotice(
  to: Recipient,
  notice: LateFeeNotice,
): Promise<NoticeOutcome> {
  const failures: string[] = [];
  let delivered = 0;
  if (to.email) {
    const r = to.isNewYork
      ? await sendLateFeeNoticeGmail(to.email, notice)
      : await sendLateFeeNotice(to.email, notice);
    if (r.ok) delivered++;
    else failures.push(`email: ${r.error}`);
  }
  if (to.phone) {
    const r = await sendSms(to.phone, lateFeeSmsText(notice), {
      type: "late_fee",
      context: `${to.unitLabel} · ${notice.monthLabel} · ${notice.event}`,
    });
    if (r.ok) delivered++;
    // A non-US/Canada number can't be texted; that is not a failure.
    else if (!r.skipped) failures.push(`text: ${r.error}`);
  }
  if (delivered === 0) {
    if (failures.length > 0) throw new Error(failures.join("; "));
    return { status: "skipped" };
  }
  return { status: "sent", ...(failures.length > 0 ? { partial: failures.join("; ") } : {}) };
}

// Tells the tenant about a charge on their ledger, using the charge as it is
// now. Late fee: email + text. Other: email asking them to fold it into a
// rent payment — this month's if nothing has been paid on the tenancy yet
// this calendar month, otherwise next month's (they've likely already sent
// what they meant to for this month).
async function sendChargeNotice(
  supabase: Admin,
  chargeId: string,
): Promise<NoticeOutcome> {
  const { data: charge, error: chargeErr } = await supabase
    .from("tenancy_charges")
    .select("tenancy_id, kind, amount, charged_on, note")
    .eq("id", chargeId)
    .maybeSingle();
  if (chargeErr) throw new Error(chargeErr.message);
  if (!charge) return { status: "skipped" };

  if (charge.kind === "late_fee") {
    const to = await chargeRecipient(supabase, charge.tenancy_id);
    return deliverLateFeeNotice(to, {
      event: "charged",
      amount: Number(charge.amount),
      monthLabel: monthName(charge.charged_on),
      unitLabel: to.unitLabel,
      tenantName: to.fullName,
    });
  }

  if (charge.kind !== "other" || !charge.note) return { status: "skipped" };

  const { email, unitLabel, isNewYork } = await chargeRecipient(supabase, charge.tenancy_id);
  if (!email) return { status: "skipped" };
  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const { count, error: payErr } = await supabase
    .from("payments")
    .select("id", { count: "exact", head: true })
    .eq("tenancy_id", charge.tenancy_id)
    .gte("paid_on", monthStart)
    .lte("paid_on", today);
  if (payErr) throw new Error(payErr.message);
  const paidThisMonth = (count ?? 0) > 0;

  const [y, m] = today.slice(0, 7).split("-").map(Number);
  // Date.UTC month is 0-based: `m - 1` is this month, `m` is next.
  const rentMonthLabel = new Date(
    Date.UTC(y, paidThisMonth ? m : m - 1, 1),
  ).toLocaleString("en-US", { month: "long", timeZone: "UTC" });

  const notice = {
    amount: Number(charge.amount),
    description: charge.note,
    chargedOn: charge.charged_on,
    unitLabel,
    rentMonthLabel,
  };
  const result = isNewYork
    ? await sendOtherChargeNoticeGmail(email, notice)
    : await sendOtherChargeNotice(email, notice);
  if (!result.ok) throw new Error(result.error);
  return { status: "sent" };
}

// ----- Late fee removed -----

export type RemovedLateFee = {
  id: string;
  tenancy_id: string;
  amount: number;
  charged_on: string;
};

/**
 * Call BEFORE deleting charges: which of them are late fees whose removal the
 * tenant should hear about. A fee whose "charged" notice is still waiting to
 * go out is left off: the tenant never heard of it, and deleting the charge
 * cancels that notice.
 */
export async function lateFeesToAnnounceRemoved(
  chargeIds: string[],
  supabase: Admin = admin(),
): Promise<RemovedLateFee[]> {
  if (chargeIds.length === 0) return [];
  const { data: fees, error } = await supabase
    .from("tenancy_charges")
    .select("id, tenancy_id, amount, charged_on")
    .in("id", chargeIds)
    .eq("kind", "late_fee");
  if (error) throw new Error(error.message);
  if (!fees || fees.length === 0) return [];

  const { data: unsent, error: noticeErr } = await supabase
    .from("charge_notices")
    .select("charge_id")
    .in("charge_id", fees.map((f) => f.id))
    .is("sent_at", null);
  if (noticeErr) throw new Error(noticeErr.message);
  const neverTold = new Set((unsent ?? []).map((n) => n.charge_id));

  return fees
    .filter((f) => !neverTold.has(f.id))
    .map((f) => ({ ...f, amount: Number(f.amount) }));
}

/**
 * Call AFTER the delete went through: emails and texts each tenant that their
 * late fee was removed. Best-effort, one try: the charge is gone, so there is
 * nothing to queue a retry on. Failures come back for the caller to log.
 */
export async function sendLateFeeRemovedNotices(
  removed: RemovedLateFee[],
  supabase: Admin = admin(),
): Promise<{ notified: number; errors: string[] }> {
  let notified = 0;
  const errors: string[] = [];
  for (const fee of removed) {
    try {
      const to = await chargeRecipient(supabase, fee.tenancy_id);
      const outcome = await deliverLateFeeNotice(to, {
        event: "removed",
        amount: fee.amount,
        monthLabel: monthName(fee.charged_on),
        unitLabel: to.unitLabel,
        tenantName: to.fullName,
      });
      if (outcome.status === "sent") notified++;
      if (outcome.partial) errors.push(`${fee.tenancy_id}: ${outcome.partial}`);
    } catch (e) {
      errors.push(`${fee.tenancy_id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { notified, errors };
}
