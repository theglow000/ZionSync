import { searchSongs, similarSongs } from "./songSearch";

const cat = [
  {
    _id: "1",
    title: "Amazing Grace",
    type: "hymn",
    hymnal: "cranberry",
    number: "779",
  },
  {
    _id: "2",
    title: "Amazing Grace",
    type: "hymn",
    hymnal: "green",
    number: "448",
  },
  { _id: "3", title: "On Eagle's Wings", type: "contemporary" },
  { _id: "4", title: "O How I Love Jesus", type: "contemporary" },
  {
    _id: "5",
    title: "Be Thou My Vision",
    type: "hymn",
    hymnal: "cranberry",
    number: "793",
  },
  {
    _id: "6",
    title: "Blessed Assurance",
    type: "hymn",
    hymnal: "blue",
    number: "699",
  },
  { _id: "7", title: "10,000 Reasons", type: "contemporary" },
];

describe("searchSongs", () => {
  it("finds hymns by number", () => {
    expect(searchSongs(cat, "779").map((s) => s.hymnal)).toEqual(["cranberry"]);
    expect(searchSongs(cat, "#779")).toHaveLength(1);
  });
  it("falls through when a numeric query matches no hymn number", () => {
    expect(searchSongs(cat, "10000")[0].title).toBe("10,000 Reasons");
  });
  it("keeps catalog order within a tier", () => {
    expect(searchSongs(cat, "amazing").map((s) => s.hymnal)).toEqual([
      "cranberry",
      "green",
    ]);
  });
  it("puts main-hymnal hymns before others within a tier", () => {
    const c = [
      { _id: "a", title: "Amazing Grace", type: "contemporary" },
      cat[1],
    ];
    expect(searchSongs(c, "amazing").map((s) => s._id)).toEqual(["2", "a"]);
  });
  it("matches across punctuation and word prefixes", () => {
    expect(searchSongs(cat, "eagles wings")[0].title).toBe("On Eagle's Wings");
    expect(searchSongs(cat, "oh how i love")[0].title).toBe(
      "O How I Love Jesus",
    );
    expect(searchSongs(cat, "thou vis")[0].title).toBe("Be Thou My Vision");
  });
  it("tolerates typos", () => {
    expect(searchSongs(cat, "be thou my vison")[0].title).toBe(
      "Be Thou My Vision",
    );
  });
  it("returns [] for tiny queries and respects limit", () => {
    expect(searchSongs(cat, "a")).toEqual([]);
    expect(searchSongs(cat, " ")).toEqual([]);
    expect(searchSongs(cat, "amazing", 1)).toHaveLength(1);
  });
  it("is fast over 1,500 songs", () => {
    const big = Array.from({ length: 1500 }, (_, i) => ({
      _id: String(i),
      title: `Generated Song Title Number ${i} Praise`,
      type: "contemporary",
    }));
    const t = performance.now();
    searchSongs(big, "genrated praize titel");
    expect(performance.now() - t).toBeLessThan(20);
  });
});

describe("similarSongs", () => {
  it("suggests close titles", () => {
    expect(similarSongs(cat, "Blesed Assurance")[0].title).toBe(
      "Blessed Assurance",
    );
  });
  it("does not treat a different wording as a typo", () => {
    expect(similarSongs(cat, "Ten Thousand Reasons")).toEqual([]);
  });
});
