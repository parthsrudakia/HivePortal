import { describe, expect, it } from "vitest";
import { adUrlProblem, judgeAdPage } from "./ad-check";

const AD =
  "https://www.spareroom.com/rooms-for-rent/nj/hudson_county/journal_square/103297971";
const live = `<html><head><link rel="canonical" href="${AD}"></head></html>`;

describe("adUrlProblem", () => {
  it("accepts a SpareRoom ad link, full or short, with tracking", () => {
    expect(adUrlProblem(AD)).toBeNull();
    expect(adUrlProblem("https://www.spareroom.com/103200321?utm_source=copy_link")).toBeNull();
  });
  it("refuses other sites and non-ad SpareRoom pages", () => {
    expect(adUrlProblem("https://www.facebook.com/marketplace/item/123456789")).toMatch(/facebook/);
    expect(adUrlProblem("https://www.spareroom.com/rooms-for-rent/nj/hudson_county/journal_square")).toMatch(/not to an ad/);
    expect(adUrlProblem("https://spareroom.com.evil.example/103200321")).toMatch(/not to a SpareRoom/);
    expect(adUrlProblem("not a link")).toMatch(/working link/);
  });
});

describe("judgeAdPage", () => {
  it("passes a live ad", () => {
    expect(judgeAdPage({ finalUrl: AD, status: 200, html: live })).toEqual({ status: "ok" });
  });
  it("flags an ad that bounced to the homepage", () => {
    const r = judgeAdPage({ finalUrl: "https://www.spareroom.com/", status: 200, html: "" });
    expect(r.status).toBe("bad");
  });
  it("flags the Redirect page a removed ad serves on its own address", () => {
    const r = judgeAdPage({ finalUrl: AD, status: 200, html: "<title>Redirect</title>" });
    expect(r.status).toBe("bad");
  });
  it("flags a page whose canonical is a different ad", () => {
    const other = live.replace("103297971", "103297975");
    expect(judgeAdPage({ finalUrl: AD, status: 200, html: other }).status).toBe("bad");
  });
  it("flags a 404 and retries when SpareRoom refuses or is down", () => {
    expect(judgeAdPage({ finalUrl: AD, status: 404, html: "" }).status).toBe("bad");
    expect(judgeAdPage({ finalUrl: AD, status: 403, html: "" }).status).toBe("retry");
    expect(judgeAdPage({ finalUrl: AD, status: 503, html: "" }).status).toBe("retry");
  });
});
