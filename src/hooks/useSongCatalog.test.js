import { renderHook, waitFor, act } from "@testing-library/react";
import { useSongCatalog, resetSongCatalogForTests } from "./useSongCatalog";

beforeEach(() => {
  resetSongCatalogForTests();
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ songs: [{ _id: "1", title: "A" }] }),
  });
});

it("fetches once for all callers and supports add/replace", async () => {
  const a = renderHook(() => useSongCatalog());
  const b = renderHook(() => useSongCatalog());
  await waitFor(() => expect(a.result.current.songs).toHaveLength(1));
  await waitFor(() => expect(b.result.current.songs).toHaveLength(1));
  expect(global.fetch).toHaveBeenCalledTimes(1);
  act(() => a.result.current.addSong({ _id: "2", title: "B" }));
  expect(a.result.current.songs).toHaveLength(2);
  act(() => a.result.current.replaceSong({ _id: "2", title: "C" }));
  expect(a.result.current.songs[1].title).toBe("C");
});

it("shares added and replaced songs with other hook instances and remounts", async () => {
  const a = renderHook(() => useSongCatalog());
  const b = renderHook(() => useSongCatalog());
  await waitFor(() => expect(b.result.current.songs).toHaveLength(1));
  act(() => a.result.current.addSong({ _id: "2", title: "B" }));
  expect(b.result.current.songs).toHaveLength(2);
  act(() => a.result.current.replaceSong({ _id: "2", title: "C" }));
  expect(b.result.current.songs[1].title).toBe("C");
  a.unmount();
  const c = renderHook(() => useSongCatalog());
  await act(async () => {});
  expect(c.result.current.songs).toHaveLength(2);
  expect(c.result.current.songs[1].title).toBe("C");
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

it("removeSong reaches every hook instance", async () => {
  const a = renderHook(() => useSongCatalog());
  const b = renderHook(() => useSongCatalog());
  await waitFor(() => expect(b.result.current.songs).toHaveLength(1));
  act(() => a.result.current.removeSong("1"));
  expect(a.result.current.songs).toHaveLength(0);
  expect(b.result.current.songs).toHaveLength(0);
});

it("a failed load is shared, and retry from any instance reloads every instance", async () => {
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) })
    .mockResolvedValue({
      ok: true,
      json: async () => ({ songs: [{ _id: "1", title: "A" }] }),
    });
  const a = renderHook(() => useSongCatalog());
  const b = renderHook(() => useSongCatalog());
  await waitFor(() => expect(a.result.current.error).toBeTruthy());
  await waitFor(() => expect(b.result.current.error).toBeTruthy());
  expect(global.fetch).toHaveBeenCalledTimes(1);

  await act(async () => {
    await a.result.current.retry();
  });
  expect(a.result.current.error).toBeNull();
  expect(b.result.current.error).toBeNull();
  expect(b.result.current.songs).toHaveLength(1);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});
