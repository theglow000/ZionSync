import { fetchWithTimeout } from "./api-utils";

// A fetch that only settles when its signal aborts
const hangingFetch = () =>
  jest.fn(
    (url, { signal }) =>
      new Promise((_, reject) => {
        const fail = () => {
          const e = new Error("The operation was aborted.");
          e.name = "AbortError";
          reject(e);
        };
        if (signal.aborted) fail(); // as real fetch does
        signal.addEventListener("abort", fail);
      }),
  );

afterEach(() => {
  delete global.fetch;
  jest.useRealTimers();
});

test("the caller's abort reaches the request and stays an AbortError", async () => {
  global.fetch = hangingFetch();
  const controller = new AbortController();
  const p = fetchWithTimeout("/api/x", { signal: controller.signal }, 10000);
  controller.abort();
  await expect(p).rejects.toMatchObject({ name: "AbortError" });
});

test("an already-aborted signal aborts at once", async () => {
  global.fetch = hangingFetch();
  const controller = new AbortController();
  controller.abort();
  await expect(
    fetchWithTimeout("/api/x", { signal: controller.signal }),
  ).rejects.toMatchObject({ name: "AbortError" });
});

test("a timeout is a TimeoutError, not an AbortError", async () => {
  jest.useFakeTimers();
  global.fetch = hangingFetch();
  const p = fetchWithTimeout("/api/x", {}, 50);
  jest.advanceTimersByTime(50);
  await expect(p).rejects.toMatchObject({
    name: "TimeoutError",
    message: "Request timeout: /api/x took longer than 50ms",
  });
});

test("a normal response passes through, using the wrapper's own signal", async () => {
  const response = { ok: true };
  global.fetch = jest.fn(async () => response);
  const controller = new AbortController();
  await expect(
    fetchWithTimeout("/api/x", { signal: controller.signal, method: "GET" }),
  ).resolves.toBe(response);
  const passed = global.fetch.mock.calls[0][1];
  expect(passed.method).toBe("GET");
  expect(passed.signal).not.toBe(controller.signal);
});
