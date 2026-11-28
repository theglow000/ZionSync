/**
 * Single source of truth for writing worship-team song picks onto
 * order-of-worship lines.
 *
 * A pick belongs to a line by the line's permanent id (`elements[].id`),
 * never by its position among song lines, so the pastor can add, remove or
 * reorder lines without moving anyone's song.
 *
 * `liturgical_song` elements (Kyrie, Alleluia, Create In Me, ...) recur
 * most Sundays and are never picked by the worship team. Only `song_hymn`
 * lines carry picks.
 */
import { hymnalLabel } from "@/lib/songIdentity";

export const AWAITING_SELECTION = "<Awaiting Song Selection>";

/** The element type that creates a worship-team selection slot. */
export const SELECTABLE_SONG_TYPE = "song_hymn";

/**
 * The pastor-authored label for a line, with any song details stripped.
 * "Opening Hymn: Amazing Grace #123 (Cranberry)" -> "Opening Hymn"
 */
export function labelForElement(element) {
  return (element?.content || "").split(":")[0].split(" - ")[0].trim();
}

/**
 * How the presentation tab shows a song line:
 *   true              - a song is picked (or the line isn't a song line)
 *   "needs-selection" - no song picked yet ("Waiting for Worship Team...")
 *   false             - text after the label but no pick ("Loading...")
 */
export function songLineState(element) {
  if (element?.type !== SELECTABLE_SONG_TYPE) return true;
  if (element.selection?.title) return true;
  const parts = (element.content || "").split(":");
  if (parts.length > 1) {
    const after = parts.slice(1).join(":").trim();
    if (after === "" || after === AWAITING_SELECTION) return "needs-selection";
    return false;
  }
  return true;
}

/** The song text shown after a line's label. */
export function formatSongDetails(pick) {
  if (pick?.type === "hymn") {
    const number = pick.number ? ` #${pick.number}` : "";
    const hymnal = pick.hymnal ? ` (${hymnalLabel(pick.hymnal)})` : "";
    return `${pick.title}${number}${hymnal}`;
  }
  return pick?.author ? `${pick.title} - ${pick.author}` : `${pick?.title}`;
}

/** The `content` and `selection` a song line gets from its pick (or none). */
export function songLineFields(element, pick) {
  const label = labelForElement(element);
  if (!pick?.title) {
    return { selection: null, content: `${label}: ${AWAITING_SELECTION}` };
  }
  return {
    selection: { ...pick, content: label },
    content: `${label}: ${formatSongDetails(pick)}`,
  };
}

/**
 * Returns a new elements array with each song_hymn line rewritten from
 * `picks`, keyed by line id. Non-song elements are returned untouched.
 *
 * @param {Array<object>} elements order-of-worship elements
 * @param {object} picks map keyed by line id
 * @returns {Array<object>}
 */
export function applyPicksToElements(elements, picks) {
  if (!Array.isArray(elements)) return [];
  const byLine = picks || {};
  return elements.map((element) =>
    element?.type === SELECTABLE_SONG_TYPE
      ? { ...element, ...songLineFields(element, byLine[element.id]) }
      : element,
  );
}
