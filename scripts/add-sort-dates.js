// One-time conversion for reliability item 5: add sortDate ("YYYY-MM-DD")
// to every serviceDetails and service_songs record.
//
//   Dry run (default; reads live, writes only the backup outside the repo):
//     node --env-file=.env.local node_modules/.bin/jiti scripts/add-sort-dates.js
//   Apply:
//     ... scripts/add-sort-dates.js --apply
//
// Both back up the song-identity collections (canonical EJSON, round-trip
// checked) to ~/zionsync-backups/sort-dates-<time>/, then run the plan on an
// in-memory copy and print counts. --apply refuses if any date is unreadable
// or live changed since the backup; it then writes only `sortDate` and
// verifies live. Restore: the printed restore command.
/* global __filename */ // jiti runs this file as CommonJS
import os from "os";
import path from "path";
import createJITI from "jiti";
import { MongoClient } from "mongodb";

const load = createJITI(__filename, {
  alias: { "@": path.resolve(__dirname, "../src") },
});
const {
  planSortDates,
  applySortDates,
  verifySortDates,
  SORT_DATE_COLLECTIONS,
} = load("./conversion/sortDates.js");
const { snapshot, writeBackup, fingerprint, loadInto } = load(
  "./conversion/backup.js",
);
const { driftReasons, restoreCommand } = load("./conversion/gates.js");
const { startMemoryMongo } = load("../src/tests/helpers/memoryMongo.js");

const APPLY = process.argv.includes("--apply");

const summary = (plan) =>
  Object.fromEntries(
    SORT_DATE_COLLECTIONS.map((n) => [
      n,
      {
        total: plan[n].total,
        toFill: plan[n].fill.length,
        alreadyRight: plan[n].alreadyRight,
        noDate: plan[n].noDate,
        unreadable: plan[n].unreadable,
      },
    ]),
  );

async function main() {
  if (!process.env.MONGODB_URI)
    throw new Error("MONGODB_URI is not set (run with --env-file=.env.local)");
  const client = new MongoClient(process.env.MONGODB_URI);
  try {
    await client.connect();
    const db = client.db("church");
    const snap = await snapshot(db);
    const dir = writeBackup(
      path.join(
        os.homedir(),
        "zionsync-backups",
        `sort-dates-${new Date().toISOString().replace(/[:.]/g, "-")}`,
      ),
      snap,
    );
    console.log(`backup: ${dir}`);

    const mem = await startMemoryMongo();
    let dry;
    try {
      await loadInto(mem.db, snap);
      const plan = await planSortDates(mem.db);
      const written = await applySortDates(mem.db, plan);
      dry = { plan, written, failures: await verifySortDates(mem.db) };
    } finally {
      await mem.stop();
    }
    console.log("dry run:", JSON.stringify(summary(dry.plan), null, 1));
    console.log("dry run written:", JSON.stringify(dry.written));
    const unreadable = SORT_DATE_COLLECTIONS.flatMap(
      (n) => dry.plan[n].unreadable,
    );
    const dryProblems = [
      ...unreadable.map((u) => `unreadable date: ${u}`),
      ...dry.failures,
    ];
    console.log(
      dryProblems.length ? `not ready: ${dryProblems.join("; ")}` : "ready",
    );
    if (!APPLY) return;

    const refuse = [
      ...dryProblems,
      ...driftReasons(fingerprint(snap), fingerprint(await snapshot(db))),
    ];
    if (refuse.length) {
      console.error(`REFUSED (nothing written): ${refuse.join("; ")}`);
      process.exitCode = 1;
      return;
    }
    console.log("applying to live...");
    try {
      const written = await applySortDates(db, await planSortDates(db));
      console.log("live written:", JSON.stringify(written));
    } catch (e) {
      console.error(`LIVE RUN STOPPED: ${e.message}`);
      console.error(`restore with: ${restoreCommand(dir)}`);
      process.exitCode = 1;
      return;
    }
    const failures = await verifySortDates(db);
    if (failures.length) {
      console.error(`LIVE VERIFY FAILED:\n- ${failures.join("\n- ")}`);
      console.error(`restore with: ${restoreCommand(dir)}`);
      process.exitCode = 1;
    } else console.log("live verify: pass");
  } finally {
    await client.close();
  }
}

const isEntry = process.argv
  .slice(1)
  .some((a) => path.resolve(a) === __filename);
if (isEntry)
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
