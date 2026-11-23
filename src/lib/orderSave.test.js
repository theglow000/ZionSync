import { postOrderOfWorship } from "./orderSave";

const res = (status, body) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const serviceData = {
  content: "Opening Hymn:",
  type: "communion",
  setting: "",
  elements: [
    { id: "ln_aaaaaaaaaaaa", type: "song_hymn", content: "Opening Hymn:" },
  ],
  droppedLineIds: [],
  loadedLineIds: ["ln_aaaaaaaaaaaa"],
};

test("posts the order with the lines it loaded and returns the unplaced picks", async () => {
  const unplaced = [{ lineId: "ln_x", label: "Sending Song", title: "X" }];
  const fetchFn = jest.fn(async () => res(200, { status: "saved", unplaced }));
  const r = await postOrderOfWorship(
    fetchFn,
    "/api/service-details",
    "1/4/26",
    serviceData,
  );
  expect(r).toEqual({ status: "saved", unplaced });
  const [url, opts] = fetchFn.mock.calls[0];
  expect(url).toBe("/api/service-details");
  expect(opts.method).toBe("POST");
  expect(JSON.parse(opts.body)).toEqual({
    date: "1/4/26",
    content: "Opening Hymn:",
    type: "communion",
    setting: "",
    elements: serviceData.elements,
    loadedLineIds: ["ln_aaaaaaaaaaaa"],
  });
});

test("a stale-tab refusal comes back as reload with the server's message", async () => {
  const fetchFn = jest.fn(async () =>
    res(409, {
      error: "Reload the page and make your change again.",
      reload: true,
    }),
  );
  const r = await postOrderOfWorship(fetchFn, "/u", "1/4/26", serviceData);
  expect(r).toEqual({
    status: "reload",
    message: "Reload the page and make your change again.",
  });
});

test("any other failure throws", async () => {
  const fetchFn = jest.fn(async () => res(500, { error: "boom" }));
  await expect(
    postOrderOfWorship(fetchFn, "/u", "1/4/26", serviceData),
  ).rejects.toThrow("Failed to save service details");
});
