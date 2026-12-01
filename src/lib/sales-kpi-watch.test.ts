import { beforeEach, describe, expect, it, vi } from "vitest";

const telegram = vi.fn();
const email = vi.fn();
vi.mock("@/lib/telegram", () => ({ notifyOperators: telegram }));
vi.mock("@/lib/email", () => ({ sendSalesKpiQuietAlert: email }));
vi.mock("@/lib/lease-reminders", () => ({ REMINDER_TO: "ops@example.com" }));

const { FakeDb } = await import("./testing/fake-supabase");
const { runSalesKpiWatch } = await import("./sales-kpi-watch");

const NOW = new Date("2026-12-05T17:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

function stream(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    account_key: id,
    account_name: `Account ${id}`,
    agent: "bot",
    last_received_at: hoursAgo(6),
    activity_received_at: null,
    stale_alerted_at: null,
    ...overrides,
  };
}

const run = (db: InstanceType<typeof FakeDb>) => runSalesKpiWatch(db.client() as never, NOW);

beforeEach(() => {
  telegram.mockReset().mockResolvedValue(true);
  email.mockReset().mockResolvedValue({ ok: true, id: "e" });
});

describe("runSalesKpiWatch", () => {
  it("stays silent while every account posted within the last day", async () => {
    const db = new FakeDb({ sales_kpi_streams: [stream("a"), stream("b", { last_received_at: hoursAgo(25) })] });
    expect(await run(db)).toMatchObject({ accounts: 2, quiet: [], alerted: false });
    expect(telegram).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
  });

  it("alerts by Telegram and email, once, for an account gone quiet", async () => {
    const db = new FakeDb({
      sales_kpi_streams: [stream("a"), stream("b", { last_received_at: hoursAgo(50) })],
    });
    const out = await run(db);
    expect(out).toMatchObject({ quiet: ["Account b"], alerted: true, telegram: true, email: true });
    expect(telegram.mock.calls[0][0]).toContain("Account b (bot): nothing for 50h");
    expect(email).toHaveBeenCalledWith("ops@example.com", [
      expect.objectContaining({ accountName: "Account b", hoursQuiet: 50 }),
    ]);
    expect(db.rows("sales_kpi_streams").find((s) => s.id === "b")!.stale_alerted_at).toBe(NOW.toISOString());
    expect(db.rows("sales_kpi_streams").find((s) => s.id === "a")!.stale_alerted_at).toBeNull();

    // A second run the same day says nothing more.
    expect(await run(db)).toMatchObject({ quiet: ["Account b"], alerted: false });
    expect(telegram).toHaveBeenCalledTimes(1);
  });

  it("counts raw activity as a sign of life", async () => {
    const db = new FakeDb({
      sales_kpi_streams: [stream("a", { last_received_at: hoursAgo(90), activity_received_at: hoursAgo(3) })],
    });
    expect(await run(db)).toMatchObject({ quiet: [], alerted: false });
  });

  it("repeats the next day while the account is still quiet", async () => {
    const db = new FakeDb({
      sales_kpi_streams: [stream("a", { last_received_at: hoursAgo(74), stale_alerted_at: hoursAgo(24) })],
    });
    expect(await run(db)).toMatchObject({ alerted: true });
  });

  it("retries later when neither channel got through", async () => {
    telegram.mockResolvedValue(false);
    email.mockResolvedValue({ ok: false, error: "down" });
    const db = new FakeDb({ sales_kpi_streams: [stream("a", { last_received_at: hoursAgo(50) })] });
    expect(await run(db)).toMatchObject({ alerted: false, error: "email: down" });
    expect(db.rows("sales_kpi_streams")[0].stale_alerted_at).toBeNull();
  });
});
