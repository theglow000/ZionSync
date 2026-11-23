// One-time conversion to the song-identity + line-id model.
//
//   Dry run (default; reads live, writes only files outside the repo):
//     node --env-file=.env.local node_modules/.bin/jiti scripts/convert-song-identity.js
//   Apply (refuses while any keeper-list item lacks a decision):
//     ... scripts/convert-song-identity.js --apply
//
// Both back up songs, service_songs, serviceDetails and song_usage to
// ~/zionsync-backups/song-identity-<time>/ (canonical EJSON, round-trip
// checked), then run runConversion on an in-memory copy and write report.md
// there. --apply then runs the same steps against live and verifies live.
// Decisions: ~/zionsync-backups/song-identity-decisions.json (or --decisions <path>).
/* global __filename */ // jiti runs this file as CommonJS
import fs from "fs";
import os from "os";
import path from "path";
import createJITI from "jiti";
import { MongoClient, BSON } from "mongodb";

// The conversion code imports "@/lib/...", which the jiti CLI cannot resolve.
const load = createJITI(__filename, {
  alias: { "@": path.resolve(__dirname, "../src") },
});
const { runConversion, undecidedItems } = load("./conversion/steps.js");
const { renderReport } = load("./conversion/report.js");
const { startMemoryMongo } = load("../src/tests/helpers/memoryMongo.js");

const COLLECTIONS = ["songs", "service_songs", "serviceDetails", "song_usage"];
const APPLY = process.argv.includes("--apply");
const argAt = process.argv.indexOf("--decisions");
const DECISIONS =
  argAt > 0
    ? process.argv[argAt + 1]
    : path.join(
        os.homedir(),
        "zionsync-backups",
        "song-identity-decisions.json",
      );
const ejson = (x) => BSON.EJSON.stringify(x, { relaxed: false }, 1);

export function loadHymnals() {
  return ["ELW2006", "LBoW1978", "WOV"].flatMap((code) =>
    JSON.parse(
      fs.readFileSync(
        path.join(__dirname, "hymnals", "data", `${code}.json`),
        "utf8",
      ),
    ),
  );
}

export function loadDecisions(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

async function backup(db) {
  const dir = path.join(
    os.homedir(),
    "zionsync-backups",
    `song-identity-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  );
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const data = {};
  for (const name of COLLECTIONS) {
    const docs = await db.collection(name).find({}).toArray();
    const text = ejson(docs);
    const back = BSON.EJSON.parse(text, { relaxed: false });
    if (ejson(back) !== text) throw new Error(`round-trip mismatch: ${name}`);
    fs.writeFileSync(path.join(dir, `${name}.json`), text, { mode: 0o600 });
    data[name] = back;
    console.log(`backed up ${name}: ${docs.length}`);
  }
  return { dir, data };
}

async function dryRun(data, hymnals, decisions) {
  const mem = await startMemoryMongo();
  try {
    for (const name of COLLECTIONS)
      if (data[name].length)
        await mem.db.collection(name).insertMany(data[name]);
    return await runConversion(mem.db, {
      client: mem.client,
      hymnals,
      decisions,
    });
  } finally {
    await mem.stop();
  }
}

async function main() {
  const hymnals = loadHymnals();
  const decisions = loadDecisions(DECISIONS);
  const client = new MongoClient(process.env.MONGODB_URI);
  try {
    await client.connect();
    const db = client.db("church");
    const { dir, data } = await backup(db);
    const result = await dryRun(data, hymnals, decisions);
    const undecided = undecidedItems(result.keeperList, decisions);
    const report = renderReport(result, {
      backupDir: dir,
      decisionsPath: DECISIONS,
      undecided,
    });
    fs.writeFileSync(path.join(dir, "report.md"), report, { mode: 0o600 });
    console.log(JSON.stringify(result.counts, null, 1));
    console.log(
      `keeper list: ${result.keeperList.length} (${undecided.length} undecided); ` +
        `verify failures: ${result.failures.length}`,
    );
    console.log(`report: ${path.join(dir, "report.md")}`);
    if (!APPLY) return;

    if (undecided.length || result.failures.length) {
      console.error(
        `REFUSED: ${undecided.length} keeper items lack a decision, ` +
          `${result.failures.length} dry-run verify failures. Nothing written.`,
      );
      process.exitCode = 1;
      return;
    }
    console.log("applying to live...");
    const live = await runConversion(db, { client, hymnals, decisions });
    console.log(JSON.stringify(live.counts, null, 1));
    if (live.failures.length) {
      console.error(
        `LIVE VERIFY FAILED (${live.failures.length}); restore from ${dir}:`,
      );
      live.failures.forEach((f) => console.error(`- ${f}`));
      process.exitCode = 1;
    } else console.log("live verify: pass");
  } finally {
    await client.close();
  }
}

if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
