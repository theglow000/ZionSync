/**
 * Pick store: the only way the worship team's song picks are saved.
 *
 * A pick is addressed by the line's permanent id and names a song by its id.
 * The server builds the pick from the song record (the request supplies only
 * the song id and this service's notes) and writes each song line by id with
 * arrayFilters, never by array position, so a concurrent pastor reorder
 * cannot put a song on the wrong line.
 */
import { ObjectId } from "mongodb";
import { withTransaction } from "@/lib/dbTransaction";
import { songLineIds } from "@/lib/lineIds";
import {
  SELECTABLE_SONG_TYPE,
  applyPicksToElements,
  labelForElement,
  songLineFields,
} from "@/lib/serviceElements";
import { syncSongUsageForDate } from "@/lib/songUsageSync";
import { serviceDateKey } from "@/lib/serviceDate";

const isHexId = (v) =>
  typeof v === "string" && v.length === 24 && ObjectId.isValid(v);

const pickFromSong = (song, notes) => ({
  songId: String(song._id),
  title: song.title,
  type: song.type,
  number: song.number || "",
  hymnal: song.hymnal || "",
  author: song.author || "",
  notes: String(notes ?? "").trim(),
});

const sameFields = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// { lineId: "songId|notes" } for comparing two sets of picks
const pickKeys = (picks) =>
  Object.fromEntries(
    Object.entries(picks || {})
      .filter(([, p]) => p?.songId)
      .map(([lineId, p]) => [
        lineId,
        `${String(p.songId)}|${String(p.notes ?? "").trim()}`,
      ]),
  );

/** True when both hold the same songs and notes on the same lines. */
export function samePickSet(a, b) {
  const ka = pickKeys(a);
  const kb = pickKeys(b);
  const lines = Object.keys(ka);
  return (
    lines.length === Object.keys(kb).length &&
    lines.every((lineId) => ka[lineId] === kb[lineId])
  );
}

/**
 * @param {{ date: string, picks: { [lineId]: { songId, notes } },
 *   expectedPicks: { [lineId]: { songId, notes } }, updatedBy }} input
 *   `picks` is the date's full set: a song line not in it goes back to awaiting.
 *   `expectedPicks` is the set the caller loaded. If the stored picks differ
 *   (someone else saved, or the pastor removed a picked line, since then),
 *   nothing is written and "stale" comes back, so two people never silently
 *   undo each other. A caller that sends no `expectedPicks` (a tab opened
 *   before this check existed) is treated as stale.
 * @returns {{ status: "saved", picks } | { status: "line-gone", lineIds }
 *   | { status: "unknown-song", songIds } | { status: "stale" }}
 */
