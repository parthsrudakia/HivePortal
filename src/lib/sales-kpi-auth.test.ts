import { describe, expect, it } from "vitest";
import { identifySalesKpiCaller, parseAgentKeys, wrongAgent } from "./sales-kpi-auth";

const env = { SALES_KPIS_API_KEY: "shared-key", SALES_KPIS_AGENT_KEYS: "Grok=grok-key, dot = dot-key" };

describe("parseAgentKeys", () => {
  it("reads agent=key pairs, lower-casing the agent and dropping malformed entries", () => {
    expect(parseAgentKeys("Grok=abc, dot = d=ef ,broken,=nokey,noval=")).toEqual([
      ["grok", "abc"],
      ["dot", "d=ef"],
    ]);
    expect(parseAgentKeys(undefined)).toEqual([]);
  });
});

describe("identifySalesKpiCaller", () => {
  it("accepts the shared key for every agent", () => {
    expect(identifySalesKpiCaller("Bearer shared-key", env)).toEqual({ ok: true, agent: null });
  });

  it("ties a per-agent key to its agent", () => {
    expect(identifySalesKpiCaller("Bearer grok-key", env)).toEqual({ ok: true, agent: "grok" });
    expect(identifySalesKpiCaller("Bearer dot-key", env)).toEqual({ ok: true, agent: "dot" });
  });

  it("refuses a wrong, empty or missing token", () => {
    for (const auth of ["Bearer nope", "Bearer ", "grok-key", null])
      expect(identifySalesKpiCaller(auth, env)).toMatchObject({ ok: false, status: 401 });
  });

  it("works with only per-agent keys, and is 503 with no key at all", () => {
    const only = { SALES_KPIS_AGENT_KEYS: "grok=grok-key" };
    expect(identifySalesKpiCaller("Bearer grok-key", only)).toEqual({ ok: true, agent: "grok" });
    expect(identifySalesKpiCaller("Bearer shared-key", only)).toMatchObject({ ok: false, status: 401 });
    expect(identifySalesKpiCaller("Bearer anything", {})).toMatchObject({ ok: false, status: 503 });
  });
});

describe("wrongAgent", () => {
  it("lets the shared key post as anyone and a per-agent key only as itself", async () => {
    expect(wrongAgent({ agent: null }, "muse")).toBeNull();
    expect(wrongAgent({ agent: "grok" }, " Grok ")).toBeNull();
    const res = wrongAgent({ agent: "grok" }, "muse");
    expect(res?.status).toBe(403);
  });
});
