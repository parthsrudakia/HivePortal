/**
 * Raw activity intake for the lead-handling agents: what happened on the
 * listing site, with no counting done by the agent. The portal derives every
 * KPI from it (src/lib/sales-kpi-derive.ts).
 *
 *   POST /api/sales-kpis/activity   one account per call: conversations with
 *                                   their messages, plus optional `listings`
 *   GET  /api/sales-kpis/activity   accounts on file with the time of the
 *                                   last message stored for each (?account=
 *                                   narrows to one), so an agent sends every
 *                                   conversation with anything newer
 *
 * Everything is keyed by the site's own references (conversation, message),
 * so sending a conversation or a message again changes nothing. A thread's
 * header (lead, address, rejected) is replaced by the latest send; messages
 * are only ever added.
 *
 * Auth: the same keys as /api/sales-kpis (shared or per-agent). Writes go through
 * the service role and only touch the sales_kpi_* tables.
 *
 * Docs: /developers (Sales KPIs tab) — keep in sync when this changes.
 */

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { salesKpiCaller, wrongAgent } from "@/lib/sales-kpi-auth";
import { SalesActivityPayloadSchema, accountKey, streamOf } from "@/lib/sales-kpis";
import { toMessageRows, toThreadRows } from "@/lib/sales-kpi-activity";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
  const parsed = SalesActivityPayloadSchema.safeParse(json);
  if (!parsed.success)
    return fail(400, "Payload is invalid; nothing was saved.", {
      issues: parsed.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })),
    });

  const payload = parsed.data;
  const notOwn = wrongAgent(caller, payload.agent);
  if (notOwn) return notOwn;
  const sb = admin();
  const now = new Date().toISOString();
  const stream = streamOf(payload);

  // Threads first: their ids are what the messages hang off.
  const threadRows = toThreadRows(payload, now);
  const idByRef = new Map<string, string>();
  for (let i = 0; i < threadRows.length; i += CHUNK) {
    const { data, error } = await sb
      .from("sales_kpi_threads")
      .upsert(threadRows.slice(i, i + CHUNK), { onConflict: "account_key,platform,agent,thread_ref" })
      .select("id, thread_ref");
    if (error) return fail(500, `Failed to save conversations: ${error.message}; re-sending the call is safe.`);
    for (const t of data) idByRef.set(t.thread_ref, t.id);
  }

  const messageRows = (payload.threads ?? []).flatMap((t) => {
    const id = idByRef.get(t.thread_id);
    return id ? toMessageRows(id, t.messages) : [];
  });
  for (let i = 0; i < messageRows.length; i += CHUNK) {
    const { error } = await sb
      .from("sales_kpi_messages")
      .upsert(messageRows.slice(i, i + CHUNK), { onConflict: "thread_id,message_ref" });
    if (error) return fail(500, `Failed to save messages: ${error.message}; re-sending the call is safe.`);
  }

  // Register the account and note that it is alive (clears any quiet-account alert).
  const { error: streamError } = await sb.from("sales_kpi_streams").upsert(
    {
      ...stream,
      activity_received_at: now,
      stale_alerted_at: null,
      ...(payload.listings ? { listings: payload.listings, listings_as_of: now } : {}),
    },
    { onConflict: "account_key,platform,agent" },
  );
  if (streamError) return fail(500, `Failed to save account: ${streamError.message}; re-sending the call is safe.`);

  revalidatePath("/kpis");
  return NextResponse.json({
    account_name: stream.account_name,
    platform: stream.platform || null,
    agent: stream.agent,
    saved_threads: threadRows.length,
    saved_messages: messageRows.length,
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
    .select("account_key, account_name, platform, agent, activity_received_at")
    .order("account_key");
  if (account) q = q.eq("account_key", accountKey(account));
  // A per-agent key sees only its own accounts.
  if (caller.agent) q = q.eq("agent", caller.agent);
  const { data: streams, error } = await q;
  if (error) return fail(500, `Failed to load accounts: ${error.message}`);

  const accounts = [];
  for (const s of streams) {
    const own = <T extends { eq: (col: string, v: string) => T }>(query: T) =>
      query
        .eq("sales_kpi_threads.account_key", s.account_key)
        .eq("sales_kpi_threads.platform", s.platform)
        .eq("sales_kpi_threads.agent", s.agent);
    const { count: threads, error: threadError } = await sb
      .from("sales_kpi_threads")
      .select("id", { count: "exact", head: true })
      .eq("account_key", s.account_key)
      .eq("platform", s.platform)
      .eq("agent", s.agent);
    const { data: last, error: lastError } = await own(
      sb.from("sales_kpi_messages").select("sent_at, sales_kpi_threads!inner(account_key, platform, agent)"),
    )
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const coverageError = threadError ?? lastError;
    if (coverageError) return fail(500, `Failed to load coverage: ${coverageError.message}`);
    accounts.push({
      account_name: s.account_name,
      platform: s.platform || null,
      agent: s.agent,
      threads: threads ?? 0,
      // Send every conversation with a message or label change after this.
      last_message_at: last?.sent_at ?? null,
      last_received_at: s.activity_received_at,
    });
  }
  return NextResponse.json({ accounts });
}
