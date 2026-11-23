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
