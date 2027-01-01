/**
 * Daily ops cron (path name is historical — it used to also send 24h
 * room-change follow-up emails, since retired; room changes now get only the
 * immediate notification from updateRoomsWithNotification):
 *   1. drain the deferred Resend email queue (FIFO, backlog first),
 *   2. send due 45-day lease-ending heads-ups,
 *   3. roll the 35-day cleaning cadence forward,
 *   4. roll board recurring cycles + email deadline reminders,
 *   5. apply the monthly $50 late fees (first run on/after the 7th ET),
 *   6. auto-dismiss duplicate signing requests (same person, within 15 days),
 *   7. retry undelivered "agreement signed" Telegram alerts,
 *   8. send any "Other" charge emails the per-minute pg_cron missed,
 *   9. check the Gmail (NY) and Outlook (work) mailboxes can still sign in,
 *  10. listings bot safety net: post any inventory change / reminder the
 *      per-minute pg_cron missed (rooms also change with the date alone),
 *  11. text + email tomorrow's move-outs the "clear the fridge and big trash"
 *      notice,
 *  12. on a rent-reminder day, ask for a new bank statement if the last one is
 *      too old for the 11 AM run.
 */

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { runLeaseReminders } from "@/lib/lease-reminders";
import { runCleaningSchedule } from "@/lib/cleaning-reminders";
import { flushEmailQueue } from "@/lib/resend-quota";
import { processBoardDeadlines } from "@/lib/board";
import { applyMonthlyLateFees } from "@/lib/late-fees";
import { processExpiredTenancies } from "@/lib/tenancy-lifecycle";
import { dedupeAgreementRequests } from "@/lib/agreement-dedupe";
import { retrySignedAgreementAlerts } from "@/lib/agreement-notify";
import { retryDepositRequestEmails } from "@/lib/application-deposit";
import { flushChargeNotices } from "@/lib/charge-notices";
import { runMailboxHealthCheck } from "@/lib/mailbox-health";
import { runListingsBot } from "@/lib/listings-bot/run";
import { runMoveOutNotices } from "@/lib/move-out-notice";
import { warnIfBankBehind } from "@/lib/rent-reminder-headsup";
import { todayISO } from "@/lib/date";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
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

  const supabase = admin();

  // Scheduled move-outs are finalized here, never as a GET-page render side
  // effect. This keeps reads read-only and makes the actor explicit (cron).
  const tenancyLifecycle = await processExpiredTenancies(supabase);

  // Drain any Resend emails deferred on earlier days FIRST, so backlog gets
  // first claim on today's free-tier budget (FIFO). Today's own sends below run
  // through the same chokepoint and re-queue if they then exceed the cap.
  const flush = await flushEmailQueue(supabase);

  // Send any due 45-day lease-ending heads-ups.
  const lease = await runLeaseReminders(supabase);

  // Roll the 35-day cadence forward (create the next cleaning for any unit whose
  // upcoming date has passed). Cleaners are notified only on move-out and manual
  // schedule changes (debounced via /api/cron/cleaner-changes) — no weekly digest.
  const cleaningSchedule = await runCleaningSchedule(supabase);

  // Projects board: roll expired recurring cycles and email tomorrow/overdue
  // deadline reminders. Runs once daily by design (overdue reminders repeat
  // each day until resolved — no dedup needed).
  const board = await processBoardDeadlines(supabase).catch((e) => ({
    error: e instanceof Error ? e.message : "board failed",
  }));

  // Monthly $50 late fee for tenants whose balance isn't clear after the
  // 6th — self-gated (from Aug 2026, day ≥ 7, bank statement reaching the
  // 7th, once per month), so calling it daily is safe.
  const lateFees = await applyMonthlyLateFees(supabase).catch((e) => ({
    ran: false as const,
    error: e instanceof Error ? e.message : "late fees failed",
  }));

  // Delete superseded duplicate signing requests (latest copy wins) so the
  // agreements tally only shows one agreement per person per 15-day window.
  const agreementDedupe = await dedupeAgreementRequests(supabase).catch(
    (e) => ({
      deleted: [],
      reassigned: 0,
      error: e instanceof Error ? e.message : "agreement dedupe failed",
    }),
  );

  // Re-send any "agreement signed" Telegram alert that never got through
  // (retry-until-delivered; the signing action stamps the delivered ones).
  const signedAlerts = await retrySignedAgreementAlerts(supabase).catch(
    (e) => ({
      sent: 0,
      pending: 0,
      error: e instanceof Error ? e.message : "signed-alert retry failed",
    }),
  );

  // Same retry for the "send the security deposit" email that invited applicants
  // get after signing; also expires application invites past 14 days.
  const depositRequests = await retryDepositRequestEmails(supabase).catch(
    (e) => ({
      sent: 0,
      pending: 0,
      expired: 0,
      error: e instanceof Error ? e.message : "deposit email retry failed",
    }),
  );

  // Sends the notices for the late fees charged above, and is the safety net
  // for the 5-minute-delayed charge notices, normally sent within a minute of
  // coming due by pg_cron → /api/cron/charge-notices.
  const chargeNotices = await flushChargeNotices().catch((e) => ({
    error: e instanceof Error ? e.message : "charge notices failed",
  }));

  // A mailbox that can't sign in puts a blocking popup in front of Vineet
  // until it's reconnected; one that signs in again clears its old popup.
  const mailboxHealth = await runMailboxHealthCheck(supabase).catch((e) => ({
    error: e instanceof Error ? e.message : "mailbox health check failed",
  }));

  // Day-before move-out notice (text + email) to tenants leaving tomorrow.
  const moveOutNotices = await runMoveOutNotices(supabase).catch((e) => ({
    error: e instanceof Error ? e.message : "move-out notices failed",
  }));

  const bankHeadsUp = await warnIfBankBehind(supabase, todayISO()).catch((e) => ({
    warned: false,
    error: e instanceof Error ? e.message : "bank heads-up failed",
  }));

  // Listings bot (Telegram group): normally driven by pg_cron within minutes
  // of a change. This daily pass also catches rooms that entered or left
  // inventory only because the date rolled over. Never throws.
  const listingsBot = await runListingsBot();

  return NextResponse.json({
    listingsBot,
    bankHeadsUp,
    tenancyLifecycle,
    chargeNotices,
    signedAlerts,
    depositRequests,
    lease,
    cleaningSchedule,
    flush,
    board,
    lateFees,
    agreementDedupe,
    mailboxHealth,
    moveOutNotices,
  });
}
