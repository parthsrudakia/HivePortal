import { describe, expect, it } from "vitest";
import { lateFeeSmsText } from "./email";

const base = { amount: 50, monthLabel: "December", unitLabel: "The Monterey Apt 11L" };

describe("late-fee notice text", () => {
  it("says the fee was added and asks for the balance", () => {
    expect(lateFeeSmsText({ ...base, event: "charged", tenantName: "Sam Lee" })).toBe(
      "Hi Sam, a $50 late fee for December has been added to your account because payment was not received on time. Please send your outstanding balance, including this fee, as soon as possible. If you've already paid, let us know. Thanks",
    );
  });

  it("says the fee was removed and need not be paid", () => {
    expect(lateFeeSmsText({ ...base, event: "removed", tenantName: null })).toBe(
      "Hi, the $50 late fee for December has been removed from your account. You do not need to pay it. If you already paid it, it stays on your account as a credit toward your next payment. Thanks",
    );
  });
});
