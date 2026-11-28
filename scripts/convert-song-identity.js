// One-time conversion to the song-identity + line-id model.
//
//   Dry run (default; reads live, writes only files outside the repo):
//     node --env-file=.env.local node_modules/.bin/jiti scripts/convert-song-identity.js
//   Apply:
//     ... scripts/convert-song-identity.js --apply
//
// Both back up songs, service_songs, serviceDetails and song_usage (and their
// indexes) to ~/zionsync-backups/song-identity-<time>/ (canonical EJSON,
// round-trip checked on disk), run runConversion on an in-memory copy with
// live's indexes, and write report.md there. --apply refuses unless that dry
// run is clean (every keeper item decided, no failures, nothing pending) and
// live is unchanged since the backup; then it runs the same steps on live
// and verifies live. If anything fails it prints the restore command.
// Decisions: ~/zionsync-backups/song-identity-decisions.json (or --decisions <path>).
/* global __filename */ // jiti runs this file as CommonJS
import fs from "fs";
import os from "os";
import path from "path";
import createJITI from "jiti";
import { MongoClient } from "mongodb";

// The conversion code imports "@/lib/...", which the jiti CLI cannot resolve.
const load = createJITI(__filename, {
  alias: { "@": path.resolve(__dirname, "../src") },
});
const { runConversion, undecidedItems } = load("./conversion/steps.js");
const { renderReport } = load("./conversion/report.js");
const { snapshot, writeBackup, fingerprint, loadInto } = load(
  "./conversion/backup.js",
);
const { problems, driftReasons, restoreCommand } = load(
  "./conversion/gates.js",
);
const { startMemoryMongo } = load("../src/tests/helpers/memoryMongo.js");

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

async function dryRun(snap, hymnals, decisions) {
  const mem = await startMemoryMongo();
  try {
    await loadInto(mem.db, snap); // documents and live's indexes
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
        `song-identity-${new Date().toISOString().replace(/[:.]/g, "-")}`,
      ),
      snap,
    );
    for (const [n, f] of Object.entries(fingerprint(snap)))
      console.log(`backed up ${n}: ${f.count}`);

    const result = await dryRun(snap, hymnals, decisions);
    const undecided = undecidedItems(result.keeperList, decisions);
    const report = renderReport(result, {
      backupDir: dir,
      decisionsPath: DECISIONS,
      undecided,
    });
    fs.writeFileSync(path.join(dir, "report.md"), report, { mode: 0o600 });
    console.log(JSON.stringify(result.counts, null, 1));
    console.log(`report: ${path.join(dir, "report.md")}`);
    const dryProblems = problems(result, decisions);
    console.log(
      dryProblems.length ? `not ready: ${dryProblems.join("; ")}` : "ready",
    );
    if (!APPLY) return;

    const now = fingerprint(await snapshot(db));
    const refuse = [...dryProblems, ...driftReasons(fingerprint(snap), now)];
    if (refuse.length) {
      console.error(`REFUSED (nothing written): ${refuse.join("; ")}`);
      process.exitCode = 1;
      return;
    }
    console.log("applying to live...");
    let live;
    try {
      live = await runConversion(db, { client, hymnals, decisions });
    } catch (e) {
      console.error(`LIVE RUN STOPPED: ${e.message}`);
      console.error(`restore with: ${restoreCommand(dir)}`);
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify(live.counts, null, 1));
    const liveProblems = problems(live, decisions);
    if (liveProblems.length) {
      console.error(`LIVE VERIFY FAILED: ${liveProblems.join("; ")}`);
      [...live.failures, ...live.pendingFailures].forEach((f) =>
        console.error(`- ${f}`),
      );
      console.error(`restore with: ${restoreCommand(dir)}`);
      process.exitCode = 1;
    } else console.log("live verify: pass");
  } finally {
    await client.close();
  }
}

// require.main is jiti's own bin under `node .../jiti script.js`, so detect
// "this file is the script being run" from argv instead.
const isEntry = process.argv
  .slice(1)
  .some((a) => path.resolve(a) === __filename);
if (isEntry)
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
