import { describe, expect, it } from "vitest";
import { keepsUnit, prefillAutoMoney, refillMoney } from "./form-logic";

describe("rent and deposit when the room changes", () => {
  it("treats a tenant prefill's amounts as filled in: the next room's price replaces them", () => {
    // Prefill tenant A (Room 1, $1,825), then pick Room 3 ($1,625).
    const auto = prefillAutoMoney("1825", "1825");
    expect(refillMoney({ rent: "1825", securityDeposit: "1825" }, auto, "1625")).toEqual({
      rent: "1625",
      securityDeposit: "1625",
    });
    // An amount changed by hand after the prefill still stays.
    expect(refillMoney({ rent: "1900", securityDeposit: "1825" }, auto, "1625")).toEqual({
      rent: "1900",
      securityDeposit: "1625",
    });
    expect(prefillAutoMoney("", " ")).toBeNull();
  });

  const filled = { rent: "1825", deposit: "1825" };

  it("replaces what the last room filled in with the new room's total", () => {
    expect(refillMoney({ rent: "1825", securityDeposit: "1825" }, filled, "1775")).toEqual({
      rent: "1775",
      securityDeposit: "1775",
    });
  });

  it("clears what the last room filled in when the new unit or room has no rent", () => {
    expect(refillMoney({ rent: "1825", securityDeposit: "1825" }, filled, "")).toEqual({
      rent: "",
      securityDeposit: "",
    });
  });

  it("never touches amounts typed by hand", () => {
    expect(refillMoney({ rent: "1800", securityDeposit: "900" }, filled, "1775")).toEqual({
      rent: "1800",
      securityDeposit: "900",
    });
    expect(refillMoney({ rent: "1800", securityDeposit: "1825" }, filled, "")).toEqual({
      rent: "1800",
      securityDeposit: "",
    });
  });

  it("fills empty fields", () => {
    expect(refillMoney({ rent: "", securityDeposit: " " }, null, "1625")).toEqual({
      rent: "1625",
      securityDeposit: "1625",
    });
  });
});

describe("hand edits to the picked unit's address", () => {
  const unit = "628 Summit Ave, Apt 2105";
  const full = "628 Summit Ave, Apt 2105, Jersey City, NJ 07306";

  it("keeps the unit when the city, state or zip is added or fixed", () => {
    expect(keepsUnit("628 Summit Ave, Apt 2105, Jersey City, NJ 07306", unit)).toBe(true);
    expect(keepsUnit("628  summit ave, Apt 2105 ", unit)).toBe(true);
    expect(keepsUnit("628 Summit Ave, Apt 2105, Jersey City, NJ 07307", full)).toBe(true);
  });

  it("drops the unit when the apartment or street changes, or the apartment is cut off", () => {
    expect(keepsUnit("628 Summit Ave, Apt 2106", unit)).toBe(false);
    expect(keepsUnit("628 Summit Ave, Apt 21051", unit)).toBe(false);
    expect(keepsUnit("628 Summit Ave, Apt 2106, Jersey City, NJ 07306", full)).toBe(false);
    expect(keepsUnit("628 Summit Ave", unit)).toBe(false);
    expect(keepsUnit("161 Van Wagenen Ave, Apt 2105", unit)).toBe(false);
    expect(keepsUnit("628 Summit Ave", undefined)).toBe(false);
  });

  it("works for a unit with no apartment part", () => {
    expect(keepsUnit("12 Oak St, Hoboken, NJ", "12 Oak St")).toBe(true);
    expect(keepsUnit("14 Oak St", "12 Oak St")).toBe(false);
  });
});
