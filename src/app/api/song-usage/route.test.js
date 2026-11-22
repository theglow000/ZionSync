/**
 * @jest-environment node
 */
import { ObjectId } from "mongodb";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { ensureIndexes } from "@/lib/dbIndexes";

let mockMongo;
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: { db: () => mockMongo.db },
}));
import { GET, POST } from "./route";

beforeAll(async () => {
  mockMongo = await startMemoryMongo();
  await ensureIndexes(mockMongo.db);
}, 120000);
afterAll(() => mockMongo.stop());

const get = (qs) => GET(new Request(`http://localhost/api/song-usage?${qs}`));

describe("GET /api/song-usage by songId", () => {
  test("a missing or malformed songId is a 400", async () => {
    expect((await get("songId=not-an-id")).status).toBe(400);
    expect((await get("title=Anything")).status).toBe(400);
  });

  test("returns only that song's recent uses, whatever the title copy", async () => {
    const mine = new ObjectId();
    const twin = new ObjectId();
    const recent = new Date(Date.now() - 7 * 86400000);
    await mockMongo.db.collection("song_usage").insertMany([
      {
        songId: mine,
        title: "My Hope",
        uses: [{ dateUsed: recent, service: "x", addedBy: "y" }],
      },
      {
        songId: twin,
        title: "My Hope",
        uses: [{ dateUsed: recent, service: "x" }, { dateUsed: recent }],
      },
    ]);
    const res = await get(`songId=${mine.toHexString()}&months=1`);
    expect(await res.json()).toHaveLength(1);
  });
});

describe("POST /api/song-usage by songId", () => {
  test("adds a use for that song and refreshes its count", async () => {
    const _id = new ObjectId();
    await mockMongo.db.collection("songs").insertOne({
      _id,
      title: "A",
      type: "hymn",
      identity: ["a-post"],
      usageCount: 0,
    });
    const res = await POST(
      new Request("http://localhost/api/song-usage", {
        method: "POST",
        body: JSON.stringify({
          songId: _id.toHexString(),
          date: "3/15/26",
          service: "communion",
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(
      (await mockMongo.db.collection("songs").findOne({ _id })).usageCount,
    ).toBe(1);
  });

  test("a manual add leaves another song's use that day, and its count, intact", async () => {
    const mk = async (title, n) => {
      const _id = new ObjectId();
      await mockMongo.db.collection("songs").insertOne({
        _id,
        title,
        type: "hymn",
        identity: [title],
        usageCount: n,
      });
      return _id;
    };
    const x = await mk("X", 1);
    const y = await mk("Y", 0);
    await mockMongo.db.collection("song_usage").insertOne({
      songId: x,
      title: "X",
      type: "hymn",
      uses: [
        {
          dateUsed: new Date(Date.UTC(2026, 3, 5, 12)),
          service: "communion",
          addedBy: "",
        },
      ],
    });
    const post = () =>
      POST(
        new Request("http://localhost/api/song-usage", {
          method: "POST",
          body: JSON.stringify({
            songId: y.toHexString(),
            date: "4/5/26",
            service: "communion",
          }),
        }),
      );
    await post();
    await post(); // repeating does not double-count Y
    const xDoc = await mockMongo.db
      .collection("song_usage")
      .findOne({ songId: x });
    expect(xDoc.uses).toHaveLength(1);
    const count = async (id) =>
      (await mockMongo.db.collection("songs").findOne({ _id: id })).usageCount;
    expect(await count(x)).toBe(1);
    expect(await count(y)).toBe(1);
  });

  test("a title with no songId is rejected", async () => {
    const res = await POST(
      new Request("http://localhost/api/song-usage", {
        method: "POST",
        body: JSON.stringify({ title: "A", date: "3/15/26" }),
      }),
    );
    expect(res.status).toBe(400);
  });
});
