/**
 * Sales KPIs derived from raw activity: the one rule set every account is
 * measured by. The agents post conversations and messages
 * (/api/sales-kpis/activity → sales_kpi_threads / sales_kpi_messages); this
 * turns them into the same day rows and open lists the agents used to count
 * themselves, so `aggregateByAccount` and the whole KPIs page work unchanged.
 *
 * Pure (no I/O, no model): the same activity always gives the same numbers,
 * and changing a rule here recomputes all history on the next page load.
 *
 * The rules (they are the KPI dictionary, made exact):
 *   lead            a thread, counted once on the Eastern date of the renter's
 *                   first message; threads that began before KPI_START_DAY
 *                   are not measured
 *   first reply     our first non-automatic message after that, in hours
 *                   (left out when either time is date-only, see time_approx)
 *   replies sent    our non-automatic messages, on the day each was sent
 *   handoff         one of our messages carries Vinny's phone number
 *   rejected        the thread carries the "Rejected" label
 *   followed up     we wrote again FOLLOW_UP_GAP_HOURS or more after our own
 *                   previous message, with nothing from the renter in between
 *   never answered  no non-automatic message from us at all
 *   waiting on us   the renter wrote last, and we have not yet given them
 *                   Vinny's number (a "thanks" after the handoff is not a
 *                   question for us), nor did they only sign off on our
 *                   reply ("okay, thank you", see isSignOff)
 * Handoff, rejected, followed up and never answered belong to the day the
 * lead arrived, so a lead from Monday handed over on Wednesday raises
 * Monday's count. Rejected leads are left out of followed up, never answered
 * and waiting on us.
 *
 * One renter often writes about several ads on the same account, and the
 * agent answers in one conversation. So a thread is not never answered, nor
 * waiting on us, when the same renter (same name, same account + platform +
 * agent) got a reply from us in another thread at or after their message, or
 * was handed off in any of them. Each thread still counts as its own lead.
 */

import {
  KPI_START_DAY,
  type AddressLeads,
  type DayRow,
  type NeverAnsweredLead,
  type StreamRow,
  type WaitingThread,
} from "@/lib/sales-kpis";

/** A second message from us this long after our last one is a follow-up, not a continuation. */
export const FOLLOW_UP_GAP_HOURS = 24;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type ActivityThread = {
  id: string;
  account_key: string;
  account_name: string;
  platform: string;
  agent: string;
  lead: string;
  address: string | null;
  ad_ref: string | null;
  unit: string | null;
  unit_style: string | null;
  rejected_at: string | null;
};

export type ActivityMessage = {
  thread_id: string;
  direction: string;
  sent_at: string;
  body: string;
  is_auto: boolean;
  /** The site showed only the date; the clock time is a placeholder. */
  time_approx?: boolean;
};

const etDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
/** The Eastern calendar date (YYYY-MM-DD) of a moment. */
export function easternDay(ms: number): string {
  return etDay.format(new Date(ms));
}

const etStamp = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
/** A moment as Eastern wall-clock time ("2026-12-01T21:30:00"), so its date part is the Eastern day. */
function easternStamp(ms: number): string {
  return etStamp.format(new Date(ms)).replace(" ", "T");
}

/** Phone numbers as bare 10-digit strings ("+1 (201) 555-0100" → "2015550100"). */
export function handoffPhones(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split(/[,;\n]/)
    .map((p) => p.replace(/\D/g, ""))
    .map((d) => (d.length === 11 && d.startsWith("1") ? d.slice(1) : d))
    .filter((d) => d.length === 10);
}

const DIGIT_WORDS: Record<string, string> = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
};
const DIGIT_WORD = Object.keys(DIGIT_WORDS).join("|");
const REPEATS: Record<string, number> = { double: 2, triple: 3 };

/**
 * Every digit in a message, in order, as one string. Covers the ways a phone
 * number gets written: any punctuation or spacing between the digits,
 * full-width and other Unicode digits, digits spelled as words ("nine one
 * seven"), "oh"/"o" for zero, and "double two" / "triple two".
 */
