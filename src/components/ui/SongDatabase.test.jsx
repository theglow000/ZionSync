import React from "react";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import "@testing-library/jest-dom";
import SongDatabase from "./SongDatabase";
import { renderHook, act } from "@testing-library/react";
import {
  resetSongCatalogForTests,
  useSongCatalog,
} from "../../hooks/useSongCatalog";

// Any icon this screen (or its tabs) imports renders as nothing
jest.mock(
  "lucide-react",
  () =>
    new Proxy(
      { __esModule: true },
      { get: (target, key) => (key in target ? target[key] : () => null) },
    ),
);

jest.mock("../../lib/api-utils", () => ({
  fetchWithTimeout: jest.fn(),
  apiPost: jest.fn(),
  apiDelete: jest.fn(),
}));
import { fetchWithTimeout } from "../../lib/api-utils";

const ok = (data) => ({ ok: true, json: async () => data });

const songs = [
  {
    _id: "a",
    title: "Amazing Grace",
    type: "hymn",
    number: "1",
    hymnal: "cranberry",
  },
  {
    _id: "b",
    title: "Amazing Grace (dup)",
    type: "hymn",
    number: "1",
    hymnal: "cranberry",
  },
];

describe("SongDatabase merge", () => {
  beforeEach(() => {
    resetSongCatalogForTests();
    global.fetch = jest.fn(async () =>
      ok({ songs: songs.map((x) => ({ ...x })) }),
    );
    fetchWithTimeout.mockReset();
    fetchWithTimeout.mockImplementation(async (url) => {
      if (url === "/api/songs") return ok(songs.map((s) => ({ ...s })));
      return ok({ success: true });
    });
  });

  test("Task 11: a successful merge reports success and refreshes the list", async () => {
    render(<SongDatabase />);

    // Radix tabs switch on mouse down; the list lives on the library tab
    fireEvent.mouseDown(await screen.findByRole("tab", { name: /library/i }));

    fireEvent.click(await screen.findByText("Amazing Grace (dup)"));
    fireEvent.click(await screen.findByText("Merge"));
    fireEvent.change(screen.getByPlaceholderText("Type to search..."), {
      target: { value: "Amazing" },
    });
    const modal = screen.getByText("Merge Song").closest("div");
    fireEvent.click(await within(modal).findByText("Amazing Grace"));
    fireEvent.click(within(modal).getByText("Merge Songs"));

    await waitFor(() =>
      expect(
        fetchWithTimeout.mock.calls.filter(([url]) => url === "/api/songs"),
      ).toHaveLength(2),
    );
    expect(screen.getByText("Songs merged successfully")).toBeInTheDocument();
    expect(screen.queryByText(/is not defined/)).not.toBeInTheDocument();
  });

  const openFirstSong = async () => {
    render(<SongDatabase />);
    fireEvent.mouseDown(await screen.findByRole("tab", { name: /library/i }));
    fireEvent.click(await screen.findByText("Amazing Grace (dup)"));
  };

  test("Task 14: a clashing edit shows the clash message and keeps the form open", async () => {
    const clashing = {
      _id: "c",
      title: "Amazing Grace",
      type: "hymn",
      number: "2",
      hymnal: "cranberry",
    };
    fetchWithTimeout.mockImplementation(async (url, opts) => {
      if (url === "/api/songs") return ok(songs.map((s) => ({ ...s })));
      if (opts?.method === "PATCH")
        return {
          ok: false,
          status: 409,
          json: async () => ({ song: clashing }),
        };
      return ok([]);
    });
    await openFirstSong();
    fireEvent.click(await screen.findByText("Edit"));
    fireEvent.click(screen.getByText("Save"));

    expect(
      await screen.findByText(
        /Another song already has this title in Cranberry/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Edit Song")).toBeInTheDocument();
    const patch = fetchWithTimeout.mock.calls.find(
      ([, o]) => o?.method === "PATCH",
    );
    expect(patch[0]).toBe("/api/songs/b");
    expect(JSON.parse(patch[1].body).number).toBe("1");
  });

  test("Task 14: a server validation error is shown verbatim", async () => {
    fetchWithTimeout.mockImplementation(async (url, opts) => {
      if (url === "/api/songs") return ok(songs.map((s) => ({ ...s })));
      if (opts?.method === "PATCH")
        return {
          ok: false,
          status: 400,
          json: async () => ({ error: "Hymn number is required" }),
        };
      return ok([]);
    });
    await openFirstSong();
    fireEvent.click(await screen.findByText("Edit"));
    fireEvent.click(screen.getByText("Save"));
    expect(
      await screen.findByText("Hymn number is required"),
    ).toBeInTheDocument();
    expect(screen.getByText("Edit Song")).toBeInTheDocument();
  });

  test("Task 14: no Rotation Status renders; history loads by song id", async () => {
    fetchWithTimeout.mockImplementation(async (url) => {
      if (url === "/api/songs")
        return ok(
          songs.map((s) => ({ ...s, rotationStatus: { isInRotation: true } })),
        );
      if (String(url).startsWith("/api/song-usage"))
        return ok([
          {
            songId: "b",
            dateUsed: "2026-10-04T12:00:00.000Z",
            service: "10/4/26",
          },
        ]);
      return ok([]);
    });
    await openFirstSong();
    expect(await screen.findByText(/10\/4\/26/)).toBeInTheDocument();
    expect(screen.queryByText(/Rotation Status/i)).not.toBeInTheDocument();
    expect(
      fetchWithTimeout.mock.calls.some(([u]) =>
        String(u).startsWith("/api/song-usage?songId=b"),
      ),
    ).toBe(true);
  });

  test("Task 14: delete and merge drop the song from the shared catalog; delete checks full history", async () => {
    const other = renderHook(() => useSongCatalog());
    await waitFor(() => expect(other.result.current.songs).toHaveLength(2));

    await openFirstSong();
    fireEvent.click(await screen.findByText("Merge"));
    fireEvent.change(screen.getByPlaceholderText("Type to search..."), {
      target: { value: "Amazing" },
    });
    const modal = screen.getByText("Merge Song").closest("div");
    fireEvent.click(await within(modal).findByText("Amazing Grace"));
    fireEvent.click(within(modal).getByText("Merge Songs"));
    await waitFor(() => expect(other.result.current.songs).toHaveLength(1));
    expect(other.result.current.songs[0]._id).toBe("a");

    fireEvent.click(await screen.findByText("Amazing Grace"));
    fireEvent.click(await screen.findByText("Delete"));
    await waitFor(() =>
      expect(
        fetchWithTimeout.mock.calls.some(
          ([u]) => u === "/api/song-usage?songId=a&months=240",
        ),
      ).toBe(true),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Delete Song" }));
    await waitFor(() => expect(other.result.current.songs).toHaveLength(0));
    act(() => {});
  });
});
