// Unique indexes that back song identity and per-service/per-song records.
// createIndex is a no-op when the index already exists, so this is safe to
// re-run. It is NOT run at app start (each cold start would pay ~5 Atlas
// round trips); run scripts/ensure-indexes.js after any data conversion.
// signups.date fails to build while a date still has two sign-ups: the
// script lists them first.
export const INDEXES = [
  ["songs", { identity: 1 }],
  ["song_usage", { songId: 1 }],
  ["service_songs", { date: 1 }],
  ["serviceDetails", { date: 1 }],
  ["signups", { date: 1 }],
];

export async function ensureIndexes(db) {
  for (const [collection, key] of INDEXES)
    await db.collection(collection).createIndex(key, { unique: true });
}
