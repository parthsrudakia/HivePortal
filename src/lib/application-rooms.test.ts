import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/google-mail", () => ({ sendGmailMessage: vi.fn() }));
vi.mock("@/lib/graph-mail", () => ({ sendOutlookMessage: vi.fn() }));
vi.mock("@/lib/email-log", () => ({ logEmail: vi.fn() }));

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
process.env.APPLICATIONS_API_KEY = "test-applications-key";

const { FakeDb } = await import("./testing/fake-supabase");
const { listApplicationRooms, completeRoomApplication, roomApplicationToken } = await import(
  "./application-rooms"
);

const NJ = "11111111-1111-4111-8111-111111111111";
const NJ_COMPOSED = "11111111-1111-4111-8111-222222222222";
const NJ_NO_CITY = "11111111-1111-4111-8111-333333333333";
const NJ_DOWNTOWN = "11111111-1111-4111-8111-444444444444";
const NY = "22222222-2222-4222-8222-111111111111";
const NY_UNFLAGGED = "22222222-2222-4222-8222-222222222222";
const ARCHIVED = "22222222-2222-4222-8222-333333333333";

const R_AVAILABLE = "33333333-3333-4333-8333-000000000001";
const R_SOON = "33333333-3333-4333-8333-000000000002";
const R_OCCUPIED = "33333333-3333-4333-8333-000000000003";
const R_PENDING = "33333333-3333-4333-8333-000000000004";
const R_NO_NUMBER = "33333333-3333-4333-8333-000000000005";
const R_NO_RENT = "33333333-3333-4333-8333-000000000006";
const R_COMPOSED = "33333333-3333-4333-8333-000000000007";
const R_NO_CITY = "33333333-3333-4333-8333-000000000008";
const R_NY = "33333333-3333-4333-8333-000000000009";
const R_NY_UNFLAGGED = "33333333-3333-4333-8333-000000000010";
const R_ARCHIVED = "33333333-3333-4333-8333-000000000011";
const R_DOWNTOWN = "33333333-3333-4333-8333-000000000012";

const NOW = new Date("2026-12-08T15:00:00.000Z");
const TODAY = "2026-12-08";

function room(id: string, propertyId: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    property_id: propertyId,
    room_number: "Room 1",
    base_rent: 1700,
    bundle_fee: 125,
    total_rent: 1825,
    status: "available",
    available_from: null,
    pending_tenant: false,
    ...overrides,
  };
}

function db() {
  return new FakeDb({
    properties: [
      { id: NJ, building_name: "Singh Tower", street_address: "2 Journal Sq Plaza", unit_number: "1504", neighborhood: "JSQ", is_new_york: false, archived_at: null },
      { id: NJ_COMPOSED, building_name: null, street_address: "505 Summit Ave", unit_number: "4B", neighborhood: "The Heights", is_new_york: false, archived_at: null },
      { id: NJ_NO_CITY, building_name: null, street_address: "9 Nowhere St", unit_number: "1", neighborhood: "Somewhere", is_new_york: false, archived_at: null },
      { id: NJ_DOWNTOWN, building_name: null, street_address: "69 Erie Street", unit_number: "4", neighborhood: "Historic Downtown", is_new_york: false, archived_at: null },
      { id: NY, building_name: null, street_address: "123 E 54th St", unit_number: "2", neighborhood: "UES", is_new_york: true, archived_at: null },
      { id: NY_UNFLAGGED, building_name: null, street_address: "77 Water St", unit_number: "9", neighborhood: "FiDi", is_new_york: null, archived_at: null },
      { id: ARCHIVED, building_name: null, street_address: "1 Old Rd", unit_number: "1", neighborhood: "JSQ", is_new_york: false, archived_at: "2026-10-01T00:00:00Z" },
    ],
    rooms: [
      room(R_AVAILABLE, NJ, { room_number: "Room 1" }),
      room(R_SOON, NJ, { room_number: "Room 2", status: "occupied", available_from: "2026-12-20", base_rent: 1650, total_rent: 1775 }),
      room(R_OCCUPIED, NJ, { room_number: "Room 3", status: "occupied", available_from: null }),
      room(R_PENDING, NJ, { room_number: "Room 4", pending_tenant: true }),
      room(R_NO_NUMBER, NJ, { room_number: null }),
      room(R_NO_RENT, NJ, { room_number: "Room 6", base_rent: null, bundle_fee: null, total_rent: null }),
      room(R_COMPOSED, NJ_COMPOSED, { room_number: "3" }),
      room(R_NO_CITY, NJ_NO_CITY),
      room(R_NY, NY),
      room(R_NY_UNFLAGGED, NY_UNFLAGGED),
      room(R_ARCHIVED, ARCHIVED),
      room(R_DOWNTOWN, NJ_DOWNTOWN, { room_number: "Room 3", base_rent: 1500, total_rent: 1625 }),
    ],
    agreement_addresses: [
      { property_id: NJ, full_address: "2 Journal Sq Plaza, Apt 1504, Jersey City, NJ 07306" },
      { property_id: NY_UNFLAGGED, full_address: "77 Water St, Apt 9, New York, NY 10005" },
    ],
    application_invites: [],
    agreement_requests: [],
  });
}

