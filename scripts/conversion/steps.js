/**
 * One combined conversion to the song-identity + line-id model.
 *
 * runConversion(db, { client, hymnals, decisions }) is pure over a db handle:
 * the dry run (an in-memory copy) and --apply (live) run this same code.
 * `client` is needed for mergeSongs' transaction. Nothing uncertain is
 * guessed: it goes on the keeper list, and stays untouched until decided.
 */
import { ObjectId } from "mongodb";
import {
  titleKey,
  cleanTitle,
  normalizeHymnNumber,
  hymnalLabel,
  prepareSong,
  identityKeys,
  MAIN_HYMNALS,
  withArtistSuffix,
} from "@/lib/songIdentity";
import { similarSongs } from "@/lib/songSearch";
import { newLineId } from "@/lib/lineIds";
import {
  SELECTABLE_SONG_TYPE,
  formatSongDetails,
  songLineFields,
  applyPicksToElements,
} from "@/lib/serviceElements";
import { usageDateKey, refreshSongStats } from "@/lib/songUsageSync";
import { mergeSongs } from "@/lib/songStore";
import { ensureIndexes } from "@/lib/dbIndexes";
import { withTransaction } from "@/lib/dbTransaction";

const BOOK = Object.fromEntries(MAIN_HYMNALS.map((h) => [h.id, h.book]));

const hex = (id) => String(id);
const str = (v) => (v == null ? "" : String(v).trim());

/** Main hymnal id ("cranberry"), a cleaned other-hymnal name, or "". */
export function normalizeHymnal(raw) {
  const text = str(raw);
  if (!text) return "";
  const main = MAIN_HYMNALS.find(
    (h) =>
      h.id === text.toLowerCase() ||
      h.name.toLowerCase() === text.toLowerCase(),
  );
  return main ? main.id : cleanTitle(text);
}

/**
 * Same title: equal title keys (or a former key), one key a prefix of the
 * other (6+ characters: "Amazing Grace" / "Amazing Grace, How Sweet the
 * Sound"), or within similarSongs distance.
 */
export function sameTitle(a, b, extraKeys = []) {
  const ka = titleKey(a);
  const kb = titleKey(b);
  if (!ka || !kb) return false;
  if (ka === kb || extraKeys.includes(ka)) return true;
  if (
    Math.min(ka.length, kb.length) >= 6 &&
    (ka.startsWith(kb) || kb.startsWith(ka))
  )
    return true;
  return similarSongs([{ title: b }], a).length > 0;
}

/** "THE SOLID ROCK" -> "Solid Rock"; bracketed/empty tunes have no name. */
export function tuneName(tune) {
  const t = str(tune);
  if (!t || t.startsWith("[")) return "";
  return cleanTitle(t.toLowerCase()).replace(/^The /, "");
}

function legacyUses(doc) {
  if (Array.isArray(doc.uses)) return doc.uses;
  if (doc.dateUsed)
    return [
      {
        dateUsed: doc.dateUsed,
        service: doc.service ?? "",
        addedBy: doc.addedBy ?? "",
      },
    ];
  return [];
}

const legacyEntries = (ss) =>
  Object.entries(ss.selections || {})
    .filter(([k, v]) => /^song_\d+$/.test(k) && v && str(v.title))
    .map(([k, v]) => [k, v, Number(k.slice(5))])
    .sort((a, b) => a[2] - b[2]);

/** What verify compares against: counts taken before anything changes. */
async function takeBaseline(db) {
  const picks = {};
  const notes = {};
  for (const ss of await db.collection("service_songs").find({}).toArray()) {
    const entries = legacyEntries(ss);
    picks[ss.date] = entries.length;
    notes[ss.date] = entries.map(([, v]) => str(v.notes)).sort();
  }
  let totalUses = 0;
  for (const d of await db.collection("song_usage").find({}).toArray())
    totalUses += legacyUses(d).length;
  return { picks, notes, totalUses, droppedUses: 0 };
}

// ---------------------------------------------------------------- decisions

function validDecision(item, d) {
  if (!d || typeof d !== "object" || !item.options.includes(d.choice))
    return false;
  // A merge target, when given, must be one of the songs being merged.
  if (d.choice === "merge" && d.target !== undefined)
    return (item.proposal?.members || []).some((m) => m.ref === str(d.target));
  if (item.kind === "tune-suffix" && d.choice === "titles") {
    const need = Object.keys(item.proposal.titles);
    return (
      d.titles &&
      typeof d.titles === "object" &&
      need.every((n) => str(d.titles[n]))
    );
  }
  if (item.kind === "merge" && d.choice === "rename")
    return (
      d.titles &&
      typeof d.titles === "object" &&
      Object.values(d.titles).some((t) => str(t))
    );
  return (item.fields?.[d.choice] || []).every((f) =>
    f === "songRef"
      ? str(d.songId) || (str(d.hymnal) && str(d.number)) || str(d.title)
      : str(d[f]),
  );
}

/** Keeper-list items without a valid decision (--apply refuses on any). */
export function undecidedItems(keeperList, decisions) {
  return keeperList.filter((i) => !validDecision(i, (decisions || {})[i.id]));
}

// ------------------------------------------------------------------ context

function makeContext(db, { client, hymnals, decisions }) {
  const ctx = {
    db,
    client,
    hymnals: hymnals || [],
    decisions: decisions || {},
    keeperList: [],
    titleChanges: [],
    lineChanges: [],
    duplicateUses: [],
    resolvedTitles: [],
    failures: [],
    invalidDecisions: [],
    counts: {},
    aliases: new Map(), // song hex -> former title keys
    inserted: new Set(), // hexes of hymnal rows inserted by this run
    pending: { picks: new Set(), songs: new Set(), usage: new Set() },
    songs: [],
  };
  ctx.count = (k, n = 1) => {
    ctx.counts[k] = (ctx.counts[k] || 0) + n;
  };
  return ctx;
}

