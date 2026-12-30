import { describe, expect, it } from "vitest";
import {
  deriveKpis,
  easternDay,
  handoffPhones,
  mentionsPhone,
  type ActivityMessage,
  type ActivityThread,
} from "./sales-kpi-derive";

const PHONES = ["2015550100"];
const NOW = new Date("2026-12-05T17:00:00Z");

function thread(id: string, overrides: Partial<ActivityThread> = {}): ActivityThread {
  return {
    id,
    account_key: "sample",
    account_name: "Sample",
    platform: "ExampleListings",
    agent: "bot",
    lead: `Lead ${id}`,
    address: "Sample St",
    ad_ref: null,
    unit: null,
    unit_style: null,
    rejected_at: null,
    ...overrides,
  };
}

const msg = (thread_id: string, direction: "in" | "out", sent_at: string, body = "hi", is_auto = false): ActivityMessage => ({
  thread_id,
  direction,
  sent_at,
  body,
  is_auto,
});

const derive = (threads: ActivityThread[], messages: ActivityMessage[]) =>
  deriveKpis(threads, messages, { now: NOW, phones: PHONES });

describe("helpers", () => {
  it("dates a moment in Eastern time", () => {
    // 03:30 UTC is still the evening before in New York.
    expect(easternDay(Date.parse("2026-12-02T03:30:00Z"))).toBe("2026-12-01");
    expect(easternDay(Date.parse("2026-12-02T05:30:00Z"))).toBe("2026-12-02");
  });

  it("reads handoff numbers and finds them however they are written", () => {
    expect(handoffPhones("+1 (201) 555-0100, 201.555.0111")).toEqual(["2015550100", "2015550111"]);
    expect(handoffPhones(undefined)).toEqual([]);
    expect(mentionsPhone("Call Vinny at (201) 555-0100 please", PHONES)).toBe(true);
    expect(mentionsPhone("his number is 201 555 0100", PHONES)).toBe(true);
    expect(mentionsPhone("+1-201-555-0100", PHONES)).toBe(true);
    expect(mentionsPhone("call 201 555 0199", PHONES)).toBe(false);
    for (const written of [
      "2015550100",
      "201-555-0100",
      "201.555.0100",
      "201 555 0100",
      "(201)555-0100",
      "(201) 555 - 0100",
      "201/555/0100",
      "201_555_0100",
      "201–555–0100",
      "201 · 555 · 0100",
      "+12015550100",
      "+1 201 555 0100",
      "1-201-555-0100",
      "001 201 555 0100",
      "tel:+1-201-555-0100",
      "2 0 1 5 5 5 0 1 0 0",
      "2-0-1-5-5-5-0-1-0-0",
      "201\u00a0555\u00a00100",
      "201\n555\n0100",
      "２０１５５５０１００",
      "two zero one five five five zero one zero zero",
      "Two Oh One, five five five, oh one oh oh",
      "201 triple five 01 double zero",
      "two-oh-one 555 0100",
      "2 o 1 555 o 1 o o",
      "201 five5five 0100".replace("five5five", "five 5 five"),
      "area code 201, then 555, then 0100",
    ])
      expect(mentionsPhone(`Please text Vinny: ${written} to book a viewing`, PHONES), written).toBe(true);
    // Near misses and ordinary sentences stay out.
    for (const written of [
      "201-555-0101",
      "555-0100",
      "201 555 010",
      "0100 555 201",
      "one of the two rooms is free, oh and it has a window",
      "room 201 is $555 a week",
    ])
      expect(mentionsPhone(written, PHONES), written).toBe(false);
    expect(mentionsPhone("call (201) 555-0100", [])).toBe(false);
  });
});

