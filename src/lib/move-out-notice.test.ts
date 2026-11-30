import { beforeEach, describe, expect, it, vi } from "vitest";

const resend = vi.fn();
const gmail = vi.fn();
const sms = vi.fn();
vi.mock("@/lib/email", () => ({
  MOVE_OUT_NOTICE_TEXT: "notice",
  sendMoveOutNotice: resend,
  sendMoveOutNoticeGmail: gmail,
}));
vi.mock("@/lib/sms", () => ({ sendSms: sms }));

const { FakeDb } = await import("./testing/fake-supabase");
const { runMoveOutNotices } = await import("./move-out-notice");

const TODAY = "2026-12-10";

function tenancy(overrides: Record<string, unknown> = {}) {
  return {
    id: "t-1",
    tenant_id: "tenant-1",
    status: "active",
    paused_at: null,
    move_out_notice_sent_at: null,
    move_out_date: "2026-12-11",
    tenants: { full_name: "Sam Example", email: "sam@example.com", phone: "201-555-0100" },
    rooms: {
      property_id: "p-1",
      properties: {
        id: "p-1",
        building_name: "Example Tower",
        street_address: "1 Example St",
        unit_number: "4B",
        is_new_york: false,
      },
    },
    ...overrides,
  };
}

beforeEach(() => {
  resend.mockReset().mockResolvedValue({ ok: true, id: "r" });
  gmail.mockReset().mockResolvedValue({ ok: true, id: "g" });
  sms.mockReset().mockResolvedValue({ ok: true });
});

describe("runMoveOutNotices", () => {
  it("texts and sends the branded email the day before a non-NY move-out, once", async () => {
    const db = new FakeDb({ tenancies: [tenancy()] });
    const first = await runMoveOutNotices(db.client(), TODAY);
    expect(first.notified).toBe(1);
    expect(resend).toHaveBeenCalledWith("sam@example.com", {
      firstName: "Sam",
      unitLabel: "Example Tower 4B",
    });
    expect(gmail).not.toHaveBeenCalled();
    expect(sms).toHaveBeenCalledWith("201-555-0100", "notice", {
      type: "move_out_notice",
      context: "Example Tower 4B",
    });
    expect(db.rows("tenancies")[0].move_out_notice_sent_at).toBeTruthy();

    const second = await runMoveOutNotices(db.client(), TODAY);
    expect(second.candidates).toBe(0);
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it("sends New York units the unbranded Gmail", async () => {
    const row = tenancy();
    row.rooms.properties.is_new_york = true;
    const db = new FakeDb({ tenancies: [row] });
    await runMoveOutNotices(db.client(), TODAY);
    expect(gmail).toHaveBeenCalledTimes(1);
    expect(resend).not.toHaveBeenCalled();
  });

  it("leaves later move-outs, paused and ended tenancies alone", async () => {
    const db = new FakeDb({
      tenancies: [
        tenancy({ id: "a", move_out_date: "2026-12-12" }),
        tenancy({ id: "b", paused_at: "2026-12-01T00:00:00Z" }),
        tenancy({ id: "c", status: "ended", move_out_date: "2026-12-09" }),
      ],
    });
    const out = await runMoveOutNotices(db.client(), TODAY);
    expect(out.candidates).toBe(0);
    expect(sms).not.toHaveBeenCalled();
  });

  it("catches up a move-out dated today that was never notified", async () => {
    const db = new FakeDb({ tenancies: [tenancy({ move_out_date: TODAY })] });
    expect((await runMoveOutNotices(db.client(), TODAY)).notified).toBe(1);
  });

  it("skips a tenant changing rooms inside the same apartment", async () => {
    const db = new FakeDb({
      tenancies: [
        tenancy(),
        tenancy({ id: "t-2", status: "upcoming", move_out_date: null }),
      ],
    });
    const out = await runMoveOutNotices(db.client(), TODAY);
    expect(out.skippedSameUnit).toBe(1);
    expect(resend).not.toHaveBeenCalled();
    expect(sms).not.toHaveBeenCalled();
  });

  it("retries next run when nothing got out, but not when one channel landed", async () => {
    resend.mockResolvedValue({ ok: false, error: "down" });
    sms.mockResolvedValue({ ok: false, error: "down" });
    const db = new FakeDb({ tenancies: [tenancy()] });
    const out = await runMoveOutNotices(db.client(), TODAY);
    expect(out.notified).toBe(0);
    expect(out.errors).toHaveLength(1);
    expect(db.rows("tenancies")[0].move_out_notice_sent_at).toBeNull();

    sms.mockResolvedValue({ ok: true });
    const retry = await runMoveOutNotices(db.client(), TODAY);
    expect(retry.notified).toBe(1);
    expect(retry.errors[0].error).toContain("email: down");
    expect(db.rows("tenancies")[0].move_out_notice_sent_at).toBeTruthy();
  });
});