/** Lists the item and returns its valid decision, or null. */
function keeper(ctx, item) {
  ctx.keeperList.push(item);
  const d = ctx.decisions[item.id];
  if (d && !validDecision(item, d)) ctx.invalidDecisions.push(item.id);
  return validDecision(item, d) ? d : null;
}

const songRef = (ctx, s) =>
  ctx.inserted.has(hex(s._id)) ? `row:${s.hymnal}:${s.number}` : hex(s._id);

const keysOf = (ctx, s) =>
  new Set([titleKey(s.title), ...(ctx.aliases.get(hex(s._id)) || [])]);

function addAlias(ctx, s, oldTitle) {
  const id = hex(s._id);
  const set = ctx.aliases.get(id) || new Set();
  const k = titleKey(oldTitle);
  if (k && k !== titleKey(s.title)) set.add(k);
  ctx.aliases.set(id, set);
}

const songFacts = (ctx, s) => ({
  ref: songRef(ctx, s),
  ...(!ctx.inserted.has(hex(s._id)) && { songId: hex(s._id) }),
  title: s.title,
  type: s.type,
  ...(s.hymnal && { hymnal: s.hymnal }),
  ...(s.number && { number: s.number }),
});

const loadSongs = async (ctx) => {
  ctx.songs = await ctx.db.collection("songs").find({}).toArray();
  return ctx.songs;
};

async function renameSong(ctx, s, title, reason) {
  if (!title || title === s.title) return;
  if (!ctx.inserted.has(hex(s._id)))
    ctx.titleChanges.push({
      songId: hex(s._id),
      from: s.title,
      to: title,
      reason,
    });
  const old = s.title;
  s.title = title;
  addAlias(ctx, s, old);
  await ctx.db
    .collection("songs")
    .updateOne({ _id: s._id }, { $set: { title, lastUpdated: new Date() } });
}

function resolveSongRef(ctx, d, type) {
  if (str(d.songId))
    return ctx.songs.find((s) => hex(s._id) === str(d.songId)) || null;
  if (str(d.hymnal) && str(d.number)) {
    const h = normalizeHymnal(d.hymnal);
    const n = normalizeHymnNumber(d.number);
    return (
      ctx.songs.find(
        (s) => s.type === "hymn" && s.hymnal === h && s.number === n,
      ) || null
    );
  }
  const k = titleKey(d.title);
  const hits = ctx.songs.filter(
    (s) => (!type || s.type === type) && titleKey(s.title) === k,
  );
  return hits.length === 1 ? hits[0] : null;
}

// ------------------------------------------------------ steps 1-2: lines

function stepLines(ctx, details, services) {
  const byDate = new Map(details.filter((d) => d.date).map((d) => [d.date, d]));
  for (const sd of details) {
    sd.legacyElements = sd.elements || [];
    sd.elements = sd.legacyElements.map((el) => ({ ...el, id: newLineId() }));
    ctx.count("linesGivenNewIds", sd.elements.length);
  }
  const seenDates = new Set();
  ctx.services = services.map((ss) => {
    seenDates.add(ss.date);
    const sd = byDate.get(ss.date) || null;
    const lines = sd
      ? sd.elements
          .map((el, i) => ({ el, old: sd.legacyElements[i] }))
          .filter(({ el }) => el.type === SELECTABLE_SONG_TYPE)
      : [];
    const entries = legacyEntries(ss);
    // A record keyed song_1..song_3 (an early blank slot dropped) whose
    // titles match the lines' shown songs in order is read by order.
    const byOrder =
      entries.some(([, , n], i) => n !== i) &&
      entries.length <= lines.length &&
      entries.every(
        ([, sel], i) =>
          titleKey(sel.title) === titleKey(lines[i].old?.selection?.title),
      );
    if (byOrder) ctx.count("servicesReadByOrder");
    const recs = entries.map(([key, sel, n], i) => {
      const index = byOrder ? i : n;
      const line = lines[index];
      const rec = {
        date: ss.date,
        key,
        sel,
        index,
        lineId: line?.el.id || null,
      };
      if (!sd) rec.reason = "no order of worship";
      else if (!line)
        rec.reason = `no song line ${index + 1} in the order of worship`;
      ctx.count(line ? "picksPlaced" : "picksUnplaced");
      return rec;
    });
    lines.forEach(({ old }, i) => {
      const rec = recs.find((r) => r.index === i);
      const before = titleKey(old?.selection?.title);
      const after = titleKey(rec?.sel.title);
      if (before !== after)
        ctx.lineChanges.push({
          date: ss.date,
          line: i + 1,
          before: old?.content || "",
          after: rec ? formatSongDetails(rec.sel) : "(no song)",
        });
    });
    return { ss, sd, recs };
  });
  // Orders of worship with no service_songs record: song lines show no pick.
  for (const sd of details) {
    if (!sd.date || seenDates.has(sd.date)) continue;
    ctx.services.push({ ss: null, sd, recs: [] });
    sd.legacyElements.forEach((old, i) => {
      if (old?.type === SELECTABLE_SONG_TYPE && str(old.selection?.title))
        ctx.lineChanges.push({
          date: sd.date,
          line: i + 1,
          before: old.content || "",
          after: "(no song)",
        });
    });
  }
}

// ---------------------------------------------------------- step 3: hymnals

// A hymnal row is named by its printed title; its first line also counts.
const rowNamed = (title, r) =>
  sameTitle(title, r.title) ||
  (!!str(r.firstLine) && sameTitle(title, r.firstLine));
// Kept on the song so the picker finds the hymn by its first line too.
const firstLineOf = (r) =>
  str(r.firstLine) && titleKey(r.firstLine) !== titleKey(r.title)
    ? str(r.firstLine)
    : "";

