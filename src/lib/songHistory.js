/**
 * "When did we last sing this?" -- derived live from the songs currently
 * picked on every service, never stored, so it follows other teams adding,
 * swapping or removing songs on dates before this one.
 */
import { parseServiceDate } from "./avRotation";
import { serviceDayName } from "./serviceDayName";
import { titleKey } from "./songIdentity";

/** Same song despite case, spacing and punctuation differences. */
export const normalizeTitle = titleKey;

/**
 * @param {Array<{date: string, picks: object}>} serviceSongs every
 *   service_songs document
 * @param {string} songId hex id; the stored title copy never matters
 * @returns {{date: string, notes: string} | null} the latest service strictly
 *   before `beforeDate` that has this song
 */
export function findPreviousUse(serviceSongs, songId, beforeDate) {
  if (!songId) return null;
  const before = parseServiceDate(beforeDate);

  let best = null;
  for (const doc of serviceSongs || []) {
    if (!doc?.date) continue;
    const when = parseServiceDate(doc.date);
    if (!(when < before) || (best && when <= best.when)) continue;
    const match = Object.values(doc.picks || {}).find(
      (p) => p?.songId === songId,
    );
    if (match) best = { when, date: doc.date, notes: match.notes || "" };
  }
  return best && { date: best.date, notes: best.notes };
}

const lines = (notes) =>
  (notes || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** Lines of a note that say which verses were sung. */
export const verseLines = (notes) =>
  lines(notes).filter((l) => /\bverses?\b/i.test(l));

/** A previous note, minus the hand-typed "Last sung/used ..." lines. */
export const notesToCopy = (notes) =>
  lines(notes)
    .filter((l) => !/^last (sung|used)\b/i.test(l))
    .join("\n");

const longDate = (dateStr) =>
  parseServiceDate(dateStr).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

/** @param {string} today "M/D/YY" in the viewer's own calendar */
export function describePreviousUse(prev, today) {
  const ahead = parseServiceDate(prev.date) > parseServiceDate(today);
  return {
    verb: ahead ? "Scheduled" : "Last sung",
    date: longDate(prev.date),
    dayName: serviceDayName(prev.date),
  };
}
