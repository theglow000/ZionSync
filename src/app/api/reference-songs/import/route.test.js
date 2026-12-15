/**
 * @jest-environment node
 */
import { POST } from "./route";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { ensureIndexes } from "@/lib/dbIndexes";
import { createSong } from "@/lib/songStore";
import { savePicks } from "@/lib/pickStore";

let mockMongo;
let db;
jest.mock("@/lib/mongodb.js", () => ({
  __esModule: true,
  // a thenable, so the client is read when the route awaits it
  default: {
    then: (ok, fail) => Promise.resolve(mockMongo.client).then(ok, fail),
  },
}));

beforeAll(async () => {
  mockMongo = await startMemoryMongo();
  db = mockMongo.db;
}, 120000);
afterAll(async () => {
  await mockMongo.stop();
});

const DATE = "10/18/26";
const LINE_A = "ln_aaaaaaaaaaaa";
const LINE_B = "ln_bbbbbbbbbbbb";
const LINE_C = "ln_cccccccccccc";

let grace;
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
  await db.collection("serviceDetails").insertOne({
    date: DATE,
    type: "communion",
    elements: [
      { id: LINE_A, type: "song_hymn", content: "Opening Hymn:" },
      { id: LINE_B, type: "song_hymn", content: "Hymn of the Day:" },
      { id: LINE_C, type: "liturgy", content: "Greeting" },
    ],
  });
});

const post = (body) =>
  POST(
    new Request("http://localhost/api/reference-songs/import", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );
const picks = async () =>
  (await db.collection("service_songs").findOne({ date: DATE }))?.picks;

const shine = {
  title: "Shine, Jesus, Shine",
  type: "contemporary",
  author: "Graham Kendrick",
};

describe("POST /api/reference-songs/import", () => {
  test("creates the song and puts the pick on the chosen line id", async () => {
    const res = await post({
      referenceSongId: "ref1",
      serviceDate: DATE,
      lineId: LINE_B,
      updatedBy: "Tester",
      songData: shine,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.wasExisting).toBe(false);
    const song = await db
      .collection("songs")
      .findOne({ titleKey: "shinejesusshine" });
    expect(body.songId).toBe(String(song._id));
    const p = await picks();
    expect(p[LINE_B]).toMatchObject({
      songId: String(song._id),
      title: "Shine, Jesus, Shine",
    });
    // links are never copied onto the pick
    expect(p[LINE_B]).not.toHaveProperty("youtubeLink");
  });

  test("a title that exists in another spelling attaches the existing song", async () => {
    const res = await post({
      referenceSongId: "ref1",
      serviceDate: DATE,
      lineId: LINE_A,
      songData: {
        title: "AMAZING  grace!",
        type: "hymn",
        hymnal: "Cranberry",
        number: 779,
      },
    });
    expect(res.status).toBe(200);
    expect((await res.json()).wasExisting).toBe(true);
    expect(await db.collection("songs").countDocuments()).toBe(1);
    expect((await picks())[LINE_A].songId).toBe(String(grace._id));
  });

  test("keeps the date's other picks and their notes", async () => {
    await savePicks(mockMongo.client, db, {
      date: DATE,
      picks: { [LINE_A]: { songId: String(grace._id), notes: "Verses 1-3" } },
      expectedPicks: {},
      updatedBy: "Tester",
    });
    await post({
      referenceSongId: "ref1",
      serviceDate: DATE,
      lineId: LINE_B,
      songData: shine,
    });
    const p = await picks();
    expect(p[LINE_A]).toMatchObject({
      songId: String(grace._id),
      notes: "Verses 1-3",
    });
    expect(Object.keys(p).sort()).toEqual([LINE_A, LINE_B]);
  });

  test("replacing a line swaps in the new song", async () => {
    await savePicks(mockMongo.client, db, {
      date: DATE,
      picks: { [LINE_A]: { songId: String(grace._id), notes: "old" } },
      expectedPicks: {},
      updatedBy: "Tester",
    });
    await post({
      referenceSongId: "ref1",
      serviceDate: DATE,
      lineId: LINE_A,
      songData: shine,
    });
    expect((await picks())[LINE_A].title).toBe("Shine, Jesus, Shine");
  });

  test("a line the pastor removed answers 409 and saves nothing", async () => {
    const res = await post({
      referenceSongId: "ref1",
      serviceDate: DATE,
      lineId: "ln_gone00000000",
      songData: shine,
    });
    expect(res.status).toBe(409);
    expect((await res.json()).message).toBe(
      "This line was removed by the pastor — your card will reload.",
    );
    expect(await picks()).toBeUndefined();
  });

  test("a date with no service is 404", async () => {
    const res = await post({
      referenceSongId: "ref1",
      serviceDate: "1/1/30",
      lineId: LINE_A,
      songData: shine,
    });
    expect(res.status).toBe(404);
  });

  test("returns 400 when required fields are missing", async () => {
    const res = await post({
      referenceSongId: "ref1",
      lineId: LINE_A,
      songData: shine,
    });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe("Missing required fields");
  });

  test("returns 400 when song data is invalid", async () => {
    const res = await post({
      referenceSongId: "ref1",
      serviceDate: DATE,
      lineId: LINE_A,
      songData: { type: "hymn" },
    });
    expect(res.status).toBe(400);
  });

  test("returns 400 with the reasons when the song is not valid", async () => {
    const res = await post({
      referenceSongId: "ref1",
      serviceDate: DATE,
      lineId: LINE_A,
      songData: { title: "Some Hymn", type: "hymn", hymnal: "Cranberry" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/number/i);
  });
});
