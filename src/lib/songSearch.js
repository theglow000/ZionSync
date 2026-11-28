/**
 * Song search and "Did you mean" over the catalog (Song Database).
 */
import { MAIN_HYMNALS, titleKey, normalizeHymnNumber } from "./songIdentity";

const MAIN_IDS = new Set(MAIN_HYMNALS.map((h) => h.id));

const words = (text) =>
  (
    String(text || "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .match(/[a-z0-9]+/g) || []
  ).map((w) => (w === "oh" ? "o" : w));

/** Optimal-string-alignment (Damerau-Levenshtein) distance. */
function distance(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  let prev2 = null;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[n];
}

function withinTypo(qw, tw, memo) {
  const max = qw.length >= 8 ? 2 : 1;
  if (Math.abs(qw.length - tw.length) > max) return false;
  const k = `${qw}|${tw}`;
  let hit = memo.get(k);
  if (hit === undefined) {
    hit = distance(qw, tw) <= max;
    memo.set(k, hit);
  }
  return hit;
}

const isMain = (s) => MAIN_IDS.has(String(s.hymnal || "").toLowerCase());
const mainFirst = (list) => [
  ...list.filter((s) => s.type === "hymn" && isMain(s)),
  ...list.filter((s) => !(s.type === "hymn" && isMain(s))),
];

export function searchSongs(catalog, query, limit = 8) {
  const q = String(query || "").trim();
  if (q.length < 2) return [];
  const qKey = titleKey(q);
  const qWords = words(q);
  if (!qKey || !qWords.length) return [];

  const num = normalizeHymnNumber(q);
  if (/^\d+$/.test(num)) {
    const hits = catalog.filter(
      (s) => s.type === "hymn" && normalizeHymnNumber(s.number) === num,
    );
    if (hits.length) return mainFirst(hits).slice(0, limit);
  }

  // A hymn's first line is searched as a second name.
  const rows = catalog.flatMap((s) => [
    { s, key: titleKey(s.title), w: words(s.title) },
    ...(s.firstLine
      ? [{ s, key: titleKey(s.firstLine), w: words(s.firstLine) }]
      : []),
  ]);
  const memo = new Map();
  const tiers = [
    (r) => r.key.startsWith(qKey),
    (r) => qWords.every((qw) => r.w.some((tw) => tw.startsWith(qw))),
    (r) => r.key.includes(qKey),
    (r) =>
      qWords.every((qw) =>
        r.w.some(
          (tw) =>
            tw.startsWith(qw) || (qw.length >= 4 && withinTypo(qw, tw, memo)),
        ),
      ),
  ];
  for (const test of tiers) {
    const hits = [...new Set(rows.filter(test).map((r) => r.s))];
    if (hits.length) return mainFirst(hits).slice(0, limit);
  }
  return [];
}

/**
 * Hymns whose FIRST LINE matches the query (a few words are enough). Used by
 * the add-song form: people often know a hymn by its opening words.
 */
export function firstLineMatches(catalog, query, limit = 5) {
  const byLine = catalog
    .filter((s) => s.firstLine)
    .map((s) => ({ ...s, title: s.firstLine, firstLine: undefined, song: s }));
  return searchSongs(byLine, query, limit).map((x) => x.song);
}

export function similarSongs(catalog, title, limit = 5) {
  const key = titleKey(title);
  if (!key) return [];
  const qSet = new Set(words(title));
  const scored = [];
  catalog.forEach((s, i) => {
    const k = titleKey(s.title);
    if (!k) return;
    const d = distance(key, k);
    const ratio = d / Math.max(key.length, k.length);
    const tSet = new Set(words(s.title));
    const inter = [...qSet].filter((w) => tSet.has(w)).length;
    const jaccard = inter / (qSet.size + tSet.size - inter || 1);
    if (ratio <= 0.25 || jaccard >= 0.6) {
      scored.push({ s, i, score: Math.min(ratio, 1 - jaccard) });
    }
  });
  scored.sort((a, b) => a.score - b.score || a.i - b.i);
  return scored.slice(0, limit).map((x) => x.s);
}
