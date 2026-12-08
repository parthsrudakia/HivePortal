import { describe, expect, it } from "vitest";
import { keepsUnit, refillMoney } from "./form-logic";

describe("rent and deposit when the room changes", () => {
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

  it("keeps the unit when the apartment, city, state or zip is added", () => {
    expect(keepsUnit("628 Summit Ave, Apt 2105, Jersey City, NJ 07306", unit)).toBe(true);
    expect(keepsUnit("628  summit ave, Apt 2105 ", unit)).toBe(true);
    expect(keepsUnit("628 Summit Ave", unit)).toBe(true);
  });

  it("drops the unit when the street is rewritten or no unit was picked", () => {
    expect(keepsUnit("161 Van Wagenen Ave, Apt 2105", unit)).toBe(false);
    expect(keepsUnit("628 Summit", unit)).toBe(false);
    expect(keepsUnit("628 Summit Ave", undefined)).toBe(false);
  });
});
