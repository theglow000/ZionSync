/**
 * Song identity: title cleanup and the keys that decide "same song".
 */

export const MAIN_HYMNALS = [
  { id: "cranberry", name: "Cranberry", book: "ELW2006" },
  { id: "green", name: "Green", book: "LBoW1978" },
  { id: "blue", name: "Blue", book: "WOV" },
];

const SMALL_WORDS = new Set(
  "a an and as at but by for from in into nor of on or so the to up with yet".split(
    " ",
  ),
);

/** Lowercase letters and digits only. */
export const titleKey = (title) =>
  (title || "").toLowerCase().replace(/[^a-z0-9]/g, "");

const capitalize = (word) => {
  const i = word.search(/[A-Za-z]/);
  if (i < 0) return word;
  // "10th", "(21st": letters right after digits stay lowercase.
  if (i > 0 && /\d/.test(word[i - 1])) return word.toLowerCase();
  return (
    word.slice(0, i) + word[i].toUpperCase() + word.slice(i + 1).toLowerCase()
  );
};

const hasInnerCapital = (word) => /[A-Za-z][^A-Za-z]*[A-Z]/.test(word);

export function cleanTitle(raw) {
  const text = String(raw ?? "")
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .trim()
    .replace(/\s+/g, " ");
  if (!text) return "";
  const tokens = text.split(" ");
  return tokens
    .map((token, i) => {
      const prev = tokens[i - 1] || "";
      const forceCap =
        i === 0 ||
        i === tokens.length - 1 ||
        /[:—]$/.test(prev) ||
        /[.!?]["')]*$/.test(prev) ||
        /^[(—]/.test(token);
      const core = token.toLowerCase().replace(/[^a-z']/g, "");
      if (hasInnerCapital(token)) return token;
      if (core === "o") return token.replace(/o/i, "O");
      if (!forceCap && SMALL_WORDS.has(core)) return token.toLowerCase();
      return token.split("-").map(capitalize).join("-");
    })
    .join(" ");
}

export const normalizeHymnNumber = (raw) =>
  String(raw ?? "")
    .replace(/[#\s]/g, "")
    .replace(/^0+(?=\d)/, "");

export function hymnalLabel(hymnal) {
  const main = MAIN_HYMNALS.find(
    (h) => h.id === String(hymnal || "").toLowerCase(),
  );
  return main ? main.name : hymnal;
}

export const withArtistSuffix = (title, author) => `${title} (${author})`;

export function identityKeys(song) {
  const tk = titleKey(song?.title);
  if (song?.type !== "hymn") return [`c|t|${tk}`];
  const hk = titleKey(song.hymnal);
  // A numbered hymn is its hymnal + number: a hymnal can print the same
  // title twice (two settings), and those share the title, told apart by
  // number and "version 1/2" in the picker. Unnumbered hymns go by title.
  const number = normalizeHymnNumber(song.number);
  if (number) return [`h|${hk}|n|${number}`];
  return [`h|${hk}|t|${tk}`];
}

const trimmed = (v) => (typeof v === "string" ? v.trim() : v);

const STRING_FIELDS = ["title", "author", "hymnal", "number", "tune"];
const MAX_LEN = { title: 200, author: 200, hymnal: 100 };

export function prepareSong(input) {
  const errors = [];
  const src = input || {};
  for (const k of Object.keys(src)) {
    if (
      (STRING_FIELDS.includes(k) || /Link$/.test(k) || k === "link") &&
      src[k] != null &&
      typeof src[k] !== "string"
    )
      errors.push(`${k} must be text`);
  }
  if (errors.length) return { ok: false, errors };
  for (const [k, max] of Object.entries(MAX_LEN)) {
    if (typeof src[k] === "string" && src[k].trim().length > max)
      errors.push(`${k} must be less than ${max} characters`);
  }
  const title = cleanTitle(src.title);
  if (!title) errors.push("A song needs a title");
  if (!src.type) errors.push("A song needs a type");
  else if (src.type !== "hymn" && src.type !== "contemporary")
    errors.push("Type must be hymn or contemporary");

  const song = { ...src, title };
  for (const [k, v] of Object.entries(src)) {
    if (k === "author" || /Link$/.test(k) || k === "link") song[k] = trimmed(v);
  }

  if (src.type === "hymn") {
    const raw = String(src.hymnal ?? "").trim();
    const main = MAIN_HYMNALS.find(
      (h) =>
        h.id === raw.toLowerCase() ||
        h.name.toLowerCase() === raw.toLowerCase(),
    );
    if (!raw) {
      errors.push("A hymn needs its hymnal");
    } else {
      song.hymnal = main ? main.id : cleanTitle(raw);
      const number = normalizeHymnNumber(src.number);
      if (number) song.number = number;
      else delete song.number;
      if (main && !number) errors.push(`A ${main.name} hymn needs its number`);
    }
  }

  if (src.type === "contemporary") {
    delete song.hymnal;
    delete song.number;
    delete song.tune;
  }

  if (errors.length) return { ok: false, errors };
  song.titleKey = titleKey(title);
  song.identity = identityKeys(song);
  return { ok: true, song };
}
