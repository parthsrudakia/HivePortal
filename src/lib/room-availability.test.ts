import { describe, expect, it } from "vitest";
import { isStaleVacancyDate, planAvailableFromEdit } from "./room-availability";

const today = "2026-12-02";

describe("isStaleVacancyDate", () => {
  it("only a future date is stale", () => {
    expect(isStaleVacancyDate("2027-01-01", today)).toBe(true);
    expect(isStaleVacancyDate(today, today)).toBe(false);
    expect(isStaleVacancyDate("2026-11-01", today)).toBe(false);
    expect(isStaleVacancyDate(null, today)).toBe(false);
  });
});

describe("planAvailableFromEdit", () => {
  const staying = {
    start_date: "2026-11-15",
    move_out_date: null,
    tenantName: "Sam Example",
  };
  const leaving = { ...staying, move_out_date: "2026-12-31" };

  it("changes only the room when nobody lives there", () => {
    expect(
      planAvailableFromEdit({
        value: "2027-01-01",
        today,
        active: null,
        upcomingStart: null,
      }),
    ).toEqual({ kind: "room_only" });
  });

  it("schedules the move-out of a tenant who has none", () => {
    expect(
      planAvailableFromEdit({
        value: "2027-01-01",
        today,
        active: staying,
        upcomingStart: null,
      }),
    ).toEqual({ kind: "sync", moveOutDate: "2026-12-31" });
  });

  it("clearing the date cancels a scheduled move-out", () => {
    expect(
      planAvailableFromEdit({
        value: null,
        today,
        active: leaving,
        upcomingStart: null,
      }),
    ).toEqual({ kind: "sync", moveOutDate: null });
    expect(
      planAvailableFromEdit({
        value: null,
        today,
        active: staying,
        upcomingStart: null,
      }),
    ).toEqual({ kind: "room_only" });
  });

  it("moves an existing move-out with the room's date", () => {
    expect(
      planAvailableFromEdit({
        value: "2027-02-01",
        today,
        active: leaving,
        upcomingStart: null,
      }),
    ).toEqual({ kind: "sync", moveOutDate: "2027-01-31" });
    expect(
      planAvailableFromEdit({
        value: "2027-01-01",
        today,
        active: leaving,
        upcomingStart: null,
      }),
    ).toEqual({ kind: "room_only" });
  });

  it("refuses a date while the tenant is still in the room", () => {
    expect(
      planAvailableFromEdit({
        value: today,
        today,
        active: staying,
        upcomingStart: null,
      }).kind,
    ).toBe("error");
  });

  it("refuses a move-out that overlaps the next move-in", () => {
    expect(
      planAvailableFromEdit({
        value: "2027-01-10",
        today,
        active: staying,
        upcomingStart: "2027-01-05",
      }).kind,
    ).toBe("error");
  });
});
