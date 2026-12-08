/**
 * Sales KPI intake for the lead-handling agents (Grok and others).
 *
 *   POST /api/sales-kpis   one account per call: daily history + open threads
 *   GET  /api/sales-kpis   accounts on file, each with the last day stored
 *                          (?account= narrows to one name), so an agent knows
 *                          where to resume its incremental sends
 *
 * Accounts are told apart by `account_name` (case-insensitive). The first
 * call dumps every past day the agent has; later calls send only new or
 * corrected days — a day re-sent for the same account + platform + agent
 * replaces the stored one. `open` (threads waiting on us, leads never
 * answered) is "right now" state and replaces the previous `open` for that
 * account + platform + agent; omit it to leave it unchanged. `listings` (the
 * account's ads: last listed / deactivated dates and price changes) works the
 * same way.
 *
 * Auth: static bearer token `SALES_KPIS_API_KEY` — its own key, so agents
 * holding it can't read tenant PII or anything else — or one agent's own key
 * from `SALES_KPIS_AGENT_KEYS`, which may only post as that agent and only
 * lists that agent's accounts (src/lib/sales-kpi-auth.ts). Writes go through
 * the service role and only touch sales_kpi_days / sales_kpi_streams.
 *
 * Docs: /developers (Sales KPIs tab) — keep in sync when this changes.
 */

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { salesKpiCaller, wrongAgent } from "@/lib/sales-kpi-auth";
import { KPI_START_DAY, SalesKpiPayloadSchema, accountKey, streamOf, toDayRows } from "@/lib/sales-kpis";

export const dynamic = "force-dynamic";

const CHUNK = 500;

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const fail = (status: number, error: string, extra?: Record<string, unknown>) =>
  NextResponse.json({ error, ...extra }, { status });

export async function POST(req: Request) {
  const caller = salesKpiCaller(req);
  if (caller instanceof NextResponse) return caller;

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return fail(400, "Body must be JSON.");
  }
  const parsed = SalesKpiPayloadSchema.safeParse(json);
  if (!parsed.success)
    return fail(400, "Payload is invalid; nothing was saved.", {
      issues: parsed.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })),
    });

  const payload = parsed.data;
  const notOwn = wrongAgent(caller, payload.agent);
  if (notOwn) return notOwn;
  const tooEarly = (payload.days ?? []).filter((d) => d.date < KPI_START_DAY).map((d) => d.date);
  if (tooEarly.length > 0)
    return fail(400, `KPIs are measured from ${KPI_START_DAY}. Remove earlier days; nothing was saved.`, {
      issues: tooEarly.slice(0, 20).map((date) => ({ path: "days.date", message: `${date} is before ${KPI_START_DAY}` })),
    });
  const sb = admin();
  const now = new Date().toISOString();
  const stream = streamOf(payload);

  const dayRows = toDayRows(payload, now);
  for (let i = 0; i < dayRows.length; i += CHUNK) {
    const { error } = await sb
      .from("sales_kpi_days")
      .upsert(dayRows.slice(i, i + CHUNK), { onConflict: "account_key,platform,agent,day" });
    if (error)
      return fail(500, `Failed to save days: ${error.message}`, {
        // Chunks before this one are stored; re-sending the call is safe.
        saved_days: i,
      });
  }

  const { error: streamError } = await sb.from("sales_kpi_streams").upsert(
    {
      ...stream,
      last_received_at: now,
      // The account is alive again: re-arm the quiet-account alert.
      stale_alerted_at: null,
      ...(payload.open
        ? {
            waiting_on_us: [...(payload.open.waiting_on_us ?? [])].sort(
              (a, b) => b.days_waiting - a.days_waiting,
            ),
            never_answered_leads: payload.open.never_answered_leads ?? [],
            open_as_of: payload.open.as_of ?? now,
          }
        : {}),
      ...(payload.listings ? { listings: payload.listings, listings_as_of: now } : {}),
    },
    { onConflict: "account_key,platform,agent" },
  );
  if (streamError)
    return fail(500, `Failed to save account: ${streamError.message}`, { saved_days: dayRows.length });

  revalidatePath("/kpis");
  const sortedDays = dayRows.map((d) => d.day).sort();
  return NextResponse.json({
    account_name: stream.account_name,
    platform: stream.platform || null,
    agent: stream.agent,
    saved_days: dayRows.length,
    first_day: sortedDays[0] ?? null,
    last_day: sortedDays.at(-1) ?? null,
    open_updated: !!payload.open,
    listings_saved: payload.listings?.length ?? null,
  });
}

export async function GET(req: Request) {
  const caller = salesKpiCaller(req);
  if (caller instanceof NextResponse) return caller;

  const account = new URL(req.url).searchParams.get("account")?.trim();
  const sb = admin();
  let q = sb
    .from("sales_kpi_streams")
    .select("account_key, account_name, platform, agent, open_as_of, listings_as_of, last_received_at")
    .order("account_key");
  if (account) q = q.eq("account_key", accountKey(account));
  // A per-agent key sees only its own accounts.
  if (caller.agent) q = q.eq("agent", caller.agent);
  const { data: streams, error } = await q;
  if (error) return fail(500, `Failed to load accounts: ${error.message}`);

  const accounts = [];
  for (const s of streams) {
    const { data: last, error: dayError } = await sb
      .from("sales_kpi_days")
      .select("day")
      .eq("account_key", s.account_key)
      .eq("platform", s.platform)
      .eq("agent", s.agent)
      .order("day", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (dayError) return fail(500, `Failed to load coverage: ${dayError.message}`);
    accounts.push({
      account_name: s.account_name,
      platform: s.platform || null,
      agent: s.agent,
      last_day: last?.day ?? null,
      open_as_of: s.open_as_of,
      listings_as_of: s.listings_as_of,
      last_received_at: s.last_received_at,
    });
  }
  return NextResponse.json({ accounts });
}