export function digitsIn(body: string): string {
  let text = body
    // Full-width digits, keycap emoji and the like become plain digits.
    .normalize("NFKC")
    .toLowerCase()
    .replace(new RegExp(`\\b(double|triple)[\\s-]+(${DIGIT_WORD}|\\d)\\b`, "g"), (_, n: string, d: string) =>
      (DIGIT_WORDS[d] ?? d).repeat(REPEATS[n]),
    )
    .replace(new RegExp(`\\b(${DIGIT_WORD})\\b`, "g"), (w: string) => DIGIT_WORDS[w]);
  // A lone letter "o" beside a digit is a zero ("9 o 2", "1 o o"); repeat so a run of them all turn.
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.replace(/(?<=\d[\s.-]*)\bo\b|\bo\b(?=[\s.-]*\d)/g, "0");
  }
  return text.replace(/\D/g, "");
}

/**
 * Whether a message carries one of the phone numbers, however it is written
 * (see `digitsIn`). The ten digits must appear together and in order, with
 * or without a leading country code.
 */
export function mentionsPhone(body: string, phones: string[]): boolean {
  if (phones.length === 0) return false;
  const digits = digitsIn(body);
  return phones.some((p) => digits.includes(p));
}

/** Closing phrases, written without apostrophes or punctuation. */
const SIGN_OFFS = [
  "i will get back to you", "ill get back to you", "i will let you know", "ill let you know",
  "i will reach out", "ill reach out", "i will keep you posted", "ill keep you posted",
  "have a good day", "have a great day", "have a nice day", "have a good one", "have a great one",
  "have a good evening", "have a great evening", "have a good weekend", "have a great weekend",
  "talk soon", "speak soon", "take care", "you too", "happy holidays",
  "sounds good", "sounds great", "sounds perfect", "got it", "no problem", "no worries", "will do",
  "appreciate it", "appreciate that", "understood", "noted",
  "thank you", "thank u", "thanks", "thx", "tysm", "ty",
  "all right", "alright", "okay", "ok", "kk", "k", "great", "perfect", "awesome", "cool", "cheers",
].sort((a, b) => b.length - a.length);

/** Words that add nothing next to a closing phrase: "thanks so much for the quick reply". */
const FILLER = new Set(
  "a again all and best for get help hey hi i info information is it lot much quick really reply response so that the then this very your".split(" "),
);

/**
 * Whether a message only closes the conversation: closing phrases and nothing
 * else. Strict on purpose: a question mark or any other word means there may be
 * something to answer, so the renter keeps waiting on us.
 */