function matchRow(s, rowsBy) {
  const book = rowsBy.get(s.hymnal);
  if (!book) return { none: true, cands: [] };
  if (s.number) {
    const r = book.byNumber.get(s.number);
    if (r) return rowNamed(s.title, r) ? { row: r } : { conflict: r };
    return {
      none: true,
      cands: book.rows.filter((x) => rowNamed(s.title, x)),
    };
  }
  const cands = book.rows.filter((x) => rowNamed(s.title, x));
  return cands.length === 1 ? { row: cands[0] } : { none: true, cands };
}

const rowKey = (r) => `${r.book}|${normalizeHymnNumber(r.number)}`;

async function stepHymnals(ctx) {
  const rowsBy = new Map();
  for (const r of ctx.hymnals) {
    const row = { ...r, number: normalizeHymnNumber(r.number) };
    if (!rowsBy.has(row.book))
      rowsBy.set(row.book, { rows: [], byNumber: new Map() });
    rowsBy.get(row.book).rows.push(row);
    rowsBy.get(row.book).byNumber.set(row.number, row);
  }
  const claimed = new Set();
  const blocked = new Set();
  const songs = (await loadSongs(ctx)).sort((a, b) =>
    hex(a._id).localeCompare(hex(b._id)),
  );
  const ops = [];
  for (const s of songs) {
    if (s.type !== "hymn") continue;
    const before = { ...s };
    s.hymnal = normalizeHymnal(s.hymnal);
    s.number = normalizeHymnNumber(s.number);
    let m = matchRow(s, rowsBy);
    const id = `hymn|${hex(s._id)}`;
    let d = null;
    if (m.conflict) {
      d = keeper(ctx, {
        id,
        kind: "hymn-number-title",
        summary: `"${s.title}" ${hymnalLabel(s.hymnal)} #${s.number}: the hymnal's #${s.number} is "${m.conflict.title}"`,
        proposal: { hymnalTitle: m.conflict.title, ...songFacts(ctx, s) },
        options: ["rename", "keep", "number", "contemporary"],
        fields: { number: ["number"] },
      });
    } else if (m.none) {
      d = keeper(ctx, {
        id,
        kind: "hymn-not-in-books",
        summary: `"${s.title}" ${s.hymnal ? hymnalLabel(s.hymnal) : "(no hymnal)"}${s.number ? ` #${s.number}` : ""}: which hymnal is this from?`,
        proposal: {
          ...songFacts(ctx, s),
          candidates: m.cands.map((r) => ({
            hymnal: r.book,
            number: r.number,
            title: r.title,
          })),
        },
        options: s.hymnal
          ? ["keep", "hymnal", "contemporary"]
          : ["hymnal", "contemporary"],
        fields: { hymnal: ["hymnal"] },
      });
    }
    // Not a hymn at all: hymnal fields are cleared in the rebuild step.
    if (d?.choice === "contemporary") {
      s.type = "contemporary";
      ops.push({
        updateOne: {
          filter: { _id: s._id },
          update: { $set: { type: "contemporary", lastUpdated: new Date() } },
        },
      });
      continue;
    }
    if (d?.choice === "number" || d?.choice === "hymnal") {
      if (d.choice === "hymnal") s.hymnal = normalizeHymnal(d.hymnal);
      if (str(d.number)) s.number = normalizeHymnNumber(d.number);
      m = matchRow(s, rowsBy);
    }
    if (m.conflict && d?.choice === "rename") m = { row: m.conflict };
    if (m.conflict) {
      blocked.add(rowKey(m.conflict));
      if (!d) ctx.pending.songs.add(hex(s._id));
    }
    const $set = {};
    const $unset = {};
    if (m.row) {
      claimed.add(rowKey(m.row));
      ctx.count("hymnsMatchedToHymnal");
      s.number = m.row.number;
      s.tune = m.row.tune || s.tune;
      s.source = BOOK[m.row.book];
      if (m.row.title !== s.title) {
        ctx.titleChanges.push({
          songId: hex(s._id),
          from: s.title,
          to: m.row.title,
          reason: "hymnal title",
        });
        addAlias(ctx, { ...s, title: m.row.title }, s.title);
        s.title = m.row.title;
      }
      Object.assign($set, { title: s.title, source: s.source });
      if (s.tune) $set.tune = s.tune;
      if (firstLineOf(m.row)) {
        $set.firstLine = firstLineOf(m.row);
        $set.firstLineKey = titleKey(firstLineOf(m.row));
      }
    }
    for (const k of ["hymnal", "number"]) {
      if (s[k] === before[k]) continue;
      if (s[k]) $set[k] = s[k];
      else $unset[k] = "";
    }
    if (!s.number) delete s.number;
    if (Object.keys($set).length || Object.keys($unset).length)
      ops.push({
        updateOne: {
          filter: { _id: s._id },
          update: {
            ...(Object.keys($set).length && { $set }),
            ...(Object.keys($unset).length && { $unset }),
          },
        },
      });
  }
  if (ops.length) await ctx.db.collection("songs").bulkWrite(ops);

  const now = new Date();
  const docs = [];
  for (const [book, { rows }] of rowsBy)
    for (const r of rows) {
      if (claimed.has(rowKey(r)) || blocked.has(rowKey(r))) continue;
      docs.push({
        title: r.title,
        type: "hymn",
        hymnal: book,
        number: r.number,
        ...(str(r.tune) && { tune: r.tune }),
        ...(firstLineOf(r) && {
          firstLine: firstLineOf(r),
          firstLineKey: titleKey(firstLineOf(r)),
        }),
        source: BOOK[book],
        notes: "",
        songOrder: "",
        seasonalTags: [],
        usageCount: 0,
        created: now,
        lastUpdated: now,
      });
    }
  if (docs.length) {
    const { insertedIds } = await ctx.db.collection("songs").insertMany(docs);
    Object.values(insertedIds).forEach((i) => ctx.inserted.add(hex(i)));
  }
  ctx.count("hymnsInserted", docs.length);
}