function fakeSend(fake: InstanceType<typeof FakeDb>, opts: { gate?: Promise<void> } = {}) {
  return vi.fn(async (input: Record<string, unknown>) => {
    if (opts.gate) await opts.gate;
    const id = `req-${fake.rows("agreement_requests").length + 1}`;
    fake.rows("agreement_requests").push({
      id,
      room_id: input.roomId,
      recipient_email: input.recipientEmail,
      created_at: new Date().toISOString(),
    });
    return {
      ok: true as const,
      requestId: id,
      mailbox: "outlook" as const,
      transfer: { status: "skipped" as const, reason: "new tenant (no profile with this email)" },
    };
  });
}

const deps = (send: ReturnType<typeof fakeSend>) => ({ send, now: () => NOW, today: () => TODAY });

function body(overrides: Record<string, unknown> = {}) {
  return {
    room_id: R_AVAILABLE,
    full_name: "Jamie Applicant",
    email: "jamie@example.com",
    phone: "555-0100",
    start_date: "2026-12-15",
    end_date: "2027-06-14",
    website_application_id: 77,
    ...overrides,
  };
}

describe("rooms for the apply-now dropdown", () => {
  it("lists only NJ rooms in inventory that can get a complete agreement", async () => {
    const rooms = await listApplicationRooms(db().client(), TODAY);
    expect(rooms.map((r) => r.room_id)).toEqual([R_COMPOSED, R_DOWNTOWN, R_AVAILABLE, R_SOON]);
  });

  it("gives the agreement address, the rent breakdown and the move-in date", async () => {
    const rooms = await listApplicationRooms(db().client(), TODAY);
    expect(rooms.find((r) => r.room_id === R_AVAILABLE)).toEqual({
      room_id: R_AVAILABLE,
      property_id: NJ,
      building_name: "Singh Tower",
      street_address: "2 Journal Sq Plaza",
      unit_number: "1504",
      room_number: "1",
      neighborhood: "JSQ",
      address: "2 Journal Sq Plaza, Apt 1504, Jersey City, NJ 07306",
      rent: { base: 1700, services: 125, total: 1825 },
      available_from: null,
    });
    expect(rooms.find((r) => r.room_id === R_SOON)?.available_from).toBe("2026-12-20");
    expect(rooms.find((r) => r.room_id === R_COMPOSED)?.address).toBe(
      "505 Summit Ave, Apt 4B, Jersey City, NJ",
    );
    expect(rooms.find((r) => r.room_id === R_DOWNTOWN)?.address).toBe(
      "69 Erie Street, Apt 4, Jersey City, NJ",
    );
  });

  it("never lists New York, even a unit whose New York flag was never set", async () => {
    const ids = (await listApplicationRooms(db().client(), TODAY)).map((r) => r.room_id);
    expect(ids).not.toContain(R_NY);
    expect(ids).not.toContain(R_NY_UNFLAGGED);
  });

  it("drops a room once its move-in date has passed while still occupied", async () => {
    const ids = (await listApplicationRooms(db().client(), "2026-12-21")).map((r) => r.room_id);
    expect(ids).not.toContain(R_SOON);
  });
});

