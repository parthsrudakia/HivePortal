/**
 * Has every electric/gas bill for a departed tenant's stay come in and been
 * dealt with? Shown on the past move-out lists so the balance is only settled
 * once no further utility overage can land on the ledger.
 *
 * Only electric/gas bills matter (water, internet and trash are never charged
 * to tenants), and only tenants in an AC room ever share an overage.
 *
 * "Covered" needs both:
 *   1. the unit's bills run through the move-out date, with no missing days
 *      since the unit's first logged bill or the move-in, whichever is later.
 *      The period's end date counts as a covered day: statements are logged
 *      both ways (10/01 to 10/13 followed by 10/14 to 11/12, or sharing the
 *      meter-read day), and reading the end as exclusive called the first
 *      kind a one-day gap;
 *   2. no bill over the threshold that overlaps the stay is still waiting to
 *      be charged or dismissed.
 * Electric and gas are not checked separately: any electric/gas bill covering
 * a day covers it (Vineet, Dec 2026).
 */

import { addDaysISO, formatDate } from "@/lib/date";
import { isEnergyBill, isOverThreshold, type BillRow } from "@/lib/utility-bills";

export type CoverageBill = Pick<
  BillRow,
  | "property_id"
  | "utility_type"
  | "period_start"
  | "period_end"
  | "overage_dismissed"
  | "overage_charged_at"
  | "utility_bill_charges"
>;

export type UtilityCoverage = {
  status: "covered" | "pending";
  /** Short reason, e.g. "bills logged through 11/12/26"; empty when the bills simply cover the stay. */
  detail: string;
};

export function utilityCoverage(
  unitBills: CoverageBill[],
  stay: { startDate: string; moveOutDate: string; hasAc: boolean },
): UtilityCoverage {
  if (!stay.hasAc) {
    return { status: "covered", detail: "room has no AC, so no utility overage applies" };
  }
  const bills = unitBills
    .filter((b) => b.period_start && b.period_end && isEnergyBill(b))
    .map((b) => ({
      bill: b,
      start: (b.period_start as string).slice(0, 10),
      // First day NOT covered: the day after the period's end date.
      end: addDaysISO((b.period_end as string).slice(0, 10), 1),
    }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start.localeCompare(b.start));
  if (bills.length === 0) {
    return { status: "pending", detail: "no electric or gas bills logged for this unit" };
  }

  // 1. Every day from `from` to the move-out date falls inside some bill.
  const dayAfterMoveOut = addDaysISO(stay.moveOutDate, 1);
  const from = stay.startDate > bills[0].start ? stay.startDate : bills[0].start;
  let reached = from; // first day not yet known to be covered
  for (const b of bills) {
    if (b.start > reached) break;
    if (b.end > reached) reached = b.end;
  }
  if (reached < dayAfterMoveOut) {
    const tail = bills.every((b) => b.end <= reached || b.start > stay.moveOutDate);
    const through = formatDate(addDaysISO(reached, -1));
    return {
      status: "pending",
      detail:
        reached === from
          ? `no bill covers ${formatDate(from)} onward`
          : tail && !bills.some((b) => b.start > reached)
            ? `bills logged through ${through}`
            : `no bill for the days after ${through}`,
    };
  }

  // 2. Overages on the stay that nobody has charged or dismissed yet.
  const open = bills.find(
    (b) =>
      b.start <= stay.moveOutDate &&
      b.end > stay.startDate &&
      isOverThreshold(b.bill) &&
      !b.bill.overage_charged_at &&
      !b.bill.overage_dismissed,
  );
  if (open) {
    return {
      status: "pending",
      detail: `bill for ${formatDate(open.start)} to ${formatDate(addDaysISO(open.end, -1))} is over the limit and not yet charged or dismissed`,
    };
  }
  return { status: "covered", detail: "" };
}

/** Group bills by unit once, for a list of rows. */
export function billsByUnit(bills: CoverageBill[]): Map<string, CoverageBill[]> {
  const map = new Map<string, CoverageBill[]>();
  for (const b of bills) {
    if (!b.property_id) continue;
    const list = map.get(b.property_id);
    if (list) list.push(b);
    else map.set(b.property_id, [b]);
  }
  return map;
}
