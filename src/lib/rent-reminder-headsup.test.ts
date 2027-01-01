import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "@/lib/testing/fake-supabase";

const told = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/telegram", () => ({
  notifyOperators: async (text: string) => {
    told.push(text);
    return true;
  },
}));

import { warnIfBankBehind } from "./rent-reminder-headsup";

const db = (till: string) =>
  new FakeDb({ reconciliation_statements: [{ source: "bank", max_deposit_date: till }] });

beforeEach(() => {
  told.length = 0;
});

describe("warnIfBankBehind", () => {
  it.each(["2026-12-31", "2027-01-02", "2027-01-15"])("%s, a reminder day, with an old statement: asks for a new one", async (day) => {
    expect(await warnIfBankBehind(db("2026-12-28").client(), day)).toEqual({ warned: true, coversTill: "2026-12-28" });
    expect(told).toHaveLength(1);
    expect(told[0]).toContain("The last bank statement stops at Dec 28, so please upload a new one before then.");
  });

  it("says nothing when the statement already reaches yesterday", async () => {
    expect(await warnIfBankBehind(db("2027-01-01").client(), "2027-01-02")).toEqual({ warned: false });
    expect(told).toEqual([]);
  });

  it.each(["2027-01-03", "2027-01-06"])("says nothing on %s: the hold message covers a second try, other days have none", async (day) => {
    expect(await warnIfBankBehind(db("2026-12-28").client(), day)).toEqual({ warned: false });
    expect(told).toEqual([]);
  });

  it("can't read the statements: reports it and says nothing", async () => {
    const broken = db("2026-12-28");
    broken.failNext["reconciliation_statements:select"] = "504 gateway timeout";
    expect(await warnIfBankBehind(broken.client(), "2027-01-02")).toEqual({ warned: false, error: "504 gateway timeout" });
    expect(told).toEqual([]);
  });
});
