/**
 * The over-$200 utility overage: split it among the unit's AC-room tenants,
 * post the ledger charges and tell the tenants. One module so every way a
 * bill arrives (portal upload, manual entry, the statements API) and the
 * manual "Charge tenants" fallback on /utilities charge the same way.
 *
 * A new bill is charged at once, with no one clicking anything:
 * `autoChargeOverage` runs right after the bill is saved.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { one } from "@/lib/relations";
import { todayISO } from "@/lib/date";
import {
  sendUtilityChargeNotice,
  sendUtilityChargeNoticeGmail,
  utilityChargeSmsText,
} from "@/lib/email";
import { sendSms } from "@/lib/sms";
import {
  billMonth,
  isOverThreshold,
  monthLabel,
  usageTotal,
  OVERAGE_THRESHOLD,
  type BillRow,
} from "@/lib/utility-bills";

// ----- Charge the over-$200 overage to the unit's tenants -----
//
// Lease clause: usage charges (incl. tax, excl. late fees) over $200/month
// are billable to the occupants. The overage is prorated per billed day and
// split, day by day, among the tenants living in the unit's AC rooms that
// day. Every occupant gets a ledger charge (kind 'utility_overage') —
// including tenants who have since moved out; their share additionally
// raises an alert popup on the Rent Tracker so the operator remembers to
// collect it (e.g. against the deposit).

/** Per-bill outcome of a charge run, rendered in the results popup. */
export type OverageChargeResult = {
  billId: string;
  unit: string;
  period: string;
  /** null when the bill was charged; otherwise why it was skipped. */
  error: string | null;
  charged: { name: string; amount: number }[];
  /** Also charged, but moved out — additionally flagged on the Rent Tracker. */
  movedOut: { name: string; amount: number }[];
  /** Overage dollars falling on days no eligible tenant was living there. */
  uncovered: number;
  /** Charged occupants who got the "pay it with next month's rent" notice by email, text or both. */
  notified?: number;
  /** Charged occupants neither the email nor the text reached. */
  unreached?: string[];
};

type SessionClient = SupabaseClient<Database>;

/** One occupant's computed slice of a bill's overage. */
type SplitEntry = {
  tenancyId: string;
  name: string;
  cents: number;
  movedOut: boolean;
  /** Billed days they lived in an AC room, and the first/last such date. */
  days: number;
  firstDay: string;
  lastDay: string;
};

export type SplitOutcome =
  | { ok: false; result: OverageChargeResult }
  | {
      ok: true;
      result: OverageChargeResult; // unit/period metadata filled in
      bill: BillRow;
      overageCents: number;
      unassigned: number;
      periodDays: number;
      entries: SplitEntry[];
    };

/**
 * Computes the per-tenant split of a bill's overage (per-day proration among
 * AC-room occupants) without posting anything — shared by the preview popup
 * and the charge run itself.
 */
