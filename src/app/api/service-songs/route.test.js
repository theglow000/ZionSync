/**
 * @jest-environment node
 */
import { GET, POST } from "./route";

const mockSavePicks = jest.fn();
jest.mock("@/lib/pickStore", () => ({
  savePicks: (...args) => mockSavePicks(...args),
}));

const mockFindOne = jest.fn();
const mockFind = jest.fn();
const mockClient = {
  db: () => ({
    collection: () => ({
      findOne: mockFindOne,
      find: (...args) => {
        mockFind(...args);
        return { toArray: async () => [{ date: "1/4/26", picks: {} }] };
      },
    }),
  }),
};
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  // read after this file's top level has run
  default: Promise.resolve().then(() => mockClient),
}));

const LINE = "ln_aaaaaaaaaaaa";
const SONG = "a".repeat(24);

const post = (body) =>
  POST(
    new Request("http://localhost/api/service-songs", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );

describe("POST /api/service-songs", () => {
  beforeEach(() => mockSavePicks.mockReset());

  test("saves picks by line id and song id", async () => {
    const picks = { [LINE]: { songId: SONG, notes: "Verse 1" } };
    mockSavePicks.mockResolvedValue({ status: "saved", picks: { [LINE]: {} } });
    const res = await post({
      date: "1/4/26",
      picks,
      expectedPicks: {},
      updatedBy: "Tester",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "saved",
      picks: { [LINE]: {} },
    });
    expect(mockSavePicks).toHaveBeenCalledWith(mockClient, expect.anything(), {
      date: "1/4/26",
      picks,
      expectedPicks: {},
      updatedBy: "Tester",
    });
  });

  test("a stale card answers 409 with the someone-else-changed message", async () => {
    mockSavePicks.mockResolvedValue({ status: "stale" });
    const res = await post({
      date: "1/4/26",
      picks: {},
      expectedPicks: {},
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.stale).toBe(true);
    expect(body.error).toMatch(/Someone else changed/);
  });

  test("expectedPicks that is not an object answers 400", async () => {
    const res = await post({ date: "1/4/26", picks: {}, expectedPicks: [] });
    expect(res.status).toBe(400);
    expect(mockSavePicks).not.toHaveBeenCalled();
  });

  test("a removed line answers 409 with the plain message", async () => {
    mockSavePicks.mockResolvedValue({ status: "line-gone", lineIds: [LINE] });
    const res = await post({
      date: "1/4/26",
      picks: { [LINE]: { songId: SONG } },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "This line was removed by the pastor — your card will reload.",
      lineIds: [LINE],
    });
  });

  test("an unknown song answers 400", async () => {
    mockSavePicks.mockResolvedValue({
      status: "unknown-song",
      songIds: [SONG],
    });
    const res = await post({
      date: "1/4/26",
      picks: { [LINE]: { songId: SONG } },
    });
    expect(res.status).toBe(400);
    expect((await res.json()).songIds).toEqual([SONG]);
  });

  test.each([
    ["a bad date", { date: "2026-01-04", picks: {} }],
    ["missing picks", { date: "1/4/26" }],
    ["picks as an array", { date: "1/4/26", picks: [] }],
    ["a pick without a songId", { date: "1/4/26", picks: { [LINE]: {} } }],
    [
      "legacy slot selections",
      { date: "1/4/26", selections: { song_0: { title: "X" } } },
    ],
  ])("rejects %s with 400 before saving", async (_l, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(mockSavePicks).not.toHaveBeenCalled();
  });
});

describe("GET /api/service-songs", () => {
  test("?date= returns that date's picks and unplaced picks", async () => {
    mockFindOne.mockResolvedValue({
      date: "1/4/26",
      picks: { [LINE]: { songId: SONG } },
      unplaced: [],
      selections: { song_0: { title: "legacy" } },
    });
    const res = await GET(
      new Request("http://localhost/api/service-songs?date=1/4/26"),
    );
    expect(await res.json()).toEqual({
      date: "1/4/26",
      picks: { [LINE]: { songId: SONG } },
      unplaced: [],
    });
  });

  test("?date= with nothing saved returns empty picks", async () => {
    mockFindOne.mockResolvedValue(null);
    const res = await GET(
      new Request("http://localhost/api/service-songs?date=1/4/26"),
    );
    expect(await res.json()).toEqual({
      date: "1/4/26",
      picks: {},
      unplaced: [],
    });
  });

  test("without a date returns every date's picks, projected", async () => {
    const res = await GET(new Request("http://localhost/api/service-songs"));
    expect(await res.json()).toEqual([{ date: "1/4/26", picks: {} }]);
    expect(mockFind.mock.calls[0][1]).toEqual({
      projection: { _id: 0, date: 1, picks: 1 },
    });
  });
});
