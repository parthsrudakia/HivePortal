/**
 * Raw sales activity: storage rows for /api/sales-kpis/activity and the read
 * the KPIs page derives its numbers from. Server only (hashes with
 * node:crypto); the rules themselves are in sales-kpi-derive.ts.
 */

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { streamOf, type SalesActivityPayload } from "@/lib/sales-kpis";
import type { ActivityMessage, ActivityThread } from "@/lib/sales-kpi-derive";

type Thread = NonNullable<SalesActivityPayload["threads"]>[number];
type Message = Thread["messages"][number];

/**
 * A message's identity inside its thread: the site's id when the agent has
 * one, otherwise a hash of who wrote it, when, and what — so the same message
 * sent twice is still one row.
 */
export function messageRef(m: Message): string {
  if (m.id) return m.id;
  const at = new Date(m.sent_at).toISOString();
  return `h:${createHash("sha256").update(`${m.direction}\n${at}\n${m.text}`).digest("hex").slice(0, 40)}`;
}

/** Payload threads → `sales_kpi_threads` upsert rows (a re-sent thread replaces its header). */
export function toThreadRows(p: SalesActivityPayload, now = new Date().toISOString()) {
  const s = streamOf(p);
  return (p.threads ?? []).map((t) => ({
    ...s,
    thread_ref: t.thread_id,
    lead: t.lead,
    lead_ref: t.lead_id ?? null,
    address: t.address ?? null,
    ad_ref: t.ad_ref ?? null,
    unit: t.unit ?? null,
    unit_style: t.unit_style ?? null,
    rejected_at: t.rejected ? (t.rejected_at ?? now) : null,
    updated_at: now,
  }));
}

/** One thread's messages → `sales_kpi_messages` upsert rows, one per distinct message. */
export function toMessageRows(threadId: string, messages: Message[]) {
  const rows = new Map<string, Database["public"]["Tables"]["sales_kpi_messages"]["Insert"]>();
  for (const m of messages) {
    const ref = messageRef(m);
    rows.set(ref, {
      thread_id: threadId,
      message_ref: ref,
      direction: m.direction,
      sent_at: new Date(m.sent_at).toISOString(),
      body: m.text,
      is_auto: m.auto ?? false,
      time_approx: m.approx_time ?? false,
    });
  }
  return [...rows.values()];
}

const PAGE = 1000;

/**
 * Every stored thread and message (PostgREST returns 1000 rows a page, so
 * both are read to the end). Throws on a failed read: half the activity would
 * silently give wrong KPIs.
 */
export async function loadActivity(
  sb: SupabaseClient<Database>,
): Promise<{ threads: ActivityThread[]; messages: ActivityMessage[] }> {
  const threads: ActivityThread[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from("sales_kpi_threads")
      .select("id, account_key, account_name, platform, agent, lead, address, ad_ref, unit, unit_style, rejected_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    threads.push(...data);
    if (data.length < PAGE) break;
  }
  const messages: ActivityMessage[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from("sales_kpi_messages")
      .select("thread_id, direction, sent_at, body, is_auto, time_approx")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    messages.push(...data);
    if (data.length < PAGE) break;
  }
  return { threads, messages };
}
