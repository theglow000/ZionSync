// Permanent random line ids for the order of worship. A song pick attaches to
// a line id, never to a slot position, so ids are never derived from text,
// type or date.

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function newLineId() {
  let id = "ln_";
  const bytes = new Uint8Array(24);
  // Reject bytes >= 252 (7 * 36) so every character is equally likely.
  while (id.length < 15) {
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length && id.length < 15; i++) {
      if (bytes[i] < 252) id += ALPHABET[bytes[i] % 36];
    }
  }
  return id;
}

const labelOf = (text) => text.split(":")[0].trim().toLowerCase();

export function assignLineIds(previous, lines, classify) {
  // Legacy elements with a missing or already-seen id still match (they keep
  // their type, notes and reference) but get a fresh id; only the first
  // holder of an id keeps it.
  const seen = new Set();
  const stale = new Set();
  const candidates = [];
  (previous || []).forEach((el) => {
    if (!el || !el.content) return;
    if (!el.id || seen.has(el.id)) stale.add(el);
    else seen.add(el.id);
    candidates.push(el);
  });

  const used = new Set();
  const matched = new Array(lines.length).fill(null);
  const claim = (i, keyOf, key) => {
    const el = candidates.find((c) => !used.has(c) && keyOf(c.content) === key);
    if (!el) return;
    used.add(el);
    matched[i] = el;
  };
  const exact = (t) => t.toLowerCase().trim();
  lines.forEach((line, i) => claim(i, exact, exact(line)));
  lines.forEach((line, i) => {
    if (!matched[i] && labelOf(line)) claim(i, labelOf, labelOf(line));
  });

  return lines.map((line, i) => {
    const el = matched[i];
    if (!el) {
      const type = classify(line);
      return {
        id: newLineId(),
        type,
        content: line,
        required: type !== "liturgy",
        selection: null,
      };
    }
    return { ...el, id: stale.has(el) ? newLineId() : el.id, content: line };
  });
}

export function songLineIds(elements) {
  return (elements || [])
    .filter((el) => el && el.type === "song_hymn" && el.id)
    .map((el) => el.id);
}

export function picksWithoutLine(elements, picks) {
  const live = new Set(songLineIds(elements));
  return Object.entries(picks || {})
    .filter(([lineId]) => !live.has(lineId))
    .map(([lineId, pick]) => ({
      lineId,
      label: pick?.label ?? "",
      title: pick?.title ?? "",
    }));
}
