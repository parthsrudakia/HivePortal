/**
 * Rent-reminder cron — fires at 11:00 AM Eastern on the LAST DAY of each month,
 * and again on the 2ND, 4TH, 8TH, 11TH and 15TH (the follow-ups, see below).
 * The dates and the bank check live in lib/rent-reminder-schedule.ts.
 *
 * On the last day, tenants are split by their running ledger balance. Anyone who
 * has already paid next month's rent is left alone; the rest are:
 *  - CLEAN (nothing owed): the generic reminder, as bulk BCC blasts — one
 *    branded Outlook email for non-NY tenants, one unbranded Gmail for NY,
 *    everyone in BCC so they can't see each other.
 *  - OWING (balance > 0): NO generic blast. Each gets a personal month-end
 *    email instead — next month's rent is due AND here's your outstanding
 *    balance with the mini ledger — asking them to send both together.
 *    Routed like every tenant email: NY → unbranded Gmail, non-NY → branded
 *    Outlook. Sent one-by-one inside the time budget (resumable, same
 *    reservation row as the blast).
 *
 * SMS can't be BCC'd, so texts stay one-per-tenant and time-budgeted; owing
 * tenants get the balance wording there too. The rent_reminder_emails unique
 * (tenancy_id, period_month) row is the idempotency record for both channels
 * (sms_sent_at tracks the text separately).
 *
 * Follow-ups: by then this month's rent is on the ledger, so a tenant who owes
 * nothing, or only a recent utility share, has already paid and is left alone.
 * Whoever still owes gets the generic reminder up to the 5th (same BCC blasts,
 * same 1:1 text, its "by the 5th of this month" is exact), and after that the
 * same personal balance email and text as the Rent Tracker buttons. Each
 * follow-up has its own idempotency key ("YYYY-MM-02" etc. in period_month), so
 * it sends once and never collides with the month-end row ("YYYY-MM").
 *
 * Every run waits for the bank: payments only reach the ledger from an uploaded
 * statement, so nobody is contacted until the newest one reaches yesterday.
 * A held run tells the operators on Telegram, and a held follow-up tries once
 * more the next day.
 *
 * Vercel cron schedules are UTC and can't express "last day of month" or follow
 * DST, so the route is scheduled daily at both 15:00 and 16:00 UTC (the two UTC
 * times that map to 11 AM ET across EDT/EST) and this handler gates on the
 * actual Eastern wall-clock: it only sends when it's 11 AM ET on one of its
 * days. Pass ?force=1 to bypass the date/time gate and
 * the bank check for manual testing (month-end run by default; add
 * ?period=YYYY-MM-02 for a follow-up).
 */

import { NextResponse, type NextRequest, after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  sendRentReminderOutlookBulk,
  sendRentReminderGmailBulk,
  sendMonthEndBalanceReminderOutlook,
  sendMonthEndBalanceReminderGmail,
  sendBalanceReminderOutlook,
  sendBalanceReminderGmail,
  monthEndBalanceText,
  balanceReminderText,
  REMINDER_TEXT,
  type BulkSendResult,
} from "@/lib/email";
import { sendBalanceText, sendSms } from "@/lib/sms";
import { todayISO } from "@/lib/date";
import {
  bankIsCurrent,
  DUE_DAY,
  heldText,
  reminderRunOn,
  type ReminderRun,
} from "@/lib/rent-reminder-schedule";
import { owesOnlyUtilities } from "@/lib/utility-only";
import { bankCoversTill } from "@/lib/bank-coverage";
import { notifyOperators } from "@/lib/telegram";
import { computeLedger } from "@/lib/rent";
import { fetchLedgerSidecars, fetchTenantLedgers, tenantLedger } from "@/lib/rent-data";
import {
  buildBalanceDetail,
  buildTenantBalanceDetail,
  type BalanceDetail,
} from "@/lib/balance-detail";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-07" → "July 2026" */
function periodLabel(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** "2026-07" → "August" (the month whose rent the reminder is about). */
function nextMonthName(period: string): string {
  const [, m] = period.split("-").map(Number);
  return MONTH_NAMES[m % 12];
}

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Sending is strictly serial (~2s/tenant across the lock write, Resend/Gmail
// call, row update and Zoom SMS), so a full roster can't finish inside one
// 60s Vercel invocation. We process for at most this long, then hand the rest
// to a fresh invocation (see below). Kept well under maxDuration so we always
// stop *between* tenants and never get hard-killed mid-send, which would leave
// a reserved-but-unsent lock row behind.
const BUDGET_MS = 45_000;
// Safety backstop against a runaway continuation chain; the work terminates on
// its own once every eligible tenancy has a row for the period.
const MAX_CONTINUATIONS = 25;

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** "2026-12" → "2027-01-01" */
function firstOfNextMonth(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}

function todayMonth(): string {
  return todayISO().slice(0, 7);
}

/** The current hour in Eastern Time (DST-aware), 0 to 23. */
function easternHour(): number {
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    hour12: false,
  }).format(new Date());
  // hour12:false renders midnight as "24"; normalize to 0.
  return Number(hour) % 24;
}