export async function savePicks(
  client,
  db,
  { date, picks, expectedPicks, updatedBy },
) {
  if (!expectedPicks || typeof expectedPicks !== "object")
    return { status: "stale" };
  const requested = Object.entries(picks || {});
  const songIds = [...new Set(requested.map(([, p]) => p?.songId))];
  let full = {};

  // The song and line checks and the writes share one transaction, so a line
  // removed by the pastor between them makes the transaction retry, not
  // misplace.
  const result = await withTransaction(client, async (session) => {
    const stored = await db
      .collection("service_songs")
      .findOne({ date }, { session, projection: { picks: 1 } });
    if (!samePickSet(stored?.picks, expectedPicks)) return { status: "stale" };

    const songs = await db
      .collection("songs")
      .find(
        {
          _id: { $in: songIds.filter(isHexId).map((id) => new ObjectId(id)) },
        },
        {
          session,
          projection: { title: 1, type: 1, number: 1, hymnal: 1, author: 1 },
        },
      )
      .toArray();
    const songById = new Map(songs.map((s) => [String(s._id), s]));
    const unknown = songIds.filter((id) => !songById.has(id));
    if (unknown.length) return { status: "unknown-song", songIds: unknown };

    full = Object.fromEntries(
      requested.map(([lineId, p]) => [
        lineId,
        pickFromSong(songById.get(p.songId), p.notes),
      ]),
    );

    const details = await db
      .collection("serviceDetails")
      .findOne({ date }, { session, projection: { elements: 1, type: 1 } });
    const elements = details?.elements || [];
    const live = new Set(songLineIds(elements));
    const gone = Object.keys(full).filter((lineId) => !live.has(lineId));
    if (gone.length) return { status: "line-gone", lineIds: gone };

    await db.collection("service_songs").updateOne(
      { date },
      {
        $set: {
          date,
          sortDate: serviceDateKey(date),
          picks: full,
          updatedBy: updatedBy || "",
          timestamp: new Date(),
        },
      },
      { session, upsert: true },
    );

    // Always written, even when no line changes: a concurrent saveOrder
    // then hits a write conflict and retries instead of both committing.
    const $set = { picksUpdatedAt: new Date() };
    const arrayFilters = [];
    for (const el of elements) {
      if (el?.type !== SELECTABLE_SONG_TYPE || !el.id) continue;
      const next = songLineFields(el, full[el.id]);
      const unchanged =
        el.content === next.content &&
        sameFields(el.selection ?? null, next.selection);
      if (unchanged) continue;
      const f = `l${arrayFilters.length}`;
      $set[`elements.$[${f}].content`] = next.content;
      $set[`elements.$[${f}].selection`] = next.selection;
      arrayFilters.push({ [`${f}.id`]: el.id });
    }
    await db
      .collection("serviceDetails")
      .updateOne(
        { date },
        { $set },
        arrayFilters.length ? { session, arrayFilters } : { session },
      );

    return { status: "saved", service: details?.type || "" };
  });

  if (result.status !== "saved") return result;

  // History is advisory and slow on Atlas: it runs after the picks are
  // committed, and a failure never fails the save.
  try {
    await syncSongUsageForDate(db, date, full, {
      service: result.service,
      addedBy: updatedBy || "",
    });
  } catch (e) {
    console.error("Song history sync failed:", e);
  }

  return { status: "saved", picks: full };
}

/**
 * Deletes a date's service the way the delete dialog promises: its order of
 * worship, the worship team's song picks (placed and unplaced), and that
 * date's song history, so deleted songs stop counting as "last sung".
 * @returns {{ status: "deleted", historyCleared: boolean } | { status: "not-found" }}
 */
export async function deleteService(client, db, date) {
  const found = await withTransaction(client, async (session) => {
    const removed = await db
      .collection("serviceDetails")
      .deleteOne({ date }, { session });
    await db.collection("service_songs").deleteOne({ date }, { session });
    return removed.deletedCount > 0;
  });
  if (!found) return { status: "not-found" };

  // History runs after the commit, like every pick save (slow on Atlas)
  let historyCleared = true;
  if (serviceDateKey(date)) {
    try {
      await syncSongUsageForDate(db, date, {});
    } catch (e) {
      historyCleared = false;
      console.error("Song history cleanup failed:", e);
    }
  }
  return { status: "deleted", historyCleared };
}

/** The reasons an order of worship cannot be saved, or [] if it can. */
function orderErrors({ date, elements, loadedLineIds }) {
  if (typeof date !== "string" || !date) return ["Date is required"];
  if (!serviceDateKey(date)) return [`"${date}" is not a M/D/YY date`];
  if (!Array.isArray(elements)) return ["Elements must be a list"];
  if (
    loadedLineIds !== undefined &&
    !(
      Array.isArray(loadedLineIds) &&
      loadedLineIds.every((id) => typeof id === "string")
    )
  )
    return ["loadedLineIds must be a list of line ids"];
  const errors = [];
  const seen = new Set();
  elements.forEach((el, i) => {
    const id = el?.id;
    if (typeof id !== "string" || !id) {
      errors.push(`Line ${i + 1} has no id`);
    } else if (seen.has(id)) {
      errors.push(`Line ${i + 1} shares the id ${id} with an earlier line`);
    }
    seen.add(id);
  });
  return errors;
}

