import { describe, expect, it } from "vitest";
import { LedgerDataError } from "@/lib/rent-data";
import { loadProfitability, type ProfitUnit } from "@/lib/profitability";
import { ROW_CAP, cappedClient } from "@/lib/testing/capped-table";

const unit: ProfitUnit = {
  id: "p1",
  building_name: "Test House",
  street_address: "1 Main St",
  unit_number: "1",
  bedrooms: 2,
  unit_rent: null,
  unit_lease_start: null,
  unit_lease_end: null,
  amenity_fees_yearly: null,
  misc_fees_yearly: null,
  internet_monthly: null,
  cleaning_fee_monthly: null,
  insurance_monthly: null,
};

// 1,500 tenancies that each lived in the unit for July only at $10, and
// 1,200 August bills of $1: both past the cap.
const tenancies = Array.from({ length: 1_500 }, (_, i) => ({
  id: `t${i}`,
  monthly_rent: 10,
  first_month_rent: null,
  last_month_rent: null,
  security_deposit: null,
  start_date: "2026-07-01",
  move_out_date: "2026-07-31",
  paused_at: null,
  rooms: { property_id: "p1" },
}));
const bills = Array.from({ length: 1_200 }, (_, i) => ({
  id: `b${i}`,
  property_id: "p1",
  provider: "Con Ed",
  utility_type: "electric",
  account_number: null,
  service_address: null,
  statement_date: null,
  period_start: "2026-08-01",
  period_end: "2026-08-31",
  total_amount: 1,
  overage_dismissed: false,
  overage_charged_at: null,
  notes: null,
  created_at: "2026-09-01T00:00:00Z",
  utility_bill_charges: [],
}));

const client = (fail?: (table: string) => boolean) =>
  cappedClient({ properties: [unit], tenancies, utility_bills: bills }, fail);

describe("loadProfitability past the 1,000-row cap", () => {
  it("one unpaged read only sees the first 1,000 rows (what the page used to get)", async () => {
    const { data } = await client().from("tenancies").select("id");
    expect(data).toHaveLength(ROW_CAP);
  });

  it("counts every tenancy's rent and every bill", async () => {
    const data = await loadProfitability(client(), 2026, "2026-11-03");
    const JUL = 6;
    const AUG = 7;
    expect(data.cellFor("collection", unit)(JUL)).toEqual({ value: 15_000, estimated: false });
    expect(data.cellFor("utilities", unit)(AUG)).toEqual({ value: 1_200, estimated: false });
    expect(data.summary.unitRevenueYear).toBe(15_000);
  });

  it.each(["tenancies", "tenancy_rent_history"])(
    "fails loudly instead of under-reporting when %s can't be read",
    async (table) => {
      await expect(
        loadProfitability(client((name) => name === table), 2026, "2026-11-03"),
      ).rejects.toBeInstanceOf(LedgerDataError);
    },
  );
});

describe("loadProfitability with actual monthly costs", () => {
  const flatUnit: ProfitUnit = {
    ...unit,
    id: "p2",
    unit_rent: 3_000,
    internet_monthly: 60,
    amenity_fees_yearly: 1_200,
  };
  const SEP = 8;
  const OCT = 9;
  const costs = [
    // October rent paid came in higher than the lease figure.
    { property_id: "p2", month: "2026-10", cost_type: "rent_paid", amount: 3_150, label: null },
    // Two amenity charges in September, none in other months.
    { property_id: "p2", month: "2026-09", cost_type: "amenity", amount: 75, label: "Gym" },
    { property_id: "p2", month: "2026-09", cost_type: "amenity", amount: 25, label: "Package room" },
    // Company costs, one of them in a month that hasn't happened yet.
    { property_id: null, month: "2026-09", cost_type: "company", amount: 400, label: "Upwork" },
    { property_id: null, month: "2026-10", cost_type: "company", amount: 450, label: "Upwork" },
    { property_id: null, month: "2026-10", cost_type: "company", amount: 30, label: null },
    { property_id: null, month: "2026-12", cost_type: "company", amount: 999, label: "Upwork" },
  ];
  const load = () =>
    loadProfitability(
      cappedClient({ properties: [flatUnit], utility_bills: [], profit_costs: costs }),
      2026,
      "2026-11-17",
    );

  it("uses the recorded cost for a month and the flat figure otherwise", async () => {
    const data = await load();
    expect(data.cellFor("rent_paid", flatUnit)(OCT)).toEqual({ value: 3_150, estimated: false });
    expect(data.cellFor("rent_paid", flatUnit)(SEP)).toEqual({ value: 3_000, estimated: false });
    expect(data.cellFor("internet", flatUnit)(OCT)).toEqual({ value: 60, estimated: false });
  });

  it("counts only actual amenity charges once a unit has any for the year", async () => {
    const data = await load();
    expect(data.cellFor("amenity", flatUnit)(SEP)).toEqual({ value: 100, estimated: false });
    // No yearly ÷ 12 on top of the real charges.
    expect(data.cellFor("amenity", flatUnit)(OCT)).toBeNull();
  });

  it("adds company costs to expenses inside the data window only", async () => {
    const data = await load();
    const company = data.summary.expenseSeries.find((e) => e.key === "company");
    expect(company?.monthly[SEP]).toBe(400);
    expect(company?.monthly[OCT]).toBe(480);
    expect(company?.monthly[11]).toBeNull();
    expect(company?.yearly).toBe(880);
    expect(data.summary.companyItems).toEqual([
      { label: "Upwork", yearly: 850 },
      { label: "Other", yearly: 30 },
    ]);
    expect(data.summary.monthlyExpenses[OCT]).toBe(3_150 + 60 + 480);
    expect(data.summary.monthlyNet[OCT]).toBe(-(3_150 + 60 + 480));
  });

  it("falls back to flat figures when the costs table isn't there yet", async () => {
    const missing = cappedClient({ properties: [flatUnit], utility_bills: [] });
    const orig = missing.from;
    missing.from = (name: string) =>
      name === "profit_costs"
        ? ({
            select: () => ({
              gte: () => ({
                lte: () => ({
                  order: () => ({
                    range: async () => ({
                      data: null,
                      count: null,
                      error: { code: "PGRST205", message: "Could not find the table 'public.profit_costs'" },
                    }),
                  }),
                }),
              }),
            }),
          } as unknown as ReturnType<typeof orig>)
        : orig(name);
    const data = await loadProfitability(missing, 2026, "2026-11-17");
    expect(data.cellFor("rent_paid", flatUnit)(OCT)).toEqual({ value: 3_000, estimated: false });
  });

  it("fails loudly when costs can't be read for another reason", async () => {
    await expect(
      loadProfitability(
        cappedClient(
          { properties: [flatUnit], utility_bills: [], profit_costs: costs },
          (name) => name === "profit_costs",
        ),
        2026,
        "2026-11-17",
      ),
    ).rejects.toBeInstanceOf(LedgerDataError);
  });
});

