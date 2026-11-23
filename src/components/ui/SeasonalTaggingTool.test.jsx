import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import SeasonalTaggingTool from "./SeasonalTaggingTool";

const songs = [
  { _id: "a1", title: "Test Song One", type: "hymn", seasonalTags: [] },
  {
    _id: "b2",
    title: "Test Song Two",
    type: "contemporary",
    author: "Someone",
    seasonalTags: ["lent"],
  },
];
const json = (body, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

let patchStatus;
beforeEach(() => {
  patchStatus = {};
  global.fetch = jest.fn(async (url, opts = {}) => {
    if (opts.method === "PATCH") {
      const id = url.split("/").pop();
      const status = patchStatus[id] || 200;
      return status < 400
        ? json({ status: "updated" })
        : json({ error: "This title is also a hymn — add the artist" }, status);
    }
    return json(songs);
  });
});

const tagBoth = async () => {
  render(<SeasonalTaggingTool />);
  await screen.findByText("Test Song One");
  fireEvent.click(screen.getByLabelText("Show already tagged"));
  fireEvent.click(
    await screen.findByRole("button", { name: /Select All \(2\)/ }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Advent" }));
};
const patches = () =>
  global.fetch.mock.calls.filter(([, o]) => o?.method === "PATCH");

test("apply PATCHes each song by id with only its seasonal tags", async () => {
  await tagBoth();
  fireEvent.click(
    screen.getByRole("button", { name: /Apply Selected Seasons/ }),
  );
  await screen.findByText(/Updated 2 songs/);
  const calls = patches();
  expect(calls.map(([u]) => u).sort()).toEqual([
    "/api/songs/a1",
    "/api/songs/b2",
  ]);
  const bodies = Object.fromEntries(
    calls.map(([u, o]) => [u, JSON.parse(o.body)]),
  );
  expect(bodies["/api/songs/a1"]).toEqual({ seasonalTags: ["advent"] });
  expect(bodies["/api/songs/b2"]).toEqual({ seasonalTags: ["lent", "advent"] });
  expect(global.fetch.mock.calls.some(([, o]) => o?.method === "POST")).toBe(
    false,
  );
});

test("a refused update is reported, not called a success", async () => {
  patchStatus.b2 = 400;
  await tagBoth();
  fireEvent.click(
    screen.getByRole("button", { name: /Apply Selected Seasons/ }),
  );
  await waitFor(() =>
    expect(
      screen.getByText(/1 of 2 songs were not updated: Test Song Two/),
    ).toBeInTheDocument(),
  );
  expect(screen.queryByText(/Updated 2 songs/)).toBeNull();
});

test("remove PATCHes with the season taken out", async () => {
  await tagBoth();
  fireEvent.click(screen.getByRole("button", { name: "Lent" }));
  fireEvent.click(
    screen.getByRole("button", { name: /Remove Selected Seasons/ }),
  );
  await screen.findByText(/Removed 2 seasonal tags from 2 songs/);
  const body = JSON.parse(
    patches().find(([u]) => u === "/api/songs/b2")[1].body,
  );
  expect(body).toEqual({ seasonalTags: [] });
});
