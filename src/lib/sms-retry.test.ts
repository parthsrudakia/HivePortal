import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const logged: { status: string; error: string | null }[] = [];
vi.mock("@/lib/sms-log", () => ({
  logSms: async (e: { status: string; error?: string | null }) => {
    logged.push({ status: e.status, error: e.error ?? null });
  },
}));
// No real waiting between attempts.
vi.mock("@/lib/send-retry", async (orig) => {
  const real = await orig<typeof import("@/lib/send-retry")>();
  return {
    ...real,
    withSendRetry: (
      fn: () => Promise<unknown>,
      opts: Parameters<typeof real.withSendRetry>[1],
    ) =>
      real.withSendRetry(fn, {
        ...opts,
        sleep: async () => {},
        budget: { reserve: () => true },
      }),
  };
});

import { sendSms } from "@/lib/sms";

const ENV = ["ZOOM_ACCOUNT_ID", "ZOOM_CLIENT_ID", "ZOOM_CLIENT_SECRET", "ZOOM_SMS_FROM"];
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

/** Fakes Zoom: the token call always works, SMS posts answer from `replies`. */
function zoom(replies: (number | Error)[]) {
  let posts = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    if (String(url).includes("/oauth/token")) {
      return json(200, { access_token: "t", expires_in: 3600 });
    }
    const reply = replies[Math.min(posts++, replies.length - 1)];
    if (reply instanceof Error) throw reply;
    return json(reply, {});
  });
  return () => posts;
}

describe("sendSms retry", () => {
  beforeEach(() => {
    logged.length = 0;
    for (const k of ENV) process.env[k] = k === "ZOOM_SMS_FROM" ? "+13325550100" : "x";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const k of ENV) delete process.env[k];
  });

  it("retries twice and sends on the third attempt", async () => {
    const posts = zoom([503, new TypeError("fetch failed"), 201]);
    const r = await sendSms("609-555-0141", "hi", { retry: true });
    expect(r).toEqual({ ok: true });
    expect(posts()).toBe(3);
    expect(logged).toEqual([{ status: "sent", error: null }]);
  });

  it("gives up after three attempts and logs one failure", async () => {
    const posts = zoom([503]);
    const r = await sendSms("609-555-0141", "hi", { retry: true });
    expect(r.ok).toBe(false);
    expect(posts()).toBe(3);
    expect(logged).toHaveLength(1);
    expect(logged[0].error).toMatch(/Zoom SMS failed \(503\).*after 3 attempts/);
  });

  it("does not retry a refusal", async () => {
    const posts = zoom([400]);
    const r = await sendSms("609-555-0141", "hi", { retry: true });
    expect(r.ok).toBe(false);
    expect(posts()).toBe(1);
  });

  it("sends once when retry is not asked for", async () => {
    const posts = zoom([503]);
    const r = await sendSms("609-555-0141", "hi");
    expect(r.ok).toBe(false);
    expect(posts()).toBe(1);
    expect(logged[0].error).toBe("Zoom SMS failed (503): {}");
  });
});
