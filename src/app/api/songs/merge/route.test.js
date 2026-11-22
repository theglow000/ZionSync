/**
 * @jest-environment node
 */
import { ObjectId } from "mongodb";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { ensureIndexes } from "@/lib/dbIndexes";

let mockMongo;
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: {
    db: () => mockMongo.db,
    startSession: (...a) => mockMongo.client.startSession(...a),
  },
}));
import { POST } from "./route";

beforeAll(async () => {
  mockMongo = await startMemoryMongo();
  await ensureIndexes(mockMongo.db);
}, 120000);
afterAll(async () => {
  await mockMongo.stop();
});

const merge = (body) =>
  POST(
    new Request("http://localhost/api/songs/merge", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );

describe("POST /api/songs/merge", () => {
  test("merges by id: picks re-pointed with notes kept, source deleted", async () => {
    const db = mockMongo.db;
    const src = new ObjectId();
    const tgt = new ObjectId();
    await db.collection("songs").insertMany([
      {
        _id: src,
        title: "Shine Jesus Shine",
        titleKey: "shinejesusshine",
        identity: ["a"],
        type: "contemporary",
      },
      {
        _id: tgt,
        title: "Shine, Jesus, Shine",
        titleKey: "shinejesusshine",
        identity: ["b"],
        type: "hymn",
        number: "671",
        hymnal: "cranberry",
      },
    ]);
    await db.collection("service_songs").insertOne({
      date: "3/15/26",
      picks: {
        ln_aaaaaaaaaaaa: {
          songId: String(src),
          title: "Shine Jesus Shine",
          type: "contemporary",
          notes: "All verses",
        },
      },
    });

    const res = await merge({ sourceId: String(src), targetId: String(tgt) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      message: "Songs merged successfully",
    });
    expect(await db.collection("songs").findOne({ _id: src })).toBeNull();
    const ss = await db.collection("service_songs").findOne({});
    expect(ss.picks.ln_aaaaaaaaaaaa).toMatchObject({
      songId: String(tgt),
      title: "Shine, Jesus, Shine",
      number: "671",
      notes: "All verses",
    });
  });

  test("missing ids are 400; unknown song is 404; self-merge is 400", async () => {
    expect((await merge({ sourceId: "x" })).status).toBe(400);
    const a = String(new ObjectId());
    expect(
      (await merge({ sourceId: a, targetId: String(new ObjectId()) })).status,
    ).toBe(404);
    expect((await merge({ sourceId: a, targetId: a })).status).toBe(400);
  });
});
