// Restores songs, service_songs, serviceDetails and song_usage (documents
// and indexes) from a song-identity backup folder.
//
//   Dry run (default; reads only):
//     node --env-file=.env.local node_modules/.bin/jiti scripts/restore-song-identity.js <backup dir>
//   Restore:
//     ... scripts/restore-song-identity.js <backup dir> --apply
//
// The backup is round-trip checked before anything is written; after the
// restore, live is re-read and must match the backup's counts and content.
/* global __filename */ // jiti runs this file as CommonJS
import path from "path";
import createJITI from "jiti";
import { MongoClient } from "mongodb";

const load = createJITI(__filename, {
  alias: { "@": path.resolve(__dirname, "../src") },
});
const { readBackup, snapshot, fingerprint, driftedCollections, restoreInto } =
  load("./conversion/backup.js");

async function main() {
  const dir = process.argv[2];
  if (!dir || dir.startsWith("--"))
    throw new Error("usage: restore-song-identity.js <backup dir> [--apply]");
  const backup = readBackup(path.resolve(dir));
  const want = fingerprint(backup);
  if (!process.env.MONGODB_URI)
    throw new Error("MONGODB_URI is not set (run with --env-file=.env.local)");
  const client = new MongoClient(process.env.MONGODB_URI);
  try {
    await client.connect();
    const db = client.db("church");
    const have = fingerprint(await snapshot(db));
    for (const n of Object.keys(want))
      console.log(`${n}: live ${have[n].count}, backup ${want[n].count}`);
    console.log(
      `differs from the backup: ${driftedCollections(want, have).join(", ") || "nothing"}`,
    );
    if (!process.argv.includes("--apply")) {
      console.log("dry run: nothing written (add --apply to restore)");
      return;
    }
    const still = await restoreInto(db, backup);
    if (still.length) {
      console.error(`RESTORE INCOMPLETE: ${still.join(", ")} still differ`);
      process.exitCode = 1;
    } else console.log("restored: live matches the backup");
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
