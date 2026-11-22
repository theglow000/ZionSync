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
import { SELECTABLE_SONG_TYPE, songLineFields } from "@/lib/serviceElements";
import { syncSongUsageForDate } from "@/lib/songUsageSync";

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

/**
 * @param {{ date: string, picks: { [lineId]: { songId, notes } }, updatedBy }} input
 *   `picks` is the date's full set: a song line not in it goes back to awaiting.
 * @returns {{ status: "saved", picks } | { status: "line-gone", lineIds }
 *   | { status: "unknown-song", songIds }}
 */
export async function savePicks(client, db, { date, picks, updatedBy }) {
  const requested = Object.entries(picks || {});

  const songIds = [...new Set(requested.map(([, p]) => p?.songId))];
  const songs = await db
    .collection("songs")
    .find(
      { _id: { $in: songIds.filter(isHexId).map((id) => new ObjectId(id)) } },
      { projection: { title: 1, type: 1, number: 1, hymnal: 1, author: 1 } },
    )
    .toArray();
  const songById = new Map(songs.map((s) => [String(s._id), s]));
  const unknown = songIds.filter((id) => !songById.has(id));
  if (unknown.length) return { status: "unknown-song", songIds: unknown };

  const full = Object.fromEntries(
    requested.map(([lineId, p]) => [
      lineId,
      pickFromSong(songById.get(p.songId), p.notes),
    ]),
  );

  // The line check and the writes share one transaction, so a line removed
  // by the pastor between them makes the transaction retry, not misplace.
  const result = await withTransaction(client, async (session) => {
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
          picks: full,
          updatedBy: updatedBy || "",
          timestamp: new Date(),
        },
      },
      { session, upsert: true },
    );

    const $set = {};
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
    if (arrayFilters.length)
      await db
        .collection("serviceDetails")
        .updateOne({ date }, { $set }, { session, arrayFilters });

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
