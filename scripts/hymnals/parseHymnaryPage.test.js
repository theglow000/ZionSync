const fs = require("fs");
const path = require("path");
const { parseHymnaryPage } = require("./parseHymnaryPage");

const html = fs.readFileSync(
  path.join(__dirname, "__fixtures__", "wov-page0.html"),
  "utf8",
);

describe("parseHymnaryPage", () => {
  const rows = parseHymnaryPage(html);

  it("reads number, text and tune from numbered rows only", () => {
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      number: "626",
      text: "People, look east. The time is near",
      tune: "BESANÇON",
    });
  });

  it("decodes HTML entities", () => {
    expect(rows[1].tune).toBe("GABRIEL'S MESSAGE");
  });

  it("returns no rows for a challenge page", () => {
    expect(parseHymnaryPage("<html><body>Hold tight</body></html>")).toEqual(
      [],
    );
  });
});

describe("parseHymnPage", () => {
  const { parseHymnPage } = require("./parseHymnaryPage");
  const page = (f) =>
    require("fs").readFileSync(
      require("path").join(__dirname, "__fixtures__", f),
      "utf8",
    );

  it("reads the printed title and the first line of a hymn page", () => {
    expect(parseHymnPage(page("elw-856.html"))).toEqual({
      title: "How Great Thou Art",
      firstLine: "O Lord my God, when I in awesome wonder",
    });
    expect(parseHymnPage(page("wov-626.html"))).toEqual({
      title: "People, Look East",
      firstLine: "People, look east. The time is near",
    });
  });

  it("gives empty fields when the page has no info table", () => {
    expect(
      parseHymnPage("<html>Establishing a secure connection</html>"),
    ).toEqual({
      title: "",
      firstLine: "",
    });
  });
});
