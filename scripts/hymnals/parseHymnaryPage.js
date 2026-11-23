/** Parse a hymnary.org hymnal index page into { number, text, tune } rows. */

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decode(s) {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCodePoint(parseInt(n, 16)),
    )
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

function parseHymnaryPage(html) {
  const rows = [];
  for (const [, tr] of String(html).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
      decode(m[1]),
    );
    if (cells.length < 2 || !/^\d+$/.test(cells[0])) continue;
    rows.push({ number: cells[0], text: cells[1], tune: cells[2] || "" });
  }
  return rows;
}

module.exports = { parseHymnaryPage };
