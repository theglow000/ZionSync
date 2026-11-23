/**
 * @jest-environment node
 */
import fs from "fs";
import os from "os";
import path from "path";
import { ObjectId } from "mongodb";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { ensureIndexes } from "@/lib/dbIndexes";
import {
  snapshot,
  writeBackup,
  readBackup,
  fingerprint,
  loadInto,
  restoreInto,
} from "./backup";
import { problems, driftReasons, restoreCommand } from "./gates";
import { convertedBefore } from "./steps";

const clean = {
  keeperList: [
    {
      id: "pick|1/5/25|song_0",
      kind: "pick-match",
      options: ["song", "create"],
      fields: { song: ["songRef"] },
      proposal: {},
    },
  ],
  invalidDecisions: [],
  failures: [],
  pendingFailures: [],
};
const decided = { "pick|1/5/25|song_0": { choice: "create" } };

describe("problems (the --apply gate and the live-run check)", () => {
  it("is clean only when every item is decided and nothing failed or waits", () => {
    expect(problems(clean, decided)).toEqual([]);
    expect(problems(clean, {})).toEqual(["1 keeper items lack a decision"]);
    expect(
      problems(clean, { "pick|1/5/25|song_0": { choice: "song" } }),
    ).toEqual(["1 keeper items lack a decision"]); // "song" needs a song
    expect(problems({ ...clean, failures: ["x"] }, decided)).toEqual([
      "1 verify failures",
    ]);
    expect(problems({ ...clean, pendingFailures: ["y"] }, decided)).toEqual([
      "1 checks wait on undecided keeper items",
    ]);
    expect(
      problems({ ...clean, invalidDecisions: ["z"] }, decided),
    ).toHaveLength(1);
  });
});

let mongo;
let db;
let tmp;
beforeAll(async () => {
  mongo = await startMemoryMongo();
  db = mongo.db;
}, 120000);
afterAll(async () => {
  await mongo.stop();
});
beforeEach(async () => {
  await db.dropDatabase();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "song-identity-"));
  await db.collection("songs").insertMany([
    { _id: new ObjectId(), title: "One", type: "contemporary", n: 1.5 },
    { _id: new ObjectId(), title: "Two", type: "hymn", created: new Date(0) },
  ]);
  await db.collection("service_songs").insertOne({ date: "1/5/25" });
  await db.collection("serviceDetails").insertOne({ date: "1/5/25" });
  await db
    .collection("songs")
    .createIndex({ title: 1 }, { unique: true, name: "title_unique" });
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("backups", () => {
  it("round-trips through disk with types and indexes", async () => {
    const snap = await snapshot(db);
    writeBackup(tmp, snap);
    const back = readBackup(tmp);
    expect(fingerprint(back)).toEqual(fingerprint(snap));
    expect(back.data.songs[1].created).toBeInstanceOf(Date);
    expect(back.indexes.songs.map((i) => i.name)).toEqual(["title_unique"]);
    expect(back.data.song_usage).toEqual([]);
  });

  it("refuses to read a backup that was altered", async () => {
    writeBackup(tmp, await snapshot(db));
    fs.writeFileSync(path.join(tmp, "songs.json"), '[{"_id":1}]');
    expect(() => readBackup(tmp)).toThrow(/round-trip/);
  });

  it("drift: any change on live since the backup refuses --apply", async () => {
    const before = fingerprint(await snapshot(db));
    expect(driftReasons(before, fingerprint(await snapshot(db)))).toEqual([]);
    await db
      .collection("songs")
      .updateOne({ title: "One" }, { $set: { notes: "new" } });
    expect(driftReasons(before, fingerprint(await snapshot(db)))).toEqual([
      "live changed since the backup: songs",
    ]);
  });

  it("the dry-run copy gets live's indexes", async () => {
    const snap = await snapshot(db);
    const copy = mongo.client.db("dryrun_copy");
    await copy.dropDatabase();
    await loadInto(copy, snap);
    const names = (await copy.collection("songs").listIndexes().toArray()).map(
      (i) => i.name,
    );
    expect(names).toContain("title_unique");
    await expect(
      copy.collection("songs").insertOne({ title: "One" }),
    ).rejects.toThrow(/duplicate key/);
  });

  it("restore puts back documents and indexes exactly", async () => {
    const snap = await snapshot(db);
    writeBackup(tmp, snap);
    await db.collection("songs").deleteMany({});
    await db.collection("songs").dropIndex("title_unique");
    await db.collection("song_usage").insertOne({ songId: new ObjectId() });
    await ensureIndexes(db);
    expect(await restoreInto(db, readBackup(tmp))).toEqual([]);
    expect(fingerprint(await snapshot(db))).toEqual(fingerprint(snap));
    const names = (await db.collection("songs").listIndexes().toArray())
      .map((i) => i.name)
      .sort();
    expect(names).toEqual(["_id_", "title_unique"]);
    expect(restoreCommand("/b/x")).toContain(
      'scripts/restore-song-identity.js "/b/x" --apply',
    );
  });
});

describe("re-run guard", () => {
  it("spots any trace of an earlier run", async () => {
    expect(await convertedBefore(db)).toBeNull();
    await db
      .collection("songs")
      .insertOne({ title: "Row", type: "hymn", source: "ELW2006" });
    expect(await convertedBefore(db)).toMatch(/source or identity/);
    await db.collection("songs").deleteMany({ source: "ELW2006" });
    await db.collection("song_usage").insertOne({ songId: new ObjectId() });
    expect(await convertedBefore(db)).toMatch(/history record/);
    await db.collection("song_usage").deleteMany({});
    await db
      .collection("service_songs")
      .updateOne({ date: "1/5/25" }, { $set: { picks: {} } });
    expect(await convertedBefore(db)).toMatch(/picks/);
  });
});
