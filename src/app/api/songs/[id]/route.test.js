/**
 * @jest-environment node
 */
import { PATCH } from "./route";

const mockFindOne = jest.fn();
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: Promise.resolve({
    db: () => ({ collection: () => ({ findOne: mockFindOne }) }),
  }),
}));

const id = "65f000000000000000000000";
const patch = (body) =>
  PATCH(
    new Request("http://localhost/api/songs/x", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

test("PATCH with type banana is a 400", async () => {
  mockFindOne.mockResolvedValue({ title: "T", type: "contemporary" });
  const res = await patch({ type: "banana" });
  expect(res.status).toBe(400);
});

test("PATCH of a missing song is a 404", async () => {
  mockFindOne.mockResolvedValue(null);
  expect((await patch({ title: "x" })).status).toBe(404);
});
