/**
 * @jest-environment node
 */
import { DELETE, GET, POST } from "./route";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";

let mockMongo;
let db;
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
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
beforeEach(async () => {
  await db.collection("signups").deleteMany({});
});

const req = (method, body) =>
  new Request("http://localhost/api/signups", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const onDate = (date) => db.collection("signups").find({ date }).toArray();

describe("presentation sign-ups", () => {
  test("reassigning a date replaces the old sign-up", async () => {
    await POST(req("POST", { date: "12/20/26", name: "Ann" }));
    const res = await POST(req("POST", { date: "12/20/26", name: "Bob" }));
    expect(res.status).toBe(200);
    const docs = await onDate("12/20/26");
    expect(docs.map((d) => d.name)).toEqual(["Bob"]);
  });

  test("signing up clears old duplicates for that date", async () => {
    await db.collection("signups").insertMany([
      { date: "12/20/26", name: "Ann", timestamp: new Date(1) },
      { date: "12/20/26", name: "Cal", timestamp: new Date(2) },
    ]);
    await POST(req("POST", { date: "12/20/26", name: "Bob" }));
    expect((await onDate("12/20/26")).map((d) => d.name)).toEqual(["Bob"]);
  });

  test("removing the current person leaves the date empty; an old duplicate does not come back", async () => {
    await db.collection("signups").insertMany([
      { date: "12/20/26", name: "Ann", timestamp: new Date(1) },
      { date: "12/20/26", name: "Bob", timestamp: new Date(2) },
    ]);
    const res = await DELETE(req("DELETE", { date: "12/20/26", name: "Bob" }));
    expect(res.status).toBe(200);
    expect(await onDate("12/20/26")).toEqual([]);
  });

  test("removing someone who no longer has the date answers 409 and changes nothing", async () => {
    await POST(req("POST", { date: "12/20/26", name: "Bob" }));
    const res = await DELETE(req("DELETE", { date: "12/20/26", name: "Ann" }));
    expect(res.status).toBe(409);
    expect((await onDate("12/20/26")).map((d) => d.name)).toEqual(["Bob"]);
  });

  test("GET lists oldest first, so the page keeps the newest for a date", async () => {
    await db.collection("signups").insertMany([
      { date: "12/20/26", name: "New", timestamp: new Date(2) },
      { date: "12/20/26", name: "Old", timestamp: new Date(1) },
    ]);
    const list = await (await GET()).json();
    expect(list.map((d) => d.name)).toEqual(["Old", "New"]);
  });

  test("other dates are untouched", async () => {
    await POST(req("POST", { date: "12/20/26", name: "Ann" }));
    await POST(req("POST", { date: "12/27/26", name: "Bob" }));
    expect((await onDate("12/20/26")).map((d) => d.name)).toEqual(["Ann"]);
  });
});
