/**
 * @jest-environment node
 */
import { ObjectId } from "mongodb";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { ensureIndexes } from "@/lib/dbIndexes";
import {
  syncSongUsageForDate,
  refreshSongStats,
  usageDateKey,
} from "./songUsageSync";

let mongo;
let db;
beforeAll(async () => {
  mongo = await startMemoryMongo();
  db = mongo.db;
  await ensureIndexes(db);
}, 120000);
afterAll(() => mongo.stop());
beforeEach(async () => {
  await db.collection("song_usage").deleteMany({});
  await db.collection("songs").deleteMany({});
});

const use = (iso) => ({ dateUsed: new Date(iso), service: "x" });
const newSong = async (title, extra = {}) => {
  const _id = new ObjectId();
  await db.collection("songs").insertOne({
    _id,
    title,
    type: "hymn",
    identity: [_id.toHexString()],
    usageCount: 0,
    ...extra,
  });
  return _id;
};
const pick = (id, title = "T") => ({
  songId: id.toHexString(),
  title,
  type: "hymn",
});
const usageOf = async (id) =>
  db.collection("song_usage").findOne({ songId: id });
const datesOf = async (id) =>
  ((await usageOf(id))?.uses || []).map((u) => usageDateKey(u.dateUsed)).sort();

describe("usageDateKey", () => {
  test("reads every stored time-of-day convention as the right service date", () => {
    expect(usageDateKey(new Date("2026-02-08T23:59:59.999Z"))).toBe("2/8/26");
    expect(usageDateKey(new Date("2025-11-10T05:59:59.999Z"))).toBe("11/9/25");
    expect(usageDateKey(new Date("2026-03-22T12:00:00.000Z"))).toBe("3/22/26");
  });
});

describe("syncSongUsageForDate", () => {
  test("swapping A for B moves that date's use and leaves A's other dates", async () => {
    const a = await newSong("A");
    const b = await newSong("B");
    await syncSongUsageForDate(db, "1/4/26", { ln_1: pick(a) }, {});
    await syncSongUsageForDate(db, "3/15/26", { ln_1: pick(a) }, {});
    await syncSongUsageForDate(db, "3/15/26", { ln_1: pick(b) }, {});
    expect(await datesOf(a)).toEqual(["1/4/26"]);
    expect(await datesOf(b)).toEqual(["3/15/26"]);
    expect((await db.collection("songs").findOne({ _id: a })).usageCount).toBe(
      1,
    );
  });

  test("same title in two hymnals keeps separate counts (My Hope: #596 once, #597 twice)", async () => {
    const s596 = await newSong("My Hope", { number: "596" });
    const s597 = await newSong("My Hope", { number: "597" });
    await syncSongUsageForDate(db, "1/4/26", { a: pick(s596, "My Hope") }, {});
    await syncSongUsageForDate(db, "1/11/26", { a: pick(s597, "My Hope") }, {});
    await syncSongUsageForDate(db, "1/18/26", { a: pick(s597, "My Hope") }, {});
    const count = async (id) =>
      (await db.collection("songs").findOne({ _id: id })).usageCount;
    expect(await count(s596)).toBe(1);
    expect(await count(s597)).toBe(2);
  });

  test("is idempotent and creates { songId, title, type, uses } when missing", async () => {
    const a = await newSong("A");
    const picks = { a: pick(a, "A") };
    await syncSongUsageForDate(db, "3/15/26", picks, {
      service: "communion",
      addedBy: "me",
    });
    await syncSongUsageForDate(db, "3/15/26", picks, {});
    const doc = await usageOf(a);
    expect(doc).toMatchObject({ title: "A", type: "hymn" });
    expect(doc.uses).toHaveLength(1);
    expect(doc.uses[0]).toMatchObject({ service: "communion", addedBy: "me" });
    expect(await db.collection("song_usage").countDocuments()).toBe(1);
  });

  test("clearing every pick empties the date, keeps the record, zeroes the count", async () => {
    const a = await newSong("A");
    await syncSongUsageForDate(db, "3/15/26", { a: pick(a) }, {});
    await syncSongUsageForDate(db, "3/15/26", {}, {});
    expect((await usageOf(a)).uses).toEqual([]);
    expect((await db.collection("songs").findOne({ _id: a })).usageCount).toBe(
      0,
    );
  });

  test("duplicate entries on the date collapse to one, never zero", async () => {
    const a = await newSong("A");
    await db.collection("song_usage").insertOne({
      songId: a,
      title: "A",
      type: "hymn",
      uses: [use("2026-03-15T12:00:00Z"), use("2026-03-15T12:00:00Z")],
    });
    await syncSongUsageForDate(db, "3/15/26", { a: pick(a) }, {});
    expect(await datesOf(a)).toEqual(["3/15/26"]);
  });

  test("the same song on two lines counts once; blank picks are ignored", async () => {
    const a = await newSong("A");
    await syncSongUsageForDate(
      db,
      "3/15/26",
      { x: pick(a), y: pick(a), z: { title: "" } },
      {},
    );
    expect(await datesOf(a)).toEqual(["3/15/26"]);
  });

  test("two saves of different dates at once both keep their change", async () => {
    const a = await newSong("A");
    await syncSongUsageForDate(db, "3/22/26", { a: pick(a) }, {});
    await Promise.all([
      syncSongUsageForDate(db, "3/15/26", { a: pick(a) }, {}),
      syncSongUsageForDate(db, "3/22/26", {}, {}),
    ]);
    expect(await datesOf(a)).toEqual(["3/15/26"]);
  });

  test("works inside a session", async () => {
    const a = await newSong("A");
    await mongo.client.withSession((session) =>
      session.withTransaction(() =>
        syncSongUsageForDate(db, "3/15/26", { a: pick(a) }, {}, session),
      ),
    );
    expect(await datesOf(a)).toEqual(["3/15/26"]);
  });
});

describe("refreshSongStats", () => {
  test("usageCount is the total uses for that songId", async () => {
    const a = await newSong("A", { usageCount: 9 });
    await db.collection("song_usage").insertOne({
      songId: a,
      title: "A",
      type: "hymn",
      uses: [use("2026-01-04T12:00:00Z"), use("2026-01-11T12:00:00Z")],
    });
    await refreshSongStats(db, [a]);
    const song = await db.collection("songs").findOne({ _id: a });
    expect(song.usageCount).toBe(2);
    expect(song).not.toHaveProperty("rotationStatus");
  });
});
