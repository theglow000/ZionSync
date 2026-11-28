/**
 * Keeps song_usage in step with what is actually picked on each service.
 *
 * song_usage used to be append-only: swapping a song out of a service never
 * removed it, so about a quarter of the history named songs that were no
 * longer on that service. Every save of a service's songs now makes that
 * date's history match its selections exactly.
 */
import { ObjectId } from "mongodb";
import { parseServiceDate } from "@/lib/serviceDate";

const HOUR = 3600000;

/**
 * The service date ("M/D/YY") a stored dateUsed belongs to. History holds
 * several time-of-day conventions (noon UTC, 23:59 UTC, 05:59 UTC next day for
 * Central end-of-day); shifting by six hours lands all of them on the date.
 */
export const usageDateKey = (dateUsed) => {
  const d = new Date(new Date(dateUsed).getTime() - 6 * HOUR);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${String(d.getUTCFullYear()).slice(2)}`;
};

// Noon UTC: the convention the server has written since it ran on Vercel
const storedDate = (dateStr) => {
  const d = parseServiceDate(dateStr);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12));
};

// The stored-date window that usageDateKey maps to this service date
const dayWindow = (dateStr) => {
  const d = parseServiceDate(dateStr);
  const start = new Date(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 6),
  );
  return { $gte: start, $lt: new Date(start.getTime() + 24 * HOUR) };
};

const toId = (hex) =>
  typeof hex === "string" && ObjectId.isValid(hex) && hex.length === 24
    ? new ObjectId(hex)
    : null;

/**
 * Makes that date's history match `picks` exactly, keyed by songId.
 * Only this date's entries are ever removed, with an atomic $pull, so a
 * concurrent save of another date on the same song is never overwritten.
 */
export async function syncSongUsageForDate(
  db,
  dateStr,
  picks,
  { service = "", addedBy = "" } = {},
  session,
) {
  const usage = db.collection("song_usage");
  const opts = session ? { session } : {};

  const wanted = new Map(); // songId hex -> pick
  for (const pick of Object.values(picks || {})) {
    const id = toId(pick?.songId);
    if (id && !wanted.has(id.toHexString())) wanted.set(id.toHexString(), pick);
  }

  const window = dayWindow(dateStr);
  const docs = await usage
    .find({ songId: { $exists: true }, "uses.dateUsed": window }, opts)
    .toArray();
  const touched = new Map();
  const satisfied = new Set();

  for (const doc of docs) {
    const hex = doc.songId.toHexString();
    const onDate = (doc.uses || []).filter(
      (u) => usageDateKey(u.dateUsed) === dateStr,
    );
    if (!onDate.length) continue;
    if (wanted.has(hex) && onDate.length === 1) {
      satisfied.add(hex);
      continue;
    }
    await usage.updateOne(
      { _id: doc._id },
      { $pull: { uses: { dateUsed: window } } },
      opts,
    );
    touched.set(hex, doc.songId);
  }

  for (const [hex, pick] of wanted) {
    if (satisfied.has(hex)) continue;
    const songId = new ObjectId(hex);
    const entry = { dateUsed: storedDate(dateStr), service, addedBy };
    await usage.updateOne(
      { songId },
      {
        $setOnInsert: {
          title: String(pick.title || "").trim(),
          type: pick.type,
        },
        $push: { uses: entry },
      },
      { ...opts, upsert: true },
    );
    touched.set(hex, songId);
  }

  if (touched.size) await refreshSongStats(db, [...touched.values()], session);
}

/** usageCount follows the corrected history: total uses for the songId. */
export async function refreshSongStats(db, songIds, session) {
  const opts = session ? { session } : {};
  if (!songIds?.length) return;
  const docs = await db
    .collection("song_usage")
    .find({ songId: { $in: songIds } }, opts)
    .toArray();
  const counts = new Map(
    docs.map((d) => [d.songId.toHexString(), d.uses?.length || 0]),
  );
  for (const id of songIds)
    await db
      .collection("songs")
      .updateOne(
        { _id: id },
        { $set: { usageCount: counts.get(id.toHexString()) || 0 } },
        opts,
      );
}