// ------------------------------------------------- step 4: clashing titles

function pickTarget(ctx, members) {
  return [...members].sort(
    (a, b) =>
      Number(!!b.source) - Number(!!a.source) ||
      Number(ctx.inserted.has(hex(a._id))) -
        Number(ctx.inserted.has(hex(b._id))) ||
      (b.usageCount || 0) - (a.usageCount || 0) ||
      new Date(a.created || 0) - new Date(b.created || 0) ||
      hex(a._id).localeCompare(hex(b._id)),
  )[0];
}

async function mergeInto(ctx, src, tgt) {
  const srcNotes = str(src.notes);
  const tgtNotes = str(tgt.notes);
  if (srcNotes && !tgtNotes.includes(srcNotes)) {
    tgt.notes = [tgtNotes, srcNotes].filter(Boolean).join("\n");
    await ctx.db
      .collection("songs")
      .updateOne({ _id: tgt._id }, { $set: { notes: tgt.notes } });
  }
  const set = ctx.aliases.get(hex(tgt._id)) || new Set();
  for (const k of keysOf(ctx, src)) if (k !== titleKey(tgt.title)) set.add(k);
  ctx.aliases.set(hex(tgt._id), set);
  const r = await mergeSongs(ctx.client, ctx.db, hex(src._id), hex(tgt._id));
  if (r.status !== "merged")
    ctx.failures.push(`merge ${hex(src._id)} -> ${hex(tgt._id)}: ${r.status}`);
  ctx.count("songsMerged");
}

async function decideMerge(ctx, item, members, d) {
  if (!d) {
    members.forEach((s) => ctx.pending.songs.add(hex(s._id)));
    return;
  }
  if (d.choice === "rename" || d.choice === "keep-both") {
    for (const s of members) {
      const t = str(d.titles?.[songRef(ctx, s)]);
      if (t) await renameSong(ctx, s, t, "keeper title");
    }
    return;
  }
  const tgt =
    members.find((s) => songRef(ctx, s) === str(d.target)) ||
    members.find((s) => songRef(ctx, s) === item.proposal.target);
  for (const s of members) if (s !== tgt) await mergeInto(ctx, s, tgt);
}

// A song whose hymnal match is still undecided: its clashes are listed once
// that decision is made, not guessed at now.
const waitsOnKeeper = (ctx, members) =>
  members.some((s) => ctx.pending.songs.has(hex(s._id)));

async function stepClashes(ctx) {
  // a) same hymnal + title key, different numbers -> tune in the title
  let songs = await loadSongs(ctx);
  const groups = new Map();
  for (const s of songs) {
    if (s.type !== "hymn" || !s.number) continue;
    const k = `${s.hymnal}|${titleKey(s.title)}`;
    groups.set(k, [...(groups.get(k) || []), s]);
  }
  for (const [k, members] of groups) {
    const numbers = [...new Set(members.map((s) => s.number))];
    if (numbers.length < 2 || waitsOnKeeper(ctx, members)) continue;
    const tuneOf = new Map(
      numbers.map((n) => [
        n,
        tuneName(members.find((s) => s.number === n).tune),
      ]),
    );
    const names = [...tuneOf.values()];
    const titles = Object.fromEntries(
      numbers.map((n) => {
        const s = members.find((x) => x.number === n);
        return [n, tuneOf.get(n) ? `${s.title} (${tuneOf.get(n)})` : null];
      }),
    );
    let chosen = titles;
    if (names.some((t) => !t) || new Set(names).size !== names.length) {
      const d = keeper(ctx, {
        id: `tune|${k}`,
        kind: "tune-suffix",
        summary: `${hymnalLabel(members[0].hymnal)} has "${members[0].title}" as ${numbers.map((n) => `#${n}`).join(", ")}; a tune is missing or repeated`,
        proposal: { titles },
        options: ["titles"],
      });
      if (!d) {
        members.forEach((s) => ctx.pending.songs.add(hex(s._id)));
        continue;
      }
      chosen = d.titles;
    }
    for (const s of members)
      await renameSong(ctx, s, str(chosen[s.number]), "tune suffix");
    ctx.count("tuneSuffixGroups");
  }

  // b) contemporary sharing a hymn's title key -> "Title (Author)"
  const hymnKeys = new Set(
    songs.filter((s) => s.type === "hymn").map((s) => titleKey(s.title)),
  );
  for (const c of songs) {
    if (c.type !== "contemporary" || !hymnKeys.has(titleKey(c.title))) continue;
    const proposed = str(c.author)
      ? withArtistSuffix(c.title, str(c.author))
      : null;
    const d = keeper(ctx, {
      id: `artist|${hex(c._id)}`,
      kind: "artist-suffix",
      summary: `Contemporary "${c.title}" shares its title with a hymn`,
      proposal: { title: proposed, ...songFacts(ctx, c) },
      options: proposed ? ["suffix", "title"] : ["title"],
      fields: { title: ["title"] },
    });
    if (d)
      await renameSong(
        ctx,
        c,
        d.choice === "suffix" ? proposed : cleanTitle(d.title),
        "artist suffix",
      );
  }

  // c) two songs with one identity -> merge proposal
  songs = await loadSongs(ctx);
  const parent = songs.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const owner = new Map();
  songs.forEach((s, i) => {
    for (const key of identityKeys(s)) {
      if (owner.has(key)) parent[find(i)] = find(owner.get(key));
      else owner.set(key, i);
    }
  });
  const sets = new Map();
  songs.forEach((s, i) => sets.set(find(i), [...(sets.get(find(i)) || []), s]));
  const merged = new Set();
  for (const members of sets.values()) {
    if (members.length < 2) continue;
    if (waitsOnKeeper(ctx, members)) {
      members.forEach((s) => ctx.pending.songs.add(hex(s._id)));
      continue;
    }
    const refs = members.map((s) => songRef(ctx, s)).sort();
    const target = songRef(ctx, pickTarget(ctx, members));
    const item = {
      id: `merge|${refs.join(",")}`,
      kind: "merge",
      summary: `${members.length} songs share one identity: "${members[0].title}"`,
      proposal: {
        target,
        members: members.map((s) => ({
          ...songFacts(ctx, s),
          usageCount: s.usageCount || 0,
        })),
      },
      options: ["merge", "rename"],
    };
    await decideMerge(ctx, item, members, keeper(ctx, item));
    members.forEach((s) => merged.add(hex(s._id)));
  }

  // spelling variants among contemporary songs -> merge proposal
  const contemporary = songs.filter(
    (s) => s.type === "contemporary" && !merged.has(hex(s._id)),
  );
  const gone = new Set();
  for (let i = 0; i < contemporary.length; i++) {
    const a = contemporary[i];
    for (const b of contemporary.slice(i + 1)) {
      if (gone.has(hex(a._id)) || gone.has(hex(b._id))) continue;
      if (waitsOnKeeper(ctx, [a, b])) continue;
      if (!similarSongs([b], a.title).length) continue;
      const members = [a, b];
      const target = songRef(ctx, pickTarget(ctx, members));
      const item = {
        id: `similar|${[hex(a._id), hex(b._id)].sort().join(",")}`,
        kind: "maybe-same",
        summary: `"${a.title}" and "${b.title}" may be one song`,
        proposal: {
          target,
          members: members.map((s) => ({
            ...songFacts(ctx, s),
            usageCount: s.usageCount || 0,
          })),
        },
        options: ["merge", "keep-both"],
      };
      const d = keeper(ctx, item);
      if (d?.choice === "merge") {
        await decideMerge(ctx, item, members, d);
        members.forEach((s) => gone.add(hex(s._id)));
      }
    }
  }
}

