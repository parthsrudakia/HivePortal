import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FakeDb, type FakeRow } from "@/lib/testing/fake-supabase";

const mocks = vi.hoisted(() => ({
  db: null as unknown as { client: () => unknown },
  balances: {} as Record<string, number>,
  emailed: [] as string[],
  personal: [] as string[],
  texted: [] as string[],
  operators: [] as string[],
  telegramOk: true,
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: () => mocks.db.client() }));
// The ledger math is covered elsewhere; here each tenant owes what the test says.
vi.mock("@/lib/rent-data", () => ({
  fetchLedgerSidecars: async () => ({ charges: new Map(), allocations: new Map(), rentChanges: new Map() }),
  fetchTenantLedgers: async () => ({ inputs: new Map() }),
  tenantLedger: (_tl: unknown, tenantId: string) => ({ netBalance: mocks.balances[tenantId] ?? 0 }),
}));
vi.mock("@/lib/balance-detail", () => ({
  buildBalanceDetail: async () => undefined,
  buildTenantBalanceDetail: async () => undefined,
}));
vi.mock("@/lib/email", () => {
  const blast = async (to: string[]) => {
    mocks.emailed.push(...to);
    return { attempted: to.length, sent: to.length, queued: 0, failed: 0, errors: [] };
  };
  const personal = async (to: string) => {
    mocks.personal.push(to);
    return { ok: true };
  };
  return {
    sendRentReminderOutlookBulk: blast,
    sendRentReminderGmailBulk: blast,
    sendMonthEndBalanceReminderOutlook: personal,
    sendMonthEndBalanceReminderGmail: personal,
    monthEndBalanceText: () => "balance text",
    REMINDER_TEXT: "reminder text",
  };
});
vi.mock("@/lib/sms", () => {
  const text = async (phone: string) => {
    mocks.texted.push(phone);
    return { ok: true };
  };
  return { sendSms: text, sendBalanceText: text };
});
vi.mock("@/lib/telegram", () => ({
  notifyOperators: async (text: string) => {
    mocks.operators.push(text);
    return mocks.telegramOk;
  },
}));

import { GET } from "./route";

const tenancy = (n: number): FakeRow => ({
  id: `t${n}`,
  tenant_id: `tenant-${n}`,
  status: "active",
  start_date: "2026-01-01",
  move_out_date: null,
  paused_at: null,
  monthly_rent: 1_500,
  tenants: { id: `tenant-${n}`, full_name: `Tenant ${n}`, email: `tenant${n}@example.com`, phone: `+1201555000${n}` },
  rooms: { properties: { is_new_york: false } },
  payments: [],
});

const statement = (till: string | null, source = "bank"): FakeRow => ({ source, max_deposit_date: till });

let db: FakeDb;

/** Runs the cron at 11 AM ET on `day`, with these statements uploaded. */
async function runOn(day: string, statements: FakeRow[], query = "") {
  vi.setSystemTime(new Date(`${day}T16:00:00Z`));
  db.tables.reconciliation_statements = statements;
  const res = await GET(
    new NextRequest(`https://portal.test/api/cron/rent-reminders${query}`, {
      headers: { authorization: "Bearer cron-secret" },
    }),
  );
  return { status: res.status, body: await res.json() };
}

