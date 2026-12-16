import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/google-mail", () => ({ sendGmailMessage: vi.fn() }));
vi.mock("@/lib/graph-mail", () => ({ sendOutlookMessage: vi.fn() }));
vi.mock("@/lib/email-log", () => ({ logEmail: vi.fn() }));

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
process.env.APPLICATIONS_API_KEY = "test-applications-key";

const { FakeDb } = await import("./testing/fake-supabase");
const { completeInvite } = await import("./application-invites");
const { listApplicationRooms, completeRoomApplication, roomApplicationToken, isRoomApplicationBody } =
  await import("./application-rooms");
const { retryDepositRequestEmails } = await import("./application-deposit");

const NJ = "11111111-1111-4111-8111-111111111111";
const NJ_COMPOSED = "11111111-1111-4111-8111-222222222222";
const NJ_NO_CITY = "11111111-1111-4111-8111-333333333333";
const NJ_DOWNTOWN = "11111111-1111-4111-8111-444444444444";
const NJ_NEW_YORK_AVE = "11111111-1111-4111-8111-555555555555";
const NY_BROOKLYN = "22222222-2222-4222-8222-444444444444";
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
const R_NEW_YORK_AVE = "33333333-3333-4333-8333-000000000013";
const R_BROOKLYN = "33333333-3333-4333-8333-000000000014";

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
      { id: NJ_NEW_YORK_AVE, building_name: null, street_address: "120 New York Ave", unit_number: "2", neighborhood: "The Heights", is_new_york: false, archived_at: null },
      { id: NY_BROOKLYN, building_name: null, street_address: "15 Court St", unit_number: "3", neighborhood: "Brooklyn Heights", is_new_york: null, archived_at: null },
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
      room(R_NEW_YORK_AVE, NJ_NEW_YORK_AVE),
      room(R_BROOKLYN, NY_BROOKLYN),
    ],
    agreement_addresses: [
      { property_id: NJ, full_address: "2 Journal Sq Plaza, Apt 1504, Jersey City, NJ 07306" },
      { property_id: NY_UNFLAGGED, full_address: "77 Water St, Apt 9, New York, NY 10005" },
      { property_id: NJ_NEW_YORK_AVE, full_address: "120 New York Ave, Apt 2, Jersey City, NJ 07307" },
      { property_id: NY_BROOKLYN, full_address: "15 Court St, Apt 3, Brooklyn, NY 11201" },
    ],
    application_invites: [],
    agreement_requests: [],
    tenancies: [],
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
      status: "pending",
      expires_at: new Date(NOW.getTime() + 48 * 3600_000).toISOString(),
      signed_at: null,
      input: { leaseStartDate: input.leaseStartDate },
      assigned_tenancy_id: null,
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
    expect(rooms.map((r) => r.room_id)).toEqual([
      R_NEW_YORK_AVE,
      R_COMPOSED,
      R_DOWNTOWN,
      R_AVAILABLE,
      R_SOON,
      R_PENDING,
    ]);
  });

  it("offers rooms waiting for a tenant to be added, unless their next tenant is booked", async () => {
    const fake = db();
    let rooms = await listApplicationRooms(fake.client(), TODAY);
    expect(rooms.find((r) => r.room_id === R_PENDING)).toMatchObject({ waiting_for_tenant: true });
    expect(rooms.find((r) => r.room_id === R_AVAILABLE)).toMatchObject({ waiting_for_tenant: false });

    // An outgoing tenant (active, with a move-out date) still leaves it to fill.
    fake.rows("tenancies").push({ room_id: R_PENDING, status: "active", move_out_date: "2026-12-31" });
    rooms = await listApplicationRooms(fake.client(), TODAY);
    expect(rooms.map((r) => r.room_id)).toContain(R_PENDING);

    // The next tenant is in: filled, like Listings to fill on Add Tenant.
    fake.rows("tenancies").push({ room_id: R_PENDING, status: "upcoming", move_out_date: null });
    rooms = await listApplicationRooms(fake.client(), TODAY);
    expect(rooms.map((r) => r.room_id)).not.toContain(R_PENDING);
    const res = await completeRoomApplication(
      fake.client(),
      body({ room_id: R_PENDING }),
      deps(fakeSend(fake)),
    );
    expect(res.body).toEqual({ ok: false, status: "room_unavailable", error: "That room is no longer available." });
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
      deposit: 1825,
      available_from: null,
      waiting_for_tenant: false,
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
    expect(ids).not.toContain(R_BROOKLYN);
    // A Jersey City street named after New York is still New Jersey.
    expect(ids).toContain(R_NEW_YORK_AVE);
  });

  it("doesn't trust a saved address that lost its city and state", async () => {
    const fake = db();
    fake.rows("agreement_addresses")[0].full_address = "2 Journal Sq Plaza, Apt 1504";
    const ids = (await listApplicationRooms(fake.client(), TODAY)).map((r) => r.room_id);
    expect(ids).not.toContain(R_AVAILABLE);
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
      // Moving in on the 15th: 17 of December's 31 days.
      proRateRent: "1000.81",
      // The email was typed on the website: never an automatic room transfer.
      allowTransfer: false,
    });

    const [invite] = fake.rows("application_invites");
    expect(invite).toMatchObject({
      room_pick: true,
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
    ["an unflagged Brooklyn unit", R_BROOKLYN, "New York rooms get their agreement from the team."],
    ["an occupied room", R_OCCUPIED, "That room is no longer available."],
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
    [{ start_date: "2026-13-01" }, "The start and end dates must be real dates."],
    [{ end_date: "2027-00-10" }, "The start and end dates must be real dates."],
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

describe("one room, one applicant", () => {
  const other = { website_application_id: 88, email: "sam@example.com", full_name: "Sam Second" };

  it("keeps the room listed after another application's agreement went out, and sends the next applicant theirs (Vinny, 16 Dec)", async () => {
    const fake = db();
    const send = fakeSend(fake);
    await completeRoomApplication(fake.client(), body(), deps(send));

    const ids = (await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id);
    expect(ids).toContain(R_AVAILABLE);
    const second = await completeRoomApplication(fake.client(), body(other), deps(send));
    expect(second.body).toMatchObject({ ok: true, status: "sent" });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toMatchObject({ roomId: R_AVAILABLE, recipientEmail: "sam@example.com" });
  });

  it("a link the team sent doesn't hide the room", async () => {
    const fake = db();
    fake.rows("application_invites").push({
      id: "inv-other",
      token: "other-token",
      room_id: R_AVAILABLE,
      status: "sent",
      room_pick: false,
      expires_at: "2026-12-10T00:00:00Z",
      claimed_at: null,
      website_application_id: null,
    });
    const ids = (await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id);
    expect(ids).toContain(R_AVAILABLE);
  });

  it("an agreement waiting for its signature doesn't hide the room or stop the next applicant's", async () => {
    const fake = db();
    fake.rows("agreement_requests").push({
      id: "req-ilya",
      room_id: R_AVAILABLE,
      recipient_email: "ilya@example.com",
      status: "pending",
      expires_at: "2026-12-10T00:00:00Z",
      signed_at: null,
      input: { leaseStartDate: "2026-12-10" },
      assigned_tenancy_id: null,
    });
    const ids = (await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id);
    expect(ids).toContain(R_AVAILABLE);
    const send = fakeSend(fake);
    const res = await completeRoomApplication(fake.client(), body(other), deps(send));
    expect(res.body).toMatchObject({ ok: true, status: "sent" });
  });

  it("another application's agreement being sent right now hides the room until it has gone out", async () => {
    const fake = db();
    fake.rows("application_invites").push({
      id: "inv-pick",
      token: "pick-token",
      room_id: R_AVAILABLE,
      status: "sent",
      room_pick: true,
      expires_at: new Date(NOW.getTime() + 20 * 60_000).toISOString(),
      claimed_at: NOW.toISOString(),
      website_application_id: "77",
    });
    let ids = (await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id);
    expect(ids).not.toContain(R_AVAILABLE);
    fake.rows("application_invites")[0].status = "used";
    ids = (await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id);
    expect(ids).toContain(R_AVAILABLE);
  });

  it.each([
    ["the next tenant signed, not booked into the portal yet", "2026-12-20", null, true],
    ["the current tenant's own agreement", "2026-06-01", null, true],
    ["a signed agreement already linked to a tenancy", "2026-12-20", "ten-1", true],
  ])("for a room still in Inventory, %s doesn't hide it", async (_label, leaseStart, tenancy, listed) => {
    const fake = db();
    fake.rows("agreement_requests").push({
      id: "req-signed",
      room_id: R_SOON,
      status: "signed",
      expires_at: "2026-11-30T00:00:00Z",
      signed_at: "2026-11-28T00:00:00Z",
      input: { leaseStartDate: leaseStart },
      assigned_tenancy_id: tenancy,
    });
    const ids = (await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id);
    expect(ids.includes(R_SOON)).toBe(listed);
  });
});

describe("retrying an application", () => {
  const failingOnce = (fake: InstanceType<typeof FakeDb>) => {
    const ok = fakeSend(fake);
    let calls = 0;
    return vi.fn(async (input: Record<string, unknown>) => {
      calls += 1;
      if (calls === 1) return { ok: false as const, error: "Outlook said no" };
      return ok(input);
    });
  };

  it("after a failed send, re-checks the room: a room taken meanwhile is refused", async () => {
    const fake = db();
    const send = failingOnce(fake);
    const first = await completeRoomApplication(fake.client(), body(), { send, now: () => NOW, today: () => TODAY });
    expect(first.body).toMatchObject({ status: "send_failed" });

    Object.assign(fake.rows("rooms").find((r) => r.id === R_AVAILABLE)!, { status: "occupied", available_from: null });
    const again = await completeRoomApplication(fake.client(), body(), { send, now: () => NOW, today: () => TODAY });
    expect(again.body).toEqual({ ok: false, status: "room_unavailable", error: "That room is no longer available." });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("after a failed send, can move to another room with that room's rent", async () => {
    const fake = db();
    const send = failingOnce(fake);
    await completeRoomApplication(fake.client(), body(), { send, now: () => NOW, today: () => TODAY });

    const moved = await completeRoomApplication(
      fake.client(),
      body({ room_id: R_SOON, start_date: "2026-12-20" }),
      { send, now: () => NOW, today: () => TODAY },
    );
    expect(moved.body).toMatchObject({ ok: true, status: "sent" });
    expect(send.mock.calls[1][0]).toMatchObject({ roomId: R_SOON, rent: "1775", securityDeposit: "1775" });
    const invites = fake.rows("application_invites");
    expect(invites).toHaveLength(1);
    expect(invites[0]).toMatchObject({ room_id: R_SOON, rent: 1775, status: "used" });
  });

  it("still answers already_sent after the API key is rotated", async () => {
    const fake = db();
    const send = fakeSend(fake);
    await completeRoomApplication(fake.client(), body(), deps(send));
    const before = process.env.APPLICATIONS_API_KEY;
    process.env.APPLICATIONS_API_KEY = "rotated-key";
    try {
      const again = await completeRoomApplication(fake.client(), body(), deps(send));
      expect(again.body).toMatchObject({ ok: true, status: "already_sent", agreement_request_id: "req-1" });
    } finally {
      process.env.APPLICATIONS_API_KEY = before;
    }
    expect(send).toHaveBeenCalledTimes(1);
    expect(fake.rows("application_invites")).toHaveLength(1);
  });

  it("won't switch rooms while the first room's send is under way", async () => {
    const fake = db();
    fake.rows("application_invites").push({
      id: "inv-77",
      token: roomApplicationToken("77"),
      room_id: R_AVAILABLE,
      property_id: NJ,
      status: "sent",
      expires_at: "2026-12-15T00:00:00Z",
      claimed_at: "2026-12-08T14:59:50Z",
      website_application_id: "77",
      created_at: "2026-12-08T14:59:00Z",
    });
    const send = fakeSend(fake);
    const res = await completeRoomApplication(
      fake.client(),
      body({ room_id: R_SOON, start_date: "2026-12-20" }),
      deps(send),
    );
    expect(res.httpStatus).toBe(409);
    expect(res.body).toMatchObject({ status: "in_progress" });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("which completions are room picks", () => {
  it.each([
    [{ room_id: R_AVAILABLE }, true],
    [{ room_id: R_AVAILABLE, token: null }, true],
    [{ room_id: R_AVAILABLE, token: "" }, true],
    [{ room_id: R_AVAILABLE, token: "abc" }, false],
    [{ token: "abc" }, false],
    [{ room_id: "" }, false],
    [null, false],
  ])("%j → %s", (b, expected) => {
    expect(isRoomApplicationBody(b)).toBe(expected);
  });
});

describe("first month", () => {
  it.each([
    ["2027-01-01", undefined],
    ["2027-01-02", "1766.13"],
    ["2027-01-03", "1707.26"],
    ["2027-01-04", "1648.39"],
    ["2026-12-31", "58.87"],
    ["2027-02-15", "912.50"],
  ])("moving in on %s prorates to %s", async (start, prorated) => {
    const fake = db();
    const send = fakeSend(fake);
    await completeRoomApplication(
      fake.client(),
      body({ start_date: start, end_date: "2027-08-01" }),
      deps(send),
    );
    expect(send.mock.calls[0][0].proRateRent).toBe(prorated);
  });
});

describe("one room, one applicant (second review)", () => {
  const other = { website_application_id: 88, email: "sam@example.com", full_name: "Sam Second" };

  it("two applications picking the same room at the same moment: one agreement", async () => {
    const fake = db();
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const send = fakeSend(fake, { gate });
    const first = completeRoomApplication(fake.client(), body(), deps(send));
    const second = completeRoomApplication(fake.client(), body(other), deps(send));
    await new Promise((r) => setTimeout(r, 30));
    open();
    const results = await Promise.all([first, second]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.body.status).sort()).toEqual(["room_unavailable", "sent"]);
    expect(fake.rows("application_invites").filter((i) => i.status === "sent")).toHaveLength(0);
  });

  it("a failed send frees the room for the next applicant", async () => {
    const fake = db();
    const send = vi.fn(async () => ({ ok: false as const, error: "Outlook said no" }));
    const first = await completeRoomApplication(fake.client(), body(), { send, now: () => NOW, today: () => TODAY });
    expect(first.body).toMatchObject({ status: "send_failed" });
    expect(fake.rows("application_invites")[0]).toMatchObject({ status: "expired" });
    expect((await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id)).toContain(R_AVAILABLE);

    const ok = fakeSend(fake);
    const second = await completeRoomApplication(fake.client(), body(other), deps(ok));
    expect(second.body).toMatchObject({ ok: true, status: "sent" });
  });

  it("answers a retryable 503 when the application lookup fails", async () => {
    const fake = db();
    const send = fakeSend(fake);
    await completeRoomApplication(fake.client(), body(), deps(send));
    fake.failNext["application_invites:select"] = "connection reset";
    const res = await completeRoomApplication(fake.client(), body(), deps(send));
    expect(res.httpStatus).toBe(503);
    expect(res.body).toMatchObject({ status: "unavailable" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a send that died long ago no longer blocks the application from another room", async () => {
    const fake = db();
    fake.rows("application_invites").push({
      id: "inv-77",
      token: roomApplicationToken("77"),
      room_id: R_AVAILABLE,
      property_id: NJ,
      applicant_email: "jamie@example.com",
      status: "sent",
      room_pick: true,
      expires_at: "2026-12-20T00:00:00Z",
      claimed_at: "2026-12-08T14:40:00Z",
      agreement_request_id: null,
      website_application_id: "77",
      created_at: "2026-12-08T14:39:00Z",
    });
    const send = fakeSend(fake);
    const res = await completeRoomApplication(
      fake.client(),
      body({ room_id: R_SOON, start_date: "2026-12-20" }),
      deps(send),
    );
    expect(res.body).toMatchObject({ ok: true, status: "sent" });
    expect(send.mock.calls[0][0]).toMatchObject({ roomId: R_SOON });
    expect(fake.rows("application_invites")).toHaveLength(1);
  });

  it("a send that died after the email went out keeps the application on that room", async () => {
    const fake = db();
    fake.rows("application_invites").push({
      id: "inv-77",
      token: roomApplicationToken("77"),
      room_id: R_AVAILABLE,
      property_id: NJ,
      applicant_email: "jamie@example.com",
      status: "sent",
      room_pick: true,
      expires_at: "2026-12-20T00:00:00Z",
      claimed_at: "2026-12-08T14:40:00Z",
      agreement_request_id: null,
      website_application_id: "77",
      created_at: "2026-12-08T14:39:00Z",
    });
    fake.rows("agreement_requests").push({
      id: "req-early",
      room_id: R_AVAILABLE,
      recipient_email: "jamie@example.com",
      status: "pending",
      expires_at: "2026-12-10T14:41:00Z",
      created_at: "2026-12-08T14:41:00Z",
    });
    const send = fakeSend(fake);
    const res = await completeRoomApplication(
      fake.client(),
      body({ room_id: R_SOON, start_date: "2026-12-20" }),
      deps(send),
    );
    expect(res.httpStatus).toBe(400);
    expect(res.body).toMatchObject({ status: "invalid_request" });
    expect(send).not.toHaveBeenCalled();
    expect(fake.rows("application_invites")[0]).toMatchObject({ status: "used", agreement_request_id: "req-early" });
  });

  it("signed agreements never hide a room still in Inventory, old or current", async () => {
    const fake = db();
    const signed = (leaseEndDate: string) => ({
      id: `req-${leaseEndDate}`,
      room_id: R_AVAILABLE,
      status: "signed",
      expires_at: "2026-09-03T00:00:00Z",
      signed_at: "2026-09-01T00:00:00Z",
      input: { leaseStartDate: "2026-09-05", leaseEndDate },
      assigned_tenancy_id: null,
    });
    fake.rows("agreement_requests").push(signed("2026-12-05"));
    let ids = (await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id);
    expect(ids).toContain(R_AVAILABLE);

    // A lease still running (not booked into the portal) doesn't either: the
    // room is in Inventory, so it's on offer until the team takes it out.
    fake.rows("agreement_requests").push(signed("2027-03-05"));
    ids = (await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id);
    expect(ids).toContain(R_AVAILABLE);
  });

  it("checks more rooms than one query can carry", async () => {
    const fake = db();
    const many = Array.from({ length: 130 }, (_, i) =>
      room(`44444444-4444-4444-8444-${String(i).padStart(12, "0")}`, NJ, { room_number: `Room ${i + 10}` }),
    );
    fake.rows("rooms").push(...many);
    fake.rows("application_invites").push({
      id: "inv-x",
      room_id: many[120].id,
      status: "sent",
      room_pick: true,
      expires_at: "2026-12-20T00:00:00Z",
    });
    const ids = (await listApplicationRooms(fake.client(), TODAY, NOW)).map((r) => r.room_id);
    expect(ids).toContain(many[0].id);
    expect(ids).not.toContain(many[120].id);
  });
});

describe("a room pick holds its room only while the agreement goes out (review, 14 Dec)", () => {
  const MIN = 60_000;
  const later = new Date(NOW.getTime() + 31 * MIN);
  const other = { website_application_id: 88, email: "sam@example.com", full_name: "Sam Second" };
  const listed = async (fake: InstanceType<typeof FakeDb>, at: Date) =>
    (await listApplicationRooms(fake.client(), TODAY, at)).map((r) => r.room_id);

  it("holds the room for 30 minutes, not the 14 days of a team link", async () => {
    const fake = db();
    await completeRoomApplication(fake.client(), body(), deps(fakeSend(fake)));
    expect(fake.rows("application_invites")[0].expires_at).toBe(new Date(NOW.getTime() + 30 * MIN).toISOString());
  });

  it("a crash mid-send keeps the room only until the hold runs out, then the next applicant gets it", async () => {
    const fake = db();
    const crash = vi.fn(async () => {
      throw new Error("socket hang up");
    });
    const res = await completeRoomApplication(fake.client(), body(), { send: crash, now: () => NOW, today: () => TODAY });
    expect(res.httpStatus).toBe(503);
    expect(res.body).toMatchObject({ ok: false, status: "unavailable" });
    // Whether the email left is unknown, so the claimed invite keeps the room for now.
    expect(fake.rows("application_invites")[0]).toMatchObject({ status: "sent" });
    expect(await listed(fake, NOW)).not.toContain(R_AVAILABLE);

    expect(await listed(fake, later)).toContain(R_AVAILABLE);
    const second = await completeRoomApplication(fake.client(), body(other), {
      send: fakeSend(fake),
      now: () => later,
      today: () => TODAY,
    });
    expect(second.body).toMatchObject({ ok: true, status: "sent" });
  });

  it("the daily sweep expires a pick stuck mid-send that sent nothing", async () => {
    const fake = db();
    const crash = vi.fn(async () => {
      throw new Error("timeout");
    });
    await completeRoomApplication(fake.client(), body(), { send: crash, now: () => NOW, today: () => TODAY });
    expect(await retryDepositRequestEmails(fake.client(), later)).toMatchObject({ expired: 1 });
    expect(fake.rows("application_invites")[0]).toMatchObject({ status: "expired", claimed_at: null });
  });

  it("the daily sweep ties a pick stuck after its email went out to that agreement", async () => {
    const fake = db();
    const sent = fakeSend(fake);
    const sendThenCrash = vi.fn(async (input: Record<string, unknown>) => {
      await sent(input);
      throw new Error("timeout after the email");
    });
    await completeRoomApplication(fake.client(), body(), { send: sendThenCrash, now: () => NOW, today: () => TODAY });
    await retryDepositRequestEmails(fake.client(), later);
    expect(fake.rows("application_invites")[0]).toMatchObject({ status: "used", agreement_request_id: "req-1" });
  });
});

describe("New York safety net on links the team sent", () => {
  it("won't send the branded agreement for a unit set as New Jersey whose address is in New York", async () => {
    const fake = db();
    const token = "x".repeat(43);
    fake.rows("application_invites").push({
      id: "inv-ny",
      token,
      property_id: NY_UNFLAGGED,
      room_id: R_NY_UNFLAGGED,
      applicant_email: "jamie@example.com",
      rent: 1825,
      security_deposit: 1825,
      status: "sent",
      room_pick: false,
      expires_at: "2026-12-20T00:00:00Z",
      claimed_at: null,
      website_application_id: null,
    });
    const send = fakeSend(fake);
    const { room_id: _room, ...rest } = body();
    void _room;
    const res = await completeInvite(fake.client(), { ...rest, token }, deps(send));
    expect(res.httpStatus).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });
});
