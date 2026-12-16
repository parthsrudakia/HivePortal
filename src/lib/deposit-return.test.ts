import { describe, expect, it } from "vitest";
import { depositReturn, type TenancyLedgerInput } from "./rent";

type TestCharge = { kind: string; amount: number; charged_on?: string; note?: string };

function tenancyWith(id: string, charges: TestCharge[]): TenancyLedgerInput {
  return {
    id,
    unitLabel: "Unit",
    payments: [],
    tenancy: {} as TenancyLedgerInput["tenancy"],
    charges: charges.map((c, i) => ({
      id: `${id}-c${i}`,
      kind: c.kind,
      amount: c.amount,
      charged_on: c.charged_on ?? "2026-09-01",
      note: c.note ?? null,
    })) as TenancyLedgerInput["charges"],
  };
}

function inputWith(charges: TestCharge[]): TenancyLedgerInput[] {
  return [tenancyWith("t1", charges)];
}

const today = "2026-11-15";

describe("depositReturn", () => {
  it("returns the full deposit when the account is square", () => {
    expect(depositReturn(inputWith([{ kind: "security_deposit", amount: 1500 }]), 0, today))
      .toEqual({ deposit: 1500, balance: 0, toReturn: 1500, hasDepositCharge: true });
  });

  it("deducts what they still owe and adds any credit", () => {
    const inputs = inputWith([{ kind: "security_deposit", amount: 1500 }]);
    expect(depositReturn(inputs, 200, today).toReturn).toBe(1300);
    expect(depositReturn(inputs, -100, today).toReturn).toBe(1600);
  });

  it("goes negative when they owe more than the deposit", () => {
    const inputs = inputWith([{ kind: "security_deposit", amount: 1000 }]);
    expect(depositReturn(inputs, 1250, today).toReturn).toBe(-250);
  });

  it("returns nothing for a deposit that was charged but never paid", () => {
    // The unpaid deposit charge is itself part of the balance.
    const inputs = inputWith([{ kind: "security_deposit", amount: 1500 }]);
    expect(depositReturn(inputs, 1500, today).toReturn).toBe(0);
  });

  it("counts a deposit already applied to the balance", () => {
    const inputs = inputWith([
      { kind: "security_deposit", amount: 1500 },
      { kind: "security_deposit", amount: -300 },
    ]);
    expect(depositReturn(inputs, 0, today).toReturn).toBe(1200);
  });

  it("treats a move-out settlement as the deposit being applied", () => {
    const inputs = inputWith([
      { kind: "security_deposit", amount: 1500 },
      { kind: "settlement", amount: 400 },
    ]);
    // Settle wrote off $400 against the deposit — $1,100 is left to return.
    expect(depositReturn(inputs, 0, today)).toEqual({
      deposit: 1500,
      balance: 400,
      toReturn: 1100,
      hasDepositCharge: true,
    });
  });

  it("ignores future-dated charges", () => {
    const inputs = inputWith([
      { kind: "security_deposit", amount: 1500, charged_on: "2026-12-01" },
    ]);
    expect(depositReturn(inputs, 0, today).toReturn).toBe(0);
  });

  it("flags a ledger with no deposit charge", () => {
    expect(depositReturn(inputWith([]), 0, today).hasDepositCharge).toBe(false);
    // A deposit applied (negative) without the charge itself still flags.
    expect(
      depositReturn(inputWith([{ kind: "security_deposit", amount: -300 }]), 0, today)
        .hasDepositCharge,
    ).toBe(false);
  });

  it("does not net an earlier stay's settlement against a later stay's deposit", () => {
    // Old room: no deposit on record, balance settled at move-out.
    // New room: fresh deposit, paid, account square.
    const inputs = [
      tenancyWith("old", [{ kind: "settlement", amount: 1500, charged_on: "2026-07-22" }]),
      tenancyWith("new", [{ kind: "security_deposit", amount: 1750, charged_on: "2026-08-01" }]),
    ];
    expect(depositReturn(inputs, 0, today)).toEqual({
      deposit: 1750,
      balance: 0,
      toReturn: 1750,
      hasDepositCharge: true,
    });
  });

  it("still applies each stay's settlement to that stay's own deposit", () => {
    const inputs = [
      tenancyWith("old", [
        { kind: "security_deposit", amount: 1500 },
        { kind: "settlement", amount: 400 },
      ]),
      tenancyWith("new", [{ kind: "security_deposit", amount: 1750 }]),
    ];
    expect(depositReturn(inputs, 0, today).toReturn).toBe(2850);
  });

  it("keeps a settlement as owed when no deposit was charged anywhere", () => {
    const res = depositReturn(inputWith([{ kind: "settlement", amount: 600 }]), 0, today);
    expect(res).toEqual({ deposit: 0, balance: 600, toReturn: -600, hasDepositCharge: false });
  });

  it("does not count a room transfer's carried balance twice", () => {
    // $500 owed on the old room moved to the new one: settlement out,
    // adjustment in. The net balance already holds the $500.
    const inputs = [
      tenancyWith("old", [
        { kind: "security_deposit", amount: 1500 },
        { kind: "settlement", amount: 500, note: "Balance carried to Unit B" },
      ]),
      tenancyWith("new", [
        { kind: "adjustment", amount: -500, note: "Balance carried from Unit A" },
      ]),
    ];
    expect(depositReturn(inputs, 500, today).toReturn).toBe(1000);
  });
});
