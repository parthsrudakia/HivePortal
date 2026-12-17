import { describe, expect, it } from "vitest";
import { namesLookSimilar } from "./similar-name";

describe("namesLookSimilar", () => {
  it("matches the same name whatever the case, order or middle names", () => {
    expect(namesLookSimilar("Jane Doe", "JANE DOE")).toBe(true);
    expect(namesLookSimilar("Jane Doe", "doe jane")).toBe(true);
    expect(namesLookSimilar("Jane Mary Doe", "JANE DOE")).toBe(true);
    expect(namesLookSimilar("José Núñez", "JOSE NUNEZ")).toBe(true);
  });

  it("matches a first initial with the same last name", () => {
    expect(namesLookSimilar("Jane Doe", "J DOE")).toBe(true);
    expect(namesLookSimilar("Jane Doe", "K DOE")).toBe(false);
  });

  it("does not match on one shared word between two full names", () => {
    expect(namesLookSimilar("Jane Doe", "John Doe")).toBe(false);
    expect(namesLookSimilar("Jane Doe", "Jane Smith")).toBe(false);
  });

  it("matches a single-word name contained in the other", () => {
    expect(namesLookSimilar("Jane Doe", "DOE")).toBe(true);
    expect(namesLookSimilar("Jane Doe", "ROE")).toBe(false);
  });

  it("ignores empty names", () => {
    expect(namesLookSimilar("", "Jane Doe")).toBe(false);
  });
});