// --------------------------------------------- step 5: songIds everywhere

/**
 * A record's song. Applied only on an exact title key (or a song's former
 * key), narrowed by hymnal/number, when no similar-titled song is left
 * beside it. A similar title alone is a keeper item proposing that song.
 */
function resolveRecord(ctx, rec) {
  const type = rec.type;
  const key = titleKey(rec.title);
  const hymnal = type === "hymn" ? normalizeHymnal(rec.hymnal) : "";
  const number = type === "hymn" ? normalizeHymnNumber(rec.number) : "";
  const ofType = ctx.songs.filter((s) => s.type === type);
  const exact = ofType.filter((s) => keysOf(ctx, s).has(key));
  const similar = ofType.filter(
    (s) => !exact.includes(s) && sameTitle(rec.title, s.title),
  );
  const narrow = (list) => {
    let out = hymnal ? list.filter((s) => s.hymnal === hymnal) : list;
    if (number && out.length > 1) {
      const n = out.filter((s) => s.number === number);
      if (n.length) out = n;
    }
    return out;
  };
  const exactN = narrow(exact);
  const allN = narrow([...exact, ...similar]);
  if (exactN.length === 1 && allN.length === 1) {
    const s = exactN[0];
    if (number && s.number && s.number !== number) {
      const byNumber = ofType.filter(
        (x) => x.hymnal === s.hymnal && x.number === number,
      );
      return {
        reason: "stored number disagrees with the title",
        cands: [s, ...byNumber],
      };
    }
    return { song: s };
  }
  if (!exactN.length && allN.length)
    return { reason: "only a similar title", cands: allN };
  return {
    reason: allN.length ? "several candidate songs" : "no candidate song",
    cands: allN,
  };
}

async function createFromRecord(ctx, rec) {
  const prep = prepareSong({
    title: rec.title,
    type: rec.type,
    hymnal: rec.hymnal,
    number: rec.number,
    author: rec.author,
  });
  if (!prep.ok) {
    ctx.failures.push(`create "${rec.title}": ${prep.errors.join("; ")}`);
    return null;
  }
  const existing = ctx.songs.find((s) =>
    identityKeys(s).some((k) => prep.song.identity.includes(k)),
  );
  if (existing) return existing;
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
  const { insertedId } = await ctx.db.collection("songs").insertOne(doc);
  const song = { ...doc, _id: insertedId };
  ctx.songs.push(song);
  ctx.count("songsCreatedByDecision");
  return song;
}

async function settle(ctx, id, kind, label, rec) {
  const r = resolveRecord(ctx, rec);
  if (r.song) return r.song;
  const d = keeper(ctx, {
    id,
    kind,
    summary: `${label}: "${rec.title}" (${rec.type}${rec.hymnal ? `, ${hymnalLabel(normalizeHymnal(rec.hymnal))}` : ""}${rec.number ? ` #${rec.number}` : ""}) — ${r.reason}`,
    proposal: {
      reason: r.reason,
      ...(r.cands.length === 1 && { song: songFacts(ctx, r.cands[0]) }),
      candidates: r.cands.map((s) => songFacts(ctx, s)),
    },
    options: ["song", "create"],
    fields: { song: ["songRef"] },
  });
  if (!d) return null;
  // A created song may be filed differently from the record (e.g. under
  // "Other hymnal", or as contemporary) when the keeper says so.
  const filed = Object.fromEntries(
    ["type", "hymnal", "number"]
      .filter((k) => str(d[k]))
      .map((k) => [k, str(d[k])]),
  );
  const song =
    d.choice === "create"
      ? await createFromRecord(ctx, { ...rec, ...filed })
      : resolveSongRef(ctx, d, rec.type);
  if (!song) ctx.failures.push(`${id}: the decision names no song`);
  return song;
}

