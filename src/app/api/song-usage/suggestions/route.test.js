/**
 * @jest-environment node
 */
import { GET } from "./route";

const mockGetSuggestions = jest.fn();
jest.mock("@/lib/SongSuggestionEngine.js", () => ({
  __esModule: true,
  default: { getSuggestions: (...a) => mockGetSuggestions(...a) },
}));
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: Promise.resolve({
    db: () => ({
      collection: () => ({
        find: () => ({ toArray: async () => [] }),
        aggregate: () => ({ toArray: async () => [] }),
      }),
    }),
  }),
}));

const get = (query) =>
  GET(new Request(`http://localhost/api/song-usage/suggestions?${query}`));

beforeEach(() => mockGetSuggestions.mockReset().mockResolvedValue([]));

test('"All Seasons" (no season parameter) answers 200, not 400', async () => {
  const res = await get("limit=10&unusedMonths=6&type=all&refresh=true");
  expect(res.status).toBe(200);
  expect(mockGetSuggestions.mock.calls[0][0].seasonId).toBeUndefined();
});

test("a season is passed through", async () => {
  const res = await get("limit=10&type=hymn&season=advent");
  expect(res.status).toBe(200);
  expect(mockGetSuggestions.mock.calls[0][0]).toMatchObject({
    seasonId: "advent",
    type: "hymn",
    limit: 10,
  });
});

test("no parameters at all uses the defaults", async () => {
  const res = await get("");
  expect(res.status).toBe(200);
  expect(mockGetSuggestions.mock.calls[0][0]).toMatchObject({
    limit: 10,
    unusedMonths: 6,
    type: "all",
  });
});
