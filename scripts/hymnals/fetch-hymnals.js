/**
 * Fetch the public hymn indexes of the three main hymnals from hymnary.org
 * into scripts/hymnals/data/<CODE>.json. Strictly sequential, 5 s apart.
 * Run: node node_modules/.bin/jiti scripts/hymnals/fetch-hymnals.js
 */
import fs from "fs";
import path from "path";
import { cleanTitle, MAIN_HYMNALS } from "../../src/lib/songIdentity.js";
import { parseHymnaryPage } from "./parseHymnaryPage.js";

const RANGES = { ELW2006: [239, 893], LBoW1978: [1, 569], WOV: [626, 802] };
const EXPECTED = { ELW2006: 655, LBoW1978: 569, WOV: 177 };
const DELAY_MS = 5000;
const UA = "Mozilla/5.0 (compatible; ZionSyncIndexFetch)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let attempt = 0; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (res.status === 200) return await res.text();
      console.error(`HTTP ${res.status} for ${url}`);
    } catch (err) {
      console.error(`Network error for ${url}: ${err.message}`);
    }
    if (attempt < 2) await sleep(30000 * (attempt + 1));
  }
  throw new Error(`Giving up on ${url}`);
}

async function fetchPage(code, page) {
  const base = `https://hymnary.org/hymnal/${code}`;
  let rows = parseHymnaryPage(await get(`${base}?page=${page}`));
  if (rows.length === 0 && page === 0) {
    // ?page=0 is served a bot-challenge page; the bare URL is the same page 0.
    await sleep(DELAY_MS);
    rows = parseHymnaryPage(await get(base));
  }
  return rows;
}

async function fetchBook(code) {
  const [lo, hi] = RANGES[code];
  const byNumber = new Map();
  const conflicts = [];
  for (let page = 0; ; page++) {
    if (page > 0 || byNumber.size > 0) await sleep(DELAY_MS);
    const rows = await fetchPage(code, page);
    const nums = rows.map((r) => Number(r.number));
    const added = rows.filter((r) => !byNumber.has(r.number));
    if (rows.length === 0) {
      const max = Math.max(0, ...[...byNumber.keys()].map(Number));
      if (max < hi && page === 0)
        throw new Error(`${code} page ${page} parsed to 0 rows`);
      if (max < hi)
        console.warn(
          `${code}: page ${page} empty, max number seen ${max} < ${hi}`,
        );
      break;
    }
    for (const r of rows) {
      const prev = byNumber.get(r.number);
      if (!prev) byNumber.set(r.number, r);
      else if (prev.text !== r.text)
        conflicts.push([r.number, prev.text, r.text]);
    }
    console.log(
      `${code} page ${page}: ${rows.length} rows, ${added.length} new, ${Math.min(...nums)}-${Math.max(...nums)}`,
    );
    if (added.length === 0) break;
  }
  const book = MAIN_HYMNALS.find((h) => h.book === code).id;
  const out = [...byNumber.values()]
    .filter((r) => Number(r.number) >= lo && Number(r.number) <= hi)
    .sort((a, b) => Number(a.number) - Number(b.number))
    .map((r) => ({
      number: r.number,
      title: cleanTitle(r.text),
      tune: r.tune,
      book,
    }));
  const have = new Set(out.map((r) => Number(r.number)));
  const missing = [];
  for (let n = lo; n <= hi; n++) if (!have.has(n)) missing.push(n);
  fs.writeFileSync(
    path.join(__dirname, "data", `${code}.json`),
    JSON.stringify(out, null, 2) + "\n",
  );
  console.log(
    `${code}: ${out.length} written (expected ${EXPECTED[code]}); missing ${missing.length}: ${missing.join(",")}`,
  );
  if (conflicts.length)
    console.log(`${code} conflicting titles:`, JSON.stringify(conflicts));
  return { code, count: out.length, missing, conflicts };
}

(async () => {
  const results = [];
  for (const code of Object.keys(RANGES)) results.push(await fetchBook(code));
  console.log("SUMMARY", JSON.stringify(results));
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
