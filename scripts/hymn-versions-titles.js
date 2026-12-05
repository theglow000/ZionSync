// One-time (2026-12-05): a hymnal that prints one hymn twice (two numbers,
// same title) now lets both share the title; the picker shows "version 1/2".
//  1. Every numbered hymn's identity becomes [hymnal + number] only.
//  2. Titles the conversion suffixed "(Tune, #NNN)" lose the suffix, through
//     updateSong so picks, selections and song history follow.
//
//   Dry run (default, writes nothing):
//     node --env-file=.env.local node_modules/.bin/jiti scripts/hymn-versions-titles.js
//   Apply (backs up songs, service_songs, serviceDetails, song_usage first):
//     ... scripts/hymn-versions-titles.js --apply
import fs from "fs";
import os from "os";
import path from "path";
/* global __filename */ // jiti runs this file as CommonJS
import createJITI from "jiti";
import { MongoClient, BSON } from "mongodb";

// songStore imports "@/lib/...", which the jiti CLI cannot resolve.
const load = createJITI(__filename, {
  alias: { "@": path.resolve(__dirname, "../src") },
});
const { identityKeys } = load("../src/lib/songIdentity.js");
const { updateSong } = load("../src/lib/songStore.js");

const APPLY = process.argv.includes("--apply");
const SUFFIX = / \([^()]*, #\d+\)$/;

async function main() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db("church");
  const songs = db.collection("songs");

  const hymns = await songs
    .find({ type: "hymn", number: { $nin: [null, ""] } })
    .toArray();
  const reKey = hymns.filter(
    (h) => JSON.stringify(h.identity) !== JSON.stringify(identityKeys(h)),
  );
  const renames = hymns
    .filter((h) => SUFFIX.test(h.title))
    .map((h) => ({
      id: String(h._id),
      from: h.title,
      to: h.title.replace(SUFFIX, ""),
    }));
  console.log(
    `identity to rewrite: ${reKey.length} of ${hymns.length} numbered hymns`,
  );
  console.log(`titles to strip: ${renames.length}`);
  for (const r of renames) console.log(`  ${r.from}  ->  ${r.to}`);

  if (!APPLY) {
    console.log("\nDry run: nothing written. Add --apply to write.");
    await client.close();
    return;
  }

  const dir = path.join(
    os.homedir(),
    "zionsync-backups",
    `pre-hymn-versions-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  );
  fs.mkdirSync(dir, { recursive: true });
  for (const c of ["songs", "service_songs", "serviceDetails", "song_usage"]) {
    const docs = await db.collection(c).find({}).toArray();
    fs.writeFileSync(
      path.join(dir, `${c}.json`),
      BSON.EJSON.stringify(docs, { relaxed: false }),
    );
  }
  console.log(`backup: ${dir}`);

  // Identity first, so a stripped title never meets its sibling's old title key.
  const ops = reKey.map((h) => ({
    updateOne: {
      filter: { _id: h._id },
      update: { $set: { identity: identityKeys(h) } },
    },
  }));
  if (ops.length) {
    const r = await songs.bulkWrite(ops, { ordered: true });
    console.log(`identity rewritten: ${r.modifiedCount}`);
  }
  for (const r of renames) {
    const res = await updateSong(client, db, r.id, { title: r.to });
    console.log(`  ${res.status}: ${res.song?.title ?? r.from}`);
    if (res.status !== "updated") process.exitCode = 1;
  }
  await client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
