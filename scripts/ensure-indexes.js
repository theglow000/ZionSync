// Lists the database's unique indexes and anything that blocks them; with
// --apply, creates the missing ones (createIndex is a no-op for ones that
// exist). It never deletes or changes a record.
//
// Before the sign-ups index can be built, any date with two presentation
// sign-ups must be cleaned up (keep the newest: it is the one the page
// shows). That cleanup is a live-data write: back up `signups` first and do
// it only with the keeper's OK.
//
//   Report (default, writes nothing):
//     node --env-file=.env.local node_modules/.bin/jiti scripts/ensure-indexes.js
//   Create the missing indexes (refuses while duplicates remain):
//     ... scripts/ensure-indexes.js --apply
import path from "path";
/* global __filename */ // jiti runs this file as CommonJS
import createJITI from "jiti";
import { MongoClient } from "mongodb";

const load = createJITI(__filename, {
  alias: { "@": path.resolve(__dirname, "../src") },
});
const { INDEXES, ensureIndexes } = load("@/lib/dbIndexes");

const sameKey = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
  const apply = process.argv.includes("--apply");
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  try {
    const db = client.db("church");
    for (const [collection, key] of INDEXES) {
      const have = await db
        .collection(collection)
        .indexes()
        .catch(() => []);
      const found = have.find((ix) => sameKey(ix.key, key));
      const state = !found
        ? "MISSING"
        : found.unique
          ? "ok"
          : "exists but NOT unique";
      console.log(`${collection} ${JSON.stringify(key)}: ${state}`);
    }

    const dupes = await db
      .collection("signups")
      .aggregate([
        { $sort: { timestamp: 1, _id: 1 } },
        {
          $group: {
            _id: "$date",
            n: { $sum: 1 },
            names: { $push: { name: "$name", timestamp: "$timestamp" } },
          },
        },
        { $match: { n: { $gt: 1 } } },
      ])
      .toArray();
    console.log(
      `\nDates with more than one presentation sign-up: ${dupes.length}`,
    );
    for (const d of dupes) {
      const list = d.names.map(
        (x) =>
          `${x.name} (${x.timestamp ? new Date(x.timestamp).toISOString() : "no time"})`,
      );
      console.log(
        `  ${d._id}: ${list.join(", ")} -> page shows ${d.names.at(-1).name}`,
      );
    }

    if (!apply) {
      console.log("\nReport only. Nothing was written.");
      return;
    }
    if (dupes.length) {
      console.log("\nNot applied: clean up the duplicate sign-ups first.");
      process.exitCode = 1;
      return;
    }
    await ensureIndexes(db);
    console.log("\nIndexes ensured.");
  } finally {
    await client.close();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
