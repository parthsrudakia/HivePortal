/**
 * Ad link check. An hour after an ad link is saved on Inventory the portal
 * opens it and makes sure it lands on a live SpareRoom ad, e.g.
 *   https://www.spareroom.com/rooms-for-rent/nj/hudson_county/journal_square/103297971
 * Only ads on rooms that are in Inventory are checked.
 * A link that isn't one is flagged (`room_ads.check_status = 'bad'`): the
 * poster gets a pop-up on Inventory and everyone sees a "!" beside the ad and
 * beside the poster's name in the counter.
 *
 * What SpareRoom does, as observed: a live ad answers 200 on its own
 * /rooms-for-rent/…/<id> page, with a canonical link to that page. A removed
 * or made-up ad either redirects to the homepage or serves a small "Redirect"
 * page with no canonical link. A short link (spareroom.com/<id>) redirects to
 * the full ad page first.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { todayISO } from "@/lib/date";

type Sb = SupabaseClient<Database>;

export type AdCheckResult =
  /** Lands on a live SpareRoom ad. */
  | { status: "ok" }
  /** Doesn't: `problem` is the sentence shown to the poster. */
  | { status: "bad"; problem: string }
  /** SpareRoom couldn't be reached or refused us; nobody's fault, try again. */
  | { status: "retry"; reason: string };

/** The ad's page: …/rooms-for-rent/<area…>/<numeric id>. */
const AD_PATH = /^\/rooms-for-rent\/.+\/(\d{6,})\/?$/;
/** A short link: spareroom.com/<numeric id>. */
const SHORT_PATH = /^\/(\d{6,})\/?$/;

function isSpareRoomHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === "spareroom.com" || h === "www.spareroom.com";
}

/**
 * What the link itself says before it is opened: null when it could be a
 * SpareRoom ad, else why it can't be. Only SpareRoom links are ever fetched,
 * so a pasted link can't make the server call anything else.
 */
export function adUrlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return "This isn't a working link.";
  }
  if (!isSpareRoomHost(u.host)) {
    return `This link goes to ${u.host}, not to a SpareRoom ad.`;
  }
  if (!AD_PATH.test(u.pathname) && !SHORT_PATH.test(u.pathname)) {
    return "This is a SpareRoom link, but not to an ad (an ad link ends in the ad's number).";
  }
  return null;
}

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

/** Read what the page says its own address is. */
function canonicalOf(html: string): string | null {
  const m =
    html.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i) ??
    html.match(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
  return m ? m[1] : null;
}

/** Decide from where the link landed and what the page is. Pure. */
export function judgeAdPage(args: {
  finalUrl: string;
  status: number;
  html: string;
}): AdCheckResult {
  const { finalUrl, status, html } = args;
  if (status === 404 || status === 410) {
    return { status: "bad", problem: "SpareRoom says this ad doesn't exist." };
  }
  if (status === 403 || status === 429 || status >= 500) {
    return { status: "retry", reason: `SpareRoom answered ${status}` };
  }
  if (status !== 200) {
    return {
      status: "bad",
      problem: `The link didn't open (error ${status}).`,
    };
  }
  let final: URL;
  try {
    final = new URL(finalUrl);
  } catch {
    return { status: "retry", reason: "unreadable final address" };
  }
  if (!isSpareRoomHost(final.host)) {
    return {
      status: "bad",
      problem: `The link ends up on ${final.host}, not on a SpareRoom ad.`,
    };
  }
  const landed = final.pathname.match(AD_PATH);
  if (!landed) {
    return {
      status: "bad",
      problem:
        "The link opens SpareRoom but not an ad. The ad was probably removed or deactivated.",
    };
  }
  // A removed ad keeps its address but serves a "Redirect" page to the
  // homepage; a live ad names its own page as canonical.
  const canonical = canonicalOf(html);
  let canonicalId: string | null = null;
  if (canonical) {
    try {
      canonicalId =
        new URL(canonical, finalUrl).pathname.match(AD_PATH)?.[1] ?? null;
    } catch {
      canonicalId = null;
    }
  }
  if (canonicalId !== landed[1]) {
    return {
      status: "bad",
      problem:
        "SpareRoom no longer shows this ad. It was probably removed or deactivated.",
    };
  }
  return { status: "ok" };
}

