import { describe, expect, it } from "vitest";
import { utilityCoverage, type CoverageBill } from "@/lib/utility-coverage";

const bill = (
  period_start: string,
  period_end: string,
  over: Partial<CoverageBill> & { usage?: number } = {},
): CoverageBill => ({
  property_id: "p1",
  utility_type: "electric",
  period_start,
  period_end,
  overage_dismissed: false,
  overage_charged_at: null,
  utility_bill_charges: [
    { id: "c", kind: "current", description: "Electric charges", amount: over.usage ?? 120 },
  ],
  ...over,
});

const stay = { startDate: "2026-08-15", moveOutDate: "2026-10-31", hasAc: true };
const months = [
  bill("2026-08-05", "2026-09-04"),
  bill("2026-09-04", "2026-10-05"),
  bill("2026-10-05", "2026-11-04"),
];

describe("utilityCoverage", () => {
  it("is covered when the bills run through the move-out date", () => {
    expect(utilityCoverage(months, stay).status).toBe("covered");
  });

  it("is pending until the bill holding the last days arrives", () => {
    const c = utilityCoverage(months.slice(0, 2), stay);
    expect(c.status).toBe("pending");
    expect(c.detail).toBe("bills logged through 10/05/26");
  });

  it("counts the period's end date as covered", () => {
    const short = [...months.slice(0, 2), bill("2026-10-05", "2026-10-30")];
    expect(utilityCoverage(short, stay).status).toBe("pending");
    const through = [...months.slice(0, 2), bill("2026-10-05", "2026-10-31")];
    expect(utilityCoverage(through, stay).status).toBe("covered");
  });

  it("back-to-back statements (next one starts the day after) leave no gap", () => {
    const c = utilityCoverage(
      [bill("2026-10-01", "2026-10-13"), bill("2026-10-14", "2026-11-12")],
      { startDate: "2026-09-01", moveOutDate: "2026-11-30", hasAc: true },
    );
    expect(c).toEqual({ status: "pending", detail: "bills logged through 11/12/26" });
  });

  it("is pending when a month in the middle is missing", () => {
    const c = utilityCoverage([months[0], months[2]], stay);
    expect(c.status).toBe("pending");
    expect(c.detail).toBe("no bill for the days after 09/04/26");
  });

  it("does not ask for bills from before the unit's first logged bill", () => {
    const longStay = { ...stay, startDate: "2025-01-01" };
    expect(utilityCoverage(months, longStay).status).toBe("covered");
  });

  it("is pending while an over-the-limit bill on the stay is neither charged nor dismissed", () => {
    const over = [months[0], bill("2026-09-04", "2026-10-05", { usage: 260 }), months[2]];
    expect(utilityCoverage(over, stay).status).toBe("pending");
    const charged = [
      months[0],
      bill("2026-09-04", "2026-10-05", { usage: 260, overage_charged_at: "2026-10-20T00:00:00Z" }),
      months[2],
    ];
    expect(utilityCoverage(charged, stay).status).toBe("covered");
    const dismissed = [
      months[0],
      bill("2026-09-04", "2026-10-05", { usage: 260, overage_dismissed: true }),
      months[2],
    ];
    expect(utilityCoverage(dismissed, stay).status).toBe("covered");
  });

  it("does not check gas and electric separately: either one covers a day", () => {
    const gas = bill("2026-09-10", "2026-10-10", {
      utility_type: "gas",
      utility_bill_charges: [{ id: "g", kind: "current", description: "Gas charges", amount: 30 }],
    });
    expect(utilityCoverage([...months, gas], stay).status).toBe("covered");
  });

  it("ignores water and internet bills", () => {
    const water = bill("2026-08-01", "2026-12-01", {
      utility_type: "water",
      utility_bill_charges: [{ id: "w", kind: "current", description: "Water usage", amount: 40 }],
    });
    const c = utilityCoverage([water], stay);
    expect(c.status).toBe("pending");
    expect(c.detail).toBe("no electric or gas bills logged for this unit");
  });

  it("a room without AC never shares an overage, so nothing is pending", () => {
    expect(utilityCoverage([], { ...stay, hasAc: false }).status).toBe("covered");
  });
});