// Every pick/history record whose song now has a different title is listed.
function noteTitle(ctx, where, from, song) {
  if (song && titleKey(from) !== titleKey(song.title))
    ctx.resolvedTitles.push({ where, from, to: song.title });
}

async function stepSongIds(ctx) {
  await loadSongs(ctx);
  const picksByDate = new Map();
  for (const { recs } of ctx.services)
    for (const rec of recs) {
      const song = await settle(
        ctx,
        `pick|${rec.date}|${rec.key}`,
        "pick-match",
        `${rec.date} ${rec.key}`,
        rec.sel,
      );
      if (song) {
        rec.songId = hex(song._id);
        ctx.count("picksMatched");
        noteTitle(ctx, `${rec.date} ${rec.key}`, rec.sel.title, song);
      } else {
        ctx.pending.picks.add(`${rec.date}|${titleKey(rec.sel.title)}`);
      }
      picksByDate.set(rec.date, [...(picksByDate.get(rec.date) || []), rec]);
    }

  const usage = ctx.db.collection("song_usage");
  const docs = (await usage.find({}).toArray()).sort(
    (a, b) =>
      Number(!!a.deletedAt) - Number(!!b.deletedAt) ||
      hex(a._id).localeCompare(hex(b._id)),
  );
  const byId = new Map(ctx.songs.map((s) => [hex(s._id), s]));
  const bySong = new Map(); // song hex -> { _id, uses: [] }
  const converted = [];
  const usedIds = new Set();
  // a split record keeps its _id on its first song only
  const reuseId = (id) => {
    if (usedIds.has(hex(id))) return new ObjectId();
    usedIds.add(hex(id));
    return id;
  };
  for (const doc of docs) {
    const key = titleKey(doc.title);
    const facts = {
      title: doc.title,
      type: doc.type,
      hymnal: doc.songData?.hymnal ?? doc.hymnal,
      number: doc.songData?.number ?? doc.number,
      author: doc.songData?.author ?? doc.author,
    };
    let docSong; // lazily resolved, once per doc
    const docLevel = async () => {
      if (docSong === undefined)
        docSong = await settle(
          ctx,
          `usage|${hex(doc._id)}`,
          "usage-match",
          `history record ${hex(doc._id)}`,
          facts,
        );
      return docSong;
    };
    const uses = legacyUses(doc);
    const targets = [];
    for (const use of uses) {
      const date = usageDateKey(use.dateUsed);
      const hits = (picksByDate.get(date) || []).filter(
        (r) =>
          r.sel.type === doc.type &&
          (titleKey(r.sel.title) === key ||
            (r.songId &&
              keysOf(ctx, byId.get(r.songId) || { title: "" }).has(key))),
      );
      const ids = new Set(hits.map((r) => r.songId || "pending"));
      if (ids.size === 1) {
        const [only] = ids;
        targets.push(only === "pending" ? null : only);
      } else {
        const s = await docLevel();
        targets.push(s ? hex(s._id) : null);
      }
    }
    if (!uses.length) {
      const s = await docLevel();
      if (!s) {
        ctx.pending.usage.add(hex(doc._id));
        continue;
      }
      if (!bySong.has(hex(s._id)))
        bySong.set(hex(s._id), { _id: reuseId(doc._id), uses: [] });
      converted.push(doc._id);
      continue;
    }
    if (targets.some((t) => !t)) {
      ctx.pending.usage.add(hex(doc._id));
      continue;
    }
    converted.push(doc._id);
    for (const t of new Set(targets))
      noteTitle(ctx, `history record ${hex(doc._id)}`, doc.title, byId.get(t));
    uses.forEach((use, i) => {
      const t = targets[i];
      if (!bySong.has(t)) bySong.set(t, { _id: reuseId(doc._id), uses: [] });
      bySong.get(t).uses.push(use);
    });
  }

  const newDocs = [];
  for (const [songHex, { _id, uses }] of bySong) {
    const s =
      byId.get(songHex) || ctx.songs.find((x) => hex(x._id) === songHex);
    const days = new Set();
    const kept = [];
    for (const u of uses) {
      const day = usageDateKey(u.dateUsed);
      if (days.has(day)) {
        ctx.duplicateUses.push({ songId: songHex, title: s.title, date: day });
        continue;
      }
      days.add(day);
      kept.push({
        dateUsed: u.dateUsed,
        service: u.service ?? "",
        addedBy: u.addedBy ?? "",
      });
    }
    kept.sort((a, b) => new Date(a.dateUsed) - new Date(b.dateUsed));
    newDocs.push({
      _id,
      songId: s._id,
      title: s.title,
      type: s.type,
      uses: kept,
    });
  }
  // one transaction: a failure can never leave history deleted but not rebuilt
  await withTransaction(ctx.client, async (session) => {
    if (converted.length)
      await usage.deleteMany({ _id: { $in: converted } }, { session });
    if (newDocs.length) await usage.insertMany(newDocs, { session });
  });
  ctx.count("usageDocsBefore", docs.length);
  ctx.count("usageDocsAfter", newDocs.length + ctx.pending.usage.size);
  ctx.count("duplicateUsesDropped", ctx.duplicateUses.length);
}

// ------------------------------------------------------ step 6: pick links

