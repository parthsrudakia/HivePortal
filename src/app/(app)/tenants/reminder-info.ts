import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/date";
import { computeLedger } from "@/lib/rent";
import { fetchLedgerSidecars, fetchTenantLedgers, tenantLedger } from "@/lib/rent-data";

type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

export type ReminderInfo = {
  /** Active tenants who still owe rent for the current month. */
  outstandingCount: number;
  /** Those same tenants, for the bulk reminder's exclude filter. */
  outstandingTenants: {
    id: string;
    name: string;
    balance: number;
    /** All they owe is utility overage charged this calendar month. */
    utilityOnly: boolean;
  }[];
  /** When the monthly "to all" reminder last went out (cron). */
  lastGeneralText: string | null;
  /** When balance reminders last went out (any channel), with recipient count. */
  lastBalanceText: string | null;
  /** When balance-reminder emails last went out, with recipient count. */
  lastBalanceEmailText: string | null;
  /** When balance-reminder texts last went out, with recipient count. */
  lastBalanceSmsText: string | null;
};

function fmtWhen(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Shared by the Tenants & Rent page and the reconciliation run page so the
 * "Send balance reminders" button shows the same count and last-sent note in
 * both places. Mirrors the send action: a tenant is "outstanding" when their
 * running ledger net balance (rent carry-forward plus any deposit /
 * late-fee amounts owed) is positive, skipping tenancies already ended or not
 * started.
 */
export type ReminderTenancy = {
  id: string;
  monthly_rent: number;
  first_month_rent: number | null;
  last_month_rent: number | null;
  security_deposit: number | null;
  start_date: string;
  move_out_date: string | null;
  paused_at: string | null;
  tenant_id: string;
  payments: { amount: number; paid_on: string; payment_type: string }[];
};

export async function getReminderInfo(
  supabase: SupabaseServer,
  // Callers that already loaded the active tenancies (the Rent Tracker) pass
  // them in so the roster isn't fetched twice per render.
  preloadedTenancies?: ReminderTenancy[],
): Promise<ReminderInfo> {
  const today = todayISO();

  const [{ data: tenancies }, { data: lastGeneral }, lastBalanceBatchesRes] =
    await Promise.all([
      preloadedTenancies
        ? Promise.resolve({ data: preloadedTenancies })
        : supabase
            .from("tenancies")
            .select(
              `id, monthly_rent, first_month_rent, last_month_rent, security_deposit, start_date, move_out_date, paused_at, tenant_id,
               payments(amount, paid_on, payment_type)`,
            )
            .eq("status", "active")
            .returns<ReminderTenancy[]>(),
      supabase
        .from("rent_reminder_emails")
        .select("sent_at")
        .not("sent_at", "is", null)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      // Recent balance batches (with channel) — newest first; we pick the
      // latest overall and the latest per channel from this list.
      supabase
        .from("rent_reminder_batches")
        .select("created_at, recipient_count, channel")
        .eq("kind", "balance")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

  const [{ charges, allocations, rentChanges }, tl] = await Promise.all([
    fetchLedgerSidecars(supabase),
    fetchTenantLedgers(supabase),
  ]);

  const owing = new Map<string, number>();
  for (const row of tenancies ?? []) {
    if (row.move_out_date && row.move_out_date <= today) continue;
    if (row.start_date > today) continue;
    // Mirrors sendBalanceReminders: paused tenancies get no reminders.
    if (row.paused_at) continue;
    const { netBalance } = tenantLedger(tl, row.tenant_id, () =>
      computeLedger(
        row,
        row.payments ?? [],
        charges.get(row.id) ?? [],
        allocations.get(row.id) ?? [],
        today,
        rentChanges.get(row.id) ?? [],
      ),
    );
    if (netBalance > 0.01) owing.set(row.tenant_id, netBalance);
  }
  const outstandingCount = owing.size;

  // Tenants whose whole balance is utility overage charged this calendar
  // month: without those charges they would owe nothing. The filter can skip
  // them in one click (the charge email already asked them to pay it with
  // next month's rent).
  const monthStart = `${today.slice(0, 7)}-01`;
  const utilityOnly = new Set<string>();
  for (const [tenantId, balance] of owing) {
    let utilityThisMonth = 0;
    for (const i of tl.inputs.get(tenantId) ?? []) {
      for (const c of i.charges) {
        if (
          c.kind === "utility_overage" &&
          c.charged_on >= monthStart &&
          c.charged_on <= today
        ) {
          utilityThisMonth += Number(c.amount);
        }
      }
    }
    if (utilityThisMonth > 0 && balance <= utilityThisMonth + 0.01) {
      utilityOnly.add(tenantId);
    }
  }

  // Names for the exclude filter. A failed lookup just shows a blank picker;
  // it never touches the count or the send itself.
  let outstandingTenants: ReminderInfo["outstandingTenants"] = [];
  if (owing.size > 0) {
    const { data: names } = await supabase
      .from("tenants")
      .select("id, full_name")
      .in("id", [...owing.keys()]);
    outstandingTenants = (names ?? [])
      .map((t) => ({
        id: t.id,
        name: t.full_name,
        balance: owing.get(t.id) ?? 0,
        utilityOnly: utilityOnly.has(t.id),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  type Batch = { created_at: string; recipient_count: number; channel: string };
  const batches = (lastBalanceBatchesRes?.data ?? []) as Batch[];
  const describe = (b: Batch | undefined): string | null =>
    b?.created_at
      ? `${fmtWhen(b.created_at)} · ${b.recipient_count} tenant${
          b.recipient_count === 1 ? "" : "s"
        }`
      : null;

  // Batches are newest-first, so the first match per channel is the latest.
  const lastEmail = batches.find((b) => b.channel === "email" || b.channel === "both");
  const lastSms = batches.find((b) => b.channel === "sms" || b.channel === "both");

  const lastGeneralText = fmtWhen(lastGeneral?.sent_at ?? null);

  return {
    outstandingCount,
    outstandingTenants,
    lastGeneralText,
    lastBalanceText: describe(batches[0]),
    lastBalanceEmailText: describe(lastEmail),
    lastBalanceSmsText: describe(lastSms),
  };
}
