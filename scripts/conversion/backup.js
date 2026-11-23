/**
 * Backups for the song identity conversion: the four collections plus their
 * index definitions, as canonical EJSON, round-trip checked in memory and
 * again after reading back from disk.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { BSON } from "mongodb";

export const COLLECTIONS = [
  "songs",
  "service_songs",
  "serviceDetails",
  "song_usage",
];
export const ejson = (x) => BSON.EJSON.stringify(x, { relaxed: false }, 1);
const parse = (text) => BSON.EJSON.parse(text, { relaxed: false });
const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

async function indexesOf(db, name) {
  try {
    const list = await db.collection(name).listIndexes().toArray();
    return list.filter((i) => i.name !== "_id_");
  } catch (e) {
    if (e?.codeName === "NamespaceNotFound" || e?.code === 26) return [];
    throw e;
  }
}

/** Reads the four collections (sorted by _id) and their indexes. */
export async function snapshot(db) {
  const snap = { data: {}, texts: {}, indexes: {} };
  for (const name of COLLECTIONS) {
    const docs = await db.collection(name).find({}).sort({ _id: 1 }).toArray();
    const text = ejson(docs);
    const back = parse(text);
    if (ejson(back) !== text) throw new Error(`round-trip mismatch: ${name}`);
    snap.data[name] = back;
    snap.texts[name] = text;
    snap.indexes[name] = await indexesOf(db, name);
  }
  return snap;
}

/** Per-collection document count and content hash. */
export const fingerprint = (snap) =>
  Object.fromEntries(
    COLLECTIONS.map((n) => [
      n,
      { count: snap.data[n].length, sha256: sha256(snap.texts[n]) },
    ]),
  );

/** Collections whose count or content differ between two fingerprints. */
export const driftedCollections = (a, b) =>
  COLLECTIONS.filter(
    (n) => a[n]?.count !== b[n]?.count || a[n]?.sha256 !== b[n]?.sha256,
  );

export function readBackup(dir) {
  const snap = { data: {}, texts: {}, indexes: {} };
  const indexes = parse(
    fs.readFileSync(path.join(dir, "indexes.json"), "utf8"),
  );
  for (const name of COLLECTIONS) {
    const text = fs.readFileSync(path.join(dir, `${name}.json`), "utf8");
    const back = parse(text);
    if (ejson(back) !== text) throw new Error(`round-trip mismatch: ${name}`);
    snap.data[name] = back;
    snap.texts[name] = text;
    snap.indexes[name] = indexes[name] || [];
  }
  return snap;
}

/** Writes the backup and proves it reads back identical. */
export function writeBackup(dir, snap) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const name of COLLECTIONS)
    fs.writeFileSync(path.join(dir, `${name}.json`), snap.texts[name], {
      mode: 0o600,
    });
  fs.writeFileSync(path.join(dir, "indexes.json"), ejson(snap.indexes), {
    mode: 0o600,
  });
  const bad = driftedCollections(
    fingerprint(snap),
    fingerprint(readBackup(dir)),
  );
  if (bad.length) throw new Error(`backup reads back different: ${bad}`);
  return dir;
}

async function createIndexes(db, name, indexes) {
  for (const idx of indexes) {
    // eslint-disable-next-line no-unused-vars
    const { key, v, ns, ...options } = idx;
    await db.collection(name).createIndex(key, options);
  }
}

/** Fills an empty database (the dry-run copy) with documents and indexes. */
export async function loadInto(db, snap) {
  for (const name of COLLECTIONS) {
    await db.createCollection(name).catch((e) => {
      if (e?.codeName !== "NamespaceExists") throw e;
    });
    await createIndexes(db, name, snap.indexes[name]);
    if (snap.data[name].length)
      await db.collection(name).insertMany(snap.data[name]);
  }
}

/**
 * Replaces the four collections with the backup (documents and indexes),
 * then re-reads them. Returns the collections that still differ ([] = ok).
 */
export async function restoreInto(db, snap) {
  for (const name of COLLECTIONS)
    await db
      .collection(name)
      .drop()
      .catch((e) => {
        if (e?.codeName !== "NamespaceNotFound" && e?.code !== 26) throw e;
      });
  await loadInto(db, snap);
  const after = await snapshot(db);
  const drifted = driftedCollections(fingerprint(snap), fingerprint(after));
  for (const name of COLLECTIONS) {
    const want = snap.indexes[name].map((i) => i.name).sort();
    const got = after.indexes[name].map((i) => i.name).sort();
    if (JSON.stringify(want) !== JSON.stringify(got) && !drifted.includes(name))
      drifted.push(name);
  }
  return drifted;
}
