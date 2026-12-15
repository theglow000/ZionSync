/**
 * Song store: the only way songs are created or changed.
 * Identity rules live in songIdentity.js; this adds the database side.
 */
import { ObjectId } from "mongodb";
import { prepareSong, withArtistSuffix } from "@/lib/songIdentity";
import { withTransaction } from "@/lib/dbTransaction";
import { compareServiceDates } from "@/lib/serviceDate";
import { refreshSongStats, usageDateKey } from "@/lib/songUsageSync";
import { SELECTABLE_SONG_TYPE, songLineFields } from "@/lib/serviceElements";

const EDITABLE = [
  "title",
  "type",
  "hymnal",
  "number",
  "tune",
  "firstLine",
  "author",
  "hymnaryLink",
  "songSelectLink",
  "youtubeLink",
  "notes",
  "songOrder",
  "seasonalTags",
  "seasonalTagsConfidence",
];
const LINKS = ["hymnaryLink", "songSelectLink", "youtubeLink"];
const PICK_FACTS = ["title", "type", "number", "hymnal", "author"];
const CATALOG_FIELDS = [
  "title",
  "type",
  "hymnal",
  "number",
  "tune",
  "firstLine",
  "author",
  ...LINKS,
];
const HYMN_TITLE_ERROR = "This title is also a hymn — add the artist";

const only = (src, keys) =>
  Object.fromEntries(
    keys.filter((k) => src && k in src).map((k) => [k, src[k]]),
  );

// prepareSong plus the hymn-title rule. Returns { song } or { errors }.
async function prepareWithHymnRule(db, record, selfId) {
  let prepared = prepareSong(record);
  if (!prepared.ok) return { errors: prepared.errors };
  if (prepared.song.type === "contemporary") {
    const hymn = await db.collection("songs").findOne({
      type: "hymn",
      titleKey: prepared.song.titleKey,
      ...(selfId && { _id: { $ne: selfId } }),
    });
    if (hymn) {
      const author = String(prepared.song.author || "").trim();
      if (!author) return { errors: [HYMN_TITLE_ERROR] };
      prepared = prepareSong({
        ...prepared.song,
        title: withArtistSuffix(prepared.song.title, author),
      });
      if (!prepared.ok) return { errors: prepared.errors };
    }
  }
  return { song: prepared.song };
}

const toId = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

export async function createSong(db, input) {
  const prep = await prepareWithHymnRule(db, only(input, EDITABLE));
  if (prep.errors) return { status: "invalid", errors: prep.errors };
  // Typed a hymn's exact first line: that hymn, never a duplicate of it.
  // A song already carrying this as its title wins (one hymn's first line can
  // be another hymn's title); the identity check below handles that case.
  const songs = db.collection("songs");
  const key = prep.song.titleKey;
  if (!(await songs.findOne({ titleKey: key }, { projection: { _id: 1 } }))) {
    const byLine = await songs.find({ firstLineKey: key }).toArray();
    const best =
      byLine.find((s) => prep.song.hymnal && s.hymnal === prep.song.hymnal) ||
      byLine[0];
    if (best) return { status: "exists", song: best };
  }
  const now = new Date();
  const doc = {
    notes: "",
    songOrder: "",
    seasonalTags: [],
    ...prep.song,
    usageCount: 0,
    created: now,
    lastUpdated: now,
  };
  try {
    const { insertedId } = await db.collection("songs").insertOne(doc);
    return { status: "created", song: { ...doc, _id: insertedId } };
  } catch (e) {
    if (e?.code !== 11000) throw e;
    const matches = await db
      .collection("songs")
      .find({ identity: { $in: doc.identity } })
      .toArray();
    if (!matches.length) throw e;
    const score = (m) =>
      m.identity.filter((k) => doc.identity.includes(k)).length;
    matches.sort(
      (a, b) =>
        score(b) - score(a) ||
        Number(b.titleKey === doc.titleKey) -
          Number(a.titleKey === doc.titleKey),
    );
    return { status: "exists", song: matches[0] };
  }
}