export async function computeOverageSplit(
  sb: SessionClient,
  billId: string,
): Promise<SplitOutcome> {
  const result: OverageChargeResult = {
    billId,
    unit: "⚠ Unmatched unit",
    period: "—",
    error: null,
    charged: [],
    movedOut: [],
    uncovered: 0,
  };
  const fail = (error: string): SplitOutcome => ({
    ok: false,
    result: { ...result, error },
  });

  const { data: bill, error: billErr } = await sb
    .from("utility_bills")
    .select("*, utility_bill_charges(id, kind, description, amount)")
    .eq("id", billId)
    .maybeSingle();
  if (billErr) return fail(billErr.message);
  if (!bill) return fail("Bill not found.");
  const b = bill as BillRow & { overage_charged_at: string | null };

  result.period = `${monthLabel(billMonth(b))} · ${b.utility_type}${b.provider ? ` (${b.provider})` : ""}`;
  if (b.property_id) {
    const { data: p } = await sb
      .from("properties")
      .select("building_name, street_address, unit_number")
      .eq("id", b.property_id)
      .maybeSingle();
    if (p)
      result.unit = `${p.building_name?.trim() || p.street_address} Apt ${p.unit_number}`;
  }

  if (b.overage_charged_at)
    return fail("This bill's overage has already been charged.");
  if (!b.property_id)
    return fail("Assign the bill to a unit before charging tenants.");
  if (!isOverThreshold(b))
    return fail("This bill's usage is not over the $200 threshold.");
  if (!b.period_start || !b.period_end || b.period_end < b.period_start)
    return fail(
      "The bill has no billing period on file — the overage can't be prorated per day.",
    );

  // Money math in integer cents; usage is a float sum of numeric strings.
  const overageCents =
    Math.round(usageTotal(b) * 100) - OVERAGE_THRESHOLD * 100;
  if (overageCents <= 0)
    return fail("This bill's usage is not over the $200 threshold.");
  const overage = overageCents / 100;

  // The period end is exclusive: statements bill start..(end - 1) and the
  // end date is the next cycle's start (verified against the uploaded
  // ConEd/PSE&G statements). Walking it inclusively would bill the boundary
  // day under two consecutive statements. Same-day periods count as 1 day.
  const dayMs = 24 * 60 * 60 * 1000;
  const startMs = Date.parse(`${b.period_start.slice(0, 10)}T00:00:00Z`);
  const endMs = Math.max(
    startMs + dayMs,
    Date.parse(`${b.period_end.slice(0, 10)}T00:00:00Z`),
  );
  const days = Math.round((endMs - startMs) / dayMs);
  const perDay = overage / days;

  // Occupants: tenancies in this unit's AC rooms. Rooms without AC don't
  // share the overage.
  const { data: rooms } = await sb
    .from("rooms")
    .select("id, has_ac")
    .eq("property_id", b.property_id);
  const acRoomIds = (rooms ?? []).filter((r) => r.has_ac).map((r) => r.id);
  if (acRoomIds.length === 0)
    return fail("No rooms in this unit are marked as having AC.");

  const { data: tenancies, error: tErr } = await sb
    .from("tenancies")
    .select("id, start_date, move_out_date, status, tenants(full_name)")
    .in("room_id", acRoomIds);
  if (tErr) return fail(tErr.message);

  // Walk the billed days ([start, end) exclusive): each day's slice of the
  // overage is split equally among the tenants living in an AC room that day.
  // Alongside the dollar shares, track each tenant's covered days and date
  // range for the charge-preview popup.
  const shares = new Map<string, number>();
  const dayStats = new Map<
    string,
    { days: number; firstDay: string; lastDay: string }
  >();
  let unassigned = 0;
  for (let ms = startMs; ms < endMs; ms += dayMs) {
    const day = new Date(ms).toISOString().slice(0, 10);
    const living = (tenancies ?? []).filter(
      (t) =>
        t.start_date <= day && (!t.move_out_date || t.move_out_date >= day),
    );
    if (living.length === 0) {
      unassigned += perDay;
      continue;
    }
    for (const t of living) {
      shares.set(t.id, (shares.get(t.id) ?? 0) + perDay / living.length);
      const s = dayStats.get(t.id);
      if (s) {
        s.days += 1;
        s.lastDay = day;
      } else {
        dayStats.set(t.id, { days: 1, firstDay: day, lastDay: day });
      }
    }
  }
  if (shares.size === 0)
    return fail(
      "No tenants were living in this unit's AC rooms during the billing period.",
    );

  // Largest-remainder rounding: per-tenancy cents that sum exactly to the
  // assigned overage (overage minus vacant-day remainder) — independent
  // rounding can gain or lose a cent per tenant.
  const assignedCents = overageCents - Math.round(unassigned * 100);
  const rounded = [...shares.entries()].map(([tenancyId, raw]) => {
    const cents = raw * 100;
    return { tenancyId, cents: Math.floor(cents + 1e-6), frac: cents % 1 };
  });
  let leftover = assignedCents - rounded.reduce((s, r) => s + r.cents, 0);
  rounded.sort((a, b) => b.frac - a.frac);
  for (let i = 0; leftover > 0 && rounded.length > 0; i = (i + 1) % rounded.length) {
    rounded[i].cents += 1;
    leftover -= 1;
  }

  const today = todayISO();
  const entries: SplitEntry[] = rounded.map(({ tenancyId, cents }) => {
    const t = (tenancies ?? []).find((x) => x.id === tenancyId)!;
    const stats = dayStats.get(tenancyId)!;
    return {
      tenancyId,
      name: one(t.tenants)?.full_name ?? "Tenant",
      cents,
      movedOut:
        t.status === "ended" || (!!t.move_out_date && t.move_out_date < today),
      days: stats.days,
      firstDay: stats.firstDay,
      lastDay: stats.lastDay,
    };
  });

  return {
    ok: true,
    result,
    bill: b,
    overageCents,
    unassigned,
    periodDays: days,
    entries,
  };
}

