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

/**
 * Rent and deposit a tenant prefill put in the form count as filled in, not
 * typed: a later room or unit pick replaces them, so one room's price can't
 * go out for another room.
 */
export function prefillAutoMoney(rent: string, deposit: string): AutoMoney {
  return rent.trim() || deposit.trim() ? { rent, deposit } : null;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const UNIT_PART_RE = /^(apt|apartment|unit|suite|ste|room|rm|fl|floor|#)\b|^#/i;

/** The street line plus the apartment part of a saved address. */
function streetAndUnit(address: string): string {
  const parts = address.split(",").map((p) => p.trim());
  const keep = parts.slice(0, 1);
  if (parts[1] && UNIT_PART_RE.test(parts[1])) keep.push(parts[1]);
  return norm(keep.join(", "));
}

/**
 * Whether a hand edit of the address keeps the picked unit: yes while the
 * text still starts with the unit's street line and apartment (adding or
 * fixing the city, state or zip). Changing the street or the apartment means
 * another unit, and the send saves the typed address as the picked unit's
 * agreement address, so the unit is dropped then.
 */
export function keepsUnit(typed: string, unitAddress: string | null | undefined): boolean {
  const prefix = streetAndUnit(unitAddress ?? "");
  if (!prefix) return false;
  const text = norm(typed);
  return text.startsWith(prefix) && (text.length === prefix.length || text[prefix.length] === ",");
}