async function stepLinks(ctx) {
  const byId = new Map(ctx.songs.map((s) => [hex(s._id), s]));
  const values = new Map(); // `${hex}|${field}` -> Set of urls
  for (const { recs } of ctx.services)
    for (const rec of recs) {
      const s = rec.songId && byId.get(rec.songId);
      if (!s) continue;
      const pairs = [
        [
          s.type === "hymn" ? "hymnaryLink" : "songSelectLink",
          rec.sel.sheetMusic,
        ],
        ["youtubeLink", rec.sel.youtube],
      ];
      for (const [field, url] of pairs) {
        if (!str(url)) continue;
        const k = `${hex(s._id)}|${field}`;
        values.set(k, (values.get(k) || new Set()).add(str(url)));
      }
    }
  for (const [k, urls] of values) {
    const [id, field] = k.split("|");
    const s = byId.get(id);
    const current = str(s[field]);
    const differing = [...urls].filter((u) => u !== current);
    if (!differing.length) continue;
    let link = null;
    if (!current && differing.length === 1) link = differing[0];
    else {
      const d = keeper(ctx, {
        id: `link|${songRef(ctx, s)}|${field}`,
        kind: "link",
        summary: `"${s.title}" ${field}: picks carry ${current ? "a different link" : "several links"}`,
        proposal: { song: current || null, picks: differing },
        options: ["keep", "link"],
        fields: { link: ["link"] },
      });
      if (d?.choice === "link") link = str(d.link);
    }
    if (!link) continue;
    s[field] = link;
    await ctx.db
      .collection("songs")
      .updateOne({ _id: s._id }, { $set: { [field]: link } });
    ctx.count("linksCopiedToSongs");
  }
}

// --------------------------------------------------- step 7: rebuild

const pickFrom = (song, sel) =>
  song
    ? {
        songId: hex(song._id),
        title: song.title,
        type: song.type,
        number: song.type === "hymn" ? (song.number ?? "") : "",
        hymnal: song.type === "hymn" ? (song.hymnal ?? "") : "",
        author: song.author ?? "",
        notes: sel.notes ?? "",
      }
    : {
        title: str(sel.title),
        type: sel.type,
        number: str(sel.number),
        hymnal: str(sel.hymnal),
        author: str(sel.author),
        notes: sel.notes ?? "",
      };

async function stepRebuild(ctx) {
  const songs = await loadSongs(ctx);
  const byId = new Map(songs.map((s) => [hex(s._id), s]));
  const ssOps = [];
  const sdOps = [];
  for (const { ss, sd, recs } of ctx.services) {
    const picks = {};
    const unplaced = [];
    for (const rec of recs) {
      const pick = pickFrom(rec.songId && byId.get(rec.songId), rec.sel);
      if (rec.lineId) picks[rec.lineId] = pick;
      else unplaced.push({ ...pick, reason: rec.reason });
    }
    if (ss)
      ssOps.push({
        updateOne: {
          filter: { _id: ss._id },
          update: { $set: { picks, unplaced } },
        },
      });
    if (sd) sd.elements = applyPicksToElements(sd.elements, picks);
  }
  for (const sd of ctx.details)
    sdOps.push({
      updateOne: {
        filter: { _id: sd._id },
        update: { $set: { elements: sd.elements } },
      },
    });
  if (ssOps.length) await ctx.db.collection("service_songs").bulkWrite(ssOps);
  if (sdOps.length) await ctx.db.collection("serviceDetails").bulkWrite(sdOps);

  const songOps = songs.map((s) => {
    const $unset = {};
    for (const k of Object.keys(s))
      if (/^rotationStatus/.test(k)) $unset[k] = "";
    if (s.type === "contemporary")
      for (const k of ["hymnal", "number", "tune"])
        if (k in s) {
          $unset[k] = "";
          ctx.count("contemporaryHymnFieldsCleared");
        }
    return {
      updateOne: {
        filter: { _id: s._id },
        update: {
          $set: { titleKey: titleKey(s.title), identity: identityKeys(s) },
          ...(Object.keys($unset).length && { $unset }),
        },
      },
    };
  });
  if (songOps.length) await ctx.db.collection("songs").bulkWrite(songOps);
  await refreshSongStats(
    ctx.db,
    songs.map((s) => s._id),
  );
  try {
    await ensureIndexes(ctx.db);
  } catch (e) {
    ctx.indexError = `ensureIndexes: ${e.message}`;
  }
}

// ------------------------------------------------------- step 8: verify

/**
 * Failures (empty = pass). `pending` (keeper items not yet decided) moves the
 * failures they explain into `skipped` instead.
 */
