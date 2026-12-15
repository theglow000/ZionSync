/** @jest-environment node */
import { startMemoryMongo } from "../tests/helpers/memoryMongo";
import { ensureIndexes } from "./dbIndexes";
import { withTransaction } from "./dbTransaction";

jest.setTimeout(180000);

describe("ensureIndexes", () => {
  let mongo;
  beforeAll(async () => {
    mongo = await startMemoryMongo();
    await ensureIndexes(mongo.db);
  });
  afterAll(async () => {
    await mongo.stop();
  });

  it("rejects two songs sharing an identity key", async () => {
    const songs = mongo.db.collection("songs");
    await songs.insertOne({ identity: ["c|t|x"] });
    await expect(
      songs.insertOne({ identity: ["c|t|x"] }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it("rejects hymns that clash on hymnal number, not on title", async () => {
    const songs = mongo.db.collection("songs");
    await songs.insertOne({
      identity: ["h|cranberry|t|a", "h|cranberry|n|1"],
    });
    await expect(
      songs.insertOne({ identity: ["h|cranberry|t|b", "h|cranberry|n|1"] }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it("allows the same title in a different hymnal", async () => {
    const songs = mongo.db.collection("songs");
    await songs.insertOne({ identity: ["h|green|t|a", "h|green|n|7"] });
    await expect(
      songs.insertOne({ identity: ["h|blue|t|a", "h|blue|n|7"] }),
    ).resolves.toBeDefined();
  });

  it("enforces unique songId, service date keys", async () => {
    for (const [coll, doc] of [
      ["song_usage", { songId: "s1" }],
      ["service_songs", { date: "1/1/26" }],
      ["serviceDetails", { date: "1/1/26" }],
      ["signups", { date: "1/1/26", name: "Ann" }],
    ]) {
      const c = mongo.db.collection(coll);
      await c.insertOne({ ...doc });
      await expect(c.insertOne({ ...doc })).rejects.toMatchObject({
        code: 11000,
      });
    }
  });

  it("is safe to run again", async () => {
    await expect(ensureIndexes(mongo.db)).resolves.toBeUndefined();
  });

  it("withTransaction commits on success and rolls back on throw", async () => {
    const c = mongo.db.collection("tx_test");
    await c.insertOne({ _id: "seed" });
    await withTransaction(mongo.client, (session) =>
      c.insertOne({ _id: "ok" }, { session }),
    );
    await expect(
      withTransaction(mongo.client, async (session) => {
        await c.insertOne({ _id: "bad" }, { session });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect((await c.find({}).toArray()).map((d) => d._id).sort()).toEqual([
      "ok",
      "seed",
    ]);
  });
});
