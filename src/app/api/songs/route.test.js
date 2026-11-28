/**
 * @jest-environment node
 */
import { POST, DELETE } from "./route";

const mockInsertOne = jest.fn();
const mockFindOne = jest.fn();
const mockFind = jest.fn();
const mockUpdateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });

jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: Promise.resolve({
    db: () => ({
      collection: () => ({
        findOne: mockFindOne,
        find: () => ({ toArray: mockFind }),
        insertOne: mockInsertOne,
        updateOne: mockUpdateOne,
        deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
      }),
    }),
  }),
}));

const post = (body) =>
  POST(
    new Request("http://localhost/api/songs", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockFindOne.mockResolvedValue(null);
  mockFind.mockResolvedValue([]);
  mockInsertOne.mockResolvedValue({ insertedId: "abc" });
});

describe("POST /api/songs", () => {
  test("only a title is a 400", async () => {
    const res = await post({ title: "x" });
    expect(res.status).toBe(400);
    expect(mockInsertOne).not.toHaveBeenCalled();
  });

  test("creates with 201", async () => {
    const res = await post({ title: "Good Good Father", type: "contemporary" });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("created");
    expect(body.song.title).toBe("Good Good Father");
  });

  test("never upserts by title: an existing song is not updated", async () => {
    await post({ title: "Good Good Father", type: "contemporary" });
    expect(mockUpdateOne).not.toHaveBeenCalled();
  });

  test("duplicate returns 200 exists", async () => {
    mockInsertOne.mockRejectedValue(
      Object.assign(new Error("dup"), { code: 11000 }),
    );
    mockFind.mockResolvedValue([
      {
        _id: "e1",
        title: "Good Good Father",
        titleKey: "x",
        identity: ["c|t|goodgoodfather"],
      },
    ]);
    const res = await post({ title: "Good Good Father", type: "contemporary" });
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("exists");
  });
});

describe("DELETE /api/songs", () => {
  test("marks usage history by songId", async () => {
    mockFindOne.mockResolvedValue({ _id: "x", title: "T" });
    const res = await DELETE(
      new Request("http://localhost/api/songs?id=65f000000000000000000000", {
        method: "DELETE",
      }),
    );
    expect(res.status).toBe(200);
    const [filter] = mockUpdateOne.mock.calls[0];
    expect(Object.keys(filter)).toEqual(["songId"]);
  });
});