export async function chargeOverageCore(
  sb: SessionClient,
  billId: string,
  /** Operator-edited shares from the preview popup, matched by tenancy. */
  editedShares?: { tenancyId: string; amount: number }[],
): Promise<OverageChargeResult> {
  const split = await computeOverageSplit(sb, billId);
  if (!split.ok) return split.result;
  const { result, bill: b, unassigned } = split;
  const fail = (error: string) => ({ ...result, error });

  let entries = split.entries;
  if (editedShares) {
    const byId = new Map(editedShares.map((s) => [s.tenancyId, s.amount]));
    for (const s of editedShares) {
      if (!Number.isFinite(s.amount) || s.amount < 0)
        return fail("Each share must be a non-negative amount.");
      if (!entries.some((e) => e.tenancyId === s.tenancyId))
        return fail("A share was submitted for a tenant not on this bill.");
    }
    entries = entries.map((e) => {
      const amount = byId.get(e.tenancyId);
      return amount === undefined
        ? e
        : { ...e, cents: Math.round(amount * 100) };
    });
  }

  // A $0 share (rounded to nothing, or zeroed by the operator) isn't posted.
  const charged = entries
    .filter((e) => !e.movedOut && e.cents > 0)
    .map((e) => ({ tenancyId: e.tenancyId, name: e.name, amount: e.cents / 100 }));
  const movedOut = entries
    .filter((e) => e.movedOut && e.cents > 0)
    .map((e) => ({ tenancyId: e.tenancyId, name: e.name, amount: e.cents / 100 }));
  if (charged.length === 0 && movedOut.length === 0)
    return fail("Every share is $0 — nothing to charge.");

  const today = todayISO();

  // Claim the bill FIRST with a compare-and-set, so a concurrent charge of
  // the same bill (double click, second session, overlapping Charge All)
  // loses the race here instead of double-billing the tenants. The partial
  // unique index tenancy_charges_overage_once is the DB-level backstop.
  const { data: claimed, error: claimErr } = await sb
    .from("utility_bills")
    .update({
      overage_charged_at: new Date().toISOString(),
      overage_dismissed: true,
    })
    .eq("id", b.id)
    .is("overage_charged_at", null)
    .select("id");
  if (claimErr) return fail(claimErr.message);
  if (!claimed || claimed.length === 0)
    return fail("This bill's overage has already been charged.");

  // If a later write fails, put the bill back exactly as it was.
  const releaseClaim = async () => {
    await sb
      .from("utility_bills")
      .update({
        overage_charged_at: null,
        overage_dismissed: b.overage_dismissed,
      })
      .eq("id", b.id);
  };

  // Everyone with a share gets the ledger charge — moved-out tenants
  // included; their ended tenancy's ledger carries the balance.
  const allCharged = [...charged, ...movedOut];
  if (allCharged.length > 0) {
    const { error } = await sb.from("tenancy_charges").insert(
      allCharged.map((c) => ({
        tenancy_id: c.tenancyId,
        kind: "utility_overage",
        amount: c.amount,
        charged_on: today,
        note: result.period,
        bill_id: b.id,
      })),
    );
    if (error) {
      await releaseClaim();
      return fail(error.message);
    }
  }

  if (movedOut.length > 0) {
    const { error } = await sb.from("utility_overage_alerts").insert(
      movedOut.map((m) => ({
        bill_id: b.id,
        tenancy_id: m.tenancyId,
        tenant_name: m.name,
        unit_label: result.unit,
        amount: m.amount,
        period_label: result.period,
      })),
    );
    if (error) {
      // Roll the whole run back: charges out, claim released.
      await sb
        .from("tenancy_charges")
        .delete()
        .eq("bill_id", b.id)
        .eq("kind", "utility_overage");
      await releaseClaim();
      return fail(error.message);
    }
  }

  result.charged = charged.map(({ name, amount }) => ({ name, amount }));
  result.movedOut = movedOut.map(({ name, amount }) => ({ name, amount }));
  result.uncovered = Math.round(unassigned * 100) / 100;

  // Tell each charged current occupant right away, by email and text, asking
  // them to add the share to next month's rent. Best-effort: a notification
  // failure never blocks (or rolls back) the charge itself. Moved-out tenants
  // aren't contacted — their share surfaces as an operator alert instead.
  try {
    const out = await notifyOverageCharged(sb, b, result, charged);
    result.notified = out.notified;
    result.unreached = out.unreached;
  } catch (e) {
    console.error("[utilities] overage notices failed:", e);
    result.unreached = charged.map((c) => c.name);
  }

  return result;
}

