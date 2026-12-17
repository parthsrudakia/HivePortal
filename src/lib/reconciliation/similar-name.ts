/**
 * Loose "could this bank payer be this person?" check, used only to HINT that
 * an unassigned transaction may belong to someone an agreement went out to.
 * Nothing is ever matched or posted on the strength of it.
 */

/** Lowercased name words, punctuation and accents stripped. */
function nameTokens(name: string): string[] {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * True when the two names plausibly belong to the same person:
 *   - they share two or more full words ("Muhammad Ali" / "ALI MUHAMMAD K"), or
 *   - the last names match and the first names agree on the initial or one is
 *     the other's initial ("M ALI" / "Muhammad Ali"), or
 *   - either name is a single word that the other contains.
 * Single letters never count as a shared word.
 */
export function namesLookSimilar(a: string, b: string): boolean {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (ta.length === 0 || tb.length === 0) return false;

  const wordsA = ta.filter((t) => t.length > 1);
  const wordsB = new Set(tb.filter((t) => t.length > 1));
  const shared = new Set(wordsA.filter((t) => wordsB.has(t)));
  if (shared.size >= 2) return true;

  if (ta.length === 1 || tb.length === 1) return shared.size === 1;

  const lastA = ta[ta.length - 1];
  const lastB = tb[tb.length - 1];
  if (lastA.length > 1 && lastA === lastB) {
    const firstA = ta[0];
    const firstB = tb[0];
    if (firstA.length === 1 || firstB.length === 1) {
      return firstA[0] === firstB[0];
    }
  }
  return false;
}
