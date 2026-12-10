// Read-only: lists records in the LIVE database that look like test data.
// Run after any testing that touched the live site; anything listed should be
// removed (with a backup) before the session ends. Prints nothing else.
//
//   node --env-file=.env.local scripts/find-test-data.mjs
import { MongoClient } from "mongodb";

const TEST = /\btest(ing)?\b|\bdummy\b|\basdf\b/i;
const CHECKS = [
  ["serviceDetails", ["title"]],
  ["service_songs", ["updatedBy"]],
  ["songs", ["title", "author"]],
  ["custom_services", ["name"]],
  ["signups", ["name"]],
  ["worship_assignments", ["team", "name"]],
  ["worship_users", ["name"]],
  ["av_users", ["name"]],
  ["users", ["name"]],
];

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db("church");
  let found = 0;
  for (const [col, fields] of CHECKS) {
    const or = fields.map((f) => ({
      [f]: { $regex: TEST.source, $options: "i" },
    }));
    const docs = await db.collection(col).find({ $or: or }).limit(50).toArray();
    for (const d of docs) {
      found++;
      const shown = fields.map((f) => `${f}=${JSON.stringify(d[f])}`).join(" ");
      console.log(`${col} ${d.date ?? ""} ${shown} (_id ${d._id})`);
    }
  }
  const usage = await db
    .collection("song_usage")
    .find({ "uses.addedBy": { $regex: TEST.source, $options: "i" } })
    .project({ title: 1 })
    .toArray();
  for (const u of usage) {
    found++;
    console.log(
      `song_usage history added by a test: ${u.title} (_id ${u._id})`,
    );
  }
  console.log(
    found ? `\n${found} test-looking record(s).` : "No test data found.",
  );
  await client.close();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
