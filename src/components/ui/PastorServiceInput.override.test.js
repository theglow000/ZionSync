import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import PastorServiceInput, {
  parseServiceContent,
} from "./PastorServiceInput.jsx";

jest.mock("../../lib/api-utils", () => ({ fetchWithTimeout: jest.fn() }));
import { fetchWithTimeout } from "../../lib/api-utils";

beforeAll(() => {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  });
});

describe("parseServiceContent - pastor type overrides", () => {
  const serviceContent = "Opening Hymn:\nSpecial Music:";

  test("REGRESSION: an override survives the worship team rewriting the line", () => {
    let elements = parseServiceContent(serviceContent, []);

    // Pastor corrects "Special Music:" from liturgy to song_hymn
    const i = elements.findIndex((e) => e.content === "Special Music:");
    elements[i] = { ...elements[i], type: "song_hymn" };

    // Worship team fills both songs: element.content is rewritten,
    // but the service-level content string is not.
    elements = elements.map((e) =>
      e.type !== "song_hymn"
        ? e
        : {
            ...e,
            content: `${e.content.split(":")[0].trim()}: Amazing Grace #123 (Cranberry)`,
          },
    );

    // Pastor reopens the modal
    const reloaded = parseServiceContent(serviceContent, elements);

    expect(reloaded.filter((e) => e.type === "song_hymn")).toHaveLength(2);
    expect(reloaded.find((e) => e.content === "Special Music:").type).toBe(
      "song_hymn",
    );
  });

  test("an unmodified line still matches on its full text", () => {
    const elements = parseServiceContent(serviceContent, []);
    const reloaded = parseServiceContent(serviceContent, elements);
    expect(reloaded.map((e) => e.id)).toEqual(elements.map((e) => e.id));
  });

  test("two filled lines with the same label keep separate elements", () => {
    const content = "Hymn:\nGreeting\nHymn:";
    let elements = parseServiceContent(content, []);
    elements = elements.map((e, n) =>
      e.type !== "song_hymn" ? e : { ...e, content: `Hymn: Song ${n}` },
    );
    const reloaded = parseServiceContent(content, elements);
    const ids = reloaded.filter((e) => e.type === "song_hymn").map((e) => e.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  test("an exact match is never taken by an earlier line's label match", () => {
    const stored = [
      { id: "id1", type: "song_hymn", content: "Hymn: Y", selection: "y" },
      { id: "id2", type: "song_hymn", content: "Hymn: A", selection: "a" },
    ];
    const reloaded = parseServiceContent("Hymn: X\nHymn: Y", stored);
    expect(reloaded.map((e) => e.id)).toEqual(["id2", "id1"]);
    expect(reloaded[1].selection).toBe("y");
  });

  test("stored elements without an id can each still be matched", () => {
    const stored = [
      { type: "song_hymn", content: "Special Music:" },
      { type: "song_hymn", content: "Postlude" },
    ];
    const reloaded = parseServiceContent("Special Music:\nPostlude", stored);
    expect(reloaded.map((e) => e.type)).toEqual(["song_hymn", "song_hymn"]);
  });

  test("legacy elements saved without ids get distinct ids", () => {
    const stored = [
      { type: "song_hymn", content: "Hymn:" },
      { type: "song_hymn", content: "Hymn:" },
    ];
    const ids = parseServiceContent("Hymn:\nHymn:", stored).map((e) => e.id);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(2);
  });

  test("a generated id never duplicates a stored element's id", () => {
    const stored = [
      { id: "1525_song_hymn_Hymn_2", type: "liturgy", content: "Greeting" },
    ];
    const ids = parseServiceContent("Greeting\nHymn:\nHymn:", stored).map(
      (e) => e.id,
    );
    expect(new Set(ids).size).toBe(3);
  });

  test("REGRESSION 10/18/26: two stored lines sharing an id get separate ids", () => {
    // Saved data had "Hymn of the Day" carrying the Opening Hymn's id, so the
    // editor (which keys song picks by id) gave both lines the same song.
    const shared = "101826_song_hymn_OpeningHymn";
    const stored = [
      {
        id: shared,
        type: "song_hymn",
        content: "Opening Hymn:",
        selection: { title: "A" },
      },
      { id: "101826_liturgy_Prayer", type: "liturgy", content: "Prayer" },
      {
        id: shared,
        type: "song_hymn",
        content: "Hymn of the Day:",
        selection: { title: "B" },
      },
    ];
    const reloaded = parseServiceContent(
      "Opening Hymn:\nPrayer\nHymn of the Day:",
      stored,
    );
    const ids = reloaded.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe(shared); // the first line keeps its id
    expect(reloaded.map((e) => e.selection?.title)).toEqual([
      "A",
      undefined,
      "B",
    ]);
  });
});

describe("parseServiceContent - permanent line ids", () => {
  test("reordering lines keeps every id", () => {
    const elements = parseServiceContent("Opening Hymn:\nGreeting\nSermon:");
    expect(elements.every((e) => /^ln_[a-z0-9]{12}$/.test(e.id))).toBe(true);
    const reordered = parseServiceContent(
      "Sermon:\nOpening Hymn:\nGreeting",
      elements,
    );
    const idOf = (list, text) => list.find((e) => e.content === text).id;
    for (const text of ["Opening Hymn:", "Greeting", "Sermon:"])
      expect(idOf(reordered, text)).toBe(idOf(elements, text));
  });
});

describe("PastorServiceInput - saving on line ids", () => {
  const date = "1/5/25";
  const saved = {
    date,
    type: "no_communion",
    content: "Opening Hymn:\nGreeting\nSending Song:",
    elements: [
      {
        id: "ln_aaaaaaaaaaaa",
        type: "song_hymn",
        content: "Opening Hymn: Test Hymn #1 (Cranberry)",
        reference: "",
        notes: "",
        required: true,
        selection: { title: "Test Hymn", type: "hymn", number: "1" },
      },
      { id: "ln_bbbbbbbbbbbb", type: "liturgy", content: "Greeting" },
      {
        id: "ln_cccccccccccc",
        type: "song_hymn",
        content: "Sending Song:",
        selection: null,
      },
    ],
  };
  const picks = { ln_aaaaaaaaaaaa: { songId: "abc", title: "Test Hymn" } };
  const json = (body) => ({ ok: true, json: async () => body });

  beforeEach(() => {
    fetchWithTimeout.mockReset();
    fetchWithTimeout.mockImplementation(async (url) => {
      if (url.startsWith("/api/custom-services")) return json([]);
      if (url.startsWith("/api/service-details")) return json(saved);
      if (url.startsWith("/api/service-songs"))
        return json({ date, picks, unplaced: [] });
      throw new Error(`unexpected ${url}`);
    });
  });

  const renderLoaded = async (onSave = jest.fn()) => {
    render(
      <PastorServiceInput
        date={date}
        onClose={() => {}}
        onSave={onSave}
        serviceDetails={{ [date]: saved }}
      />,
    );
    await screen.findByText(/Test Hymn/);
    return onSave;
  };

  test("renaming a picked song line shows the drop-off list and can cancel", async () => {
    const onSave = await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: /Edit Order/ }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Gathering Hymn:\nGreeting\nSending Song:" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save & Continue/ }));

    expect(
      await screen.findByText(
        "These songs will come off the order of worship:",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Opening Hymn — Test Hymn")).toBeInTheDocument();

    // The dialog renders after the editor, which has its own Cancel
    fireEvent.click(screen.getAllByRole("button", { name: "Cancel" }).at(-1));
    await waitFor(() =>
      expect(
        screen.queryByText("These songs will come off the order of worship:"),
      ).not.toBeInTheDocument(),
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  test("confirming the drop-off saves and names the dropped line", async () => {
    const onSave = await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: /Edit Order/ }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Gathering Hymn:\nGreeting\nSending Song:" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save & Continue/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Save Anyway" }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const { elements, droppedLineIds, loadedLineIds } = onSave.mock.calls[0][0];
    expect(droppedLineIds).toEqual(["ln_aaaaaaaaaaaa"]);
    // Tells the server which stored lines it loaded (stale-tab guard)
    expect(loadedLineIds).toEqual(
      expect.arrayContaining([
        "ln_aaaaaaaaaaaa",
        "ln_bbbbbbbbbbbb",
        "ln_cccccccccccc",
      ]),
    );
    expect(elements[0].id).not.toBe("ln_aaaaaaaaaaaa");
    expect(elements.slice(1).map((e) => e.id)).toEqual([
      "ln_bbbbbbbbbbbb",
      "ln_cccccccccccc",
    ]);
  });

  test("changing a line's type keeps its id and the save sends no selection", async () => {
    const onSave = await renderLoaded();
    const selects = screen.getAllByRole("combobox");
    // "Sending Song:" (third line) becomes a liturgy line
    fireEvent.change(selects[2], { target: { value: "liturgy" } });
    fireEvent.click(
      screen.getByRole("button", { name: /Save Service Details/ }),
    );

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const { elements, loadedLineIds } = onSave.mock.calls[0][0];
    expect(loadedLineIds).toEqual(
      expect.arrayContaining([
        "ln_aaaaaaaaaaaa",
        "ln_bbbbbbbbbbbb",
        "ln_cccccccccccc",
      ]),
    );
    expect(elements.map((e) => e.id)).toEqual([
      "ln_aaaaaaaaaaaa",
      "ln_bbbbbbbbbbbb",
      "ln_cccccccccccc",
    ]);
    expect(elements[2].type).toBe("liturgy");
    expect(elements.some((e) => "selection" in e)).toBe(false);
  });
});

describe("PastorServiceInput - loading the saved order", () => {
  const date = "1/5/25";
  const json = (body) => ({ ok: true, json: async () => body });
  const saved = {
    date,
    type: "service_custom1",
    content: "Pastor's own line\nGreeting",
    elements: [],
  };

  test("a custom-services list arriving late does not replace the loaded order", async () => {
    let releaseCustom;
    fetchWithTimeout.mockReset();
    fetchWithTimeout.mockImplementation(async (url) => {
      if (url.startsWith("/api/custom-services")) {
        await new Promise((r) => {
          releaseCustom = r;
        });
        return json([
          { id: "service_custom1", name: "Custom", order: "Template line" },
        ]);
      }
      if (url.startsWith("/api/service-details")) return json(saved);
      throw new Error(`unexpected ${url}`);
    });
    render(
      <PastorServiceInput
        date={date}
        onClose={() => {}}
        onSave={jest.fn()}
        serviceDetails={{ [date]: saved }}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Edit Order/ }));
    await waitFor(() =>
      expect(screen.getByRole("textbox")).toHaveValue(saved.content),
    );
    releaseCustom();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("textbox")).toHaveValue(saved.content);
    expect(
      fetchWithTimeout.mock.calls.filter(([u]) =>
        u.startsWith("/api/service-details"),
      ),
    ).toHaveLength(1);
  });

  test("a failed load says so and keeps the editor read-only with Save off", async () => {
    fetchWithTimeout.mockReset();
    fetchWithTimeout.mockImplementation(async (url) => {
      if (url.startsWith("/api/custom-services")) return json([]);
      if (url.startsWith("/api/service-details"))
        return { ok: false, status: 504, json: async () => ({}) };
      throw new Error(`unexpected ${url}`);
    });
    render(
      <PastorServiceInput
        date={date}
        onClose={() => {}}
        onSave={jest.fn()}
        serviceDetails={{}}
      />,
    );
    expect(
      await screen.findByText(/saved order of worship didn.t load/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Edit Order/ }));
    expect(screen.getByRole("textbox")).toHaveAttribute("readonly");
    expect(
      screen.getByRole("button", { name: /Save & Continue/ }),
    ).toBeDisabled();
  });
});
