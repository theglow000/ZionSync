import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import SongRediscoveryPanel from "./SongRediscoveryPanel";

import { LITURGICAL_SEASONS } from "@/lib/LiturgicalSeasons.js";

jest.mock("../../lib/api-utils", () => ({ fetchWithTimeout: jest.fn() }));
import { fetchWithTimeout } from "../../lib/api-utils";

const ok = (data) => ({ ok: true, status: 200, json: async () => data });
const songs = [
  {
    _id: "a".repeat(24),
    title: "Long Forgotten Hymn",
    type: "hymn",
    usageCount: 1,
    lastUsed: "2024-01-07T12:00:00.000Z",
    // tagged for every season, so today's season filter keeps it
    seasonalTags: Object.keys(LITURGICAL_SEASONS).map((k) => k.toLowerCase()),
  },
];

beforeEach(() => {
  fetchWithTimeout.mockReset();
  fetchWithTimeout.mockImplementation(async (url) => {
    if (url === "/api/songs") return ok(songs); // a plain list
    if (url.startsWith("/api/song-usage/suggestions"))
      return ok({ suggestions: [] });
    return ok([]);
  });
});

const suggestionCalls = () =>
  fetchWithTimeout.mock.calls.filter(([url]) =>
    url.startsWith("/api/song-usage/suggestions"),
  );

test("reads the songs list and runs the suggestion query once on open", async () => {
  render(<SongRediscoveryPanel />);
  await waitFor(() => expect(suggestionCalls()).toHaveLength(1));
  // the season is known before the one query runs
  expect(suggestionCalls()[0][0]).toMatch(/season=/);
  expect(
    (await screen.findAllByText("Long Forgotten Hymn")).length,
  ).toBeGreaterThan(0);
  await new Promise((r) => setTimeout(r, 50));
  expect(suggestionCalls()).toHaveLength(1);
});
