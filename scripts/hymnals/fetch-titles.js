/**
 * Add each hymn's PRINTED title to scripts/hymnals/data/<CODE>.json.
 * The hymnary.org index lists hymns by first line ("O Lord my God, when I in
 * awesome wonder"); the hymn's own page also gives the title printed in the
 * book ("How Great Thou Art"). Each row becomes
 *   { number, title: <printed title>, firstLine: <first line>, tune, book }.
 * Resumable: rows that already have `firstLine` are skipped. Sequential, 1 s apart.
 * Run: node node_modules/.bin/jiti scripts/hymnals/fetch-titles.js
 */
import fs from "fs";
import path from "path";
import { cleanTitle } from "../../src/lib/songIdentity.js";
import { parseHymnPage } from "./parseHymnaryPage.js";

const CODES = ["ELW2006", "LBoW1978", "WOV"];
const DELAY_MS = 1000;
const UA = "Mozilla/5.0 (compatible; ZionSyncIndexFetch)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function hymnPage(code, number) {
  const url = `https://hymnary.org/hymn/${code}/${number}`;
  for (let attempt = 0; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (res.status === 200) {
        const info = parseHymnPage(await res.text());
        if (info.title || info.firstLine) return info;
        console.error(`no info table (challenge page?) for ${url}`);
      } else console.error(`HTTP ${res.status} for ${url}`);
    } catch (err) {
      console.error(`Network error for ${url}: ${err.message}`);
    }
    if (attempt < 3) await sleep(20000 * (attempt + 1));
  }
  throw new Error(`Giving up on ${url}`);
}

(async () => {
  const summary = [];
  for (const code of CODES) {
    const file = path.join(__dirname, "data", `${code}.json`);
    const rows = JSON.parse(fs.readFileSync(file, "utf8"));
    const save = () =>
      fs.writeFileSync(file, JSON.stringify(rows, null, 2) + "\n");
    let fetched = 0;
    const noTitle = [];
    for (const r of rows) {
      if (r.firstLine !== undefined) continue;
      const info = await hymnPage(code, r.number);
      const firstLine = r.title; // the index text, already cleaned
      const printed = info.title ? cleanTitle(info.title) : "";
      if (!printed) noTitle.push(r.number);
      r.title = printed || firstLine;
      r.firstLine = firstLine;
      fetched++;
      if (fetched % 25 === 0) {
        save();
        console.log(`${code}: ${fetched} fetched (at #${r.number})`);
      }
      await sleep(DELAY_MS);
    }
    save();
    const changed = rows.filter((r) => r.title !== r.firstLine).length;
    console.log(
      `${code}: done, ${fetched} fetched, ${changed} titles differ from first line, no printed title: ${noTitle.join(",") || "none"}`,
    );
    summary.push({ code, fetched, changed, noTitle });
  }
  console.log("SUMMARY", JSON.stringify(summary));
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
