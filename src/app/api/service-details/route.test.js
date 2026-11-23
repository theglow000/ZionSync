/**
 * @jest-environment node
 */
import { POST } from "./route";

const mockSaveOrder = jest.fn();
jest.mock("@/lib/pickStore", () => ({
  saveOrder: (...args) => mockSaveOrder(...args),
}));

const mockClient = { db: () => ({}) };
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