export async function verifyConversion(
  db,
  baseline,
  { pending, skipped = [] } = {},
) {
  const failures = [];
  const p = pending || { picks: new Set(), songs: new Set(), usage: new Set() };
  const songs = await db.collection("songs").find({}).toArray();
  const songIds = new Set(songs.map((s) => hex(s._id)));
  const owners = new Map();
  for (const s of songs)
    for (const k of s.identity || [])
      owners.set(k, [...(owners.get(k) || []), hex(s._id)]);
  for (const [k, who] of owners)
    if (who.length > 1) {
      const msg = `identity ${k} shared by ${who.join(", ")}`;
      (who.every((w) => p.songs.has(w)) ? skipped : failures).push(msg);
    }

  const details = new Map(
    (await db.collection("serviceDetails").find({}).toArray())
      .filter((d) => d.date)
      .map((d) => [d.date, d]),
  );
  const checkPick = (date, pick, where) => {
    if (pick?.songId && songIds.has(pick.songId)) return;
    const msg = `${date} ${where}: ${pick?.songId ? "songId not in songs" : "no songId"}`;
    (p.picks.has(`${date}|${titleKey(pick?.title)}`) ? skipped : failures).push(
      msg,
    );
  };
  const seen = new Set();
  for (const ss of await db.collection("service_songs").find({}).toArray()) {
    seen.add(ss.date);
    const sd = details.get(ss.date);
    const songLines = new Set(
      (sd?.elements || [])
        .filter((e) => e.type === SELECTABLE_SONG_TYPE)
        .map((e) => e.id),
    );
    const picks = ss.picks || {};
    const unplaced = ss.unplaced || [];
    for (const [lineId, pick] of Object.entries(picks)) {
      checkPick(ss.date, pick, `pick on ${lineId}`);
      if (!songLines.has(lineId))
        failures.push(`${ss.date}: pick on ${lineId} is not a song line`);
    }
    unplaced.forEach((pick, i) =>
      checkPick(ss.date, pick, `unplaced #${i + 1}`),
    );
    const all = [...Object.values(picks), ...unplaced];
    if (baseline && all.length !== baseline.picks[ss.date])
      failures.push(
        `${ss.date}: ${all.length} picks, backup had ${baseline.picks[ss.date]}`,
      );
    const notes = all.map((x) => str(x.notes)).sort();
    if (
      baseline &&
      JSON.stringify(notes) !== JSON.stringify(baseline.notes[ss.date] || [])
    )
      failures.push(`${ss.date}: pick notes differ from the backup`);
  }
  if (baseline)
    for (const date of Object.keys(baseline.picks))
      if (!seen.has(date))
        failures.push(`${date}: service_songs record missing`);

  for (const ss of await db.collection("service_songs").find({}).toArray()) {
    const sd = details.get(ss.date);
    if (!sd) continue;
    for (const el of sd.elements || [])
      if (el.type === SELECTABLE_SONG_TYPE && el.selection)
        checkPick(ss.date, el.selection, `line ${el.id} selection`);
  }
  for (const sd of details.values()) {
    const lineIds = (sd.elements || []).map((e) => e.id);
    if (lineIds.some((id) => !id) || new Set(lineIds).size !== lineIds.length)
      failures.push(`${sd.date}: line ids missing or not unique`);
    const ss = await db.collection("service_songs").findOne({ date: sd.date });
    for (const el of sd.elements || []) {
      if (el.type !== SELECTABLE_SONG_TYPE) continue;
      const pick = ss?.picks?.[el.id];
      const want = songLineFields(el, pick);
      if (
        el.content !== want.content ||
        (el.selection?.songId ?? null) !== (pick?.songId ?? null)
      )
        failures.push(`${sd.date}: line ${el.id} does not show its pick`);
    }
  }

  const usage = await db.collection("song_usage").find({}).toArray();
  const total = usage.reduce((n, d) => n + legacyUses(d).length, 0);
  if (baseline && total !== baseline.totalUses - (baseline.droppedUses || 0))
    failures.push(
      `song history has ${total} uses, expected ${baseline.totalUses} - ${baseline.droppedUses || 0} same-date duplicates`,
    );
  const usageSongs = new Set();
  for (const d of usage) {
    if (!d.songId) {
      (p.usage.has(hex(d._id)) ? skipped : failures).push(
        `history record ${hex(d._id)} has no songId`,
      );
      continue;
    }
    if (!songIds.has(hex(d.songId)))
      failures.push(`history record ${hex(d._id)}: songId not in songs`);
    if (usageSongs.has(hex(d.songId)))
      failures.push(`two history records for song ${hex(d.songId)}`);
    usageSongs.add(hex(d.songId));
  }
  return failures;
}

// ------------------------------------------------------------- the runner

/**
 * Why this data looks (partly) converted already, or null. Any trace of a
 * run counts, so a run that stopped midway is never run over again.
 */
export async function convertedBefore(db) {
  const checks = [
    ["service_songs", { picks: { $exists: true } }, "a service has picks"],
    [
      "songs",
      { $or: [{ source: { $exists: true } }, { identity: { $exists: true } }] },
      "a song has a hymnal source or identity",
    ],
    [
      "song_usage",
      { songId: { $exists: true } },
      "a history record has a songId",
    ],
  ];
  for (const [name, filter, why] of checks)
    if (await db.collection(name).findOne(filter)) return why;
  return null;
}

export async function runConversion(db, options = {}) {
  const ctx = makeContext(db, options);
  const before = await convertedBefore(db);
  if (before) throw new Error(`converted before: ${before}`);

  const original = await db.collection("songs").find({}).toArray();
  const cleanupExamples = original
    .filter((s) => cleanTitle(s.title) !== s.title)
    .map((s) => ({
      songId: hex(s._id),
      from: s.title,
      to: cleanTitle(s.title),
    }));
  const baseline = await takeBaseline(db);

  ctx.details = await db.collection("serviceDetails").find({}).toArray();
  const services = await db.collection("service_songs").find({}).toArray();
  stepLines(ctx, ctx.details, services); // steps 1-2 (written in step 7)
  await stepHymnals(ctx); // 3
  await stepClashes(ctx); // 4
  await stepSongIds(ctx); // 5
  await stepLinks(ctx); // 6
  await stepRebuild(ctx); // 7
  baseline.droppedUses = ctx.duplicateUses.length;

  const skipped = [];
  const failures = [
    ...ctx.failures,
    ...(await verifyConversion(db, baseline, {
      pending: ctx.pending,
      skipped,
    })),
  ];
  const anyPending =
    ctx.pending.picks.size || ctx.pending.songs.size || ctx.pending.usage.size;
  if (ctx.indexError) (anyPending ? skipped : failures).push(ctx.indexError);

  ctx.counts.keeperItems = ctx.keeperList.length;
  ctx.counts.keeperUndecided = undecidedItems(
    ctx.keeperList,
    ctx.decisions,
  ).length;
  return {
    counts: ctx.counts,
    keeperList: ctx.keeperList,
    titleChanges: ctx.titleChanges,
    lineChanges: ctx.lineChanges,
    cleanupExamples,
    duplicateUses: ctx.duplicateUses,
    resolvedTitles: ctx.resolvedTitles,
    invalidDecisions: ctx.invalidDecisions,
    failures,
    pendingFailures: skipped,
    baseline,
  };
}
