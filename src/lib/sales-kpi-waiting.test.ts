import { beforeEach, describe, expect, it, vi } from "vitest";

const telegram = vi.fn();
const email = vi.fn();
vi.mock("@/lib/telegram", () => ({ notifyOperators: telegram }));
vi.mock("@/lib/email", () => ({ sendSalesKpiWaitingList: email }));
vi.mock("@/lib/lease-reminders", () => ({ REMINDER_TO: "ops@example.com" }));

const { FakeDb } = await import("./testing/fake-supabase");
const { runSalesKpiWaiting, waitingText } = await import("./sales-kpi-waiting");

const NOW = new Date("2026-12-28T13:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

const account = (key: string, overrides: Record<string, unknown> = {}) => ({
  id: `s-${key}`,
  account_key: key,
  account_name: key === "bodhi" ? "Bodhi" : "Marcus D",
  platform: "SpareRoom",
  agent: "bot",
  activity_received_at: hoursAgo(10),
  ...overrides,
});

let seq = 0;
/** One renter's conversation: hours since they wrote, and our replies (hours ago). */
function chat(key: string, lead: string, wroteHoursAgo: number, replies: { h: number; body?: string }[] = [], extra = {}) {
  const id = `t${String(++seq).padStart(4, "0")}`;
  const msg = (n: number, direction: string, h: number, body: string) => ({
    id: `${id}-${n}`,
    thread_id: id,
    direction,
    sent_at: hoursAgo(h),
    body,
    is_auto: false,
    time_approx: false,
  });
  return {
    thread: {
      id,
      account_key: key,
      account_name: key === "bodhi" ? "Bodhi" : "Marcus D",
      platform: "SpareRoom",
      agent: "bot",
      lead,
      address: "Erie Street",
      ad_ref: null,
      unit: null,
      unit_style: null,
      rejected_at: null,
      ...extra,
    },
    messages: [
      msg(0, "in", wroteHoursAgo, "Is this still available?"),
      ...replies.map((r, i) => msg(i + 1, "out", r.h, r.body ?? "Yes, when can you view?")),
    ],
  };
}

const dbWith = (accounts: unknown[], chats: ReturnType<typeof chat>[]) =>
  new FakeDb({
    sales_kpi_streams: accounts as never,
    sales_kpi_threads: chats.map((c) => c.thread) as never,
    sales_kpi_messages: chats.flatMap((c) => c.messages) as never,
  });
const run = (db: InstanceType<typeof FakeDb>) => runSalesKpiWaiting(db.client() as never, NOW);
const sent = () => telegram.mock.calls[0][0] as string;

beforeEach(() => {
  vi.stubEnv("SALES_HANDOFF_PHONES", "201-555-0100");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://portal.example.com/");
  telegram.mockReset().mockResolvedValue(true);
  email.mockReset().mockResolvedValue({ ok: true, id: "e" });
});

describe("runSalesKpiWaiting", () => {
  it("lists who has waited over a day, by account, and leaves out the rest", async () => {
    const db = dbWith(
      [account("bodhi"), account("marcus")],
      [
        chat("bodhi", "Catherine M.", 50),
        chat("bodhi", "Fresh F.", 5),
        chat("bodhi", "Answered A.", 60, [{ h: 40 }]),
        chat("bodhi", "Handed H.", 60, [{ h: 70, body: "Reach out to Vinny at 201 555 0100" }]),
        chat("marcus", "Kenneth H.", 30),
      ],
    );
    expect(await run(db)).toMatchObject({ waiting: 2, sent: true, telegram: true });
    expect(sent()).toContain("2 people waiting over a day for a reply");
    expect(sent()).toContain("- Catherine M., Erie Street, 2 days");
    expect(sent()).toContain("- Kenneth H., Erie Street, 1 day");
    expect(sent()).not.toMatch(/Fresh|Answered|Handed/);
  });

  it("counts people older than a week instead of naming them every day", async () => {
    const db = dbWith(
      [account("bodhi")],
      [chat("bodhi", "New N.", 48), chat("bodhi", "Old One", 24 * 9), chat("bodhi", "Old Two", 24 * 20)],
    );
    await run(db);
    expect(sent()).toContain("1 person waiting over a day for a reply");
    expect(sent()).toContain("2 more have waited over a week");
    expect(sent()).not.toContain("Old One");
  });

  it("stops counting where the KPIs page does, at 45 days", async () => {
    const later = new Date("2027-01-20T13:00:00Z");
    const ago = (days: number) => 24 * days - (later.getTime() - NOW.getTime()) / 3_600_000;
    const db = dbWith(
      [account("bodhi", { activity_received_at: new Date(later.getTime() - 36_000_000).toISOString() })],
      [chat("bodhi", "New N.", ago(2)), chat("bodhi", "Old One", ago(20)), chat("bodhi", "Gone G.", ago(50))],
    );
    await runSalesKpiWaiting(db.client() as never, later);
    expect(sent()).toContain("1 more has waited over a week");
  });

  it("names a renter once when they wrote about several ads", async () => {
    const db = dbWith(
      [account("bodhi")],
      [chat("bodhi", "Shemar Reed", 72), chat("bodhi", "shemar  reed", 48), chat("bodhi", "Shemar Reed", 24 * 12)],
    );
    expect(await run(db)).toMatchObject({ waiting: 1 });
    expect(sent().match(/shemar/gi)).toHaveLength(1);
    expect(sent()).toContain("2 days");
    expect(sent()).not.toContain("over a week");
  });

  it("stays short: ten names an account, then a count", async () => {
    const db = dbWith(
      [account("bodhi")],
      Array.from({ length: 13 }, (_, i) => chat("bodhi", `Renter ${i}`, 30 + i)),
    );
    await run(db);
    expect(sent().match(/^- Renter/gm)).toHaveLength(10);
    expect(sent()).toContain("and 3 more");
  });

  it("still counts an account's older chats when only the other account has someone new", async () => {
    const db = dbWith([account("bodhi"), account("marcus")], [chat("bodhi", "Old One", 24 * 9), chat("marcus", "New N.", 48)]);
    expect(await run(db)).toMatchObject({ waiting: 1, sent: true });
    expect(sent()).toMatch(/Bodhi \(chats up to .*\)\nNobody new\n1 more has waited over a week/);
  });

  it("sends nothing when nobody new is waiting", async () => {
    const db = dbWith([account("bodhi")], [chat("bodhi", "Old One", 24 * 9)]);
    expect(await run(db)).toMatchObject({ waiting: 0, sent: false });
    expect(telegram).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
  });

  it("skips an account whose chats have stopped arriving: those people may be answered by now", async () => {
    const db = dbWith([account("bodhi", { activity_received_at: hoursAgo(40) })], [chat("bodhi", "Catherine M.", 50)]);
    expect(await run(db)).toMatchObject({ waiting: 0, sent: false });
  });

  it("doesn't send a list it can't trust when the handoff number isn't set", async () => {
    vi.stubEnv("SALES_HANDOFF_PHONES", "");
    const db = dbWith([account("bodhi")], [chat("bodhi", "Catherine M.", 50)]);
    expect(await run(db)).toMatchObject({ sent: false, error: expect.stringContaining("SALES_HANDOFF_PHONES") });
    expect(telegram).not.toHaveBeenCalled();
  });

  it("goes to Telegram only: no email copy of the same list", async () => {
    const db = dbWith([account("bodhi")], [chat("bodhi", "Catherine M.", 50)]);
    expect(await run(db)).toMatchObject({ sent: true, telegram: true, email: false });
    expect(email).not.toHaveBeenCalled();
  });

  it("emails the list when Telegram doesn't get through", async () => {
    telegram.mockResolvedValue(false);
    const db = dbWith([account("bodhi")], [chat("bodhi", "Catherine M.", 50)]);
    expect(await run(db)).toMatchObject({ sent: true, telegram: false, email: true });
    expect(email).toHaveBeenCalledWith("ops@example.com", "1 person waiting over a day for a reply", sent());
  });

  it("says so when neither gets through", async () => {
    telegram.mockResolvedValue(false);
    email.mockResolvedValue({ ok: false, error: "down" });
    const db = dbWith([account("bodhi")], [chat("bodhi", "Catherine M.", 50)]);
    expect(await run(db)).toMatchObject({ sent: false, telegram: false, email: false, error: "email: down" });
  });
});

describe("waitingText", () => {
  it("says how fresh the chats are and links to the full list", () => {
    const text = waitingText(
      [{ account: "Bodhi", asOf: "2026-12-28T03:16:00Z", people: [{ lead: "Cat", address: null, days: 1 }], older: 0 }],
      "https://portal.example.com",
    );
    expect(text).toBe(
      [
        "1 person waiting over a day for a reply",
        "",
        "Bodhi (chats up to Dec 27, 10:16 PM ET)",
        "- Cat, 1 day",
        "",
        "Full list: https://portal.example.com/kpis",
      ].join("\n"),
    );
  });
});