/** Open the link and say whether it lands on a live SpareRoom ad. */
export async function checkAdUrl(raw: string): Promise<AdCheckResult> {
  const problem = adUrlProblem(raw);
  if (problem) return { status: "bad", problem };
  try {
    const res = await fetch(raw.trim(), {
      redirect: "follow",
      headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    const html = await res.text();
    return judgeAdPage({ finalUrl: res.url, status: res.status, html });
  } catch (e) {
    return {
      status: "retry",
      reason: e instanceof Error ? e.message : "request failed",
    };
  }
}

/** Tries before a link SpareRoom never answered for is left alone. */
const MAX_ATTEMPTS = 6;
/** Wait between tries when SpareRoom couldn't be reached. */
const RETRY_MINUTES = 30;

export type AdCheckRun = {
  checked: number;
  ok: number;
  bad: number;
  retry: number;
  flagged: {
    id: string;
    url: string;
    posted_by: string | null;
    problem: string;
  }[];
};

/**
 * Check every ad whose hour is up (`check_due_at` passed, not checked yet),
 * on rooms that are in Inventory only: an ad left on a filled or unlisted
 * room is nobody's job to fix, so it is neither opened nor flagged.
 * A link SpareRoom couldn't answer for is retried later and never flagged for
 * that: the poster did nothing wrong. Never throws.
 */
export async function runAdChecks(sb: Sb, limit = 40): Promise<AdCheckRun> {
  const out: AdCheckRun = { checked: 0, ok: 0, bad: 0, retry: 0, flagged: [] };
  // Rooms in Inventory, by the Inventory page's own rule.
  const { data: listed, error: roomsError } = await sb
    .from("rooms")
    .select("id, properties!inner(archived_at)")
    .or(
      `status.eq.available,and(status.eq.occupied,available_from.gte.${todayISO()})`,
    )
    .eq("pending_tenant", false)
    .is("properties.archived_at", null);
  if (roomsError || !listed || listed.length === 0) return out;

  const { data: due, error } = await sb
    .from("room_ads")
    .select("id, url, posted_by, check_attempts")
    .in(
      "room_id",
      listed.map((r) => r.id),
    )
    .is("checked_at", null)
    .lte("check_due_at", new Date().toISOString())
    .lt("check_attempts", MAX_ATTEMPTS)
    .order("check_due_at", { ascending: true })
    .limit(limit);
  if (error || !due) return out;

  // The same link on several rooms is opened once.
  const byUrl = new Map<string, AdCheckResult>();
  for (const ad of due) {
    const key = ad.url.trim();
    let result = byUrl.get(key);
    if (!result) {
      result = await checkAdUrl(key);
      byUrl.set(key, result);
    }
    out.checked += 1;
    const attempts = ad.check_attempts + 1;
    if (result.status === "retry") {
      out.retry += 1;
      await sb
        .from("room_ads")
        .update({
          check_attempts: attempts,
          check_problem: null,
          check_due_at: new Date(
            Date.now() + RETRY_MINUTES * 60_000,
          ).toISOString(),
        })
        .eq("id", ad.id);
      continue;
    }
    const problem = result.status === "bad" ? result.problem : null;
    await sb
      .from("room_ads")
      .update({
        check_status: result.status,
        check_problem: problem,
        checked_at: new Date().toISOString(),
        check_attempts: attempts,
      })
      .eq("id", ad.id);
    if (result.status === "ok") out.ok += 1;
    else {
      out.bad += 1;
      out.flagged.push({
        id: ad.id,
        url: ad.url,
        posted_by: ad.posted_by,
        problem: result.problem,
      });
    }
  }
  return out;
}
