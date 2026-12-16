import { describe, expect, it } from "vitest";
import { ingestBill } from "./utility-ingest";

type Logged = {
  id: string;
  account_number: string;
  provider: string;
  utility_type: string;
  period_start: string;
  period_end: string;
};

/** A client that answers the hint lookup with nothing and the duplicate
 *  lookup with `logged`; anything after the duplicate guard throws. */
function client(logged: Logged[]) {
  const chain = (data: unknown[]) => {
    const q: Record<string, unknown> = {
      then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
        resolve({ data, error: null }),
    };
    for (const m of ["select", "in", "lt", "gt", "eq"]) q[m] = () => q;
    return q;
  };
  return {
    from: (table: string) => chain(table === "utility_bills" ? logged : []),
    storage: {
      from: () => {
        throw new Error("reached storage: not treated as a duplicate");
      },
    },
  } as unknown as Parameters<typeof ingestBill>[0];
}

const bill = (period_start: string, period_end: string) => ({
  provider: "PSE&G",
  utility_type: "electric" as const,
  account_number: "78 647 629 05",
  service_address: "626 SUMMIT AVE UNIT 801, JERSEY CITY NJ 07306-3705",
  statement_date: null,
  period_start,
  period_end,
  charges: [{ kind: "current" as const, description: "Electric", amount: 53.59 }],
  property_id: null,
  notes: null,
});

const submit = (logged: Logged[], start: string, end: string) =>
  ingestBill(client(logged), {
    buf: Buffer.from("x"),
    fileName: "statement.pdf",
    mediaType: "application/pdf",
    fileHash: "hash",
    extracted: bill(start, end),
    units: [],
  });

const logged = (period_start: string, period_end: string): Logged => ({
  id: "b1",
  account_number: "7864762905",
  provider: "PSE&G",
  utility_type: "electric",
  period_start,
  period_end,
});

describe("ingestBill duplicate guard", () => {
  it("rejects the same account and period even when the bill is only 7 days long", async () => {
    const res = await submit([logged("2026-08-06", "2026-08-13")], "2026-08-06", "2026-08-13");
    expect(res).toMatchObject({ ok: false, duplicate: true });
  });

  it("rejects a period overlapping a logged one by more than 7 days", async () => {
    const res = await submit([logged("2026-08-14", "2026-09-14")], "2026-08-20", "2026-09-14");
    expect(res).toMatchObject({ ok: false, duplicate: true });
  });

  it("lets the next cycle through when it only overlaps at the meter-read boundary", async () => {
    await expect(
      submit([logged("2026-05-14", "2026-06-15")], "2026-06-13", "2026-07-15"),
    ).rejects.toThrow("reached storage");
  });
});