describe("unit profit with costs outside the lease window", () => {
  it("shows the month so unit profits add up to the summary", async () => {
    const ended: ProfitUnit = { ...unit, id: "p3", unit_lease_end: "2026-08-31" };
    const data = await loadProfitability(
      cappedClient({
        properties: [ended],
        utility_bills: [],
        profit_costs: [
          { property_id: "p3", month: "2026-10", cost_type: "misc", amount: 80, label: "Final fee" },
        ],
      }),
      2026,
      "2026-11-17",
    );
    const OCT = 9;
    expect(data.cellFor("profit", ended)(OCT)).toEqual({ value: -80, estimated: false });
    expect(data.summary.monthlyNet[OCT]).toBe(-80);
  });
});

describe("rent charged is the ledger's rent for the month, not payments", () => {
  const JUN = 5;
  const SEP = 8;
  const OCT = 9;
  const NOV = 10;
  const DEC = 11;
  const base = {
    monthly_rent: 1_000,
    first_month_rent: null,
    last_month_rent: null,
    security_deposit: 1_000,
    move_out_date: null,
    paused_at: null,
    rooms: { property_id: "p1" },
  };
  const load = (rows: unknown[], history: unknown[] = []) =>
    loadProfitability(
      cappedClient({
        properties: [unit],
        tenancies: rows,
        tenancy_rent_history: history,
        // A payment dated in the wrong month must not move income.
        payments: [{ amount: 5_000, paid_on: "2026-11-02", payment_type: "rent" }],
        utility_bills: [],
      }),
      2026,
      "2026-11-17",
    );
  const charged = async (rows: unknown[], history: unknown[] = []) => {
    const data = await load(rows, history);
    return (m: number) => data.cellFor("collection", unit)(m)?.value ?? null;
  };

  it("bills every month of the stay at the monthly rent, whenever it was paid", async () => {
    const at = await charged([{ ...base, id: "a", start_date: "2026-01-15" }]);
    // Before the books start in June the cell is blank.
    expect(at(JUN - 1)).toBeNull();
    expect(at(JUN)).toBe(1_000);
    expect(at(OCT)).toBe(1_000);
    expect(at(NOV)).toBe(1_000);
    // December has not happened yet.
    expect(at(DEC)).toBeNull();
  });

  it("uses the prorated first and last month, and stops after move-out", async () => {
    const at = await charged([
      {
        ...base,
        id: "b",
        start_date: "2026-09-16",
        first_month_rent: 500,
        move_out_date: "2026-10-10",
        last_month_rent: 320,
      },
    ]);
    expect(at(SEP)).toBe(500);
    expect(at(OCT)).toBe(320);
    expect(at(NOV)).toBe(0);
  });

  it("adds up everyone in the unit and leaves out upcoming and paused months", async () => {
    const at = await charged([
      { ...base, id: "c", start_date: "2026-06-01" },
      { ...base, id: "d", start_date: "2026-06-01", monthly_rent: 800, paused_at: "2026-10-20T12:00:00Z" },
      { ...base, id: "e", start_date: "2026-12-01" },
    ]);
    expect(at(OCT)).toBe(1_800);
    // Paused on Oct 20: October stays billed, November is not.
    expect(at(NOV)).toBe(1_000);
  });

  it("bills the rate in effect each month after a rent change", async () => {
    const at = await charged(
      [{ ...base, id: "f", start_date: "2026-06-01", monthly_rent: 1_100 }],
      [
        { tenancy_id: "f", effective_month: "2026-06-01", monthly_rent: 1_000 },
        { tenancy_id: "f", effective_month: "2026-11-01", monthly_rent: 1_100 },
      ],
    );
    expect(at(OCT)).toBe(1_000);
    expect(at(NOV)).toBe(1_100);
  });
});
