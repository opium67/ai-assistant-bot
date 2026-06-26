export function normalizeMatchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return row[b.length];
}

function wordSimilar(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  if (a.length < 3 || b.length < 3) return false;

  const maxLen = Math.max(a.length, b.length);
  const dist = levenshtein(a, b);
  if (dist <= 2) return true;

  if (a.length >= 4 && b.length >= 4) {
    const prefixA = a.slice(0, 4);
    const prefixB = b.slice(0, 4);
    if (a.includes(prefixB) || b.includes(prefixA)) return true;
  }

  return dist / maxLen <= 0.25;
}

/** Частичное совпадение с допуском опечаток STT (комуналку ≈ коммуналку). */
export function fuzzyTextMatch(haystack: string, needle: string): boolean {
  const h = normalizeMatchText(haystack);
  const n = normalizeMatchText(needle);
  if (!n || !h) return false;
  if (h.includes(n)) return true;

  const nWords = n.split(/\s+/).filter((w) => w.length >= 3);
  if (nWords.length === 0) return h.includes(n);

  const hWords = h.split(/\s+/);
  return nWords.every((nw) => hWords.some((hw) => wordSimilar(nw, hw)));
}