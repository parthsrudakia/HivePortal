import { describe, expect, it } from "vitest";
import { matchUnitByAddress } from "./utility-verify";

const unit = (id: string, street_address: string, unit_number: string) => ({
  id,
  label: `${street_address} Apt ${unit_number}`,
  street_address,
  unit_number,
});

const units = [
  unit("jfk-203", "3516 JFK Blvd", "203"),
  unit("jfk-403", "3516 JFK Blvd", "403"),
  unit("summit-1001", "628 Summit Ave, Jersey City, NJ 07306", "1001"),
  unit("summit-2105", "628 Summit Ave", "2105"),
  unit("central-301", "335 Central Ave", "301"),
  unit("central-302", "335 Central Ave", "302"),
];

describe("matchUnitByAddress", () => {
  it("matches a plain street + unit", () => {
    expect(
      matchUnitByAddress("335 CENTRAL AVE APT 301, JERSEY CITY NJ 07307-2922", units),
    ).toBe("central-301");
  });

  it("reads John F Kennedy as JFK", () => {
    expect(
      matchUnitByAddress(
        "3516 JOHN F KENNEDY BLVD UNIT 403, JERSEY CITY NJ 07307-4128",
        units,
      ),
    ).toBe("jfk-403");
    expect(matchUnitByAddress("3516 John F. Kennedy Boulevard #203", units)).toBe(
      "jfk-203",
    );
  });

  it("reads a unit label glued to its number", () => {
    const erie = [unit("erie-4", "69 Erie Street", "4"), unit("erie-3", "69 Erie Street", "3")];
    expect(
      matchUnitByAddress("69 ERIE ST FL4, JERSEY CITY NJ 07302-2418", erie),
    ).toBe("erie-4");
    expect(matchUnitByAddress("69 ERIE ST APT3", erie)).toBe("erie-3");
  });

  it("ignores the city/state/zip saved after the unit's street", () => {
    expect(
      matchUnitByAddress("628 SUMMIT AVE UNIT 1001, JERSEY CITY NJ 07306-3705", units),
    ).toBe("summit-1001");
  });

  it("does not match a different street number", () => {
    expect(
      matchUnitByAddress("626 SUMMIT AVE UNIT 1001, JERSEY CITY NJ 07306-3705", units),
    ).toBeNull();
  });

  it("does not match without the unit number", () => {
    expect(matchUnitByAddress("335 CENTRAL AVE, JERSEY CITY NJ 07307", units)).toBeNull();
  });
});