/**
 * Saves the pastor's order of worship. Song lines' `selection` and `content`
 * come only from the date's saved picks: any `selection` in the request is
 * ignored. A pick whose line is gone moves to `service_songs.unplaced`
 * (kept, never shown) and is returned so the pastor can be told.
 *
 * Stale-tab guard: when the date has picks, a save that shares no line id
 * with the stored order AND does not list (in `loadedLineIds`) any stored id
 * as one it loaded is refused with "reload" and nothing is written. A tab
 * opened before the line-id conversion holds only old ids and never sends
 * `loadedLineIds`, so its save would otherwise move every pick off the date.
 * A current client keeps the stored id of every line it doesn't retype, and
 * sends the ids it loaded, so even a full rewrite passes.
 *
 * @param {{ date, type, content, setting, elements, liturgical?,
 *   loadedLineIds? }} input
 * @returns {{ status: "saved", unplaced: Array<{ lineId, label, title }> }
 *   | { status: "invalid", errors: string[] } | { status: "reload" }}
 */
export async function saveOrder(
  client,
  db,
  { date, type, content, setting, elements, liturgical, loadedLineIds },
) {
  const errors = orderErrors({ date, elements, loadedLineIds });
  if (errors.length) return { status: "invalid", errors };

  const incoming = elements.map((el) => ({ ...el, selection: null }));
  const reason = `line removed ${date}`;

  const result = await withTransaction(client, async (session) => {
    const songsDoc = await db
      .collection("service_songs")
      .findOne({ date }, { session, projection: { picks: 1, unplaced: 1 } });
    const previous = await db
      .collection("serviceDetails")
      .findOne({ date }, { session, projection: { elements: 1 } });

    const allPicks = songsDoc?.picks || {};
    const storedIds = new Set(
      (previous?.elements || []).map((el) => el?.id).filter(Boolean),
    );
    const knowsStored =
      incoming.some((el) => storedIds.has(el.id)) ||
      (loadedLineIds || []).some((id) => storedIds.has(id));
    if (Object.keys(allPicks).length && storedIds.size && !knowsStored)
      return { reload: true };

    const live = new Set(songLineIds(incoming));
    const kept = {};
    const moved = [];
    for (const [lineId, pick] of Object.entries(allPicks)) {
      if (live.has(lineId)) kept[lineId] = pick;
      else moved.push({ ...pick, lineId, reason });
    }

    const $set = {
      date,
      sortDate: serviceDateKey(date),
      content,
      type,
      setting,
      elements: applyPicksToElements(incoming, kept),
      lastUpdated: new Date().toISOString(),
    };
    if (liturgical !== undefined) $set.liturgical = liturgical;
    await db
      .collection("serviceDetails")
      .updateOne({ date }, { $set }, { session, upsert: true });

    // Always written when the date has picks, so a concurrent savePicks
    // hits a write conflict and retries instead of both committing.
    if (songsDoc)
      await db.collection("service_songs").updateOne(
        { date },
        {
          $set: {
            picks: kept,
            unplaced: [...(songsDoc.unplaced || []), ...moved],
            timestamp: new Date(),
          },
        },
        { session },
      );

    const labelOf = new Map(
      (previous?.elements || []).map((el) => [el?.id, labelForElement(el)]),
    );
    return {
      kept,
      unplaced: moved.map((p) => ({
        lineId: p.lineId,
        label: labelOf.get(p.lineId) || "",
        title: p.title || "",
      })),
    };
  });

  if (result.reload) return { status: "reload" };

  // A removed line's song is no longer that date's use. History is advisory
  // and runs after the commit; a failure never fails the save.
  if (result.unplaced.length) {
    try {
      await syncSongUsageForDate(db, date, result.kept, {
        service: type || "",
      });
    } catch (e) {
      console.error("Song history sync failed:", e);
    }
  }

  return { status: "saved", unplaced: result.unplaced };
}