/**
 * Email and text every charged occupant their share. Each send is tried up to
 * three times on a transient failure (the email senders and sendSms retry
 * inside). Returns how many were reached and who got neither.
 */
async function notifyOverageCharged(
  sb: SessionClient,
  bill: BillRow,
  result: OverageChargeResult,
  charged: { tenancyId: string; name: string; amount: number }[],
): Promise<{ notified: number; unreached: string[] }> {
  if (charged.length === 0) return { notified: 0, unreached: [] };

  type Contact = { email: string | null; phone: string | null };
  type NoticeRow = {
    id: string;
    tenant_id: string;
    move_out_date: string | null;
    tenants: Contact | Contact[] | null;
    rooms:
      | { properties: { is_new_york: boolean } | { is_new_york: boolean }[] | null }
      | { properties: { is_new_york: boolean } | { is_new_york: boolean }[] | null }[]
      | null;
  };
  const { data: tenancyRows } = await sb
    .from("tenancies")
    .select(
      "id, tenant_id, move_out_date, tenants(email, phone), rooms(properties(is_new_york))",
    )
    .in(
      "id",
      charged.map((c) => c.tenancyId),
    )
    .returns<NoticeRow[]>();
  const rowById = new Map((tenancyRows ?? []).map((r) => [r.id, r]));

  // One signed statement link shared by every notice (30 days, same TTL as
  // the balance-reminder links).
  let statementUrl: string | null = null;
  const path = (bill as BillRow & { statement_path?: string | null })
    .statement_path;
  if (path) {
    const { data: signed } = await sb.storage
      .from("utilities")
      .createSignedUrl(path, 60 * 60 * 24 * 30);
    statementUrl = signed?.signedUrl ?? null;
  }

  // "Include it with your <August> rent" — the month after today.
  const [y, m] = todayISO().slice(0, 7).split("-").map(Number);
  const nextMonthLabel = new Date(Date.UTC(y, m, 1)).toLocaleString("en-US", {
    month: "long",
    timeZone: "UTC",
  });

  // A tenant whose move-out date falls before next month has no next rent
  // payment to add the charge to, so they are asked to send it now. Someone
  // only changing rooms (another tenancy that runs into next month) is not.
  const nextMonthStart = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const leavingRows = (tenancyRows ?? []).filter(
    (r) => r.move_out_date != null && r.move_out_date < nextMonthStart,
  );
  const staying = new Set<string>();
  if (leavingRows.length > 0) {
    const { data: others, error: othersErr } = await sb
      .from("tenancies")
      .select("id, tenant_id, move_out_date")
      .in(
        "tenant_id",
        leavingRows.map((r) => r.tenant_id),
      )
      .neq("status", "ended");
    // If this lookup fails the notices still go out; a room-changer may then
    // be asked to send now, which beats nobody hearing about the charge.
    if (othersErr)
      console.error("[utilities] move-out lookup failed:", othersErr.message);
    const leavingIds = new Set(leavingRows.map((r) => r.id));
    for (const o of others ?? []) {
      if (leavingIds.has(o.id)) continue;
      if (o.move_out_date == null || o.move_out_date >= nextMonthStart)
        staying.add(o.tenant_id);
    }
  }
  const payNowIds = new Set(
    leavingRows.filter((r) => !staying.has(r.tenant_id)).map((r) => r.id),
  );

  let notified = 0;
  const unreached: string[] = [];
  for (const c of charged) {
    const row = rowById.get(c.tenancyId);
    const tenant = one(row?.tenants ?? null);
    const email = tenant?.email?.trim();
    const phone = tenant?.phone?.trim();
    const isNewYork =
      one(one(row?.rooms ?? null)?.properties ?? null)?.is_new_york ?? false;
    const notice = {
      amount: c.amount,
      period: result.period,
      unitLabel: result.unit,
      nextMonthLabel,
      payNow: payNowIds.has(c.tenancyId),
      statementUrl,
    };
    let reached = false;
    if (email) {
      const res = isNewYork
        ? await sendUtilityChargeNoticeGmail(email, notice)
        : await sendUtilityChargeNotice(email, notice);
      if (res.ok) reached = true;
    }
    if (phone) {
      const res = await sendSms(phone, utilityChargeSmsText(notice), {
        type: "utility_charge",
        context: `${result.unit} · ${result.period}`,
        retry: true,
      });
      if (res.ok) reached = true;
    }
    if (reached) notified++;
    else unreached.push(c.name);
  }
  return { notified, unreached };
}


