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
