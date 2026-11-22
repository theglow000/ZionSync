// Unique indexes that back song identity and per-service/per-song records.
export async function ensureIndexes(db) {
  await db.collection("songs").createIndex({ identity: 1 }, { unique: true });
  await db
    .collection("song_usage")
    .createIndex({ songId: 1 }, { unique: true });
  await db
    .collection("service_songs")
    .createIndex({ date: 1 }, { unique: true });
  await db
    .collection("serviceDetails")
    .createIndex({ date: 1 }, { unique: true });
}
