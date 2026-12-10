export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Returns the 1-based page where the quote appears verbatim (after whitespace and punctuation normalising), or null. */
export function findQuote(quote: string, normPages: string[], hint: number): number | null {
  const q = norm(quote || "");
  if (q.length < 12) return null;
  const first = hint - 1;
  const order = [first, ...normPages.map((_, i) => i).filter((i) => i !== first)];
  for (const i of order) {
    if (i >= 0 && i < normPages.length && normPages[i].includes(q)) return i + 1;
  }
  return null;
}
