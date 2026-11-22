import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import ServiceSongSelector from "./ServiceSongSelector";

jest.mock("../../lib/api-utils", () => ({
  fetchWithTimeout: jest.fn(),
  apiPost: jest.fn(),
}));
import { fetchWithTimeout } from "../../lib/api-utils";

const ok = (data) => ({
  ok: true,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

const elements = [
  { id: "ln_open00000000", type: "song_hymn", content: "Opening Hymn:" },
  { id: "ln_greet0000000", type: "liturgy", content: "Greeting" },
  { id: "ln_day000000000", type: "song_hymn", content: "Hymn of the Day:" },
  { id: "ln_send00000000", type: "song_hymn", content: "Sending Song:" },
];

const hymn = (title, number, songId) => ({
  songId,
  type: "hymn",
  title,
  number,
  hymnal: "cranberry",
  sheetMusic: "https://hymnary.org/x",
  youtube: "https://youtube.com/x",
});

describe("ServiceSongSelector save", () => {
  beforeEach(() => {
    fetchWithTimeout.mockReset();
    fetchWithTimeout.mockImplementation(async (url, options) => {
      if (url.startsWith("/api/service-songs?date=")) {
        // Hymn of the Day still blank: picks only on the first and last lines
        return ok({
          date: "10/18/26",
          picks: {
            ln_open00000000: hymn("Amazing Grace", "123", "a".repeat(24)),
            ln_send00000000: hymn("How Great Thou Art", "789", "b".repeat(24)),
          },
          unplaced: [],
        });
      }
      if (url === "/api/service-songs" && options?.method === "POST") {
        const { picks } = JSON.parse(options.body);
        return ok({ status: "saved", picks });
      }
      if (url.startsWith("/api/song-usage")) return ok([]);
      return ok({ success: true });
    });
  });

  test("REGRESSION X1: saving with a blank middle line keeps each song on its own line", async () => {
    render(
      <ServiceSongSelector
        date="10/18/26"
        currentUser={{ name: "Ben" }}
        serviceDetails={{ date: "10/18/26", elements }}
        setServiceDetails={jest.fn()}
        expanded={true}
        onToggleExpand={jest.fn()}
        availableSongs={{ hymn: [], contemporary: [] }}
        customServices={[]}
        isMobile={true}
      />,
    );

    await waitFor(() =>
      expect(fetchWithTimeout).toHaveBeenCalledWith(
        "/api/service-songs?date=10/18/26",
      ),
    );
    fireEvent.click(await screen.findByText("Save Songs"));

    let picks;
    await waitFor(() => {
      const call = fetchWithTimeout.mock.calls.find(
        ([url, options]) =>
          url === "/api/service-songs" && options?.method === "POST",
      );
      expect(call).toBeDefined();
      picks = JSON.parse(call[1].body).picks;
    });

    // Saved by line id and song id; the server writes the song lines
    expect(picks).toEqual({
      ln_open00000000: { songId: "a".repeat(24), notes: "" },
      ln_send00000000: { songId: "b".repeat(24), notes: "" },
    });
    expect(
      fetchWithTimeout.mock.calls.some(
        ([url]) => url === "/api/service-details",
      ),
    ).toBe(false);
  });

  const renderPicker = (props) =>
    render(
      <ServiceSongSelector
        currentUser={{ name: "Ben" }}
        setServiceDetails={jest.fn()}
        expanded={true}
        onToggleExpand={jest.fn()}
        availableSongs={{ hymn: [], contemporary: [] }}
        customServices={[]}
        {...props}
      />,
    );

  test("Task 11: season label comes from the date when the service carries none", async () => {
    // 12/6/26 is the second Sunday of Advent
    renderPicker({
      date: "12/6/26",
      serviceDetails: { date: "12/6/26", elements },
      isMobile: true,
    });
    expect(await screen.findByText(/Advent/)).toBeInTheDocument();
    expect(screen.queryByText(/Ordinary Time/)).not.toBeInTheDocument();
  });

  test("Task 11: the default title bar renders when no header is passed", async () => {
    renderPicker({
      date: "10/18/26",
      serviceDetails: { date: "10/18/26", elements, title: "Pentecost 21" },
      isMobile: false,
    });
    expect(await screen.findByText("Pentecost 21")).toBeInTheDocument();
  });
});
