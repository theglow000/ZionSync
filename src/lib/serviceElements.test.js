import {
  labelForElement,
  formatSongDetails,
  applyPicksToElements,
  songLineState,
  AWAITING_SELECTION,
} from "./serviceElements.js";

const elements = [
  { id: "a", type: "song_hymn", content: "Opening Hymn:" },
  { id: "b", type: "liturgy", content: "Greeting" },
  { id: "c", type: "song_hymn", content: "Hymn of the Day:" },
  { id: "d", type: "liturgical_song", content: "Kyrie & Hymn of Praise" },
  { id: "e", type: "song_hymn", content: "Sending Song:" },
];

describe("labelForElement", () => {
  test("returns the bare label from an unfilled line", () => {
    expect(labelForElement({ content: "Opening Hymn:" })).toBe("Opening Hymn");
  });

  test("returns the same label after a song has been written into the line", () => {
    expect(
      labelForElement({
        content: "Opening Hymn: Amazing Grace #123 (Cranberry)",
      }),
    ).toBe("Opening Hymn");
  });

  test("handles a missing content field", () => {
    expect(labelForElement({})).toBe("");
  });
});

describe("formatSongDetails", () => {
  test("formats a hymn with number and hymnal", () => {
    expect(
      formatSongDetails({
        type: "hymn",
        title: "Amazing Grace",
        number: "123",
        hymnal: "cranberry",
      }),
    ).toBe("Amazing Grace #123 (Cranberry)");
  });

  test("a hymn with no number prints the title and hymnal only", () => {
    expect(
      formatSongDetails({
        type: "hymn",
        title: "Amazing Grace",
        number: "",
        hymnal: "green",
      }),
    ).toBe("Amazing Grace (Green)");
  });

  test("an other hymnal prints its own name", () => {
    expect(
      formatSongDetails({
        type: "hymn",
        title: "Abide With Me",
        number: "12",
        hymnal: "This Far By Faith",
      }),
    ).toBe("Abide With Me #12 (This Far By Faith)");
  });

  test("formats a contemporary song with an author", () => {
    expect(
      formatSongDetails({
        type: "contemporary",
        title: "Build My Life",
        author: "Pat Barrett",
      }),
    ).toBe("Build My Life - Pat Barrett");
  });

  test("formats a contemporary song without an author", () => {
    expect(
      formatSongDetails({ type: "contemporary", title: "Build My Life" }),
    ).toBe("Build My Life");
  });
});

describe("applyPicksToElements", () => {
  const hymn = (title, number) => ({
    songId: "a".repeat(24),
    type: "hymn",
    title,
    number,
    hymnal: "cranberry",
  });

  test("REGRESSION X1: picks follow line ids, so a blank middle line shifts nothing", () => {
    const result = applyPicksToElements(elements, {
      a: hymn("Amazing Grace", "123"),
      e: hymn("How Great Thou Art", "789"),
    });

    expect(result[0].content).toBe(
      "Opening Hymn: Amazing Grace #123 (Cranberry)",
    );
    expect(result[2].content).toBe(
      "Hymn of the Day: <Awaiting Song Selection>",
    );
    expect(result[4].content).toBe(
      "Sending Song: How Great Thou Art #789 (Cranberry)",
    );
  });

  test("a reordered order of worship keeps each pick on its own line", () => {
    const reordered = [elements[4], elements[1], elements[0]];
    const result = applyPicksToElements(reordered, {
      a: hymn("Amazing Grace", "123"),
    });
    expect(result[0].content).toBe("Sending Song: <Awaiting Song Selection>");
    expect(result[2].content).toBe(
      "Opening Hymn: Amazing Grace #123 (Cranberry)",
    );
  });

  test("leaves non-song elements untouched", () => {
    const result = applyPicksToElements(elements, {});
    expect(result[1]).toEqual(elements[1]);
    expect(result[3]).toEqual(elements[3]);
  });

  test("never writes a pick onto a liturgical_song line", () => {
    const result = applyPicksToElements(elements, {
      d: hymn("A", "1"),
    });
    expect(result[3].content).toBe("Kyrie & Hymn of Praise");
    expect(result[3].selection).toBeUndefined();
  });

  test("stores the label on the selection as `content`", () => {
    const result = applyPicksToElements(elements, {
      a: hymn("Amazing Grace", "123"),
    });
    expect(result[0].selection).toEqual({
      ...hymn("Amazing Grace", "123"),
      content: "Opening Hymn",
    });
  });

  test("clears a line whose pick was removed", () => {
    const filled = applyPicksToElements(elements, {
      a: hymn("Amazing Grace", "123"),
    });
    const cleared = applyPicksToElements(filled, {});
    expect(cleared[0].content).toBe("Opening Hymn: <Awaiting Song Selection>");
    expect(cleared[0].selection).toBeNull();
  });

  test("returns an empty array when elements is missing", () => {
    expect(applyPicksToElements(null, {})).toEqual([]);
  });
});

describe("songLineState", () => {
  test("an unpicked song line waits for the worship team", () => {
    expect(
      songLineState({
        type: "song_hymn",
        content: `Gathering Song: ${AWAITING_SELECTION}`,
      }),
    ).toBe("needs-selection");
    expect(
      songLineState({ type: "song_hymn", content: "Gathering Song:" }),
    ).toBe("needs-selection");
  });

  test("a picked song line is ready", () => {
    expect(
      songLineState({
        type: "song_hymn",
        content: "Hymn of the Day: Amazing Grace",
        selection: { title: "Amazing Grace" },
      }),
    ).toBe(true);
  });

  test("non-song lines are always ready", () => {
    expect(songLineState({ type: "liturgy", content: "Blessing" })).toBe(true);
  });
});