describe("deriveKpis", () => {
  it("counts a lead once, on the Eastern day of the renter's first message", () => {
    const { days } = derive(
      [thread("a")],
      [
        msg("a", "in", "2026-12-02T03:30:00Z"),
        msg("a", "in", "2026-12-03T15:00:00Z"),
      ],
    );
    expect(days.map((d) => [d.day, d.leads])).toEqual([["2026-12-01", 1]]);
  });

  it("ignores threads with no renter message and threads from before measurement began", () => {
    const { days, streams } = derive(
      [thread("ours"), thread("old")],
      [msg("ours", "out", "2026-12-01T15:00:00Z"), msg("old", "in", "2026-11-20T15:00:00Z")],
    );
    expect(days.reduce((n, d) => n + d.leads, 0)).toBe(0);
    expect(streams[0].waiting_on_us).toEqual([]);
  });

  it("times the first reply and skips the automatic one", () => {
    const { days } = derive(
      [thread("a"), thread("b")],
      [
        msg("a", "in", "2026-12-01T15:00:00Z"),
        msg("a", "out", "2026-12-01T15:00:05Z", "Thanks, we'll be in touch", true),
        msg("a", "out", "2026-12-01T17:00:00Z"),
        // Never answered: left out of the average.
        msg("b", "in", "2026-12-01T16:00:00Z"),
        msg("b", "out", "2026-12-01T16:00:05Z", "auto", true),
      ],
    );
    expect(days[0]).toMatchObject({ leads: 2, first_reply_hours: 2, replies_sent: 1, never_answered: 1 });
  });

  it("counts a date-only message on its day but leaves it out of reply timing", () => {
    const { days } = derive(
      [thread("a"), thread("b")],
      [
        { ...msg("a", "in", "2026-12-01T17:00:00Z"), time_approx: true },
        msg("a", "out", "2026-12-01T17:00:01Z"),
        msg("b", "in", "2026-12-01T15:00:00Z"),
        msg("b", "out", "2026-12-01T18:00:00Z"),
      ],
    );
    expect(days[0]).toMatchObject({ leads: 2, first_reply_hours: 3, replies_sent: 2, never_answered: 0 });
  });

  it("counts replies on the day they were sent, even with no new lead that day", () => {
    const { days } = derive(
      [thread("a")],
      [
        msg("a", "in", "2026-12-01T15:00:00Z"),
        msg("a", "out", "2026-12-01T16:00:00Z"),
        msg("a", "in", "2026-12-03T15:00:00Z"),
        msg("a", "out", "2026-12-03T16:00:00Z"),
        msg("a", "out", "2026-12-03T16:05:00Z"),
      ],
    );
    expect(days.map((d) => [d.day, d.leads, d.replies_sent])).toEqual([
      ["2026-12-01", 1, 1],
      ["2026-12-03", 0, 2],
    ]);
  });

  it("books a handoff to the day the lead arrived", () => {
    const { days } = derive(
      [thread("a")],
      [
        msg("a", "in", "2026-12-01T15:00:00Z"),
        msg("a", "out", "2026-12-03T15:00:00Z", "Text Vinny on 201-555-0100"),
      ],
    );
    expect(days.find((d) => d.day === "2026-12-01")).toMatchObject({ handoffs: 1 });
    expect(days.find((d) => d.day === "2026-12-03")).toMatchObject({ leads: 0, handoffs: 0 });
  });

  it("does not count the renter quoting the number as a handoff", () => {
    const { days } = derive([thread("a")], [msg("a", "in", "2026-12-01T15:00:00Z", "is 201-555-0100 the right number?")]);
    expect(days[0].handoffs).toBe(0);
  });

  it("counts a follow-up only after a day of silence on our own message", () => {
    const { days } = derive(
      [thread("quick"), thread("chased"), thread("answered")],
      [
        msg("quick", "in", "2026-12-01T15:00:00Z"),
        msg("quick", "out", "2026-12-01T16:00:00Z"),
        msg("quick", "out", "2026-12-01T16:10:00Z"),
        msg("chased", "in", "2026-12-01T15:00:00Z"),
        msg("chased", "out", "2026-12-01T16:00:00Z"),
        msg("chased", "out", "2026-12-02T18:00:00Z"),
        // The renter wrote in between, so the second message is a reply.
        msg("answered", "in", "2026-12-01T15:00:00Z"),
        msg("answered", "out", "2026-12-01T16:00:00Z"),
        msg("answered", "in", "2026-12-02T10:00:00Z"),
        msg("answered", "out", "2026-12-02T18:00:00Z"),
      ],
    );
    expect(days.find((d) => d.day === "2026-12-01")).toMatchObject({ leads: 3, followed_up: 1 });
  });

  it("sets rejected leads aside from never answered, followed up and waiting on us", () => {
    const { days, streams } = derive(
      [thread("r", { rejected_at: "2026-12-02T00:00:00Z" }), thread("w")],
      [msg("r", "in", "2026-12-01T15:00:00Z"), msg("w", "in", "2026-12-01T15:00:00Z")],
    );
    expect(days[0]).toMatchObject({ leads: 2, rejected: 1, never_answered: 1 });
    expect(streams[0].waiting_on_us).toHaveLength(1);
    expect(streams[0].never_answered_leads).toHaveLength(1);
  });

  it("lists who is waiting on us, longest first, with the thread to open", () => {
    const { streams } = derive(
      [thread("old"), thread("new"), thread("done")],
      [
        msg("old", "in", "2026-12-01T17:00:00Z"),
        msg("new", "in", "2026-12-04T17:00:00Z"),
        msg("new", "out", "2026-12-04T18:00:00Z"),
        msg("new", "in", "2026-12-05T05:00:00Z"),
        msg("done", "in", "2026-12-02T17:00:00Z"),
        msg("done", "out", "2026-12-02T18:00:00Z"),
      ],
    );
    expect(streams[0].waiting_on_us).toEqual([
      expect.objectContaining({ lead: "Lead old", days_waiting: 4, thread_id: "old" }),
      expect.objectContaining({ lead: "Lead new", days_waiting: 0.5, thread_id: "new" }),
    ]);
  });

  it("does not keep a renter waiting on us after we gave them Vinny's number", () => {
    const { days, streams } = derive(
      [thread("h")],
      [
        msg("h", "in", "2026-12-01T15:00:00Z"),
        msg("h", "out", "2026-12-01T16:00:00Z", "Please reach out to Vinny at 201-555-0100 to tour"),
        msg("h", "in", "2026-12-01T16:15:00Z", "thank you, I'll send him a message now"),
      ],
    );
    expect(days[0]).toMatchObject({ leads: 1, handoffs: 1, never_answered: 0 });
    expect(streams[0].waiting_on_us).toEqual([]);
  });

  describe("a renter who only signed off", () => {
    const waitingAfter = (...said: string[]) =>
      (derive(
        [thread("s", { account_name: "Bodhi" })],
        [
          msg("s", "in", "2026-12-01T15:00:00Z", "Is it free from February?"),
          msg("s", "out", "2026-12-01T16:00:00Z", "Not yet, please check with me a month before your move-in date"),
          ...said.map((body, i) => msg("s", "in", `2026-12-01T17:0${i}:00Z`, body)),
        ],
      ).streams[0].waiting_on_us as unknown[]).length === 1;

    it.each([
      "Okay ty",
      "Got it thank you. I’ll get back to you!",
      "Sounds good",
      "Sounds good, thanks so much!",
      "ok 👍",
      "👍",
      "Perfect, thank you Bodhi",
      "No problem, have a great day",
    ])("is not waiting on us: %s", (body) => expect(waitingAfter(body)).toBe(false));

    it.each([
      "Sounds good, when can I see it?",
      "Yes that works, though I'll move out on 24th May",
      "Thanks! I can do Saturday at 5",
      "Okay I work at Vibe Credit Union, my Instagram is @fred",
      "I am planning to stay for more than 6 months",
      "Thank you, is there a deposit",
      "That works",
      "Yes",
    ])("is still waiting on us: %s", (body) => expect(waitingAfter(body)).toBe(true));

    it("is still waiting when an answer came just before the thanks", () => {
      expect(waitingAfter("I can move in on Jan 1 and stay a year", "Thank you!")).toBe(true);
    });

    it("is still waiting when we never replied at all", () => {
      const { streams } = derive([thread("n")], [msg("n", "in", "2026-12-01T15:00:00Z", "Thank you")]);
      expect(streams[0].waiting_on_us).toHaveLength(1);
      expect(streams[0].never_answered_leads).toHaveLength(1);
    });
  });

  it("counts a renter answered in another thread on the same account as answered", () => {
    const { days, streams } = derive(
      [thread("main", { lead: "Kim Lee" }), thread("second", { lead: "kim  LEE", address: "Other Ave" })],
      [
        msg("main", "in", "2026-12-01T15:00:00Z"),
        msg("main", "out", "2026-12-01T16:00:00Z"),
        // The renter asks about a second ad; we answer in the first conversation.
        msg("second", "in", "2026-12-02T15:00:00Z"),
        msg("main", "out", "2026-12-02T16:00:00Z", "Yes, that one is free too"),
      ],
    );
    expect(days.map((d) => d.never_answered)).toEqual([0, 0]);
    expect(days.map((d) => d.leads)).toEqual([1, 1]);
    expect(streams[0].waiting_on_us).toEqual([]);
    expect(streams[0].never_answered_leads).toEqual([]);
  });

  it("treats a renter handed off in another thread as handled", () => {
    const { streams } = derive(
      [thread("main", { lead: "Kim Lee" }), thread("second", { lead: "Kim Lee" })],
      [
        msg("main", "in", "2026-12-01T15:00:00Z"),
        msg("main", "out", "2026-12-01T16:00:00Z", "Text Vinny at 201 555 0100"),
        msg("second", "in", "2026-12-03T15:00:00Z"),
      ],
    );
    expect(streams[0].waiting_on_us).toEqual([]);
    expect(streams[0].never_answered_leads).toEqual([]);
  });

  it("still lists a renter whose only reply elsewhere came before their new message", () => {
    const { days, streams } = derive(
      [thread("old", { lead: "Kim Lee" }), thread("new", { lead: "Kim Lee" })],
      [
        msg("old", "in", "2026-12-01T15:00:00Z"),
        msg("old", "out", "2026-12-01T16:00:00Z"),
        msg("new", "in", "2026-12-03T15:00:00Z"),
      ],
    );
    expect(days.find((d) => d.day === "2026-12-03")).toMatchObject({ never_answered: 1 });
    expect(streams[0].never_answered_leads).toEqual([expect.objectContaining({ thread_id: "new" })]);
    expect(streams[0].waiting_on_us).toEqual([expect.objectContaining({ thread_id: "new" })]);
  });

  it("does not match a renter across accounts, nor different renters", () => {
    const { streams } = derive(
      [
        thread("a", { lead: "Kim Lee" }),
        thread("b", { lead: "Kim Lee", account_key: "second", account_name: "Second" }),
        thread("c", { lead: "Sam Roe" }),
      ],
      [
        msg("a", "in", "2026-12-01T15:00:00Z"),
        msg("a", "out", "2026-12-01T16:00:00Z"),
        msg("b", "in", "2026-12-01T15:00:00Z"),
        msg("c", "in", "2026-12-01T15:00:00Z"),
      ],
    );
    const second = streams.find((s) => s.account_key === "second")!;
    const sample = streams.find((s) => s.account_key === "sample")!;
    expect(second.never_answered_leads).toEqual([expect.objectContaining({ thread_id: "b" })]);
    expect(sample.never_answered_leads).toEqual([expect.objectContaining({ thread_id: "c" })]);
  });

  it("compares days when the renter's message shows only a date", () => {
    const { streams } = derive(
      [thread("main", { lead: "Kim Lee" }), thread("second", { lead: "Kim Lee" })],
      [
        msg("main", "in", "2026-12-01T15:00:00Z"),
        // Placeholder noon; the reply that morning still answers it.
        { ...msg("second", "in", "2026-12-02T17:00:00Z"), time_approx: true },
        msg("main", "out", "2026-12-02T14:00:00Z"),
      ],
    );
    expect(streams[0].never_answered_leads).toEqual([]);
    expect(streams[0].waiting_on_us).toEqual([]);
  });

  it("splits leads by address and unit, and keeps accounts apart", () => {
    const { days } = derive(
      [
        thread("a", { unit: "Room 1" }),
        thread("b", { unit: "Room 1" }),
        thread("c", { address: "Other Ave" }),
        thread("d", { address: null }),
        thread("e", { account_key: "second", account_name: "Second" }),
      ],
      ["a", "b", "c", "d", "e"].map((id) => msg(id, "in", "2026-12-01T15:00:00Z")),
    );
    const first = days.find((d) => d.account_key === "sample")!;
    expect(first.leads).toBe(4);
    expect(first.leads_by_address).toEqual([
      { address: "Sample St", unit: "Room 1", leads: 2, handoffs: 0, rejected: 0 },
      { address: "Other Ave", leads: 1, handoffs: 0, rejected: 0 },
    ]);
    expect(days.find((d) => d.account_key === "second")!.leads).toBe(1);
  });

  it("gives the same numbers whatever order the activity arrives in", () => {
    const threads = [thread("a"), thread("b")];
    const messages = [
      msg("a", "in", "2026-12-01T15:00:00Z"),
      msg("a", "out", "2026-12-01T17:00:00Z", "201 555 0100"),
      msg("b", "in", "2026-12-02T15:00:00Z"),
    ];
    expect(derive([...threads].reverse(), [...messages].reverse()).days).toEqual(derive(threads, messages).days);
  });
});
