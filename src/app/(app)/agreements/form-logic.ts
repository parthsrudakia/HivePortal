// Pure rules behind the agreement form, kept here so they can be tested.

export type MoneyFields = { rent: string; securityDeposit: string };
export type AutoMoney = { rent: string; deposit: string } | null;

/**
 * The rent and deposit after picking a room (or a unit, or losing the unit).
 * Amounts typed by hand are never touched. Amounts the previous room filled in
 * are replaced with the new room's total, or cleared when there is no new
 * total, so one room's price can't go out on another room's agreement.
 */
export function refillMoney(prev: MoneyFields, auto: AutoMoney, rent: string): MoneyFields {
  const replaceable = (value: string, filled: string | undefined) =>
    !value.trim() || value === filled;
  return {
    rent: replaceable(prev.rent, auto?.rent) ? rent : prev.rent,
    securityDeposit: replaceable(prev.securityDeposit, auto?.deposit) ? rent : prev.securityDeposit,
  };
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Whether a hand edit of the address keeps the picked unit: yes while the
 * text still starts with the unit's street line (adding the apartment, city,
 * state or zip). Rewriting the street means another unit, and the send saves
 * the typed address as the picked unit's agreement address, so the unit is
 * dropped then.
 */
export function keepsUnit(typed: string, unitAddress: string | null | undefined): boolean {
  const street = norm((unitAddress ?? "").split(",")[0]);
  return street !== "" && norm(typed).startsWith(street);
}
