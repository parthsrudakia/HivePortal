/**
 * Quiet-account alert for the sales KPIs: when an account's agent has sent
 * the portal nothing (neither daily totals nor raw activity) for
 * QUIET_AFTER_HOURS, tell the operators by Telegram and by email. Run once a
 * day at noon Eastern by pg_cron → /api/cron/sales-kpi-watch: the agents post
 * in the morning, so a missed run is reported the same day.
 *
 * One alert a day per account until data arrives again: the intake routes
 * clear sales_kpi_streams.stale_alerted_at on every post.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { sendSalesKpiQuietAlert, type QuietKpiAccount } from "@/lib/email";
import { REMINDER_TO } from "@/lib/lease-reminders";
import { notifyOperators } from "@/lib/telegram";

/** An agent posts once a morning; a little over a day without one is a miss. */
export const QUIET_AFTER_HOURS = 26;
/** Don't repeat an alert sooner than this (the check runs daily). */
const REALERT_AFTER_HOURS = 20;

const HOUR = 3_600_000;

export type SalesKpiWatchSummary = {
  accounts: number;
  quiet: string[];
  alerted: boolean;
  telegram?: boolean;
  email?: boolean;
  error?: string;
};

const fmt = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });

export async function runSalesKpiWatch(
  supabase: SupabaseClient<Database>,
  now: Date = new Date(),
): Promise<SalesKpiWatchSummary> {
  const { data: streams, error } = await supabase
    .from("sales_kpi_streams")
    .select("id, account_name, agent, last_received_at, activity_received_at, stale_alerted_at")
    .order("account_key");
  if (error) return { accounts: 0, quiet: [], alerted: false, error: error.message };

  const due: (QuietKpiAccount & { id: string })[] = [];
  const quiet: string[] = [];
  for (const s of streams) {
    const lastSeen = Math.max(
      Date.parse(s.last_received_at),
      s.activity_received_at ? Date.parse(s.activity_received_at) : 0,
    );
    const hoursQuiet = (now.getTime() - lastSeen) / HOUR;
    if (hoursQuiet < QUIET_AFTER_HOURS) continue;
    quiet.push(s.account_name);
    const alertedAgo = s.stale_alerted_at ? (now.getTime() - Date.parse(s.stale_alerted_at)) / HOUR : Infinity;
    if (alertedAgo < REALERT_AFTER_HOURS) continue;
    due.push({ id: s.id, accountName: s.account_name, agent: s.agent, hoursQuiet, lastSeen: fmt(lastSeen) });
  }
  if (due.length === 0) return { accounts: streams.length, quiet, alerted: false };

  const telegram = await notifyOperators(
    [
      "Sales KPIs: no data coming in.",
      ...due.map((a) => `- ${a.accountName} (${a.agent}): nothing for ${Math.round(a.hoursQuiet)}h, last data ${a.lastSeen} ET`),
      "Check that the agent's daily job is still running.",
    ].join("\n"),
  );
  const emailResult = await sendSalesKpiQuietAlert(process.env.SALES_KPI_ALERT_TO || REMINDER_TO, due);

  // Stamp only when at least one channel got through, so a total failure retries tomorrow at the latest.
  if (telegram || emailResult.ok) {
    const { error: stampError } = await supabase
      .from("sales_kpi_streams")
      .update({ stale_alerted_at: now.toISOString() })
      .in("id", due.map((a) => a.id));
    if (stampError)
      return { accounts: streams.length, quiet, alerted: true, telegram, email: emailResult.ok, error: stampError.message };
  }
  return {
    accounts: streams.length,
    quiet,
    alerted: telegram || emailResult.ok,
    telegram,
    email: emailResult.ok,
    ...(emailResult.ok ? {} : { error: `email: ${emailResult.error}` }),
  };
}