describe("completing a paid application for a picked room", () => {
  it("sends the agreement with the room's total rent and one month's deposit to the applicant", async () => {
    const fake = db();
    const send = fakeSend(fake);
    const res = await completeRoomApplication(fake.client(), body(), deps(send));

    expect(res.httpStatus).toBe(200);
    expect(res.body).toMatchObject({ ok: true, status: "sent", agreement_request_id: "req-1", email_differs: false });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      tenantName: "Jamie Applicant",
      propertyAddress: "2 Journal Sq Plaza, Apt 1504, Jersey City, NJ 07306",
      roomNumber: "Room 1",
      rent: "1825",
      securityDeposit: "1825",
      leaseStartDate: "2026-12-15",
      leaseEndDate: "2027-06-14",
      agreementDate: TODAY,
      recipientEmail: "jamie@example.com",
      inNewYork: false,
      propertyId: NJ,
      roomId: R_AVAILABLE,
    });

    const [invite] = fake.rows("application_invites");
    expect(invite).toMatchObject({
      token: roomApplicationToken("77"),
      room_id: R_AVAILABLE,
      applicant_email: "jamie@example.com",
      rent: 1825,
      security_deposit: 1825,
      status: "used",
      website_application_id: "77",
      agreement_request_id: "req-1",
    });
  });

  it("never sends twice: a repeat call answers already_sent, even after the room is taken", async () => {
    const fake = db();
    const send = fakeSend(fake);
    await completeRoomApplication(fake.client(), body(), deps(send));
    const roomRow = fake.rows("rooms").find((r) => r.id === R_AVAILABLE)!;
    roomRow.status = "occupied";

    const again = await completeRoomApplication(fake.client(), body(), deps(send));
    expect(again.httpStatus).toBe(200);
    expect(again.body).toMatchObject({ ok: true, status: "already_sent", agreement_request_id: "req-1" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(fake.rows("application_invites")).toHaveLength(1);
  });

  it("sends once when the webhook and the return page race", async () => {
    const fake = db();
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const send = fakeSend(fake, { gate });
    const first = completeRoomApplication(fake.client(), body(), deps(send));
    const second = completeRoomApplication(fake.client(), body(), deps(send));
    await new Promise((r) => setTimeout(r, 20));
    open();
    const results = await Promise.all([first, second]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.body.status).sort()).toEqual(["in_progress", "sent"]);
    expect(fake.rows("application_invites")).toHaveLength(1);
  });

  it.each([
    ["a New York room", R_NY, "New York rooms get their agreement from the team."],
    ["an unflagged New York unit", R_NY_UNFLAGGED, "New York rooms get their agreement from the team."],
    ["an occupied room", R_OCCUPIED, "That room is no longer available."],
    ["a room with a tenant pending", R_PENDING, "That room is no longer available."],
    ["a unit with no city on file", R_NO_CITY, "That unit's address has no city and state on file, so the agreement would be incomplete."],
    ["an archived unit", R_ARCHIVED, "That room is no longer listed."],
  ])("refuses %s without sending or recording anything", async (_label, roomId, error) => {
    const fake = db();
    const send = fakeSend(fake);
    const res = await completeRoomApplication(fake.client(), body({ room_id: roomId }), deps(send));
    expect(res.httpStatus).toBe(400);
    expect(res.body).toEqual({ ok: false, status: "room_unavailable", error });
    expect(send).not.toHaveBeenCalled();
    expect(fake.rows("application_invites")).toHaveLength(0);
  });

  it("refuses a start date before the room is free", async () => {
    const fake = db();
    const send = fakeSend(fake);
    const res = await completeRoomApplication(
      fake.client(),
      body({ room_id: R_SOON, start_date: "2026-12-15" }),
      deps(send),
    );
    expect(res.httpStatus).toBe(400);
    expect(res.body).toMatchObject({ status: "invalid_dates" });
    expect(String(res.body.error)).toContain("Dec 20, 2026");
    expect(fake.rows("application_invites")).toHaveLength(0);

    const ok = await completeRoomApplication(
      fake.client(),
      body({ room_id: R_SOON, start_date: "2026-12-20" }),
      deps(send),
    );
    expect(ok.body).toMatchObject({ status: "sent" });
    expect(send.mock.calls[0][0]).toMatchObject({ rent: "1775", securityDeposit: "1775" });
  });

  it.each([
    [{ start_date: "2026-12-01" }, "The start date must be today or later."],
    [{ end_date: "2026-12-15" }, "The end date must be after the start date."],
    [{ start_date: "2026-02-30" }, "The start and end dates must be real dates."],
  ])("refuses bad dates %j", async (overrides, error) => {
    const fake = db();
    const res = await completeRoomApplication(fake.client(), body(overrides), deps(fakeSend(fake)));
    expect(res.body).toEqual({ ok: false, status: "invalid_dates", error });
    expect(fake.rows("application_invites")).toHaveLength(0);
  });

  it("refuses a second room for an application that already has one", async () => {
    const fake = db();
    const send = fakeSend(fake);
    await completeRoomApplication(fake.client(), body(), deps(send));
    const res = await completeRoomApplication(fake.client(), body({ room_id: R_SOON, start_date: "2026-12-20" }), deps(send));
    expect(res.httpStatus).toBe(400);
    expect(res.body).toMatchObject({ status: "invalid_request" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("404s a room that isn't in the portal and 400s bad input", async () => {
    const fake = db();
    const send = fakeSend(fake);
    const missing = await completeRoomApplication(
      fake.client(),
      body({ room_id: "99999999-9999-4999-8999-999999999999" }),
      deps(send),
    );
    expect(missing.httpStatus).toBe(404);
    const bad = await completeRoomApplication(fake.client(), body({ email: "not-an-email", room_id: "x" }), deps(send));
    expect(bad.httpStatus).toBe(400);
    expect(bad.body).toMatchObject({ status: "invalid_request" });
    expect(String(bad.body.error)).toContain("room_id");
    expect(String(bad.body.error)).toContain("email");
    expect(send).not.toHaveBeenCalled();
  });

  it("keys the invite token to the application and the API key", () => {
    expect(roomApplicationToken("77")).toBe(roomApplicationToken("77"));
    expect(roomApplicationToken("77")).not.toBe(roomApplicationToken("78"));
    expect(roomApplicationToken("77", "a")).not.toBe(roomApplicationToken("77", "b"));
    expect(roomApplicationToken("77")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
