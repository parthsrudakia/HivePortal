/**
 * When the automatic rent reminders go out, and who counts as paid.
 *
 * They run at 11 AM ET on the last day of the month (next month's rent) and on
 * the 2nd, 4th, 8th, 11th and 15th (whoever still hasn't paid). Every one waits
 * until the newest bank statement reaches the day before: payments only reach
 * the ledger from an uploaded statement, so an older one would remind people
 * who have already paid.
 */

import { addDaysISO } from "@/lib/date";

/** Days of the month that get a follow-up reminder to whoever still owes. */
export const FOLLOW_UP_DAYS = [2, 4, 8, 11, 15];

/** Rent is due by this day; later follow-ups ask for the balance instead. */
export const DUE_DAY = 5;

export type ReminderRun = {
  /** The follow-up's own day, or null for the month-end reminder. */
  followUpDay: number | null;
  /** The day after a follow-up, when a held one gets its second try. */
  retry: boolean;
};

const dayOf = (iso: string) => Number(iso.slice(8, 10));
const isLastDay = (iso: string) => dayOf(addDaysISO(iso, 1)) === 1;

/** The reminder that runs on `today`, if any. */
export function reminderRunOn(today: string): ReminderRun | null {
  const day = dayOf(today);
  if (FOLLOW_UP_DAYS.includes(day)) return { followUpDay: day, retry: false };
  if (FOLLOW_UP_DAYS.includes(day - 1)) return { followUpDay: day - 1, retry: true };
  return isLastDay(today) ? { followUpDay: null, retry: false } : null;
}

/** True when the newest statement is recent enough to remind people on `today`. */
export function bankIsCurrent(coversTill: string | null, today: string): boolean {
  return coversTill !== null && coversTill >= addDaysISO(today, -1);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-01-02" → "Jan 2" */
function short(iso: string): string {
  return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${dayOf(iso)}`;
}

/** The first scheduled reminder after `today`. */
function nextReminder(today: string): string {
  let d = addDaysISO(today, 1);
  while (!FOLLOW_UP_DAYS.includes(dayOf(d)) && !isLastDay(d)) d = addDaysISO(d, 1);
  return d;
}

const stopsAt = (coversTill: string | null) =>
  coversTill ? `The last bank statement stops at ${short(coversTill)}` : "No bank statement has been uploaded yet";

/** Morning heads-up to the operators while there is still time to upload one. */
export function uploadFirstText(today: string, coversTill: string | null): string {
  return (
    `Rent reminders go out at 11 AM ET today. ${stopsAt(coversTill)}, so please upload a new one before then.\n\n` +
    "Without it they'll wait, so nobody who already paid gets one."
  );
}

/** What the operators are told when a reminder is held on `today`. */
export function heldText(today: string, coversTill: string | null, run: ReminderRun): string {
  const secondTry = run.followUpDay !== null && !run.retry;
  const next = secondTry
    ? `Upload a new one that includes ${short(today)} before 11 AM ET tomorrow and they'll go out then.`
    : `The next ones are on ${short(nextReminder(today))}. Upload a new one that morning, before 11 AM ET.`;
  return `Rent reminders are on hold. ${stopsAt(coversTill)}, so people who already paid could still look unpaid.\n\n${next}`;
}
