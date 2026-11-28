import { readingSections } from "./readings";

const els = [
  { id: "ln_1", type: "song_hymn", content: "Opening Hymn: Amazing Grace" },
  {
    id: "ln_2",
    type: "reading",
    content: "First Reading: Isaiah 9:2-7",
    reference: "Isaiah 9:2-7",
  },
  { id: "ln_3", type: "liturgy", content: "Gospel: Luke 2:1-20" },
  { id: "ln_4", type: "message", content: "Sermon: Light in the Dark" },
  { id: "ln_5", type: "liturgy", content: "Prayer of the Day" },
  { id: "ln_6", type: "liturgy", content: "Sermon: (pastor's notes)" },
];

test("picks reading, message and reading-style liturgy lines, in order", () => {
  expect(readingSections(els).map((s) => s.id)).toEqual([
    "ln_2",
    "ln_3",
    "ln_4",
    "ln_6",
  ]);
});

test("splits the label on the first colon only (verse colons stay)", () => {
  const [first] = readingSections(els);
  expect(first).toMatchObject({
    label: "First Reading",
    content: "Isaiah 9:2-7",
    reference: "Isaiah 9:2-7",
    isSermon: false,
  });
});

test("marks the sermon by type or by its label", () => {
  const byId = Object.fromEntries(readingSections(els).map((s) => [s.id, s]));
  expect(byId.ln_4.isSermon).toBe(true);
  expect(byId.ln_6.isSermon).toBe(true);
  expect(byId.ln_3.isSermon).toBe(false);
});

test("a line with no colon keeps its text and uses its label", () => {
  const [s] = readingSections([
    { type: "reading", content: "Psalm 96", label: "Psalm" },
  ]);
  expect(s).toMatchObject({
    label: "Psalm",
    content: "Psalm 96",
    id: "reading_0",
  });
});

test("no elements, or odd ones, give an empty list instead of a crash", () => {
  expect(readingSections(undefined)).toEqual([]);
  expect(readingSections([null, { type: "liturgy" }])).toEqual([]);
});
