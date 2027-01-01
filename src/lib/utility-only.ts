import { addDaysISO } from "@/lib/date";

/** How close ($) a balance must be to the recent utility charges to count
    as "just utilities pending". Similar, not exact — credits and rounding
    leave small residues; rent shortfalls are hundreds of dollars, so a
    modest window can't mask actual unpaid rent. */
const UTILITY_ONLY_TOLERANCE = 10;

/**
 * True when rent is paid and only a utility share is pending: the balance is
 * similar to the utility charges posted in `period` ("YYYY-MM") and/or the
 * month before. The charge's own notice already asked for it with next rent.
 */
export function owesOnlyUtilities(
  balance: number,
  charges: { kind: string; amount: number | string; charged_on?: string | null }[],
  period: string,
): boolean {
  const inMonth = (month: string) =>
    charges
      .filter((c) => c.kind === "utility_overage" && (c.charged_on ?? "").slice(0, 7) === month)
      .reduce((s, c) => s + Number(c.amount), 0);
  const current = inMonth(period);
  const previous = inMonth(addDaysISO(`${period}-01`, -1).slice(0, 7));
  return [current, previous, current + previous].some(
    (candidate) => candidate > 0 && Math.abs(balance - candidate) <= UTILITY_ONLY_TOLERANCE,
  );
}
