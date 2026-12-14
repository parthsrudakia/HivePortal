/**
 * Whether an agreement address is in New York State, judged from its
 * city/state part only, so a New Jersey street named "New York Ave" (or the
 * town of West New York, NJ) doesn't count. Used as a safety net next to the
 * unit's own is_new_york flag: New York agreements go out plain from Gmail,
 * everything else branded from Outlook.
 *
 * Handles "New York, NY 10005", "Brooklyn NY 11201", "NY, 10005",
 * "..., NY 10005, USA" and "New York" with no state.
 */
export function looksLikeNewYork(address: string | null | undefined): boolean {
  const parts = (address ?? "")
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return false;

  // Everything after the street line (the first part). With no commas at all,
  // look at the end of the single line instead.
  let tail = parts.slice(1).join(" , ");
  if (parts.length === 1) {
    const m = parts[0].match(/(?:new york|n\.?\s?y\.?)\s*(?:\d{5}(?:-\d{4})?)?\s*(?:usa|united states)?\.?$/);
    tail = m ? m[0] : "";
  }
  // The town of West New York is in New Jersey.
  tail = tail.replace(/\bwest new york\b/g, " ");

  if (/\bnew jersey\b|\bn\.?\s?j\.?(?=[\s,]|\d|$)/.test(tail)) return false;
  return /\bnew york\b|\bn\.?\s?y\.?(?=[\s,]|\d|$)/.test(tail);
}

/** Shown when a unit set as New Jersey has an address in New York. */
export const NY_MISMATCH_ERROR =
  "This address is in New York, but the unit is set as New Jersey. Fix the unit's New York setting on its property page first, so the agreement goes out the New York way.";