const nobodyContacted = () => {
  expect(mocks.emailed).toEqual([]);
  expect(mocks.personal).toEqual([]);
  expect(mocks.texted).toEqual([]);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("CRON_SECRET", "cron-secret");
  db = new FakeDb({ tenancies: [tenancy(1), tenancy(2)], rent_reminder_emails: [] });
  mocks.db = db;
  // Tenant 1 has paid; tenant 2 still owes.
  mocks.balances = { "tenant-1": 0, "tenant-2": 1_500 };
  mocks.emailed = [];
  mocks.personal = [];
  mocks.texted = [];
  mocks.operators = [];
  mocks.telegramOk = true;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("follow-up reminders wait for the bank statement", () => {
  it.each([
    ["stops at Dec 22", [statement("2026-12-22")], "The last bank statement stops at Dec 22, so anyone who paid after that"],
    ["stops the day before yesterday", [statement("2026-12-31")], "The last bank statement stops at Dec 31, so anyone who paid after that"],
    ["was never uploaded", [], "No bank statement has been uploaded yet, so anyone who already paid"],
  ])("on the 2nd, when the statement %s: contacts nobody and tells the operators", async (_, statements, why) => {
    const { status, body } = await runOn("2027-01-02", statements);

    expect(status).toBe(200);
    expect(body).toMatchObject({ held: true, period: "2027-01-02", told: true });
    nobodyContacted();
    expect(db.rows("rent_reminder_emails")).toEqual([]);
    expect(mocks.operators).toEqual([
      `Rent reminders are on hold. ${why} would still look unpaid.\n\n` +
        "Upload a new one that includes Jan 2 before 11 AM ET tomorrow and they'll go out then.",
    ]);
  });

  it("on the 2nd, when the statement reaches the 1st: reminds only whoever still owes", async () => {
    const { body } = await runOn("2027-01-02", [statement("2026-12-22"), statement("2027-01-01")]);

    expect(body).toMatchObject({ period: "2027-01-02", run: "follow_up", sent: 1, texted: 1 });
    expect(mocks.emailed).toEqual(["tenant2@example.com"]);
    expect(mocks.texted).toEqual(["+12015550002"]);
    expect(mocks.operators).toEqual([]);
  });

  it("a newer upload that isn't from the bank doesn't count", async () => {
    const { body } = await runOn("2027-01-02", [statement("2026-12-22"), statement("2027-01-02", "other")]);

    expect(body).toMatchObject({ held: true });
    nobodyContacted();
  });

  it("can't read the statements: contacts nobody and reports the error", async () => {
    db.failNext["reconciliation_statements:select"] = "504 gateway timeout";
    const { status, body } = await runOn("2027-01-02", [statement("2027-01-01")]);

    expect(status).toBe(500);
    expect(body).toEqual({ error: "504 gateway timeout" });
    nobodyContacted();
  });

  it("Telegram is down: still holds, and says nobody was told", async () => {
    mocks.telegramOk = false;
    const { body } = await runOn("2027-01-02", [statement("2026-12-22")]);

    expect(body).toMatchObject({ held: true, told: false });
    nobodyContacted();
  });
});

describe("a held follow-up goes out the next day", () => {
  it.each([
    ["the 2nd's, on the 3rd", "2027-01-03", "2027-01-02"],
    ["the 4th's, on the 5th", "2027-01-05", "2027-01-04"],
  ])("%s, once the statement reaches yesterday", async (_, day, period) => {
    const { body } = await runOn(day, [statement(period)]);

    expect(body).toMatchObject({ period, run: "follow_up", sent: 1, texted: 1 });
    expect(mocks.emailed).toEqual(["tenant2@example.com"]);
    expect(db.rows("rent_reminder_emails")).toMatchObject([{ tenancy_id: "t2", period_month: period }]);
  });

  it("not if it already went out on its own day, even to someone who owes only since", async () => {
    await runOn("2027-01-02", [statement("2027-01-01")]);
    mocks.balances = { "tenant-1": 40, "tenant-2": 1_500 };
    mocks.emailed = [];
    mocks.texted = [];
    const { body } = await runOn("2027-01-03", [statement("2027-01-02")]);

    expect(body).toMatchObject({ skipped: true });
    nobodyContacted();
  });

  it("already went out: no hold message on the 3rd, however old the statement is by then", async () => {
    await runOn("2027-01-02", [statement("2027-01-01")]);
    await runOn("2027-01-03", [statement("2027-01-01")]);

    expect(mocks.operators).toEqual([]);
  });

  it("can't tell whether it went out: contacts nobody and reports the error", async () => {
    db.failNext["rent_reminder_emails:select"] = "504 gateway timeout";
    const { status } = await runOn("2027-01-03", [statement("2027-01-02")]);

    expect(status).toBe(500);
    nobodyContacted();
  });

  it("still no statement on the 5th: says it was the last one and what to do", async () => {
    const { body } = await runOn("2027-01-05", [statement("2026-12-22")]);

    expect(body).toMatchObject({ held: true, period: "2027-01-04" });
    nobodyContacted();
    expect(mocks.operators).toEqual([
      "Rent reminders are on hold. The last bank statement stops at Dec 22, so anyone who paid after that would still look unpaid.\n\n" +
        "That was the last automatic one this month. Once a new statement is in, use the balance reminder buttons on the Rent Tracker.",
    ]);
  });
});

describe("what doesn't change", () => {
  it("the month-end reminder goes out whatever the statement says", async () => {
    const { body } = await runOn("2026-12-31", [statement("2026-12-22")]);

    expect(body).toMatchObject({ period: "2026-12", run: "month_end" });
    expect(mocks.emailed).toEqual(["tenant1@example.com"]);
    expect(mocks.personal).toEqual(["tenant2@example.com"]);
    expect(mocks.operators).toEqual([]);
  });

  it("a run that already started finishes, even if it hands over to a second call", async () => {
    const { body } = await runOn("2027-01-02", [statement("2026-12-22")], "?force=1&period=2027-01-02&cont=1");

    expect(body).toMatchObject({ period: "2027-01-02", sent: 1 });
  });

  it.each(["2027-01-01", "2027-01-06"])("nothing runs on %s", async (day) => {
    const { body } = await runOn(day, [statement("2026-12-22")]);

    expect(body).toMatchObject({ skipped: true });
    nobodyContacted();
    expect(mocks.operators).toEqual([]);
  });
});
