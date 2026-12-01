import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasPermission } from "@/lib/section-access";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Conversation" };

type PageProps = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const when = (ts: string) =>
  new Date(ts).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });

/**
 * One renter's conversation, as the sales agent sent it: the messages behind
 * a KPI. Read-only, and gated like the KPIs page by the 'sales_kpis'
 * permission (RLS on the activity tables enforces the same).
 */
export default async function KpiThreadPage({ params }: PageProps) {
  if (!(await hasPermission("sales_kpis"))) notFound();
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const { data: thread, error } = await supabase
    .from("sales_kpi_threads")
    .select("id, account_name, platform, agent, lead, address, unit, rejected_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!thread) notFound();

  const { data: messages, error: messageError } = await supabase
    .from("sales_kpi_messages")
    .select("id, direction, sent_at, body, is_auto")
    .eq("thread_id", id)
    .order("sent_at")
    .limit(2000);
  if (messageError) throw new Error(messageError.message);

  const about = [thread.address, thread.unit].filter(Boolean).join(" · ");
  return (
    <div className="mx-auto w-full max-w-3xl">
      <Link href="/kpis" className="text-xs uppercase tracking-wide text-accent-text hover:text-accent-dark">
        ← Back to KPIs
      </Link>
      <header className="mt-3 border-b border-stone/60 pb-5">
        <h1 className="text-3xl tracking-tight text-ink">{thread.lead}</h1>
        <p className="mt-1 text-sm text-muted">
          {[about || "No ad on the thread", thread.account_name, thread.platform, `via ${thread.agent}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {thread.rejected_at && (
          <span className="mt-2 inline-block rounded-full bg-red-100 px-3 py-1 text-xs font-medium text-red-800">
            Rejected
          </span>
        )}
      </header>

      {messages.length === 0 ? (
        <p className="mt-6 rounded-xl bg-white p-4 text-sm text-muted shadow-sm ring-1 ring-stone/40">
          No messages stored for this conversation.
        </p>
      ) : (
        <ol className="mt-6 space-y-3">
          {messages.map((m) => {
            const ours = m.direction === "out";
            return (
              <li key={m.id} className={`flex ${ours ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 shadow-sm ${
                    ours ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-stone/40"
                  }`}
                >
                  <p className={`text-xs ${ours ? "text-white/70" : "text-muted"}`}>
                    {ours ? (m.is_auto ? "Us (automatic reply)" : "Us") : thread.lead} · {when(m.sent_at)} ET
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{m.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
