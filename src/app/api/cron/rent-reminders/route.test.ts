import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FakeDb, type FakeRow } from "@/lib/testing/fake-supabase";

const mocks = vi.hoisted(() => ({
  db: null as unknown as { client: () => unknown },
  /** What each tenant owes today. */
  balances: {} as Record<string, number>,
  /** What they will owe once next month's rent is charged (month end only). */
  nextMonth: {} as Record<string, number>,
  charges: {} as Record<string, { kind: string; amount: number; charged_on: string }[]>,
  emailed: [] as string[],
  personal: [] as string[],
  texted: [] as string[],
  operators: [] as string[],
  telegramOk: true,
  /** Seconds one text takes, to run a call past its time budget. */
  textSeconds: 0,
  afterwards: [] as (() => Promise<void>)[],
}));

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (work: () => Promise<void>) => mocks.afterwards.push(work),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => mocks.db.client() }));
// The ledger math is covered elsewhere; here each tenant owes what the test says.
vi.mock("@/lib/rent-data", () => ({
  fetchLedgerSidecars: async () => ({
    charges: new Map(Object.entries(mocks.charges)),
    allocations: new Map(),
    rentChanges: new Map(),
  }),
  fetchTenantLedgers: async (_db: unknown, asOf?: string) => ({ inputs: new Map(), asOf }),
  tenantLedger: (tl: { asOf?: string }, tenantId: string) => ({
    netBalance: (tl.asOf ? mocks.nextMonth : mocks.balances)[tenantId] ?? 0,
  }),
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
  const monthEnd = async (to: string, amount: number) => {
    mocks.personal.push(`${to} month end $${amount}`);
    return { ok: true };
  };
  const balance = async (to: string, amount: number, label: string, _d: unknown, fee: boolean) => {
    mocks.personal.push(`${to} balance $${amount} ${label}${fee ? " with late fee" : ""}`);
    return { ok: true };
  };
  return {
    sendRentReminderOutlookBulk: blast,
    sendRentReminderGmailBulk: blast,
    sendMonthEndBalanceReminderOutlook: monthEnd,
    sendMonthEndBalanceReminderGmail: monthEnd,
    sendBalanceReminderOutlook: balance,
    sendBalanceReminderGmail: balance,
    monthEndBalanceText: () => "month end text",
    balanceReminderText: () => "balance text",
    REMINDER_TEXT: "generic text",
  };
});
vi.mock("@/lib/sms", () => {
  const text = async (phone: string, body: string) => {
    mocks.texted.push(`${phone} ${body}`);
    vi.setSystemTime(Date.now() + mocks.textSeconds * 1000);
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
    new NextRequest(`https://hive-portal-abc123.vercel.app/api/cron/rent-reminders${query}`, {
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

const clearSent = () => {
  mocks.emailed = [];
  mocks.personal = [];
  mocks.texted = [];
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("CRON_SECRET", "cron-secret");
  db = new FakeDb({ tenancies: [tenancy(1), tenancy(2)], rent_reminder_emails: [] });
  mocks.db = db;
  // Tenant 1 has paid; tenant 2 still owes.
  mocks.balances = { "tenant-1": 0, "tenant-2": 1_500 };
  mocks.nextMonth = { "tenant-1": 1_500, "tenant-2": 3_000 };
  mocks.charges = {};
  clearSent();
  mocks.operators = [];
  mocks.telegramOk = true;
  mocks.textSeconds = 0;
  mocks.afterwards = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("every reminder waits for the bank statement", () => {
  it.each([
    ["2026-12-31", "2026-12", "2026-12-29"],
    ["2027-01-02", "2027-01-02", "2026-12-31"],
    ["2027-01-04", "2027-01-04", "2027-01-02"],
    ["2027-01-08", "2027-01-08", "2027-01-06"],
    ["2027-01-11", "2027-01-11", "2027-01-09"],
    ["2027-01-15", "2027-01-15", "2027-01-13"],
  ])("on %s, with yesterday missing: contacts nobody and tells the operators", async (day, period, till) => {
    const { status, body } = await runOn(day, [statement(till)]);

    expect(status).toBe(200);
    expect(body).toMatchObject({ held: true, period, coversTill: till, told: true });
    nobodyContacted();
    expect(db.rows("rent_reminder_emails")).toEqual([]);
    expect(mocks.operators).toHaveLength(1);
    expect(mocks.operators[0]).toContain("Rent reminders are on hold.");
  });

  it("no statement at all: holds", async () => {
    expect((await runOn("2027-01-02", [])).body).toMatchObject({ held: true, coversTill: null });
    nobodyContacted();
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

    expect((await runOn("2027-01-02", [statement("2026-12-22")])).body).toMatchObject({ held: true, told: false });
    nobodyContacted();
  });
});

describe("who gets a follow-up", () => {
  it.each(["2027-01-02", "2027-01-04"])("%s: whoever still owes gets the due-by-the-5th reminder", async (day) => {
    const { body } = await runOn(day, [statement("2027-01-03")]);

    expect(body).toMatchObject({ period: day, run: "follow_up", sent: 1, texted: 1 });
    expect(mocks.emailed).toEqual(["tenant2@example.com"]);
    expect(mocks.texted).toEqual(["+12015550002 generic text"]);
    expect(mocks.personal).toEqual([]);
    expect(mocks.operators).toEqual([]);
  });

  it.each(["2027-01-08", "2027-01-11", "2027-01-15"])(
    "%s: the 5th has passed, so they get their balance instead",
    async (day) => {
      const { body } = await runOn(day, [statement("2027-01-14")]);

      expect(body).toMatchObject({ period: day, run: "follow_up", sent: 1, texted: 1 });
      expect(mocks.personal).toEqual(["tenant2@example.com balance $1500 January 2027"]);
      expect(mocks.texted).toEqual(["+12015550002 balance text"]);
      expect(mocks.emailed).toEqual([]);
    },
  );

  it("says when this month's late fee is in the balance", async () => {
    mocks.charges = {
      t2: [
        { kind: "late_fee", amount: 50, charged_on: "2027-01-07" },
        { kind: "late_fee", amount: 50, charged_on: "2026-12-07" },
      ],
    };
    await runOn("2027-01-08", [statement("2027-01-07")]);
    expect(mocks.personal).toEqual(["tenant2@example.com balance $1500 January 2027 with late fee"]);

    clearSent();
    mocks.charges = { t2: [{ kind: "late_fee", amount: 50, charged_on: "2026-12-07" }] };
    await runOn("2027-01-11", [statement("2027-01-10")]);
    expect(mocks.personal).toEqual(["tenant2@example.com balance $1500 January 2027"]);
  });

  it.each(["2027-01-02", "2027-01-08"])(
    "%s: rent paid and only last month's utility share left: not contacted",
    async (day) => {
      mocks.balances = { "tenant-1": 0, "tenant-2": 81.58 };
      mocks.charges = { t2: [{ kind: "utility_overage", amount: 81.58, charged_on: "2026-12-15" }] };
      const { body } = await runOn(day, [statement("2027-01-07")]);

      expect(body).toMatchObject({ sent: 0, texted: 0 });
      nobodyContacted();
    },
  );
});

describe("a held follow-up goes out the next day", () => {
  it.each([
    ["2027-01-03", "2027-01-02"],
    ["2027-01-05", "2027-01-04"],
    ["2027-01-09", "2027-01-08"],
    ["2027-01-12", "2027-01-11"],
    ["2027-01-16", "2027-01-15"],
  ])("on %s, once the statement reaches yesterday", async (day, period) => {
    const { body } = await runOn(day, [statement(period)]);

    expect(body).toMatchObject({ period, run: "follow_up", sent: 1, texted: 1 });
    expect(db.rows("rent_reminder_emails")).toMatchObject([{ tenancy_id: "t2", period_month: period }]);
  });

  it("not if it already went out on its own day, even to someone who owes only since", async () => {
    await runOn("2027-01-02", [statement("2027-01-01")]);
    mocks.balances = { "tenant-1": 40, "tenant-2": 1_500 };
    clearSent();

    expect((await runOn("2027-01-03", [statement("2027-01-02")])).body).toMatchObject({ skipped: true });
    nobodyContacted();
  });

  it("already went out: no hold message the day after, however old the statement is by then", async () => {
    await runOn("2027-01-02", [statement("2027-01-01")]);
    await runOn("2027-01-03", [statement("2027-01-01")]);

    expect(mocks.operators).toEqual([]);
  });

  it("can't tell whether it went out: contacts nobody and reports the error", async () => {
    db.failNext["rent_reminder_emails:select"] = "504 gateway timeout";

    expect((await runOn("2027-01-03", [statement("2027-01-02")])).status).toBe(500);
    nobodyContacted();
  });
});

describe("month end", () => {
  it("next month's rent isn't in: generic reminder, or the balance one for whoever owes", async () => {
    const { body } = await runOn("2026-12-31", [statement("2026-12-30")]);

    expect(body).toMatchObject({ period: "2026-12", run: "month_end", sent: 2, texted: 2 });
    expect(mocks.emailed).toEqual(["tenant1@example.com"]);
    expect(mocks.personal).toEqual(["tenant2@example.com month end $1500"]);
  });

  it("already paid next month's rent: not contacted", async () => {
    mocks.balances = { "tenant-1": -1_500, "tenant-2": 1_500 };
    mocks.nextMonth = { "tenant-1": 0, "tenant-2": 3_000 };
    await runOn("2026-12-31", [statement("2026-12-30")]);

    expect(mocks.emailed).toEqual([]);
    expect(mocks.texted).toEqual(["+12015550002 month end text"]);
  });

  it("next month's rent paid, only a utility share left: not contacted", async () => {
    mocks.balances = { "tenant-1": -1_418.42, "tenant-2": 1_500 };
    mocks.nextMonth = { "tenant-1": 81.58, "tenant-2": 3_000 };
    mocks.charges = { t1: [{ kind: "utility_overage", amount: 81.58, charged_on: "2026-12-15" }] };
    await runOn("2026-12-31", [statement("2026-12-30")]);

    expect(mocks.emailed).toEqual([]);
    expect(mocks.texted).toEqual(["+12015550002 month end text"]);
  });
});

describe("more people than one call can text", () => {
  beforeEach(() => {
    mocks.balances = { "tenant-1": 1_500, "tenant-2": 1_500 };
    mocks.textSeconds = 50; // one text uses up the whole time budget
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://portal.hiveny.com/");
  });

  const handOver = async (response: Response | Error) => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      if (response instanceof Error) throw response;
      return response;
    });
    for (const work of mocks.afterwards) await work();
    return calls;
  };

  it("hands the rest to a second call on the portal's public address", async () => {
    const { body } = await runOn("2027-01-02", [statement("2027-01-01")]);
    expect(body).toMatchObject({ texted: 1, remaining: 1, continued: true });

    // The cron runs on a *.vercel.app address that needs a Vercel login, so
    // calling that one back never reached the portal.
    expect(await handOver(new Response("{}"))).toEqual([
      "https://portal.hiveny.com/api/cron/rent-reminders?force=1&period=2027-01-02&cont=1",
    ]);
    expect(mocks.operators).toEqual([]);
  });

  it("the second call picks up where the first stopped, whatever the statement says", async () => {
    await runOn("2027-01-02", [statement("2027-01-01")]);
    clearSent();
    mocks.textSeconds = 0;
    const { body } = await runOn("2027-01-02", [statement("2026-12-22")], "?force=1&period=2027-01-02&cont=1");

    expect(body).toMatchObject({ texted: 1, remaining: 0 });
    expect(mocks.texted).toEqual(["+12015550002 generic text"]);
    expect(mocks.emailed).toEqual([]);
  });

  it("a second call after the 5th still sends balances", async () => {
    await runOn("2027-01-08", [statement("2027-01-07")], "?force=1&period=2027-01-08&cont=1");

    expect(mocks.personal[0]).toBe("tenant1@example.com balance $1500 January 2027");
  });

  it.each([
    ["turned away", new Response(null, { status: 307 })],
    ["unreachable", new Error("fetch failed")],
  ])("the second call is %s: tells the operators who is left", async (_, response) => {
    await runOn("2027-01-02", [statement("2027-01-01")]);
    await handOver(response);

    expect(mocks.operators).toEqual([
      "Rent reminders stopped partway today. 1 person still hasn't had their text or email. Use the balance reminder buttons on the Rent Tracker for them.",
    ]);
  });

  it("outside production it stays on its own address", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    await runOn("2027-01-02", [statement("2027-01-01")]);

    expect((await handOver(new Response("{}")))[0]).toMatch(/^https:\/\/hive-portal-abc123\.vercel\.app\//);
  });
});

it.each(["2027-01-01", "2027-01-06", "2027-01-20", "2027-01-30"])("nothing runs on %s", async (day) => {
  expect((await runOn(day, [statement("2026-12-22")])).body).toMatchObject({ skipped: true });
  nobodyContacted();
  expect(mocks.operators).toEqual([]);
});
