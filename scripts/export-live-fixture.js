// READ-ONLY export of live data for tests, to ~/zionsync-fixtures/<ISO time>/
// (outside the repo: real church data must never enter it).
//   node --env-file=.env.local node_modules/.bin/jiti scripts/export-live-fixture.js
import fs from "fs";
import os from "os";
import path from "path";
import { MongoClient, BSON } from "mongodb";

const COLLECTIONS = ["songs", "service_songs", "serviceDetails", "song_usage"];
const ejson = (x) => BSON.EJSON.stringify(x, { relaxed: false }, 1);

async function main() {
  const dir = path.join(
    os.homedir(),
    "zionsync-fixtures",
    new Date().toISOString().replace(/[:.]/g, "-"),
  );
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const client = new MongoClient(process.env.MONGODB_URI);
  try {
    await client.connect();
    const db = client.db("church");
    for (const name of COLLECTIONS) {
      const docs = await db.collection(name).find({}).toArray();
      const text = ejson(docs);
      const back = BSON.EJSON.parse(text, { relaxed: false });
      if (ejson(back) !== text) throw new Error(`round-trip mismatch: ${name}`);
      fs.writeFileSync(path.join(dir, `${name}.json`), text, { mode: 0o600 });
      console.log(`${name}: ${docs.length}`);
    }
  } finally {
    await client.close();
  }
  console.log(`fixture folder: ${dir}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
