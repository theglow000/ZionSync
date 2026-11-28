/**
 * @jest-environment node
 */
import { GET } from "./route";

describe("GET /api/version", () => {
  const saved = process.env.VERCEL_GIT_COMMIT_SHA;
  afterEach(() => {
    if (saved === undefined) delete process.env.VERCEL_GIT_COMMIT_SHA;
    else process.env.VERCEL_GIT_COMMIT_SHA = saved;
  });

  test("answers the commit the server is running, never cached", async () => {
    process.env.VERCEL_GIT_COMMIT_SHA = "abc123";
    const res = await GET();
    expect(await res.json()).toEqual({ version: "abc123" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("answers an empty version off Vercel", async () => {
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    const res = await GET();
    expect(await res.json()).toEqual({ version: "" });
  });
});
