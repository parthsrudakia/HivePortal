import { describe, expect, it } from "vitest";
import { looksLikeNewYork } from "./ny-address";

describe("New York addresses", () => {
  it.each([
    "77 Water St, Apt 9, New York, NY 10005",
    "15 Court St, Apt 3, Brooklyn NY 11201",
    "15 Court St, Apt 3, Brooklyn, NY",
    "77 Water St, Apt 9, New York, NY, 10005",
    "77 Water St, Apt 9, New York, NY 10005, USA",
    "77 Water St, New York",
    "1 Main St, Long Island City, N.Y. 11101",
    "77 Water St Apt 9 New York NY 10005",
  ])("%s is New York", (a) => {
    expect(looksLikeNewYork(a)).toBe(true);
  });

  it.each([
    "120 New York Ave, Apt 2, Jersey City, NJ 07307",
    "6000 Park Ave, Apt 4, West New York, NJ 07093",
    "628 Summit Ave, Apt 2105, Jersey City, NJ 07306",
    "109 Jackson St, Hoboken, New Jersey 07030",
    "120 New York Ave",
    "",
  ])("%s is not New York", (a) => {
    expect(looksLikeNewYork(a)).toBe(false);
  });
});
