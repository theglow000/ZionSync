/**
 * @jest-environment node
 */
import { POST, DELETE } from "./route";

const mockInsertOne = jest.fn();
const mockFindOne = jest.fn();
const mockFind = jest.fn();
const mockUpdateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });

const mockPickDates = jest.fn();
jest.mock("@/lib/songStore", () => ({
  ...jest.requireActual("@/lib/songStore"),
  songPickDates: (...args) => mockPickDates(...args),
}));
const mockDeleteOne = jest.fn();

jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: Promise.resolve({
    db: () => ({
      collection: () => ({
        findOne: mockFindOne,
        find: () => ({ toArray: mockFind }),
        insertOne: mockInsertOne,
        updateOne: mockUpdateOne,
        deleteOne: mockDeleteOne,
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
  mockDeleteOne.mockResolvedValue({ deletedCount: 1 });
  mockPickDates.mockResolvedValue([]);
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

  test("refuses to delete a song that is picked on a service", async () => {
    mockFindOne.mockResolvedValue({ _id: "x", title: "Way Maker" });
    mockPickDates.mockResolvedValue(["11/29/26", "12/6/26"]);
    const res = await DELETE(
      new Request("http://localhost/api/songs?id=65f000000000000000000000", {
        method: "DELETE",
      }),
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toMatch(/11\/29\/26, 12\/6\/26/);
    expect(mockDeleteOne).not.toHaveBeenCalled();
  });
});