// Copy changed song facts onto every pick/selection that references it.
// A merge passes the kept song's id in set.songId to re-point the copies.
async function syncCopies(db, session, songId, set, unset) {
  const update = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(unset).length) update.$unset = unset;
  const prefixed = (prefix) => ({
    ...(update.$set && {
      $set: Object.fromEntries(
        Object.entries(update.$set).map(([k, v]) => [prefix + k, v]),
      ),
    }),
    ...(update.$unset && {
      $unset: Object.fromEntries(
        Object.keys(update.$unset).map((k) => [prefix + k, ""]),
      ),
    }),
  });
  if (!update.$set && !update.$unset) return;

  // picks is keyed by line id, so find the line ids that reference the song.
  const docs = await db
    .collection("service_songs")
    .find(
      {
        $or: [
          {
            $expr: {
              $gt: [
                {
                  $size: {
                    $filter: {
                      input: { $objectToArray: { $ifNull: ["$picks", {}] } },
                      cond: { $eq: ["$$this.v.songId", songId] },
                    },
                  },
                },
                0,
              ],
            },
          },
          { "unplaced.songId": songId },
        ],
      },
      { session, projection: { picks: 1, unplaced: 1 } },
    )
    .toArray();
  for (const d of docs) {
    const lineIds = Object.entries(d.picks || {})
      .filter(([, p]) => p?.songId === songId)
      .map(([lineId]) => lineId);
    const hasUnplaced = (d.unplaced || []).some((p) => p?.songId === songId);
    const ops = {};
    for (const op of ["$set", "$unset"]) {
      const merged = {};
      for (const lineId of lineIds)
        Object.assign(merged, prefixed(`picks.${lineId}.`)[op]);
      if (hasUnplaced) Object.assign(merged, prefixed("unplaced.$[u].")[op]);
      if (Object.keys(merged).length) ops[op] = merged;
    }
    await db.collection("service_songs").updateOne({ _id: d._id }, ops, {
      session,
      ...(hasUnplaced && { arrayFilters: [{ "u.songId": songId }] }),
    });
  }

  await db
    .collection("serviceDetails")
    .updateMany(
      { "elements.selection.songId": songId },
      prefixed("elements.$[e].selection."),
      {
        session,
        arrayFilters: [{ "e.selection.songId": songId }],
      },
    );
  // a merge moves the copies to another song id
  await rerenderSongLines(db, session, update.$set?.songId ?? songId);
}

// Each song line's text ("<label>: <song details>") follows its refreshed
// selection, written by line id like pickStore.savePicks.
async function rerenderSongLines(db, session, songId) {
  const services = await db
    .collection("serviceDetails")
    .find(
      { "elements.selection.songId": songId },
      { session, projection: { elements: 1 } },
    )
    .toArray();
  for (const sd of services) {
    const $set = {};
    const arrayFilters = [];
    for (const el of sd.elements || []) {
      if (el?.type !== SELECTABLE_SONG_TYPE || !el.id) continue;
      if (el.selection?.songId !== songId) continue;
      const { content } = songLineFields(el, el.selection);
      if (content === el.content) continue;
      const f = `l${arrayFilters.length}`;
      $set[`elements.$[${f}].content`] = content;
      arrayFilters.push({ [`${f}.id`]: el.id });
    }
    if (arrayFilters.length)
      await db
        .collection("serviceDetails")
        .updateOne({ _id: sd._id }, { $set }, { session, arrayFilters });
  }
}

async function applyChange(client, db, existing, nextSong, copyKeys) {
  const idHex = String(existing._id);
  const set = {};
  const unset = {};
  for (const k of copyKeys) {
    const v = nextSong[k];
    if (v === undefined || v === "") {
      if (PICK_FACTS.includes(k)) set[k] = "";
      else unset[k] = "";
    } else set[k] = v;
  }
  const changed = copyKeys.filter((k) => existing[k] !== nextSong[k]);
  const doc = { ...nextSong, _id: existing._id, lastUpdated: new Date() };
  await withTransaction(client, async (session) => {
    await db
      .collection("songs")
      .replaceOne({ _id: existing._id }, doc, { session });
    if (!changed.length) return;
    await syncCopies(db, session, idHex, set, unset);
    if (changed.includes("title"))
      await db
        .collection("song_usage")
        .updateMany(
          { songId: existing._id },
          { $set: { title: nextSong.title } },
          { session },
        );
  });
  return doc;
}

// Signature note: takes `client` first because it updates copies in other
// collections inside one transaction.
export async function updateSong(client, db, id, fields) {
  const _id = toId(id);
  if (!_id) return { status: "missing" };
  const existing = await db.collection("songs").findOne({ _id });
  if (!existing) return { status: "missing" };

  const merged = { ...existing, ...only(fields, EDITABLE) };
  if (merged.type === "contemporary") {
    // an existing suffix stays; the hymn rule only fires on a bare title
    delete merged.hymnal;
    delete merged.number;
    delete merged.tune;
  }
  // The hymn-title rule is about song identity: skip it unless title, type
  // or author is actually changing, so unrelated edits never rename/refuse.
  const incoming = only(fields, ["title", "type", "author"]);
  const identityChanging = Object.keys(incoming).some(
    (k) => String(incoming[k] ?? "") !== String(existing[k] ?? ""),
  );
  let prep;
  if (identityChanging) {
    prep = await prepareWithHymnRule(db, merged, _id);
  } else {
    const plain = prepareSong(merged);
    prep = plain.ok ? { song: plain.song } : { errors: plain.errors };
  }
  if (prep.errors) return { status: "invalid", errors: prep.errors };

  const clash = await db.collection("songs").findOne({
    _id: { $ne: _id },
    identity: { $in: prep.song.identity },
  });
  if (clash) return { status: "clash", song: clash };

  try {
    const song = await applyChange(client, db, existing, prep.song, PICK_FACTS);
    return { status: "updated", song };
  } catch (e) {
    if (e?.code !== 11000) throw e;
    const other = await db.collection("songs").findOne({
      _id: { $ne: _id },
      identity: { $in: prep.song.identity },
    });
    if (!other) throw e;
    return { status: "clash", song: other };
  }
}