/**
 * Charge a just-saved bill's overage with no one asking. Returns null when
 * there is nothing to do (not over $200, already charged, or its flag was
 * discarded). A bill that is over but can't be charged (no unit, no billing
 * period, no AC-room tenants in the period) comes back with `error` set and
 * stays flagged on /utilities. Never throws: saving the bill must not fail
 * because the charge did.
 */
export async function autoChargeOverage(
  sb: SessionClient,
  billId: string,
): Promise<OverageChargeResult | null> {
  try {
    const { data: bill, error } = await sb
      .from("utility_bills")
      .select(
        "utility_type, overage_dismissed, overage_charged_at, utility_bill_charges(id, kind, description, amount)",
      )
      .eq("id", billId)
      .maybeSingle();
    if (error || !bill) return null;
    if (bill.overage_charged_at || bill.overage_dismissed) return null;
    if (!isOverThreshold(bill as unknown as BillRow)) return null;
    return await chargeOverageCore(sb, billId);
  } catch (e) {
    console.error("[utilities] automatic overage charge failed:", e);
    return {
      billId,
      unit: "—",
      period: "—",
      error: e instanceof Error ? e.message : "The charge failed.",
      charged: [],
      movedOut: [],
      uncovered: 0,
    };
  }
}

/** One line on what an automatic charge did, for upload/manual/API replies. */
export function describeAutoCharge(r: OverageChargeResult | null): {
  success?: string;
  warning?: string;
} {
  if (!r) return {};
  if (r.error)
    return {
      warning: `Over $200, but the overage was not charged: ${r.error} It stays flagged below.`,
    };
  const people = [...r.charged, ...r.movedOut];
  const total = people.reduce((s, c) => s + c.amount, 0);
  const success = `Overage charged: $${total.toFixed(2)} to ${people
    .map((c) => c.name)
    .join(", ")}.`;
  const notes: string[] = [];
  if (r.movedOut.length > 0)
    notes.push(
      `${r.movedOut.map((c) => c.name).join(", ")} already moved out (flagged on the Rent Tracker).`,
    );
  if ((r.unreached ?? []).length > 0)
    notes.push(
      `Not notified (no email or text got through): ${(r.unreached ?? []).join(", ")}.`,
    );
  if (r.uncovered > 0.005)
    notes.push(
      `$${r.uncovered.toFixed(2)} fell on days nobody was living there and was not charged.`,
    );
  return { success, warning: notes.length ? notes.join(" ") : undefined };
}
