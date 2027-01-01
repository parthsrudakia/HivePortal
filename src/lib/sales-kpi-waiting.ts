/**
 * Daily "who is waiting for a reply" list: every renter who wrote last more
 * than a day ago and has had no answer, by account, sent to the operators on
 * Telegram, or by email when Telegram doesn't get through. Run each morning by
 * Vercel cron (/api/cron/sales-kpi-waiting), after both agents' late-evening
 * posts.
 *
 * Kept short on purpose, so it stays worth reading: only people who wrote in
 * the last WAITING_NAMED_DAYS are named, each once, MAX_NAMES an account;
 * older ones are a count, and the full list is on the KPIs page. Nothing is
 * sent when there is nobody to name.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { sendSalesKpiWaitingList } from "@/lib/email";
import { REMINDER_TO } from "@/lib/lease-reminders";
import { loadActivity } from "@/lib/sales-kpi-activity";
import { deriveKpis, handoffPhones, renterKey } from "@/lib/sales-kpi-derive";
import { QUIET_AFTER_HOURS } from "@/lib/sales-kpi-watch";
import { WAITING_MAX_DAYS, type WaitingThread } from "@/lib/sales-kpis";
import { notifyOperators } from "@/lib/telegram";

/** A renter is on the list once they have waited this long. */
export const WAITING_MIN_DAYS = 1;
/** Past this they are counted, not named, so the same names don't repeat for weeks. */
export const WAITING_NAMED_DAYS = 7;
const MAX_NAMES = 10;

const HOUR = 3_600_000;

export type WaitingAccount = {
  account: string;
  /** When the account's chats last reached the portal. */
  asOf: string;
  people: { lead: string; address: string | null; days: number }[];
  /** People waiting longer than WAITING_NAMED_DAYS, up to the KPIs page's own limit. */
  older: number;
};

export type SalesKpiWaitingSummary = {
  /** People named or counted under "and N more"; the older ones are left out. */
  waiting: number;
  sent: boolean;
  telegram?: boolean;
  email?: boolean;
  error?: string;
};

const fmtAsOf = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Each renter once, by when they last wrote; longest wait first. */
function byRenter(waiting: WaitingThread[]): WaitingThread[] {
  const latest = new Map<string, WaitingThread>();
  for (const w of waiting) {
    const k = renterKey(w.lead);
    const seen = latest.get(k);
    if (!seen || w.days_waiting < seen.days_waiting) latest.set(k, w);
  }
  return [...latest.values()].sort((a, b) => b.days_waiting - a.days_waiting);
}

const headline = (accounts: WaitingAccount[]) => {
  const n = accounts.reduce((sum, a) => sum + a.people.length, 0);
  return `${plural(n, "person", "people")} waiting over a day for a reply`;
};

/** The message, as plain text: the same words whether it goes by Telegram or email. */
export function waitingText(accounts: WaitingAccount[], siteUrl: string): string {
  const blocks = accounts.map((a) => {
    const more = a.people.length - MAX_NAMES;
    return [
      `${a.account} (chats up to ${fmtAsOf(a.asOf)} ET)`,
      ...a.people
        .slice(0, MAX_NAMES)
        .map((p) => `- ${[p.lead, p.address, plural(p.days, "day", "days")].filter(Boolean).join(", ")}`),
      ...(a.people.length === 0 ? ["Nobody new"] : []),
      ...(more > 0 ? [`and ${more} more`] : []),
      ...(a.older > 0 ? [`${a.older} more ${a.older === 1 ? "has" : "have"} waited over a week`] : []),
    ].join("\n");
  });
  return [headline(accounts), ...blocks, ...(siteUrl ? [`Full list: ${siteUrl}/kpis`] : [])].join("\n\n");
}

export async function runSalesKpiWaiting(
  supabase: SupabaseClient<Database>,
  now: Date = new Date(),
): Promise<SalesKpiWaitingSummary> {
  // Without the number, everyone already handed to Vinny would look like they are waiting.
  const phones = handoffPhones(process.env.SALES_HANDOFF_PHONES);
  if (phones.length === 0) return { waiting: 0, sent: false, error: "SALES_HANDOFF_PHONES is not set" };

  const { data: accounts, error } = await supabase
    .from("sales_kpi_streams")
    .select("account_key, account_name, platform, agent, activity_received_at")
    .order("account_key");
  if (error) return { waiting: 0, sent: false, error: error.message };

  let activity: Awaited<ReturnType<typeof loadActivity>>;
  try {
    activity = await loadActivity(supabase);
  } catch (e) {
    return { waiting: 0, sent: false, error: e instanceof Error ? e.message : "couldn't load activity" };
  }
  const { streams } = deriveKpis(activity.threads, activity.messages, { now, phones });

  const lists: WaitingAccount[] = [];
  for (const a of accounts) {
    // Old chats would name people who may be answered by now; the quiet alert covers this account.
    const asOf = a.activity_received_at;
    if (!asOf || now.getTime() - Date.parse(asOf) >= QUIET_AFTER_HOURS * HOUR) continue;
    const stream = streams.find(
      (s) => s.account_key === a.account_key && s.platform === a.platform && s.agent === a.agent,
    );
    const due = byRenter((stream?.waiting_on_us as WaitingThread[] | undefined) ?? []).filter(
      (w) => w.days_waiting >= WAITING_MIN_DAYS && w.days_waiting <= WAITING_MAX_DAYS,
    );
    const named = due.filter((w) => w.days_waiting <= WAITING_NAMED_DAYS);
    if (due.length === 0) continue;
    lists.push({
      account: a.account_name,
      asOf,
      people: named.map((w) => ({ lead: w.lead, address: w.address ?? null, days: Math.floor(w.days_waiting) })),
      older: due.length - named.length,
    });
  }
  const waiting = lists.reduce((sum, l) => sum + l.people.length, 0);
  if (waiting === 0) return { waiting: 0, sent: false };

  const text = waitingText(lists, (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, ""));
  if (await notifyOperators(text)) return { waiting, sent: true, telegram: true, email: false };
  // Telegram missed someone: the same list by email, so it isn't lost.
  const emailed = await sendSalesKpiWaitingList(process.env.SALES_KPI_ALERT_TO || REMINDER_TO, headline(lists), text);
  return {
    waiting,
    sent: emailed.ok,
    telegram: false,
    email: emailed.ok,
    ...(emailed.ok ? {} : { error: `email: ${emailed.error}` }),
  };
}