// Links live only on the song record (never copied onto picks).
export async function setSongLinks(client, db, id, links) {
  const _id = toId(id);
  if (!_id) return { status: "missing" };
  const set = {};
  const unset = {};
  for (const k of LINKS) {
    if (!(links && k in links)) continue;
    const v = String(links[k] ?? "").trim();
    if (v) set[k] = v;
    else unset[k] = "";
  }
  const update = { $set: { ...set, lastUpdated: new Date() } };
  if (Object.keys(unset).length) update.$unset = unset;
  const song = await db
    .collection("songs")
    .findOneAndUpdate({ _id }, update, { returnDocument: "after" });
  if (!song) return { status: "missing" };
  return { status: "updated", song };
}

// Song-record fields a merge carries over when the target has none
const MERGE_KEEPS = [
  "notes",
  "songOrder",
  "seasonalTags",
  "seasonalTagsConfidence",
];

/**
 * Merge source into target in one transaction: history uses move onto the
 * target's doc, every pick/selection of the source takes the target's facts
 * (notes kept), empty target links, notes, song order and season tags take
 * the source's, the source is deleted.
 */
export async function mergeSongs(client, db, sourceId, targetId) {
  const srcId = toId(sourceId);
  const tgtId = toId(targetId);
  if (!srcId || !tgtId) return { status: "missing" };
  if (srcId.equals(tgtId)) return { status: "same" };
  const [source, target] = await Promise.all([
    db.collection("songs").findOne({ _id: srcId }),
    db.collection("songs").findOne({ _id: tgtId }),
  ]);
  if (!source || !target) return { status: "missing" };

  const facts = { songId: String(tgtId) };
  for (const k of PICK_FACTS) facts[k] = target[k] ?? "";
  const links = {};
  for (const k of LINKS) if (!target[k] && source[k]) links[k] = source[k];
  // The source's notes, song order and season tags fill the target's empty
  // ones (they were lost when the source was deleted).
  const blank = (v) =>
    v == null ||
    (typeof v === "string" && !v.trim()) ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
  for (const k of MERGE_KEEPS)
    if (blank(target[k]) && !blank(source[k])) links[k] = source[k];

  await withTransaction(client, async (session) => {
    const usage = db.collection("song_usage");
    const from = await usage.findOne({ songId: srcId }, { session });
    if (from) {
      // one use per song per service date, as syncSongUsageForDate keeps it
      const into = await usage.findOne(
        { songId: tgtId },
        { session, projection: { "uses.dateUsed": 1 } },
      );
      const days = new Set(
        (into?.uses || []).map((u) => usageDateKey(u.dateUsed)),
      );
      const moved = (from.uses || []).filter((u) => {
        const day = usageDateKey(u.dateUsed);
        if (days.has(day)) return false;
        days.add(day);
        return true;
      });
      await usage.updateOne(
        { songId: tgtId },
        {
          $setOnInsert: { title: target.title, type: target.type },
          $push: { uses: { $each: moved } },
        },
        { session, upsert: true },
      );
      await usage.deleteOne({ _id: from._id }, { session });
    }
    await syncCopies(db, session, String(srcId), facts, {});
    await db
      .collection("songs")
      .updateOne(
        { _id: tgtId },
        { $set: { ...links, lastUpdated: new Date() } },
        { session },
      );
    await db.collection("songs").deleteOne({ _id: srcId }, { session });
    await refreshSongStats(db, [tgtId], session);
  });
  return { status: "merged" };
}

// Service dates (M/D/YY, in date order) whose picks use this song.
export async function songPickDates(db, songId) {
  const docs = await db
    .collection("service_songs")
    .find(
      {
        $expr: {
          $in: [
            String(songId),
            {
              $map: {
                input: { $objectToArray: { $ifNull: ["$picks", {}] } },
                in: "$$this.v.songId",
              },
            },
          ],
        },
      },
      { projection: { _id: 0, date: 1 } },
    )
    .toArray();
  return docs.map((d) => d.date).sort(compareServiceDates);
}

export async function catalogSongs(db) {
  const projection = Object.fromEntries(CATALOG_FIELDS.map((k) => [k, 1]));
  const docs = await db.collection("songs").find({}, { projection }).toArray();
  return docs.map((d) => {
    const out = { _id: String(d._id) };
    for (const k of CATALOG_FIELDS)
      if (d[k] !== undefined && d[k] !== null && d[k] !== "") out[k] = d[k];
    return out;
  });
}