/**
 * Where a run calls itself to continue. Vercel starts crons on a *.vercel.app
 * address that needs a Vercel login, so calling that one back is turned away
 * and the rest of the texts never go out. Production uses the portal's public
 * address instead.
 */
function continuationOrigin(req: NextRequest): string {
  if (process.env.VERCEL_ENV === "production") {
    const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    if (site) return site;
    const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
    if (domain) return `https://${domain}`;
  }
  return req.nextUrl.origin;
}

export async function GET(req: NextRequest) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured" },
      { status: 503 },
    );
  }
  const auth = req.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${expected}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Gate: only send at 11 AM ET on a reminder day, or the day after one that
  // was held (?force=1 skips the gate for manual testing and for our own
  // continuation calls).
  const force = req.nextUrl.searchParams.get("force") === "1";
  const contCount = Number(req.nextUrl.searchParams.get("cont") ?? "0") || 0;
  let run: ReminderRun | null = null;
  if (!force) {
    run = reminderRunOn(todayISO());
    if (!run || easternHour() !== 11) {
      return NextResponse.json({
        skipped: true,
        reason:
          "only runs at 11 AM ET on the last day of the month, the 2nd, 4th, 8th, 11th and 15th (or the day after, if held)",
      });
    }
  }

  const supabase = admin();
  // period is the idempotency key on rent_reminder_emails: "YYYY-MM" for the
  // month-end run, "YYYY-MM-02" etc. for a follow-up. A manual
  // ?period= override is honoured only under ?force=1 (e.g. to backfill a run
  // that timed out, and how a continuation stays on its run's key); a day
  // suffix on it selects the follow-up behaviour.
  const periodParam = req.nextUrl.searchParams.get("period");
  const period =
    force && periodParam && /^\d{4}-\d{2}(-\d{2})?$/.test(periodParam)
      ? periodParam
      : run && run.followUpDay !== null
        ? `${todayMonth()}-${String(run.followUpDay).padStart(2, "0")}`
        : todayMonth();
  const followUp = period.length > 7;
  // "Due by the 5th" stops being true after the 5th: ask for the balance.
  const pastDue = followUp && Number(period.slice(8)) > DUE_DAY;

  if (run) {
    if (run.retry) {
      // No row for the period means nobody got it: it was held yesterday.
      const { data: gone, error: goneError } = await supabase
        .from("rent_reminder_emails")
        .select("tenancy_id")
        .eq("period_month", period)
        .limit(1);
      if (goneError) {
        return NextResponse.json({ error: goneError.message }, { status: 500 });
      }
      if (gone?.length) {
        return NextResponse.json({ skipped: true, period, reason: "already went out yesterday" });
      }
    }
    const { till, error: coverError } = await bankCoversTill(supabase);
    if (coverError) {
      return NextResponse.json({ error: coverError }, { status: 500 });
    }
    if (!bankIsCurrent(till, todayISO())) {
      const told = await notifyOperators(heldText(todayISO(), till, run));
      return NextResponse.json({ held: true, period, coversTill: till, told });
    }
  }

  // Active tenancies whose tenant has an email and who have no move-out set
  // (a scheduled move-out, past or future, is filtered out per-row below).
  const { data: tenancies, error } = await supabase
    .from("tenancies")
    .select(
      `id, tenant_id, start_date, move_out_date, paused_at, status,
       monthly_rent, first_month_rent, last_month_rent, security_deposit,
       tenants!inner(id, full_name, email, phone),
       rooms!inner(properties!inner(is_new_york)),
       payments(id, amount, paid_on, payment_type, notes)`,
    )
    .eq("status", "active");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Rows already written for this period tell us who's been emailed (email
  // idempotency, per tenancy) and who's been texted (sms_sent_at). A continued
  // invocation uses these to avoid re-sending either channel.
  const { data: existingRows } = await supabase
    .from("rent_reminder_emails")
    .select("tenancy_id, sms_sent_at")
    .eq("period_month", period);
  const alreadyEmailed = new Set(
    (existingRows ?? []).map((r: { tenancy_id: string }) => r.tenancy_id),
  );
  const alreadyTexted = new Set(
    (existingRows ?? [])
      .filter((r: { sms_sent_at: string | null }) => r.sms_sent_at != null)
      .map((r: { tenancy_id: string }) => r.tenancy_id),
  );

  type PropertyRel = { is_new_york: boolean };
  type RoomRel = { properties: PropertyRel | PropertyRel[] | null };
  type Row = {
    id: string;
    tenant_id: string;
    start_date: string;
    move_out_date: string | null;
    paused_at: string | null;
    monthly_rent: number | string;
    first_month_rent: number | string | null;
    last_month_rent: number | string | null;
    security_deposit: number | string | null;
    tenants:
      | { id: string; full_name: string; email: string | null; phone: string | null }
      | { id: string; full_name: string; email: string | null; phone: string | null }[]
      | null;
    rooms: RoomRel | RoomRel[] | null;
    payments: {
      id: string;
      amount: number | string;
      paid_on: string;
      payment_type: string;
      notes: string | null;
    }[];
  };

  const isNewYork = (row: Row): boolean => {
    const room = Array.isArray(row.rooms) ? row.rooms[0] : row.rooms;
    const property = Array.isArray(room?.properties)
      ? room?.properties[0]
      : room?.properties;
    return property?.is_new_york ?? false;
  };

  // Ledger sidecars for the balance split: tenants owing at month end get the
  // personal balance email instead of the generic blast.
  const today = todayISO();
  // Month end asks for next month's rent, so "paid" there means paid up once
  // that rent is charged, on the 1st.
  const paidAsOf = followUp ? today : firstOfNextMonth(period);
  const [{ charges, allocations, rentChanges }, tl, paidTl] = await Promise.all([
    fetchLedgerSidecars(supabase),
    fetchTenantLedgers(supabase),
    followUp ? null : fetchTenantLedgers(supabase, paidAsOf),
  ]);

  // Eligible = active tenant with an email and no move-out scheduled. A set
  // move_out_date (past or future) drops them from the general reminder; balance
  // reminders, gated on an actual balance, still go out separately.
  type Eligible = {
    tenancyId: string;
    tenantId: string;
    email: string;
    phone: string | null;
    name: string | null;
    isNY: boolean;
    balance: number;
    lateFee: boolean;
    row: Row;
  };
  let skipped = 0;
  const eligible: Eligible[] = [];
  for (const row of (tenancies ?? []) as Row[]) {
    const tenant = Array.isArray(row.tenants) ? row.tenants[0] : row.tenants;
    const email = tenant?.email?.trim();
    // Paused tenancies get no reminders — email or SMS, clean or owing.
    if (!email || row.move_out_date || row.start_date > todayISO() || row.paused_at) {
      skipped++;
      continue;
    }
    // Tenant-wide: one ledger per tenant across every room they've had.
    const balanceOn = (ledgers: typeof tl, asOf: string) =>
      tenantLedger(ledgers, row.tenant_id, () =>
        computeLedger(
          row,
          row.payments ?? [],
          charges.get(row.id) ?? [],
          allocations.get(row.id) ?? [],
          asOf,
          rentChanges.get(row.id) ?? [],
        ),
      ).netBalance;
    const netBalance = balanceOn(tl, today);
    // Already paid: owes nothing, or only a recent utility share, which its own
    // notice has asked for.
    const stillDue = paidTl ? balanceOn(paidTl, paidAsOf) : netBalance;
    const allCharges = tl.inputs.get(row.tenant_id)?.flatMap((i) => i.charges) ?? charges.get(row.id) ?? [];
    if (stillDue <= 0.005 || owesOnlyUtilities(stillDue, allCharges, paidAsOf.slice(0, 7))) {
      skipped++;
      continue;
    }
    eligible.push({
      tenancyId: row.id,
      tenantId: row.tenant_id,
      email,
      phone: tenant?.phone?.trim() || null,
      name: tenant?.full_name ?? null,
      isNY: isNewYork(row),
      balance: netBalance,
      // With this month's late fee posted, "avoid a late fee" would be a false
      // promise; the balance reminder says it's included instead.
      lateFee: allCharges.some(
        (c) =>
          c.kind === "late_fee" &&
          (c.charged_on ?? "") >= `${today.slice(0, 7)}-01` &&
          (c.charged_on ?? "") <= today,
      ),
      row,
    });
  }
  const clean = eligible.filter((e) => e.balance <= 0.005);
  const owing = eligible.filter((e) => e.balance > 0.005);
  // Month end: clean tenants get the generic blast, owing ones the personal
  // balance email, and everyone a text. Follow-up: whoever still owes gets the
  // generic reminder until the 5th, and their balance after it.
  const blastGroup = followUp ? (pastDue ? [] : owing) : clean;
  const personalGroup = followUp && !pastDue ? [] : owing;
  const textGroup = followUp ? owing : eligible;

  let sent = 0;
  let queued = 0;
  let failed = 0;
  let texted = 0;
  // Tenancies this call ran out of time for.
  const left = new Set<string>();
  const errors: Array<{ tenancy_id: string; error: string }> = [];

  // --- Email phase A (generic reminder): two bulk BCC blasts -----------------
  // Reserve a per-(tenancy, period) row for everyone not yet emailed. Upsert
  // with ignoreDuplicates so a concurrent/continued invocation that already
  // reserved a tenant gets that row back as *not* inserted — we only blast the
  // rows WE inserted, so the email can never go out twice.
  const toReserve = blastGroup.filter((e) => !alreadyEmailed.has(e.tenancyId));
  let reserved: Eligible[] = [];
  if (toReserve.length) {
    const { data: inserted, error: reserveErr } = await supabase
      .from("rent_reminder_emails")
      .upsert(
        toReserve.map((e) => ({
          tenancy_id: e.tenancyId,
          tenant_id: e.tenantId,
          period_month: period,
          email_to: e.email,
        })),
        { onConflict: "tenancy_id,period_month", ignoreDuplicates: true },
      )
      .select("tenancy_id");
    if (reserveErr) {
      return NextResponse.json({ error: reserveErr.message }, { status: 500 });
    }
    const insertedIds = new Set(
      (inserted ?? []).map((r: { tenancy_id: string }) => r.tenancy_id),
    );
    reserved = toReserve.filter((e) => insertedIds.has(e.tenancyId));
  }

  // Stamp the reserved rows with the blast's outcome. At current roster size a
  // channel is a single chunk, so the batch result maps 1:1 onto these rows: all
  // delivered → sent_at now; wholly failed → error_text; wholly queued → left
  // pending (sent_at null) for the daily queue flush to deliver.
  const markRows = async (group: Eligible[], r: BulkSendResult) => {
    if (!group.length) return;
    const patch =
      r.attempted > 0 && r.failed === r.attempted
        ? { error_text: r.errors[0] ?? "send failed" }
        : r.sent > 0
          ? { sent_at: new Date().toISOString() }
          : null; // fully queued → stays pending until the flush
    if (!patch) return;
    await supabase
      .from("rent_reminder_emails")
      .update(patch)
      .in(
        "tenancy_id",
        group.map((e) => e.tenancyId),
      )
      .eq("period_month", period);
  };

  const tally = (r: BulkSendResult, label: string) => {
    sent += r.sent;
    queued += r.queued;
    failed += r.failed;
    if (r.errors.length) {
      errors.push({ tenancy_id: label, error: r.errors.join("; ") });
    }
  };

  // Non-NY → one branded Outlook BCC blast; NY → one unbranded Gmail BCC blast.
  const reservedNonNY = reserved.filter((e) => !e.isNY);
  if (reservedNonNY.length) {
    const r = await sendRentReminderOutlookBulk(
      reservedNonNY.map((e) => e.email),
    );
    tally(r, "outlook_bulk");
    await markRows(reservedNonNY, r);
  }
  const reservedNY = reserved.filter((e) => e.isNY);
  if (reservedNY.length) {
    const r = await sendRentReminderGmailBulk(reservedNY.map((e) => e.email));
    tally(r, "gmail_bulk");
    await markRows(reservedNY, r);
  }

  // --- Email phase B (owing tenants): personal balance emails ---------------
  // One per tenant (mini ledger differs per account), so this is serial and
  // time-budgeted like SMS. Each send is individually reserved via the same
  // (tenancy, period) row, so continuations never double-email anyone.
  const monthLabelStr = periodLabel(period);
  const nextMonthStr = nextMonthName(period);
  const startedAt = Date.now();
  for (const e of personalGroup) {
    if (alreadyEmailed.has(e.tenancyId)) continue;
    if (Date.now() - startedAt > BUDGET_MS) {
      left.add(e.tenancyId);
      continue;
    }
    const { data: ins } = await supabase
      .from("rent_reminder_emails")
      .upsert(
        [
          {
            tenancy_id: e.tenancyId,
            tenant_id: e.tenantId,
            period_month: period,
            email_to: e.email,
          },
        ],
        { onConflict: "tenancy_id,period_month", ignoreDuplicates: true },
      )
      .select("tenancy_id");
    if (!ins || ins.length === 0) continue; // another invocation has it

    // Mini ledger + statement links; best-effort, never blocks the send.
    let detail: BalanceDetail | undefined;
    try {
      const inputs = tl.inputs.get(e.tenantId);
      detail = inputs
        ? await buildTenantBalanceDetail(supabase, { inputs, today })
        : await buildBalanceDetail(supabase, {
            tenancy: e.row,
            payments: e.row.payments ?? [],
            charges: charges.get(e.tenancyId) ?? [],
            rentChanges: rentChanges.get(e.tenancyId) ?? [],
            today,
          });
    } catch (err) {
      console.error("[rent-reminders] balance breakdown failed:", err);
    }

    const r = pastDue
      ? await (e.isNY ? sendBalanceReminderGmail : sendBalanceReminderOutlook)(
          e.email,
          e.balance,
          monthLabelStr,
          detail,
          e.lateFee,
          e.name,
        )
      : await (e.isNY ? sendMonthEndBalanceReminderGmail : sendMonthEndBalanceReminderOutlook)(
          e.email,
          e.balance,
          monthLabelStr,
          nextMonthStr,
          detail,
          e.name,
        );
    if (r.ok && "queued" in r && r.queued) {
      queued++; // parked over the Resend cap (fallback path) — flush delivers
    } else if (r.ok) {
      sent++;
      await supabase
        .from("rent_reminder_emails")
        .update({ sent_at: new Date().toISOString() })
        .eq("tenancy_id", e.tenancyId)
        .eq("period_month", period);
    } else {
      failed++;
      errors.push({ tenancy_id: e.tenancyId, error: r.error });
      await supabase
        .from("rent_reminder_emails")
        .update({ error_text: r.error })
        .eq("tenancy_id", e.tenancyId)
        .eq("period_month", period);
    }
  }

  // --- SMS phase: still one text per tenant, resumable across invocations ----
  // A text can't be BCC'd, so this stays serial and time-budgeted. Each success
  // sets sms_sent_at so a continuation never re-texts the same tenant; whoever's
  // left when the budget runs out is handed to a fresh invocation below.
  // Owing tenants get the balance wording, matching their email, in a group
  // thread with the operator (Vineet); everyone else gets a 1:1 reminder. On a
  // follow-up up to the 5th the text is the generic one, matching that email.
  const getsBalance = new Set(personalGroup.map((e) => e.tenancyId));
  for (const e of textGroup) {
    if (!e.phone || alreadyTexted.has(e.tenancyId)) continue;
    if (Date.now() - startedAt > BUDGET_MS) {
      left.add(e.tenancyId);
      continue;
    }
    const smsMeta = { type: pastDue ? ("rent_balance" as const) : ("rent_reminder" as const), context: e.email };
    const smsRes = getsBalance.has(e.tenancyId)
      ? await sendBalanceText(
          e.phone,
          pastDue
            ? balanceReminderText(e.balance, monthLabelStr, e.lateFee, e.name)
            : monthEndBalanceText(e.balance, e.name),
          smsMeta,
        )
      : await sendSms(e.phone, REMINDER_TEXT, smsMeta);
    if (smsRes.ok) {
      texted++;
      await supabase
        .from("rent_reminder_emails")
        .update({ sms_sent_at: new Date().toISOString() })
        .eq("tenancy_id", e.tenancyId)
        .eq("period_month", period);
    }
  }

  // Anyone still unsent when the budget ran out gets picked up by a fresh
  // invocation. We fire it *after* the response so the current function can
  // return promptly; the child runs on its own clean 60s clock. force=1 skips
  // the date gate, and period is pinned so every chunk shares one idempotency
  // key even if the chain crosses a month/day boundary.
  let continued = false;
  const remaining = left.size;
  if (remaining > 0 && contCount < MAX_CONTINUATIONS) {
    const next = new URL(req.nextUrl.pathname, continuationOrigin(req));
    next.searchParams.set("force", "1");
    next.searchParams.set("period", period);
    next.searchParams.set("cont", String(contCount + 1));
    const headers: Record<string, string> = expected
      ? { authorization: `Bearer ${expected}` }
      : {};
    continued = true;
    after(async () => {
      let problem: string | null = null;
      try {
        // A redirect means a login page answered instead of this route.
        const res = await fetch(next.toString(), { headers, redirect: "manual" });
        if (!res.ok) problem = `status ${res.status}`;
      } catch (err) {
        problem = err instanceof Error ? err.message : "no answer";
      }
      if (!problem) return;
      console.error("[rent-reminders] continuation failed:", problem);
      const who = remaining === 1 ? "1 person still hasn't had their" : `${remaining} people still haven't had their`;
      await notifyOperators(
        `Rent reminders stopped partway today. ${who} text or email. Use the balance reminder buttons on the Rent Tracker for them.`,
      );
    });
  }

  return NextResponse.json({
    period,
    run: followUp ? "follow_up" : "month_end",
    total: followUp ? owing.length : eligible.length,
    sent,
    queued,
    skipped,
    failed,
    texted,
    remaining,
    continued,
    cont: contCount,
    errors,
  });
}
