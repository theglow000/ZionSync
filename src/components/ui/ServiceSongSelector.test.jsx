import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import ServiceSongSelector from "./ServiceSongSelector";
import { resetSongCatalogForTests } from "../../hooks/useSongCatalog";

jest.mock("../../lib/api-utils", () => ({
  fetchWithTimeout: jest.fn(),
  apiPost: jest.fn(),
}));
import { fetchWithTimeout } from "../../lib/api-utils";
import { pageIsBusy } from "../../lib/updateCheck";

const ok = (data, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

const A = "a".repeat(24);
const B = "b".repeat(24);
const C = "c".repeat(24);

const elements = [
  { id: "ln_open00000000", type: "song_hymn", content: "Opening Hymn:" },
  { id: "ln_greet0000000", type: "liturgy", content: "Greeting" },
  { id: "ln_day000000000", type: "song_hymn", content: "Hymn of the Day:" },
  { id: "ln_send00000000", type: "song_hymn", content: "Sending Song:" },
  { id: "ln_read00000000", type: "reading", content: "First Reading: Isaiah" },
  { id: "ln_serm00000000", type: "message", content: "Sermon: Hope" },
];

const catalog = [
  {
    _id: A,
    title: "Amazing Grace",
    type: "hymn",
    number: "779",
    hymnal: "cranberry",
    hymnaryLink: "https://hymnary.org/a",
    youtubeLink: "https://youtube.com/a",
  },
  {
    _id: B,
    title: "How Great Thou Art",
    type: "hymn",
    number: "856",
    hymnal: "cranberry",
    hymnaryLink: "https://hymnary.org/b",
    youtubeLink: "https://youtube.com/b",
  },
  {
    _id: C,
    title: "Shine Jesus Shine",
    type: "contemporary",
    songSelectLink: "https://songselect.ccli.com/c",
    youtubeLink: "https://youtube.com/c",
  },
];

const pickOf = (song, notes = "") => ({
  songId: song._id,
  title: song.title,
  type: song.type,
  number: song.number,
  hymnal: song.hymnal,
  notes,
});

let serverPicks;
let postStatus;

beforeEach(() => {
  resetSongCatalogForTests();
  serverPicks = {
    ln_open00000000: pickOf(catalog[0]),
    ln_send00000000: pickOf(catalog[1], "Verse 1 only"),
  };
  postStatus = 200;
  global.fetch = jest.fn(async (url) => {
    if (url === "/api/songs/catalog") return ok({ songs: catalog });
    throw new Error(`unexpected fetch ${url}`);
  });
  fetchWithTimeout.mockReset();
  fetchWithTimeout.mockImplementation(async (url, options) => {
    if (url.startsWith("/api/service-songs?date=")) {
      return ok({ date: "10/18/26", picks: serverPicks, unplaced: [] });
    }
    if (url === "/api/service-songs" && options?.method === "POST") {
      if (postStatus === 409) {
        return ok(
          {
            error:
              "This line was removed by the pastor — your card will reload.",
            lineIds: ["ln_open00000000"],
          },
          409,
        );
      }
      const { picks } = JSON.parse(options.body);
      const full = Object.fromEntries(
        Object.entries(picks).map(([id, p]) => [
          id,
          {
            ...pickOf(catalog.find((s) => s._id === p.songId)),
            notes: p.notes,
          },
        ]),
      );
      return ok({ status: "saved", picks: full });
    }
    if (url === "/api/service-songs") return ok([]);
    if (url.startsWith("/api/song-usage")) return ok([]);
    return ok({ success: true });
  });
});

afterEach(() => {
  delete global.fetch;
});

const renderCard = (props = {}) =>
  render(
    <ServiceSongSelector
      date="10/18/26"
      currentUser={{ name: "Ben" }}
      serviceDetails={{ date: "10/18/26", elements }}
      setServiceDetails={jest.fn()}
      expanded={true}
      onToggleExpand={jest.fn()}
      customServices={[]}
      isMobile={false}
      {...props}
    />,
  );

const savePost = () =>
  fetchWithTimeout.mock.calls.find(
    ([url, options]) =>
      url === "/api/service-songs" && options?.method === "POST",
  );

describe("ServiceSongSelector on picks", () => {
  test("loads picks by line id and shows each on its own line", async () => {
    renderCard();
    expect(
      await screen.findByText("Amazing Grace #779 (Cranberry)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("How Great Thou Art #856 (Cranberry)"),
    ).toBeInTheDocument();
    // Only the blank Hymn of the Day line offers a search box
    expect(
      screen.getAllByPlaceholderText("Type a title or hymn #"),
    ).toHaveLength(1);
    expect(screen.queryByText("Contemporary")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Hymn #")).not.toBeInTheDocument();
  });

  test("picking then saving posts picks keyed by line id with songId and no title, and nothing else", async () => {
    renderCard();
    const search = await screen.findByPlaceholderText("Type a title or hymn #");
    await screen.findByText("Amazing Grace #779 (Cranberry)");
    fireEvent.change(search, { target: { value: "Shine" } });
    fireEvent.mouseDown(await screen.findByText("Shine Jesus Shine"));
    fireEvent.click(screen.getByText("Save Songs"));

    await waitFor(() => expect(savePost()).toBeDefined());
    const body = JSON.parse(savePost()[1].body);
    expect(body).toEqual({
      date: "10/18/26",
      picks: {
        ln_open00000000: { songId: A, notes: "" },
        ln_day000000000: { songId: C, notes: "" },
        ln_send00000000: { songId: B, notes: "Verse 1 only" },
      },
      expectedPicks: {
        ln_open00000000: { songId: A, notes: "" },
        ln_send00000000: { songId: B, notes: "Verse 1 only" },
      },
      updatedBy: "Ben",
    });
    await screen.findByText("Songs saved successfully");
    expect(
      fetchWithTimeout.mock.calls.some(
        ([url]) =>
          url === "/api/service-details" || url.startsWith("/api/songs"),
      ),
    ).toBe(false);
    expect(
      global.fetch.mock.calls.some(([url]) => url !== "/api/songs/catalog"),
    ).toBe(false);
  });

  test("unsaved picks hold off an update reload until they are saved", async () => {
    renderCard();
    await screen.findByText("Amazing Grace #779 (Cranberry)");
    expect(pageIsBusy()).toBe(false);
    fireEvent.click(screen.getAllByLabelText("Clear song")[0]);
    expect(pageIsBusy()).toBe(true);
    fireEvent.click(screen.getByText("Save Songs"));
    await screen.findByText("Songs saved successfully");
    await waitFor(() => expect(pageIsBusy()).toBe(false));
  });

  test("clearing a line leaves it out of the saved set", async () => {
    renderCard();
    await screen.findByText("Amazing Grace #779 (Cranberry)");
    fireEvent.click(screen.getAllByLabelText("Clear song")[0]);
    fireEvent.click(screen.getByText("Save Songs"));
    await waitFor(() => expect(savePost()).toBeDefined());
    expect(JSON.parse(savePost()[1].body).picks).toEqual({
      ln_send00000000: { songId: B, notes: "Verse 1 only" },
    });
  });

  test("a 409 shows the pastor-removed message and reloads the card", async () => {
    postStatus = 409;
    renderCard();
    await screen.findByText("Amazing Grace #779 (Cranberry)");
    const loads = () =>
      fetchWithTimeout.mock.calls.filter(([url]) =>
        url.startsWith("/api/service-songs?date="),
      ).length;
    expect(loads()).toBe(1);
    fireEvent.click(screen.getByText("Save Songs"));
    expect(
      await screen.findByText(
        "This line was removed by the pastor — your card will reload.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(loads()).toBe(2));
  });

  test("a failed picks load shows an error, offers Retry, and never saves", async () => {
    let loads = 0;
    const normal = fetchWithTimeout.getMockImplementation();
    fetchWithTimeout.mockImplementation(async (url, options) => {
      if (url.startsWith("/api/service-songs?date=")) {
        loads += 1;
        if (loads === 1) return ok({ error: "timeout" }, 504);
      }
      return normal(url, options);
    });
    renderCard();
    expect(
      await screen.findByText(/songs didn.t load, so they can.t be changed/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Save Songs")).toBeNull();
    expect(savePost()).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText("Amazing Grace #779 (Cranberry)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Save Songs")).not.toBeDisabled();
  });

  test("Save stays off while the picks are loading", async () => {
    let release;
    const normal = fetchWithTimeout.getMockImplementation();
    fetchWithTimeout.mockImplementation(async (url, options) => {
      if (url.startsWith("/api/service-songs?date="))
        await new Promise((r) => {
          release = r;
        });
      return normal(url, options);
    });
    renderCard();
    expect(screen.queryByText("Save Songs")).toBeNull();
    await waitFor(() => expect(release).toBeDefined());
    release();
    expect(await screen.findByText("Save Songs")).not.toBeDisabled();
  });

  test("someone else's change answers 409: the message shows and the card reloads", async () => {
    const normal = fetchWithTimeout.getMockImplementation();
    fetchWithTimeout.mockImplementation(async (url, options) => {
      if (url === "/api/service-songs" && options?.method === "POST")
        return ok(
          {
            error:
              "Someone else changed this service's songs since you opened it — your card will reload with their changes.",
            stale: true,
          },
          409,
        );
      return normal(url, options);
    });
    renderCard();
    await screen.findByText("Amazing Grace #779 (Cranberry)");
    fireEvent.click(screen.getByText("Save Songs"));
    expect(
      await screen.findByText(/Someone else changed this service's songs/),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        fetchWithTimeout.mock.calls.filter(([url]) =>
          url.startsWith("/api/service-songs?date="),
        ).length,
      ).toBe(2),
    );
  });

  test("a link edited on the card saves to the song record on blur", async () => {
    renderCard();
    await screen.findByText("Amazing Grace #779 (Cranberry)");
    const youtube = screen.getAllByPlaceholderText("YouTube link")[0];
    fireEvent.change(youtube, { target: { value: "https://youtube.com/new" } });
    fireEvent.blur(youtube);
    await waitFor(() =>
      expect(fetchWithTimeout).toHaveBeenCalledWith(
        `/api/songs/${A}/links`,
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ youtubeLink: "https://youtube.com/new" }),
        }),
      ),
    );
  });

  test("the scriptures and sermon show on phone and computer", async () => {
    const { unmount } = renderCard();
    expect(await screen.findByText(/Isaiah/)).toBeInTheDocument();
    expect(screen.getByText(/Hope/)).toBeInTheDocument();
    unmount();
    renderCard({ isMobile: true });
    expect(await screen.findByText(/Isaiah/)).toBeInTheDocument();
    expect(screen.getByText(/Hope/)).toBeInTheDocument();
  });

  test("Task 11: season label comes from the date when the service carries none", async () => {
    // 12/6/26 is the second Sunday of Advent
    renderCard({
      date: "12/6/26",
      serviceDetails: { date: "12/6/26", elements },
      isMobile: true,
    });
    expect(await screen.findByText(/Advent/)).toBeInTheDocument();
    expect(screen.queryByText(/Ordinary Time/)).not.toBeInTheDocument();
  });

  test("Task 11: the default title bar renders when no header is passed", async () => {
    renderCard({
      serviceDetails: { date: "10/18/26", elements, title: "Pentecost 21" },
    });
    expect(await screen.findByText("Pentecost 21")).toBeInTheDocument();
  });
});

describe("song list load failure", () => {
  test("says the song list didn't load and Retry loads it", async () => {
    let calls = 0;
    global.fetch = jest.fn(async (url) => {
      if (url !== "/api/songs/catalog") throw new Error(`unexpected ${url}`);
      calls += 1;
      return calls === 1 ? ok({}, 503) : ok({ songs: catalog });
    });
    renderCard();
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(screen.getByText(/The song list didn.t load/)).toBeInTheDocument();
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.queryByText(/The song list didn.t load/)).toBeNull(),
    );
    expect(calls).toBe(2);
  });
});
