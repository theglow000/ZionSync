/**
 * @jest-environment node
 */
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { planSortDates, applySortDates, verifySortDates } from "./sortDates";

let mongo;
beforeAll(async () => {
  mongo = await startMemoryMongo();
}, 120000);
afterAll(async () => {
  await mongo.stop();
});

beforeEach(async () => {
  const { db } = mongo;
  await db.collection("serviceDetails").deleteMany({});
  await db.collection("service_songs").deleteMany({});
  await db.collection("serviceDetails").insertMany([
    {
      _id: "a",
      date: "12/27/26",
      elements: [{ id: "ln_x" }],
      content: "keep",
    },
    { _id: "b", date: "1/3/27", sortDate: "2027-01-03" },
    { _id: "modification-tracker" },
  ]);
  await db
    .collection("service_songs")
    .insertMany([
      { _id: "s1", date: "1/3/27", picks: { ln_x: { songId: "1" } } },
    ]);
});

test("plans only the records that need a sortDate", async () => {
  const plan = await planSortDates(mongo.db);
  expect(plan.serviceDetails.fill).toEqual([
    { _id: "a", date: "12/27/26", sortDate: "2026-12-27" },
  ]);
  expect(plan.serviceDetails.alreadyRight).toBe(1);
  expect(plan.serviceDetails.noDate).toEqual(["modification-tracker"]);
  expect(plan.service_songs.fill.map((f) => f.sortDate)).toEqual([
    "2027-01-03",
  ]);
});

test("applying writes only sortDate, then verifies clean", async () => {
  const before = await mongo.db
    .collection("serviceDetails")
    .findOne({ _id: "a" });
  expect(await verifySortDates(mongo.db)).toHaveLength(2);
  const written = await applySortDates(mongo.db, await planSortDates(mongo.db));
  expect(written).toEqual({ serviceDetails: 1, service_songs: 1 });
  const after = await mongo.db
    .collection("serviceDetails")
    .findOne({ _id: "a" });
  expect(after).toEqual({ ...before, sortDate: "2026-12-27" });
  expect(await verifySortDates(mongo.db)).toEqual([]);
});

test("an unreadable date is reported, not written", async () => {
  await mongo.db
    .collection("serviceDetails")
    .insertOne({ _id: "z", date: "13/40/26" });
  const plan = await planSortDates(mongo.db);
  expect(plan.serviceDetails.unreadable).toEqual(['z "13/40/26"']);
  expect(plan.serviceDetails.fill.map((f) => f._id)).not.toContain("z");
});
