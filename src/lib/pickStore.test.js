/**
 * @jest-environment node
 */
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { ensureIndexes } from "@/lib/dbIndexes";
import { createSong } from "@/lib/songStore";
import { savePicks } from "./pickStore";

let mongo;
let db;
beforeAll(async () => {
  mongo = await startMemoryMongo();
  db = mongo.db;
}, 120000);
afterAll(async () => {
  await mongo.stop();
});

const DATE = "1/4/26";
const LINE_A = "ln_aaaaaaaaaaaa";
const LINE_B = "ln_bbbbbbbbbbbb";
const LINE_NEW = "ln_nnnnnnnnnnnn";

let grace;
let shine;
beforeEach(async () => {
  for (const c of ["songs", "song_usage", "service_songs", "serviceDetails"])
    await db.collection(c).deleteMany({});
  await ensureIndexes(db);
  grace = (
    await createSong(db, {
      title: "Amazing Grace",
      type: "hymn",
      hymnal: "cranberry",
      number: "779",
    })
  ).song;
  shine = (
    await createSong(db, {
      title: "Shine, Jesus, Shine",
      type: "contemporary",
      author: "Graham Kendrick",
    })
  ).song;
  await db.collection("serviceDetails").insertOne({
    date: DATE,
    type: "communion",
    elements: [
      { id: LINE_A, type: "song_hymn", content: "Opening Hymn:" },
      { id: "ln_gggggggggggg", type: "liturgy", content: "Greeting" },
      { id: LINE_B, type: "song_hymn", content: "Sending Song:" },
    ],
  });
});

const save = (picks) =>
  savePicks(mongo.client, db, { date: DATE, picks, updatedBy: "Tester" });
const details = () => db.collection("serviceDetails").findOne({ date: DATE });
const lineById = async (id) =>
  (await details()).elements.find((el) => el.id === id);

describe("savePicks", () => {
  test("a pick saved for line B stays on line B after the pastor inserts a song line before it", async () => {
    // The pastor inserts a new song line at the top between the worship
    // team loading the card and saving it.
    await db.collection("serviceDetails").updateOne(
      { date: DATE },
      {
        $push: {
          elements: {
            $each: [{ id: LINE_NEW, type: "song_hymn", content: "Prelude:" }],
            $position: 0,
          },
        },
      },
    );
    const r = await save({ [LINE_B]: { songId: String(shine._id) } });
    expect(r.status).toBe("saved");

    const sd = await details();
    expect(sd.elements.map((el) => el.id)).toEqual([
      LINE_NEW,
      LINE_A,
      "ln_gggggggggggg",
      LINE_B,
    ]);
    expect(sd.elements[3].content).toBe(
      "Sending Song: Shine, Jesus, Shine - Graham Kendrick",
    );
    expect(sd.elements[3].selection).toMatchObject({
      songId: String(shine._id),
      content: "Sending Song",
    });
    expect(sd.elements[0].content).toBe("Prelude: <Awaiting Song Selection>");
    expect(sd.elements[0].selection).toBeNull();
    const ss = await db.collection("service_songs").findOne({ date: DATE });
    expect(Object.keys(ss.picks)).toEqual([LINE_B]);
  });

  test("a request claiming another title stores the song's real facts", async () => {
    const r = await save({
      [LINE_A]: {
        songId: String(grace._id),
        title: "Wrong",
        number: "1",
        hymnal: "green",
        notes: "Verses 1-3",
      },
    });
    expect(r.status).toBe("saved");
    const pick = {
      songId: String(grace._id),
      title: "Amazing Grace",
      type: "hymn",
      number: "779",
      hymnal: "cranberry",
      author: "",
      notes: "Verses 1-3",
    };
    expect(r.picks[LINE_A]).toEqual(pick);
    const ss = await db.collection("service_songs").findOne({ date: DATE });
    expect(ss.picks[LINE_A]).toEqual(pick);
    expect(ss.updatedBy).toBe("Tester");
    const line = await lineById(LINE_A);
    expect(line.content).toBe("Opening Hymn: Amazing Grace #779 (Cranberry)");
    expect(line.selection).toEqual({ ...pick, content: "Opening Hymn" });
  });

  test("a pick for a removed line is refused and nothing is written", async () => {
    const before = await details();
    const r = await save({
      [LINE_A]: { songId: String(grace._id) },
      ln_removed0000: { songId: String(shine._id) },
    });
    expect(r).toEqual({ status: "line-gone", lineIds: ["ln_removed0000"] });
    expect(await details()).toEqual(before);
    expect(await db.collection("service_songs").countDocuments()).toBe(0);
    expect(await db.collection("song_usage").countDocuments()).toBe(0);
  });

  test("a pick for a line that is no longer a song line is refused", async () => {
    const r = await save({ ln_gggggggggggg: { songId: String(grace._id) } });
    expect(r).toEqual({ status: "line-gone", lineIds: ["ln_gggggggggggg"] });
  });

  test("an unknown songId is refused", async () => {
    const r = await save({
      [LINE_A]: { songId: "0123456789abcdef01234567" },
      [LINE_B]: { songId: "not-an-id" },
    });
    expect(r).toEqual({
      status: "unknown-song",
      songIds: ["0123456789abcdef01234567", "not-an-id"],
    });
    expect(await db.collection("service_songs").countDocuments()).toBe(0);
  });

  test("clearing a pick sets the line back to awaiting and removes that date's use", async () => {
    await save({
      [LINE_A]: { songId: String(grace._id) },
      [LINE_B]: { songId: String(shine._id) },
    });
    expect(await db.collection("song_usage").countDocuments()).toBe(2);

    const r = await save({ [LINE_B]: { songId: String(shine._id) } });
    expect(r.status).toBe("saved");
    const line = await lineById(LINE_A);
    expect(line.content).toBe("Opening Hymn: <Awaiting Song Selection>");
    expect(line.selection).toBeNull();
    const ss = await db.collection("service_songs").findOne({ date: DATE });
    expect(Object.keys(ss.picks)).toEqual([LINE_B]);
    const graceUse = await db
      .collection("song_usage")
      .findOne({ songId: grace._id });
    expect(graceUse.uses).toEqual([]);
    const shineUse = await db
      .collection("song_usage")
      .findOne({ songId: shine._id });
    expect(shineUse.uses).toHaveLength(1);
    expect(shineUse.uses[0]).toMatchObject({
      service: "communion",
      addedBy: "Tester",
    });
  });

  test("a history sync failure never fails the save", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    // History reads fail; the order of worship and picks must still save
    const brokenDb = {
      collection: (name) =>
        name === "song_usage"
          ? {
              find: () => {
                throw new Error("boom");
              },
            }
          : db.collection(name),
    };
    const r = await savePicks(mongo.client, brokenDb, {
      date: DATE,
      picks: { [LINE_A]: { songId: String(grace._id) } },
      updatedBy: "Tester",
    });
    expect(r.status).toBe("saved");
    expect((await lineById(LINE_A)).content).toBe(
      "Opening Hymn: Amazing Grace #779 (Cranberry)",
    );
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
