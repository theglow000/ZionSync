/**
 * @jest-environment node
 */
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";

let mockMongo;
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  // a thenable read at await time, after beforeAll has started the database
  default: {
    then: (ok, fail) => Promise.resolve(mockMongo.client).then(ok, fail),
  },
}));

import { GET } from "./route";
import { serviceDateKey } from "@/lib/serviceDate";

beforeAll(async () => {
  mockMongo = await startMemoryMongo();
}, 120000);
afterAll(async () => {
  await mockMongo.stop();
});

const service = (date) => ({
  date,
  sortDate: serviceDateKey(date),
  type: "communion",
  elements: [],
});

beforeEach(async () => {
  jest.useFakeTimers({
    now: new Date(2026, 11, 20, 10),
    doNotFake: [
      "nextTick",
      "setImmediate",
      "setTimeout",
      "setInterval",
      "clearTimeout",
      "clearInterval",
      "queueMicrotask",
    ],
  });
  await mockMongo.db.collection("serviceDetails").deleteMany({});
  await mockMongo.db
    .collection("serviceDetails")
    .insertMany([
      service("1/10/27"),
      service("12/13/26"),
      service("1/3/27"),
      service("12/27/26"),
      service("12/24/26"),
      service("12/20/26"),
      { _id: "modification-tracker" },
    ]);
});
afterEach(() => jest.useRealTimers());

const get = async (qs = "") =>
  (
    await GET(new Request(`http://localhost/api/upcoming-services${qs}`))
  ).json();

describe("GET /api/upcoming-services", () => {
  test("lists today and later in date order across the new year", async () => {
    const list = await get();
    expect(list.map((s) => s.date)).toEqual([
      "12/20/26",
      "12/24/26",
      "12/27/26",
      "1/3/27",
      "1/10/27",
    ]);
  });

  test("limit keeps the soonest services", async () => {
    const list = await get("?limit=2");
    expect(list.map((s) => s.date)).toEqual(["12/20/26", "12/24/26"]);
  });

  test("a bad limit answers 400", async () => {
    const res = await GET(
      new Request("http://localhost/api/upcoming-services?limit=500"),
    );
    expect(res.status).toBe(400);
  });
});