export function isSignOff(body: string, accountName = ""): boolean {
  if (body.includes("?")) return false;
  const plain = (t: string) =>
    t.normalize("NFKD").replace(/[\p{M}'\u2018\u2019]/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const text = plain(body);
  if (!text) return /\p{Extended_Pictographic}/u.test(body);
  let rest = ` ${text} `;
  for (const phrase of SIGN_OFFS) rest = rest.replaceAll(` ${phrase} `, "  ");
  if (rest === ` ${text} `) return false;
  const ourName = new Set(plain(accountName).split(" "));
  return rest.split(" ").every((w) => !w || FILLER.has(w) || ourName.has(w));
}

type Facts = {
  thread: ActivityThread;
  day: string;
  firstInAt: number;
  firstReplyAt: number | null;
  /** Both ends of the first reply carry a real clock time. */
  replyTimed: boolean;
  /** The renter's first message showed only a date. */
  firstInApprox: boolean;
  handoff: boolean;
  rejected: boolean;
  followedUp: boolean;
  /** Set when the renter wrote last, has not been handed off and did not just sign off. */
  waitingSince: number | null;
  /** The renter's last message showed only a date. */
  waitingApprox: boolean;
  /** Our non-automatic messages: when each was sent and whether only its date is known. */
  ours: { at: number; approx: boolean }[];
};

function factsOf(thread: ActivityThread, msgs: ActivityMessage[], phones: string[]): Facts | null {
  const sorted = msgs
    .map((m) => ({ ...m, at: Date.parse(m.sent_at) }))
    .filter((m) => Number.isFinite(m.at))
    .sort((a, b) => a.at - b.at);
  const firstIn = sorted.find((m) => m.direction === "in");
  if (!firstIn) return null;
  const day = easternDay(firstIn.at);
  if (day < KPI_START_DAY) return null;

  // Automatic replies are invisible to every rule below.
  const real = sorted.filter((m) => m.direction === "in" || !m.is_auto);
  const ours = real.filter((m) => m.direction === "out");
  const firstReply = ours.find((m) => m.at >= firstIn.at) ?? null;

  let followedUp = false;
  for (let i = 1; i < real.length; i++) {
    const prev = real[i - 1];
    const cur = real[i];
    if (prev.direction === "out" && cur.direction === "out" && cur.at - prev.at >= FOLLOW_UP_GAP_HOURS * HOUR) {
      followedUp = true;
      break;
    }
  }
  const last = real.at(-1)!;
  const handoff = ours.some((m) => mentionsPhone(m.body, phones));
  // Everything they wrote since our last reply: an answer followed by "thanks" still needs us.
  const sinceUs = real.slice(real.findLastIndex((m) => m.direction === "out") + 1);
  const signedOff = ours.length > 0 && sinceUs.every((m) => isSignOff(m.body, thread.account_name));
  const waiting = last.direction === "in" && !handoff && !signedOff;
  return {
    thread,
    day,
    firstInAt: firstIn.at,
    firstReplyAt: firstReply?.at ?? null,
    replyTimed: !firstIn.time_approx && !!firstReply && !firstReply.time_approx,
    firstInApprox: !!firstIn.time_approx,
    handoff,
    rejected: thread.rejected_at !== null,
    followedUp,
    waitingSince: waiting ? last.at : null,
    waitingApprox: waiting && !!last.time_approx,
    ours: ours.map((m) => ({ at: m.at, approx: !!m.time_approx })),
  };
}

/** The renter as one person across their threads: case, spacing and accents ignored. */
export const renterKey = (lead: string) =>
  lead
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Whether a message of ours came at or after a renter's message. When either
 * side shows only a date, the clock time is a placeholder, so the Eastern
 * days are compared instead.
 */
function atOrAfter(ourAt: number, ourApprox: boolean, renterAt: number, renterApprox: boolean): boolean {
  if (ourApprox || renterApprox) return easternDay(ourAt) >= easternDay(renterAt);
  return ourAt >= renterAt;
}

/** The renter was handed off, or got a reply at or after `since`, in one of `others`. */
function handledElsewhere(others: Facts[], since: number, sinceApprox: boolean): boolean {
  return others.some((o) => o.handoff || o.ours.some((m) => atOrAfter(m.at, m.approx, since, sinceApprox)));
}

const streamKey = (r: { account_key: string; platform: string; agent: string }) =>
  `${r.account_key}\u0000${r.platform}\u0000${r.agent}`;

export type DerivedStream = Pick<
  StreamRow,
  "account_key" | "account_name" | "platform" | "agent" | "waiting_on_us" | "never_answered_leads"
>;

/**
 * Raw activity → day rows and open lists, one stream per account + platform +
 * agent. `now` dates the waiting times; `phones` are the handoff numbers
 * (see `handoffPhones`).
 */
export function deriveKpis(
  threads: ActivityThread[],
  messages: ActivityMessage[],
  opts: { now: Date; phones: string[] },
): { days: DayRow[]; streams: DerivedStream[] } {
  const byThread = new Map<string, ActivityMessage[]>();
  for (const m of messages) {
    const list = byThread.get(m.thread_id);
    if (list) list.push(m);
    else byThread.set(m.thread_id, [m]);
  }
  const threadById = new Map(threads.map((t) => [t.id, t]));
  const now = opts.now.getTime();

  type Bucket = {
    stream: Pick<DayRow, "account_key" | "account_name" | "platform" | "agent">;
    day: string;
    leads: number;
    replyHours: number[];
    replies: number;
    handoffs: number;
    followed: number;
    never: number;
    rejected: number;
    addresses: Map<string, AddressLeads>;
  };
  const buckets = new Map<string, Bucket>();
  const bucket = (t: ActivityThread, day: string) => {
    const k = `${streamKey(t)}\u0000${day}`;
    let b = buckets.get(k);
    if (!b)
      buckets.set(
        k,
        (b = {
          stream: { account_key: t.account_key, account_name: t.account_name, platform: t.platform, agent: t.agent },
          day,
          leads: 0,
          replyHours: [],
          replies: 0,
          handoffs: 0,
          followed: 0,
          never: 0,
          rejected: 0,
          addresses: new Map(),
        }),
      );
    return b;
  };

  const streams = new Map<string, DerivedStream & { waiting: WaitingThread[]; never: NeverAnsweredLead[] }>();
  const stream = (t: ActivityThread) => {
    const k = streamKey(t);
    let s = streams.get(k);
    if (!s)
      streams.set(
        k,
        (s = {
          account_key: t.account_key,
          account_name: t.account_name,
          platform: t.platform,
          agent: t.agent,
          waiting_on_us: [],
          never_answered_leads: [],
          waiting: [],
          never: [],
        }),
      );
    return s;
  };

  // Every thread's facts first, so each can see the same renter's other threads.
  const facts: Facts[] = [];
  const byRenter = new Map<string, Facts[]>();
  for (const t of threads) {
    stream(t);
    const f = factsOf(t, byThread.get(t.id) ?? [], opts.phones);
    if (!f) continue;
    facts.push(f);
    const k = `${streamKey(t)}\u0000${renterKey(t.lead)}`;
    const list = byRenter.get(k);
    if (list) list.push(f);
    else byRenter.set(k, [f]);
  }

  for (const f of facts) {
    const t = f.thread;
    const s = stream(t);
    const others = (byRenter.get(`${streamKey(t)}\u0000${renterKey(t.lead)}`) ?? []).filter((o) => o !== f);
    const b = bucket(t, f.day);
    const neverAnswered =
      f.firstReplyAt === null && !f.rejected && !handledElsewhere(others, f.firstInAt, f.firstInApprox);
    const waitingSince =
      f.waitingSince !== null && !f.rejected && !handledElsewhere(others, f.waitingSince, f.waitingApprox)
        ? f.waitingSince
        : null;
    b.leads++;
    if (f.firstReplyAt !== null && f.replyTimed) b.replyHours.push((f.firstReplyAt - f.firstInAt) / HOUR);
    if (f.handoff) b.handoffs++;
    if (f.rejected) b.rejected++;
    if (f.followedUp && !f.rejected) b.followed++;
    if (neverAnswered) b.never++;

    if (t.address) {
      const k = `${t.address.toLowerCase()}\u0000${(t.unit ?? "").toLowerCase()}`;
      let a = b.addresses.get(k);
      if (!a)
        b.addresses.set(
          k,
          (a = {
            address: t.address,
            ...(t.ad_ref ? { ad_ref: t.ad_ref } : {}),
            ...(t.unit ? { unit: t.unit } : {}),
            ...(t.unit_style ? { unit_style: t.unit_style } : {}),
            leads: 0,
            handoffs: 0,
            rejected: 0,
          }),
        );
      a.leads++;
      if (f.handoff) a.handoffs = (a.handoffs ?? 0) + 1;
      if (f.rejected) a.rejected = (a.rejected ?? 0) + 1;
    }

    const ad = { ...(t.address ? { address: t.address } : {}), ...(t.ad_ref ? { ad_ref: t.ad_ref } : {}) };
    if (waitingSince !== null)
      s.waiting.push({
        lead: t.lead,
        days_waiting: Math.max(0, Math.round(((now - waitingSince) / DAY) * 10) / 10),
        ...ad,
        last_message_at: easternStamp(waitingSince),
        thread_id: t.id,
      });
    if (neverAnswered)
      s.never.push({ lead: t.lead, ...ad, received_at: easternStamp(f.firstInAt), thread_id: t.id });
  }

  // Replies count on the day they were sent, whichever day the lead arrived.
  for (const m of messages) {
    if (m.direction !== "out" || m.is_auto) continue;
    const t = threadById.get(m.thread_id);
    const at = Date.parse(m.sent_at);
    if (!t || !Number.isFinite(at)) continue;
    const day = easternDay(at);
    if (day < KPI_START_DAY) continue;
    bucket(t, day).replies++;
  }

  const days: DayRow[] = [...buckets.values()]
    .map((b) => ({
      ...b.stream,
      day: b.day,
      leads: b.leads,
      first_reply_hours:
        b.replyHours.length > 0
          ? Math.round((b.replyHours.reduce((x, y) => x + y, 0) / b.replyHours.length) * 100) / 100
          : null,
      replies_sent: b.replies,
      handoffs: b.handoffs,
      followed_up: b.followed,
      never_answered: b.never,
      rejected: b.rejected,
      leads_by_address: [...b.addresses.values()],
    }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.account_key.localeCompare(b.account_key));

  return {
    days,
    streams: [...streams.values()].map(({ waiting, never, ...s }) => ({
      ...s,
      waiting_on_us: waiting.sort((a, b) => b.days_waiting - a.days_waiting),
      never_answered_leads: never.sort((a, b) => (a.received_at ?? "").localeCompare(b.received_at ?? "")),
    })),
  };
}
