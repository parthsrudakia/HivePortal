import { describe, expect, it } from "vitest";
import { bankIsCurrent, heldText, reminderRunOn, uploadFirstText } from "./rent-reminder-schedule";

describe("reminderRunOn", () => {
  it("runs on the last day, 2nd, 4th, 8th, 11th and 15th, with a second try the day after the follow-ups", () => {
    const days = Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`);
    const runs = days.flatMap((d) => {
      const r = reminderRunOn(d);
      return r ? [`${Number(d.slice(8))}:${r.followUpDay ?? "month end"}${r.retry ? " retry" : ""}`] : [];
    });
    expect(runs).toEqual([
      "2:2", "3:2 retry", "4:4", "5:4 retry", "8:8", "9:8 retry", "11:11", "12:11 retry", "15:15", "16:15 retry",
      "31:month end",
    ]);
  });

  it("knows the last day of short months", () => {
    expect(reminderRunOn("2027-02-28")).toEqual({ followUpDay: null, retry: false });
    expect(reminderRunOn("2028-02-28")).toBeNull();
    expect(reminderRunOn("2028-02-29")).toEqual({ followUpDay: null, retry: false });
  });
});

it("bankIsCurrent: the statement has to reach yesterday", () => {
  expect(bankIsCurrent("2026-12-31", "2027-01-01")).toBe(true);
  expect(bankIsCurrent("2027-01-01", "2027-01-01")).toBe(true);
  expect(bankIsCurrent("2026-12-30", "2027-01-01")).toBe(false);
  expect(bankIsCurrent(null, "2027-01-01")).toBe(false);
});

describe("what the operators are told", () => {
  const held = (day: string, till: string | null) => heldText(day, till, reminderRunOn(day)!);

  it("in the morning, while there is time", () => {
    expect(uploadFirstText("2027-01-02", "2026-12-29")).toBe(
      "Rent reminders go out at 11 AM ET today. The last bank statement stops at Dec 29, so please upload a new one before then.\n\n" +
        "Without it they'll wait, so nobody who already paid gets one.",
    );
  });

  it("held on its own day: it tries again tomorrow", () => {
    expect(held("2027-01-02", "2026-12-29")).toBe(
      "Rent reminders are on hold. The last bank statement stops at Dec 29, so people who already paid could still look unpaid.\n\n" +
        "Upload a new one that includes Jan 2 before 11 AM ET tomorrow and they'll go out then.",
    );
  });

  it.each([
    ["2026-12-31", "Jan 2"],
    ["2027-01-03", "Jan 4"],
    ["2027-01-05", "Jan 8"],
    ["2027-01-09", "Jan 11"],
    ["2027-01-12", "Jan 15"],
    ["2027-01-16", "Jan 31"],
  ])("no try left on %s: points to %s", (day, next) => {
    expect(held(day, null)).toBe(
      "Rent reminders are on hold. No bank statement has been uploaded yet, so people who already paid could still look unpaid.\n\n" +
        `The next ones are on ${next}. Upload a new one that morning, before 11 AM ET.`,
    );
  });
});
