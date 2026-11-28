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
  it("finds a hymn by its first line", () => {
    const withFirst = [
      ...cat,
      {
        _id: "fl",
        title: "How Great Thou Art",
        firstLine: "O Lord My God, When I in Awesome Wonder",
        type: "hymn",
        hymnal: "cranberry",
        number: "856",
      },
    ];
    expect(searchSongs(withFirst, "awesome wonder").map((s) => s._id)).toEqual([
      "fl",
    ]);
    expect(searchSongs(withFirst, "o lord my god").map((s) => s._id)).toEqual([
      "fl",
    ]);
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
  it("tolerates two typos in a word of 8+ letters", () => {
    const c = [{ _id: "x", title: "Praise Everlasting", type: "contemporary" }];
    expect(searchSongs(c, "everlastxxx")).toEqual([]); // 3 edits: too far
    expect(searchSongs(c, "evrlasting")[0].title).toBe("Praise Everlasting");
    expect(searchSongs(c, "everlstnig")[0].title).toBe("Praise Everlasting");
  });
  it("is fast over 1,500 songs with distinct words", () => {
    const word = (n) => {
      let w = "";
      let x = n + 17576;
      while (x > 0) {
        w += String.fromCharCode(97 + (x % 26));
        x = Math.floor(x / 26);
      }
      return w;
    };
    const big = Array.from({ length: 1500 }, (_, i) => ({
      _id: String(i),
      title: `${word(i * 3)} ${word(i * 3 + 1)} ${word(i * 3 + 2)} of Praise`,
      type: "contemporary",
    }));
    searchSongs(big, "warmup query"); // warm-up
    // Wall-clock timing is noisy under parallel load; the fastest of 5 runs
    // still proves the search itself is under 20 ms.
    const runs = Array.from({ length: 5 }, () => {
      const t = performance.now();
      searchSongs(big, "genrated praize titel");
      return performance.now() - t;
    });
    expect(Math.min(...runs)).toBeLessThan(20);
  });
});

describe("firstLineMatches", () => {
  const { firstLineMatches } = require("./songSearch");
  const list = [
    { _id: "a", title: "Lord, I Need You", type: "contemporary" },
    {
      _id: "b",
      title: "How Great Thou Art",
      firstLine: "O Lord My God, When I in Awesome Wonder",
      type: "hymn",
      hymnal: "cranberry",
      number: "856",
    },
  ];
  it("finds hymns by a few words of the first line, never by title", () => {
    expect(firstLineMatches(list, "lord my god").map((s) => s._id)).toEqual([
      "b",
    ]);
    expect(firstLineMatches(list, "awesome wonder").map((s) => s._id)).toEqual([
      "b",
    ]);
    expect(firstLineMatches(list, "lord i need")).toEqual([]);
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
