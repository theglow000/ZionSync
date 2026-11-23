/**
 * @jest-environment node
 *
 * Runs the song identity conversion on a real-data fixture, outside the repo:
 *   ZIONSYNC_FIXTURE=~/zionsync-fixtures/<time> npm run test:live
 * Skipped when ZIONSYNC_FIXTURE is unset. Undecided keeper-list items leave
 * their own checks pending; everything else must verify clean.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { BSON } from "mongodb";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { runConversion, undecidedItems } from "../../scripts/conversion/steps";

const FIXTURE = process.env.ZIONSYNC_FIXTURE;
const DECISIONS =
  process.env.ZIONSYNC_DECISIONS ||
  path.join(os.homedir(), "zionsync-backups", "song-identity-decisions.json");
const COLLECTIONS = ["songs", "service_songs", "serviceDetails", "song_usage"];
const HYMNALS = ["ELW2006", "LBoW1978", "WOV"].flatMap((code) =>
  JSON.parse(
    fs.readFileSync(
      path.join(__dirname, `../../scripts/hymnals/data/${code}.json`),
      "utf8",
    ),
  ),
);

(FIXTURE ? describe : describe.skip)("conversion on the live fixture", () => {
  let mongo;
  let result;
  beforeAll(async () => {
    mongo = await startMemoryMongo();
    for (const name of COLLECTIONS) {
      const docs = BSON.EJSON.parse(
        fs.readFileSync(path.join(FIXTURE, `${name}.json`), "utf8"),
        { relaxed: false },
      );
      if (docs.length) await mongo.db.collection(name).insertMany(docs);
    }
    const decisions = fs.existsSync(DECISIONS)
      ? JSON.parse(fs.readFileSync(DECISIONS, "utf8"))
      : {};
    result = await runConversion(mongo.db, {
      client: mongo.client,
      hymnals: HYMNALS,
      decisions,
    });
    const kinds = {};
    for (const i of result.keeperList) kinds[i.kind] = (kinds[i.kind] || 0) + 1;
    console.log(
      JSON.stringify({
        counts: result.counts,
        keeperKinds: kinds,
        undecided: undecidedItems(result.keeperList, decisions).length,
        pendingChecks: result.pendingFailures.length,
        titleChanges: result.titleChanges.length,
        lineChanges: result.lineChanges.length,
        cleanupExamples: result.cleanupExamples.length,
      }),
    );
  }, 300000);
  afterAll(async () => {
    await mongo.stop();
  });

  it("verifies clean (step 8 returns [])", () => {
    expect(result.failures).toEqual([]);
  });

  it("counts My Hope #596 once and #597 twice", async () => {
    const hymn = (number) =>
      mongo.db
        .collection("songs")
        .findOne({ type: "hymn", hymnal: "cranberry", number });
    expect((await hymn("596")).usageCount).toBe(1);
    expect((await hymn("597")).usageCount).toBe(2);
  });
});
