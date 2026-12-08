/**
 * Who is calling the Sales KPIs API.
 *
 * Two kinds of bearer token are accepted:
 *   - `SALES_KPIS_API_KEY`: the shared key. Any agent, every account.
 *   - `SALES_KPIS_AGENT_KEYS`: one key per agent, written `agent=key` and
 *     comma-separated (`grok=…,dot=…`). Such a key may only post as that
 *     agent and only sees that agent's accounts, so it can be handed out, and
 *     revoked, without touching the other agents.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

const SHARED = "SALES_KPIS_API_KEY";
const PER_AGENT = "SALES_KPIS_AGENT_KEYS";

export type SalesKpiCaller =
  /** `agent` null = the shared key; otherwise the one agent this key may act as. */
  { ok: true; agent: string | null } | { ok: false; status: 401 | 503; error: string };

/** `grok=abc, dot=def` → [["grok","abc"],["dot","def"]]. Malformed entries are dropped. */
export function parseAgentKeys(raw: string | undefined): [agent: string, key: string][] {
  return (raw ?? "")
    .split(",")
    .map((pair) => {
      const at = pair.indexOf("=");
      return at < 0
        ? (["", ""] as [string, string])
        : ([pair.slice(0, at).trim().toLowerCase(), pair.slice(at + 1).trim()] as [string, string]);
    })
    .filter(([agent, key]) => agent !== "" && key !== "");
}

const digest = (s: string) => createHash("sha256").update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function identifySalesKpiCaller(
  authorization: string | null,
  env: Record<string, string | undefined> = process.env,
): SalesKpiCaller {
  const shared = env[SHARED];
  const agentKeys = parseAgentKeys(env[PER_AGENT]);
  if (!shared && agentKeys.length === 0)
    return { ok: false, status: 503, error: `${SHARED} is not configured` };

  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (token) {
    if (shared && same(token, shared)) return { ok: true, agent: null };
    const own = agentKeys.find(([, key]) => same(token, key));
    if (own) return { ok: true, agent: own[0] };
  }
  return { ok: false, status: 401, error: "unauthorized" };
}

/** The request's caller, or the error response to send. */
export function salesKpiCaller(req: Request): { agent: string | null } | NextResponse {
  const caller = identifySalesKpiCaller(req.headers.get("authorization"));
  if (!caller.ok) return NextResponse.json({ error: caller.error }, { status: caller.status });
  return { agent: caller.agent };
}

/** A per-agent key posting as someone else: the 403 to send, else null. */
export function wrongAgent(caller: { agent: string | null }, payloadAgent: string): NextResponse | null {
  if (caller.agent === null || caller.agent === payloadAgent.trim().toLowerCase()) return null;
  return NextResponse.json(
    { error: `This key may only post as agent "${caller.agent}". Nothing was saved.` },
    { status: 403 },
  );
}
