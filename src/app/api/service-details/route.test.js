/**
 * @jest-environment node
 */
import { DELETE, GET, POST } from "./route";

const mockSaveOrder = jest.fn();
const mockDeleteService = jest.fn();
jest.mock("@/lib/pickStore", () => ({
  saveOrder: (...args) => mockSaveOrder(...args),
  deleteService: (...args) => mockDeleteService(...args),
}));

const mockFindOne = jest.fn();
const mockFind = jest.fn();
const mockWrite = jest.fn();
const mockCollection = {
  findOne: (...a) => mockFindOne(...a),
  find: (...a) => ({ toArray: async () => mockFind(...a) }),
  updateOne: mockWrite,
  insertOne: mockWrite,
  replaceOne: mockWrite,
  updateMany: mockWrite,
  bulkWrite: mockWrite,
};
const mockClient = { db: () => ({ collection: () => mockCollection }) };
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  // read after this file's top level has run
  default: Promise.resolve().then(() => mockClient),
}));

const LINE = "ln_aaaaaaaaaaaa";

const post = (body) =>
  POST(
    new Request("http://localhost/api/service-details", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );

const elements = [{ id: LINE, type: "song_hymn", content: "Opening Hymn:" }];

describe("POST /api/service-details", () => {
  beforeEach(() => mockSaveOrder.mockReset());

  test("saves the order and answers with the picks that lost their line", async () => {
    const unplaced = [{ lineId: LINE, label: "Sending Song", title: "X" }];
    mockSaveOrder.mockResolvedValue({ status: "saved", unplaced });
    const res = await post({
      date: "1/4/26",
      type: "communion",
      content: "Opening Hymn:",
      setting: "",
      elements,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "saved", unplaced });
    const [client, , input] = mockSaveOrder.mock.calls[0];
    expect(client).toBe(mockClient);
    expect(input).toMatchObject({
      date: "1/4/26",
      type: "communion",
      content: "Opening Hymn:",
      setting: "",
      elements,
    });
    // Liturgical info is filled when the request has none
    expect(input.liturgical).toEqual(
      expect.objectContaining({ season: expect.any(String) }),
    );
  });

  test("an invalid order answers 400 with the reasons", async () => {
    mockSaveOrder.mockResolvedValue({
      status: "invalid",
      errors: ["Line 2 shares the id ln_aaaaaaaaaaaa with an earlier line"],
    });
    const res = await post({ date: "1/4/26", elements: [] });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.errors).toEqual([
      "Line 2 shares the id ln_aaaaaaaaaaaa with an earlier line",
    ]);
    expect(typeof body.error).toBe("string");
  });

  test("passes loadedLineIds through and answers a stale-tab refusal with 409 reload", async () => {
    mockSaveOrder.mockResolvedValue({ status: "reload" });
    const res = await post({
      date: "1/4/26",
      elements,
      loadedLineIds: [LINE],
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.reload).toBe(true);
    expect(body.error).toMatch(/reload/i);
    expect(mockSaveOrder.mock.calls[0][2].loadedLineIds).toEqual([LINE]);
  });

  test("a missing date answers 400 without saving", async () => {
    const res = await post({ elements });
    expect(res.status).toBe(400);
    expect(mockSaveOrder).not.toHaveBeenCalled();
  });
});

describe("GET /api/service-details never writes", () => {
  beforeEach(() => {
    mockFindOne.mockReset();
    mockFind.mockReset();
    mockWrite.mockReset();
  });
  const get = (qs) =>
    GET(new Request(`http://localhost/api/service-details${qs}`));

  test("one service missing liturgical info is returned as stored", async () => {
    const stored = { date: "1/4/26", elements: [] };
    mockFindOne.mockResolvedValue(stored);
    const res = await get("?date=1/4/26");
    expect(await res.json()).toEqual(stored);
    expect(mockWrite).not.toHaveBeenCalled();
  });

  test("a list with old-style records is returned as stored", async () => {
    const stored = [{ date: "1/4/26", content: "Opening Hymn:" }];
    mockFind.mockResolvedValue(stored);
    const res = await get("?years=2026");
    expect(await res.json()).toEqual(stored);
    expect(mockFind.mock.calls[0][0]).toEqual({
      date: { $regex: "/(26)$" },
    });
    expect(mockWrite).not.toHaveBeenCalled();
  });
});

test("a database error answers 500, not an empty list", async () => {
  mockFind.mockRejectedValue(new Error("Atlas timeout"));
  jest.spyOn(console, "error").mockImplementation(() => {});
  const res = await GET(new Request("http://localhost/api/service-details"));
  expect(res.status).toBe(500);
  console.error.mockRestore();
});

describe("POST /api/service-details dates", () => {
  test("an unreadable date answers 400 without saving", async () => {
    mockSaveOrder.mockReset();
    const res = await post({ date: "2026-01-04", elements });
    expect(res.status).toBe(400);
    expect(mockSaveOrder).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/service-details", () => {
  const del = (q) =>
    DELETE(new Request(`http://localhost/api/service-details${q}`));
  beforeEach(() => mockDeleteService.mockReset());

  test("deletes the service with its picks and history", async () => {
    mockDeleteService.mockResolvedValue({
      status: "deleted",
      historyCleared: true,
    });
    const res = await del("?date=1/4/26");
    expect(res.status).toBe(200);
    expect(mockDeleteService).toHaveBeenCalledWith(
      mockClient,
      expect.anything(),
      "1/4/26",
    );
  });

  test("an unknown date answers 404", async () => {
    mockDeleteService.mockResolvedValue({ status: "not-found" });
    expect((await del("?date=1/4/26")).status).toBe(404);
  });

  test("no date answers 400", async () => {
    expect((await del("")).status).toBe(400);
    expect(mockDeleteService).not.toHaveBeenCalled();
  });
});
