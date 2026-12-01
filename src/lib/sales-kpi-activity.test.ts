import { describe, expect, it } from "vitest";
import { SalesActivityPayloadSchema } from "./sales-kpis";
import { messageRef, toMessageRows, toThreadRows } from "./sales-kpi-activity";

const NOW = "2026-12-05T17:00:00.000Z";

const payload = (overrides: Record<string, unknown> = {}) => ({
  account_name: "  Sample   Agent ",
  agent: "Bot",
  platform: "ExampleListings",
  threads: [
    {
      thread_id: "conv-1",
      lead: "Jordan",
      address: "Sample St",
      rejected: true,
      messages: [
        { id: "m-1", direction: "in", sent_at: "2026-12-01T10:00:00-05:00", text: "Is this still available?" },
        { direction: "out", sent_at: "2026-12-01T11:00:00-05:00", text: "Yes it is." },
      ],
    },
  ],
  ...overrides,
});

describe("SalesActivityPayloadSchema", () => {
  it("accepts conversations and refuses a payload with nothing in it", () => {
    expect(SalesActivityPayloadSchema.safeParse(payload()).success).toBe(true);
    expect(SalesActivityPayloadSchema.safeParse(payload({ threads: [] })).success).toBe(false);
  });

  it("refuses the same conversation twice and a time with no offset", () => {
    const t = payload().threads[0];
    expect(SalesActivityPayloadSchema.safeParse(payload({ threads: [t, t] })).success).toBe(false);
    const naive = { ...t, messages: [{ direction: "in", sent_at: "2026-12-01T10:00:00", text: "hi" }] };
    expect(SalesActivityPayloadSchema.safeParse(payload({ threads: [naive] })).success).toBe(false);
  });

  it("refuses totals smuggled in beside the raw activity", () => {
    expect(SalesActivityPayloadSchema.safeParse(payload({ days: [{ date: "2026-12-01", leads: 3 }] })).success).toBe(false);
  });
});

describe("storage rows", () => {
  const parsed = SalesActivityPayloadSchema.parse(payload());

  it("keys a conversation by account, platform, agent and the site's reference", () => {
    expect(toThreadRows(parsed, NOW)).toEqual([
      {
        account_key: "sample agent",
        account_name: "Sample Agent",
        platform: "ExampleListings",
        agent: "bot",
        thread_ref: "conv-1",
        lead: "Jordan",
        lead_ref: null,
        address: "Sample St",
        ad_ref: null,
        unit: null,
        unit_style: null,
        rejected_at: NOW,
        updated_at: NOW,
      },
    ]);
  });

  it("uses the site's message id, or a stable hash when there is none", () => {
    const [withId, without] = parsed.threads![0].messages;
    expect(messageRef(withId)).toBe("m-1");
    expect(messageRef(without)).toMatch(/^h:[0-9a-f]{40}$/);
    // The same moment written in another offset is the same message.
    expect(messageRef({ ...without, sent_at: "2026-12-01T16:00:00Z" })).toBe(messageRef(without));
    expect(messageRef({ ...without, text: "Yes it is!" })).not.toBe(messageRef(without));
  });

  it("stores each message once even when the agent repeats it", () => {
    const messages = parsed.threads![0].messages;
    const rows = toMessageRows("thread-uuid", [...messages, ...messages]);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual({
      thread_id: "thread-uuid",
      message_ref: messageRef(messages[1]),
      direction: "out",
      sent_at: "2026-12-01T16:00:00.000Z",
      body: "Yes it is.",
      is_auto: false,
      time_approx: false,
    });
  });
});
