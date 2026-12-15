/**
 * @jest-environment node
 */
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { ensureIndexes } from "@/lib/dbIndexes";
import { createSong } from "@/lib/songStore";
import { deleteService, saveOrder, savePicks } from "./pickStore";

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

// Saves from a card that loaded the date's current picks
const storedPicks = async () =>
  (await db.collection("service_songs").findOne({ date: DATE }))?.picks || {};
const save = async (picks) =>
  savePicks(mongo.client, db, {
    date: DATE,
    picks,
    expectedPicks: await storedPicks(),
    updatedBy: "Tester",
  });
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

  test("the picks record carries a sortable date", async () => {
    await save({ [LINE_A]: { songId: String(grace._id) } });
    const doc = await db.collection("service_songs").findOne({ date: DATE });
    expect(doc.sortDate).toBe("2026-01-04");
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
      expectedPicks: {},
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

describe("savePicks stale-card check", () => {
  test("a card that loaded before someone else saved is refused and nothing is written", async () => {
    const loaded = await storedPicks(); // both cards open on an empty date
    await savePicks(mongo.client, db, {
      date: DATE,
      picks: { [LINE_A]: { songId: String(grace._id), notes: "v1-3" } },
      expectedPicks: loaded,
      updatedBy: "Ann",
    });
    const r = await savePicks(mongo.client, db, {
      date: DATE,
      picks: { [LINE_B]: { songId: String(shine._id) } },
      expectedPicks: loaded,
      updatedBy: "Bob",
    });
    expect(r).toEqual({ status: "stale" });
    const stored = await storedPicks();
    expect(Object.keys(stored)).toEqual([LINE_A]);
    expect(stored[LINE_A].notes).toBe("v1-3");
    expect((await lineById(LINE_B)).selection ?? null).toBeNull();
  });

  test("a notes-only change by someone else also counts", async () => {
    await save({ [LINE_A]: { songId: String(grace._id), notes: "" } });
    const loaded = await storedPicks();
    await save({ [LINE_A]: { songId: String(grace._id), notes: "v1" } });
    const r = await savePicks(mongo.client, db, {
      date: DATE,
      picks: { [LINE_A]: { songId: String(shine._id) } },
      expectedPicks: loaded,
      updatedBy: "Bob",
    });
    expect(r.status).toBe("stale");
  });

  test("an empty, never-loaded card cannot wipe the date's picks", async () => {
    await save({ [LINE_A]: { songId: String(grace._id) } });
    const r = await savePicks(mongo.client, db, {
      date: DATE,
      picks: {},
      expectedPicks: {},
      updatedBy: "Bob",
    });
    expect(r.status).toBe("stale");
    expect(Object.keys(await storedPicks())).toEqual([LINE_A]);
  });

  test("a save without expectedPicks (a tab from before this check) is refused", async () => {
    const r = await savePicks(mongo.client, db, {
      date: DATE,
      picks: { [LINE_A]: { songId: String(grace._id) } },
      updatedBy: "Old tab",
    });
    expect(r.status).toBe("stale");
    expect(await storedPicks()).toEqual({});
  });

  test("an unchanged date saves; notes compare trimmed", async () => {
    await save({ [LINE_A]: { songId: String(grace._id), notes: "v1 " } });
    const r = await savePicks(mongo.client, db, {
      date: DATE,
      picks: { [LINE_A]: { songId: String(grace._id), notes: "v2" } },
      expectedPicks: { [LINE_A]: { songId: String(grace._id), notes: " v1" } },
      updatedBy: "Ann",
    });
    expect(r.status).toBe("saved");
  });
});

describe("deleteService", () => {
  test("removes the order, the picks and that date's song history; other dates keep theirs", async () => {
    await save({
      [LINE_A]: { songId: String(grace._id) },
      [LINE_B]: { songId: String(shine._id) },
    });
    // Another date also sang Amazing Grace
    const OTHER = "1/11/26";
    await db.collection("serviceDetails").insertOne({
      date: OTHER,
      type: "communion",
      elements: [{ id: LINE_A, type: "song_hymn", content: "Opening Hymn:" }],
    });
    await savePicks(mongo.client, db, {
      date: OTHER,
      picks: { [LINE_A]: { songId: String(grace._id) } },
      expectedPicks: {},
      updatedBy: "Tester",
    });

    const r = await deleteService(mongo.client, db, DATE);
    expect(r).toEqual({ status: "deleted", historyCleared: true });
    expect(await details()).toBeNull();
    expect(
      await db.collection("service_songs").findOne({ date: DATE }),
    ).toBeNull();
    const graceUse = await db
      .collection("song_usage")
      .findOne({ songId: grace._id });
    expect(graceUse.uses).toHaveLength(1); // only 1/11/26 is left
    const shineUse = await db
      .collection("song_usage")
      .findOne({ songId: shine._id });
    expect(shineUse.uses).toEqual([]);
    expect(
      (await db.collection("songs").findOne({ _id: shine._id })).usageCount,
    ).toBe(0);
    expect(
      await db.collection("service_songs").findOne({ date: OTHER }),
    ).not.toBeNull();
  });

  test("a date with no service answers not-found and changes nothing", async () => {
    await save({ [LINE_A]: { songId: String(grace._id) } });
    const r = await deleteService(mongo.client, db, "2/1/26");
    expect(r).toEqual({ status: "not-found" });
    expect(await db.collection("song_usage").countDocuments()).toBe(1);
  });
});

describe("savePicks transaction touches", () => {
  test("a pick save always writes the date's order of worship, so a concurrent order save conflicts", async () => {
    await save({});
    expect((await details()).picksUpdatedAt).toBeInstanceOf(Date);
  });
});

describe("saveOrder", () => {
  const order = (elements, extra = {}) =>
    saveOrder(mongo.client, db, {
      date: DATE,
      type: "communion",
      content: elements.map((e) => e.content).join("\n"),
      setting: "",
      elements,
      ...extra,
    });

  test("a pastor save carrying a stale selection does not change the worship team's pick", async () => {
    await save({ [LINE_A]: { songId: String(grace._id) } });
    const r = await order([
      {
        id: LINE_A,
        type: "song_hymn",
        content: "Opening Hymn: Shine, Jesus, Shine - Graham Kendrick",
        selection: { songId: String(shine._id), title: "Shine, Jesus, Shine" },
      },
      { id: "ln_gggggggggggg", type: "liturgy", content: "Greeting" },
      { id: LINE_B, type: "song_hymn", content: "Sending Song:" },
    ]);
    expect(r).toEqual({ status: "saved", unplaced: [] });

    const line = await lineById(LINE_A);
    expect(line.content).toBe("Opening Hymn: Amazing Grace #779 (Cranberry)");
    expect(line.selection).toMatchObject({
      songId: String(grace._id),
      title: "Amazing Grace",
      content: "Opening Hymn",
    });
    expect((await lineById(LINE_B)).selection).toBeNull();
    const ss = await db.collection("service_songs").findOne({ date: DATE });
    expect(ss.picks[LINE_A].songId).toBe(String(grace._id));
    const sd = await details();
    expect(sd.type).toBe("communion");
    expect(typeof sd.lastUpdated).toBe("string");
  });

  test("removing a picked song line moves its pick to unplaced and returns it", async () => {
    await save({
      [LINE_A]: { songId: String(grace._id) },
      [LINE_B]: { songId: String(shine._id), notes: "Verse 1" },
    });
    const r = await order([
      { id: LINE_A, type: "song_hymn", content: "Opening Hymn:" },
      { id: "ln_gggggggggggg", type: "liturgy", content: "Greeting" },
    ]);
    expect(r).toEqual({
      status: "saved",
      unplaced: [
        { lineId: LINE_B, label: "Sending Song", title: "Shine, Jesus, Shine" },
      ],
    });

    const ss = await db.collection("service_songs").findOne({ date: DATE });
    expect(Object.keys(ss.picks)).toEqual([LINE_A]);
    expect(ss.unplaced).toEqual([
      expect.objectContaining({
        lineId: LINE_B,
        songId: String(shine._id),
        title: "Shine, Jesus, Shine",
        notes: "Verse 1",
        reason: `line removed ${DATE}`,
      }),
    ]);
    const sd = await details();
    expect(sd.elements.map((e) => e.id)).toEqual([LINE_A, "ln_gggggggggggg"]);
    expect(sd.elements[0].content).toBe(
      "Opening Hymn: Amazing Grace #779 (Cranberry)",
    );
    // The removed line's song is no longer that date's use
    const shineUse = await db
      .collection("song_usage")
      .findOne({ songId: shine._id });
    expect(shineUse.uses).toEqual([]);
  });

  describe("a tab loaded before the line-id conversion", () => {
    // Its ids come from the old scheme, so none match the stored lines.
    const staleOrder = [
      {
        id: "song_hymn-opening-hymn-0",
        type: "song_hymn",
        content: "Opening Hymn:",
      },
      { id: "liturgy-greeting-1", type: "liturgy", content: "Greeting" },
      {
        id: "song_hymn-sending-song-2",
        type: "song_hymn",
        content: "Sending Song:",
      },
    ];

    test("is refused with reload when the date has picks, and nothing is written", async () => {
      await save({ [LINE_A]: { songId: String(grace._id) } });
      const before = await details();
      const r = await order(staleOrder);
      expect(r.status).toBe("reload");
      expect(await details()).toEqual(before);
      const ss = await db.collection("service_songs").findOne({ date: DATE });
      expect(Object.keys(ss.picks)).toEqual([LINE_A]);
      expect(ss.unplaced || []).toEqual([]);
    });

    test("saves normally when the date has no picks", async () => {
      const r = await order(staleOrder);
      expect(r).toEqual({ status: "saved", unplaced: [] });
    });
  });

  test("a current client replacing every line still saves: it says which lines it loaded", async () => {
    await save({ [LINE_A]: { songId: String(grace._id) } });
    const r = await order(
      [
        { id: LINE_NEW, type: "song_hymn", content: "Prelude:" },
        { id: "ln_hhhhhhhhhhhh", type: "liturgy", content: "Blessing" },
      ],
      { loadedLineIds: [LINE_A, "ln_gggggggggggg", LINE_B] },
    );
    expect(r.status).toBe("saved");
    expect(r.unplaced.map((p) => p.lineId)).toEqual([LINE_A]);
  });

  test("a current client keeping any stored line saves without saying what it loaded", async () => {
    await save({ [LINE_A]: { songId: String(grace._id) } });
    const r = await order([
      { id: "ln_gggggggggggg", type: "liturgy", content: "Greeting" },
      { id: LINE_NEW, type: "song_hymn", content: "Prelude:" },
    ]);
    expect(r.status).toBe("saved");
    expect(r.unplaced.map((p) => p.lineId)).toEqual([LINE_A]);
  });

  test("two elements sharing an id are refused and nothing is written", async () => {
    const r = await order([
      { id: LINE_A, type: "song_hymn", content: "Opening Hymn:" },
      { id: LINE_A, type: "song_hymn", content: "Sending Song:" },
    ]);
    expect(r.status).toBe("invalid");
    expect(r.errors.length).toBeGreaterThan(0);
    expect((await details()).elements).toHaveLength(3);
  });

  test("an unreadable date is refused and nothing is written", async () => {
    const r = await saveOrder(mongo.client, db, {
      date: "2026-01-11",
      elements: [{ id: LINE_A, type: "song_hymn", content: "Opening Hymn:" }],
    });
    expect(r.status).toBe("invalid");
    expect(
      await db
        .collection("serviceDetails")
        .countDocuments({ date: "2026-01-11" }),
    ).toBe(0);
  });

  test("an element without an id is refused", async () => {
    const r = await order([{ type: "liturgy", content: "Greeting" }]);
    expect(r.status).toBe("invalid");
  });

  test("a first save for a new date upserts the order with no picks doc", async () => {
    const r = await saveOrder(mongo.client, db, {
      date: "1/11/26",
      type: "no_communion",
      content: "Opening Hymn:",
      setting: "",
      elements: [{ id: LINE_A, type: "song_hymn", content: "Opening Hymn:" }],
      liturgical: { season: "epiphany" },
    });
    expect(r).toEqual({ status: "saved", unplaced: [] });
    const sd = await db
      .collection("serviceDetails")
      .findOne({ date: "1/11/26" });
    expect(sd.elements[0].content).toBe(
      "Opening Hymn: <Awaiting Song Selection>",
    );
    expect(sd.liturgical).toEqual({ season: "epiphany" });
    expect(sd.sortDate).toBe("2026-01-11");
    expect(
      await db.collection("service_songs").countDocuments({ date: "1/11/26" }),
    ).toBe(0);
  });
});

describe("saveOrder and savePicks at the same moment", () => {
  test("every round: right song on the right line, no lost line, no lost pick", async () => {
    for (let round = 0; round < 15; round++) {
      await db.collection("service_songs").deleteMany({});
      await db.collection("serviceDetails").updateOne(
        { date: DATE },
        {
          $set: {
            elements: [
              { id: LINE_A, type: "song_hymn", content: "Opening Hymn:" },
              { id: "ln_gggggggggggg", type: "liturgy", content: "Greeting" },
              { id: LINE_B, type: "song_hymn", content: "Sending Song:" },
            ],
          },
        },
      );
      // An earlier pick exists, so both saves write the same two documents.
      await save({ [LINE_A]: { songId: String(grace._id) } });

      // The pastor inserts a song line at the top while the worship team
      // picks for line B.
      const pastor = saveOrder(mongo.client, db, {
        date: DATE,
        type: "communion",
        content: "",
        setting: "",
        elements: [
          { id: LINE_NEW, type: "song_hymn", content: "Prelude:" },
          { id: LINE_A, type: "song_hymn", content: "Opening Hymn:" },
          { id: "ln_gggggggggggg", type: "liturgy", content: "Greeting" },
          { id: LINE_B, type: "song_hymn", content: "Sending Song:" },
        ],
      });
      const team = save({
        [LINE_A]: { songId: String(grace._id) },
        [LINE_B]: { songId: String(shine._id), notes: "Verse 1" },
      });
      const [o, p] = await Promise.all([pastor, team]);
      expect(o.status).toBe("saved");
      expect(o.unplaced).toEqual([]);
      expect(p.status).toBe("saved");

      const sd = await details();
      expect(sd.elements.map((e) => e.id)).toEqual([
        LINE_NEW,
        LINE_A,
        "ln_gggggggggggg",
        LINE_B,
      ]);
      const byId = Object.fromEntries(sd.elements.map((e) => [e.id, e]));
      expect(byId[LINE_NEW].selection).toBeNull();
      expect(byId[LINE_A].selection.songId).toBe(String(grace._id));
      expect(byId[LINE_B].selection.songId).toBe(String(shine._id));
      expect(byId[LINE_B].content).toBe(
        "Sending Song: Shine, Jesus, Shine - Graham Kendrick",
      );
      const ss = await db.collection("service_songs").findOne({ date: DATE });
      expect(Object.keys(ss.picks).sort()).toEqual([LINE_A, LINE_B].sort());
      expect(ss.picks[LINE_B]).toMatchObject({
        songId: String(shine._id),
        notes: "Verse 1",
      });
      expect(ss.unplaced || []).toEqual([]);
    }
  });
});
