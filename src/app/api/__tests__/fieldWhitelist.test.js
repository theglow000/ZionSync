/**
 * @jest-environment node
 *
 * Write routes store only their own fields, of the right kind, and answer
 * callers with a plain message instead of the server's error text.
 */
import * as referenceSongs from "../reference-songs/route";
import * as referenceSong from "../reference-songs/[id]/route";
import * as customServices from "../custom-services/route";
import * as completed from "../completed/route";

const mockInsert = jest.fn();
const mockUpdate = jest.fn();
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: Promise.resolve({
    db: () => ({
      collection: () => ({
        insertOne: (...a) => mockInsert(...a),
        updateOne: (...a) => mockUpdate(...a),
        findOne: async () => ({ id: "service_1" }),
      }),
    }),
  }),
}));

const req = (method, body) =>
  new Request("http://localhost/api/x", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  mockInsert.mockReset().mockResolvedValue({ insertedId: "new" });
  mockUpdate.mockReset().mockResolvedValue({ matchedCount: 1 });
});

const song = {
  title: "Hymn",
  type: "hymn",
  number: 12,
  hymnal: "cranberry",
  seasonalTags: ["advent", 5],
  isAdmin: true,
  usageCount: 999,
  _id: "x",
};

test("a new reference song keeps only reference-song fields", async () => {
  const res = await referenceSongs.POST(req("POST", song));
  expect(res.status).toBeLessThan(300);
  const stored = mockInsert.mock.calls[0][0];
  expect(stored).not.toHaveProperty("isAdmin");
  expect(stored).not.toHaveProperty("usageCount");
  expect(stored).not.toHaveProperty("_id");
  expect(stored).toMatchObject({
    title: "Hymn",
    number: "12",
    seasonalTags: ["advent"],
  });
});

test("an edited reference song keeps only reference-song fields", async () => {
  const id = "a".repeat(24);
  const res = await referenceSong.PUT(req("PUT", song), {
    params: Promise.resolve({ id }),
  });
  expect(res.status).toBeLessThan(300);
  const { $set } = mockUpdate.mock.calls[0][1];
  expect($set).not.toHaveProperty("isAdmin");
  expect($set).not.toHaveProperty("usageCount");
});

test("a custom service needs a name and a list of elements; extra fields are dropped", async () => {
  expect(
    (await customServices.POST(req("POST", { id: "s1", elements: [] }))).status,
  ).toBe(400);
  expect(
    (await customServices.POST(req("POST", { id: "s1", name: "x" }))).status,
  ).toBe(400);
  const res = await customServices.POST(
    req("POST", {
      id: "s1",
      name: "Lessons & Carols",
      elements: [{ type: "liturgy", content: "Welcome" }],
      order: "Welcome",
      template: "Welcome",
      hacked: true,
    }),
  );
  expect(res.status).toBe(200);
  expect(mockInsert.mock.calls[0][0]).not.toHaveProperty("hacked");
});

test("completed takes only a date and true/false", async () => {
  expect(
    (await completed.POST(req("POST", { date: "1/4/26", completed: "yes" })))
      .status,
  ).toBe(400);
  expect(
    (await completed.POST(req("POST", { date: { $ne: 1 }, completed: true })))
      .status,
  ).toBe(400);
  expect(mockUpdate).not.toHaveBeenCalled();
  const ok = await completed.POST(
    req("POST", { date: "1/4/26", completed: true, extra: 1 }),
  );
  expect(ok.status).toBe(200);
  expect(mockUpdate.mock.calls[0][1]).toEqual({ $set: { completed: true } });
});

test("a server failure answers a plain message, not the error text", async () => {
  mockInsert.mockRejectedValue(new Error("secret connection detail"));
  const spy = jest.spyOn(console, "error").mockImplementation(() => {});
  const res = await referenceSongs.POST(req("POST", song));
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toMatch(/secret/);
  expect(spy).toHaveBeenCalled();
  spy.mockRestore();
});
