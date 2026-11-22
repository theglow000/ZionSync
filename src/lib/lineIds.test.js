import {
  newLineId,
  assignLineIds,
  songLineIds,
  picksWithoutLine,
} from "./lineIds";

const classify = (l) => (/hymn|song/i.test(l) ? "song_hymn" : "liturgy");
const el = (id, content, type = "song_hymn") => ({
  id,
  type,
  content,
  reference: "r",
  notes: "n",
  required: true,
  selection: { songId: "s" },
});

describe("lineIds", () => {
  test("reorder keeps ids", () => {
    const prev = [el("ln_a", "Opening Hymn:"), el("ln_b", "Closing Hymn:")];
    const out = assignLineIds(
      prev,
      ["Closing Hymn:", "Opening Hymn:"],
      classify,
    );
    expect(out.map((e) => e.id)).toEqual(["ln_b", "ln_a"]);
    expect(out[0].selection).toEqual({ songId: "s" });
  });

  test("inserting a song line between two only gives the new line a new id", () => {
    const prev = [el("ln_a", "Opening Hymn:"), el("ln_b", "Closing Hymn:")];
    const out = assignLineIds(
      prev,
      ["Opening Hymn:", "Offering Song:", "Closing Hymn:"],
      classify,
    );
    expect(out[0].id).toBe("ln_a");
    expect(out[2].id).toBe("ln_b");
    expect(out[1].id).toMatch(/^ln_[a-z0-9]{12}$/);
    expect(out[1].selection).toBeNull();
    expect(out[1].type).toBe("song_hymn");
    const picks = { ln_a: { title: "A" }, ln_b: { title: "B" } };
    expect(picksWithoutLine(out, picks)).toEqual([]);
  });

  test("editing text after the colon keeps the id", () => {
    const prev = [el("ln_a", "Opening Hymn:")];
    const out = assignLineIds(prev, ["Opening Hymn: Some Title #12"], classify);
    expect(out[0].id).toBe("ln_a");
    expect(out[0].content).toBe("Opening Hymn: Some Title #12");
  });

  test("renaming the label gives a new id and the old pick is reported", () => {
    const prev = [el("ln_a", "Opening Hymn:")];
    const out = assignLineIds(prev, ["Gathering Hymn:"], classify);
    expect(out[0].id).not.toBe("ln_a");
    expect(
      picksWithoutLine(out, { ln_a: { title: "Old", label: "Opening Hymn" } }),
    ).toEqual([{ lineId: "ln_a", label: "Opening Hymn", title: "Old" }]);
  });

  test("duplicate previous ids: only the first keeps it", () => {
    const prev = [el("ln_x", "Hymn:"), el("ln_x", "Hymn:")];
    const out = assignLineIds(prev, ["Hymn:", "Hymn:"], classify);
    expect(out[0].id).toBe("ln_x");
    expect(out[1].id).not.toBe("ln_x");
  });

  test("legacy id-less element keeps its fields and gets a fresh id", () => {
    const prev = [{ type: "song_hymn", content: "Hymn:", notes: "keep" }];
    const out = assignLineIds(prev, ["Hymn: X"], classify);
    expect(out[0].id).toMatch(/^ln_[a-z0-9]{12}$/);
    expect(out[0].notes).toBe("keep");
    expect(out[0].type).toBe("song_hymn");
  });

  test("new lines set required from type; empty label never label-matches", () => {
    const prev = [el("ln_a", ": old")];
    const out = assignLineIds(prev, [": x", "Welcome"], classify);
    expect(out[0].id).not.toBe("ln_a");
    expect(out[1].required).toBe(false);
    expect(out[1].type).toBe("liturgy");
    expect(assignLineIds([], ["Opening Hymn:"], classify)[0].required).toBe(
      true,
    );
  });

  test("songLineIds returns only song lines", () => {
    expect(songLineIds([el("ln_a", "x"), el("ln_b", "y", "liturgy")])).toEqual([
      "ln_a",
    ]);
  });

  test("newLineId is unique and well formed", () => {
    const ids = new Set();
    for (let i = 0; i < 1000; i++) {
      const id = newLineId();
      expect(id).toMatch(/^ln_[a-z0-9]{12}$/);
      ids.add(id);
    }
    expect(ids.size).toBe(1000);
  });
});
