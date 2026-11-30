/**
 * Move-out notice: the day before a tenant's move-out date they get a text and
 * an email asking them to clear the fridge/freezer and any big trash from
 * their room. Run by the daily cron (about 8 AM ET).
 *
 * Who gets it: every active, unpaused tenancy whose move_out_date is tomorrow.
 * A move-out dated today that was never notified (entered too late for
 * yesterday's run) is caught up the same morning. Skipped: a tenant who is
 * only changing rooms inside the same apartment (another active/upcoming
 * tenancy in that unit) — they keep the same fridge.
 *
 * Routing follows every other tenant notice: New York units get a plain,
 * unbranded Gmail; everyone else the branded Resend card. The text goes from
 * the Zoom number to any US/Canada phone on file.
 *
 * Sent once per move-out date: tenancies.move_out_notice_sent_at is reserved
 * before sending, and a DB trigger clears it when move_out_date changes. If
 * neither the email nor the text got out, the reservation is rolled back so
 * the next run retries; if only one failed, it stays (no duplicate of the one
 * that landed) and the failure is reported.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysISO, todayISO } from "@/lib/date";
import { one } from "@/lib/relations";
import {
  MOVE_OUT_NOTICE_TEXT,
  sendMoveOutNotice,
  sendMoveOutNoticeGmail,
} from "@/lib/email";
import { sendSms } from "@/lib/sms";

export type MoveOutNoticeSummary = {
  candidates: number;
  notified: number;
  /** Staying in the same apartment (room change), so not asked to clear out. */
  skippedSameUnit: number;
  errors: Array<{ tenancy_id: string; error: string }>;
};

type PropertyRow = {
  id: string;
  building_name: string | null;
  street_address: string;
  unit_number: string;
  is_new_york: boolean;
};
type CandidateRow = {
  id: string;
  tenant_id: string;
  tenants:
    | { full_name: string; email: string | null; phone: string | null }
    | { full_name: string; email: string | null; phone: string | null }[]
    | null;
  rooms:
    | { properties: PropertyRow | PropertyRow[] | null }
    | { properties: PropertyRow | PropertyRow[] | null }[]
    | null;
};
type OtherTenancyRow = {
  id: string;
  tenant_id: string;
  rooms: { property_id: string } | { property_id: string }[] | null;
};

/** `tenant_id:property_id` for every tenancy that keeps a tenant in a unit. */
export function stayingKeys(others: OtherTenancyRow[], leavingIds: Set<string>): Set<string> {
  const keys = new Set<string>();
  for (const o of others) {
    if (leavingIds.has(o.id)) continue;
    const propertyId = one(o.rooms)?.property_id;
    if (propertyId) keys.add(`${o.tenant_id}:${propertyId}`);
  }
  return keys;
}

export async function runMoveOutNotices(
  supabase: SupabaseClient,
  today: string = todayISO(),
): Promise<MoveOutNoticeSummary> {
  const summary: MoveOutNoticeSummary = {
    candidates: 0,
    notified: 0,
    skippedSameUnit: 0,
    errors: [],
  };

  const { data, error } = await supabase
    .from("tenancies")
    .select(
      `id, tenant_id,
       tenants(full_name, email, phone),
       rooms(properties(id, building_name, street_address, unit_number, is_new_york))`,
    )
    .eq("status", "active")
    // Paused tenancies are excluded from every automatic reminder.
    .is("paused_at", null)
    .is("move_out_notice_sent_at", null)
    .gte("move_out_date", today)
    .lte("move_out_date", addDaysISO(today, 1));
  if (error) {
    summary.errors.push({ tenancy_id: "-", error: error.message });
    return summary;
  }
  const rows = (data ?? []) as CandidateRow[];
  summary.candidates = rows.length;
  if (rows.length === 0) return summary;

  // Room changes inside the same apartment: the tenant's other live tenancies.
  const { data: others, error: othersError } = await supabase
    .from("tenancies")
    .select("id, tenant_id, rooms(property_id)")
    .in("tenant_id", [...new Set(rows.map((r) => r.tenant_id))])
    .in("status", ["active", "upcoming"]);
  if (othersError) {
    summary.errors.push({ tenancy_id: "-", error: othersError.message });
    return summary;
  }
  const staying = stayingKeys(
    (others ?? []) as OtherTenancyRow[],
    new Set(rows.map((r) => r.id)),
  );

  for (const row of rows) {
    const tenant = one(row.tenants);
    const property = one(one(row.rooms)?.properties ?? null);
    if (!tenant || !property) {
      summary.errors.push({ tenancy_id: row.id, error: "Tenant or unit missing" });
      continue;
    }
    if (staying.has(`${row.tenant_id}:${property.id}`)) {
      summary.skippedSameUnit++;
      continue;
    }
    const email = tenant.email?.trim() || null;
    const phone = tenant.phone?.trim() || null;
    if (!email && !phone) {
      summary.errors.push({ tenancy_id: row.id, error: "No email or phone on file" });
      continue;
    }

    // Reserve first so a re-run can't double-send.
    const { data: reserved } = await supabase
      .from("tenancies")
      .update({ move_out_notice_sent_at: new Date().toISOString() })
      .eq("id", row.id)
      .is("move_out_notice_sent_at", null)
      .select("id");
    if (!reserved || reserved.length === 0) continue;

    const unitLabel = `${property.building_name?.trim() || property.street_address} ${property.unit_number}`;
    const n = { firstName: tenant.full_name.trim().split(/\s+/)[0], unitLabel };
    const failures: string[] = [];
    let delivered = 0;

    if (email) {
      const r = property.is_new_york
        ? await sendMoveOutNoticeGmail(email, n)
        : await sendMoveOutNotice(email, n);
      if (r.ok) delivered++;
      else failures.push(`email: ${r.error}`);
    }
    if (phone) {
      const r = await sendSms(phone, MOVE_OUT_NOTICE_TEXT, {
        type: "move_out_notice",
        context: unitLabel,
      });
      if (r.ok) delivered++;
      // A non-US/Canada number can't be texted; that is not a failure.
      else if (!r.skipped) failures.push(`text: ${r.error}`);
    }

    if (delivered === 0) {
      await supabase
        .from("tenancies")
        .update({ move_out_notice_sent_at: null })
        .eq("id", row.id);
    } else {
      summary.notified++;
    }
    if (failures.length > 0) {
      summary.errors.push({ tenancy_id: row.id, error: failures.join("; ") });
    }
  }

  return summary;
}
