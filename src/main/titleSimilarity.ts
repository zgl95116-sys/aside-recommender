// Lightweight title near-duplicate detection. Used to suppress cards whose
// title is semantically close to one the user already disliked or that we
// already pushed — exact-string matching misses "Aside 本地回归核对卡" vs
// "Aside 本地输出监控补查卡", which a human reads as the same card.
//
// We use a character-bigram Dice coefficient. It works for mixed CJK/latin
// titles without tokenization or a dictionary, and is cheap enough to run on
// every candidate card.

/** Default Dice threshold above which two titles count as "the same card". */
export const DEFAULT_TITLE_SIM_THRESHOLD = 0.5;

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "") // drop whitespace, punctuation, symbols
    .trim();
}

function bigrams(s: string): Set<string> {
  const grams = new Set<string>();
  if (s.length === 1) {
    grams.add(s);
    return grams;
  }
  for (let i = 0; i < s.length - 1; i++) grams.add(s.slice(i, i + 2));
  return grams;
}

/** Dice coefficient over character bigrams, in [0, 1]. */
export function titleSimilarity(a: string, b: string): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na && !nb) return 1;
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ga = bigrams(na);
  const gb = bigrams(nb);
  let overlap = 0;
  for (const g of ga) if (gb.has(g)) overlap++;
  return (2 * overlap) / (ga.size + gb.size);
}

export function titlesSimilar(a: string, b: string, threshold = DEFAULT_TITLE_SIM_THRESHOLD): boolean {
  return titleSimilarity(a, b) >= threshold;
}

export function isSimilarToAny(title: string, others: string[], threshold = DEFAULT_TITLE_SIM_THRESHOLD): boolean {
  return others.some(o => titlesSimilar(title, o, threshold));
}

/**
 * Fraction of `needle`'s character bigrams present in `haystack`, in [0, 1].
 * Asymmetric on purpose: answers "does this long text mention this short
 * title?", which Dice over the full texts cannot.
 */
export function bigramContainment(needle: string, haystack: string): number {
  const nn = normalize(needle);
  const nh = normalize(haystack);
  if (!nn || !nh) return 0;
  if (nh.includes(nn)) return 1;
  const gn = bigrams(nn);
  const gh = bigrams(nh);
  let hit = 0;
  for (const g of gn) if (gh.has(g)) hit++;
  return hit / gn.size;
}
