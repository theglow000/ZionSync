/**
 * @jest-environment node
 */
import { ObjectId } from "mongodb";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { ensureIndexes } from "@/lib/dbIndexes";
import { prepareSong } from "@/lib/songIdentity";
import {
  createSong,
  updateSong,
  setSongLinks,
  catalogSongs,
  mergeSongs,
  songPickDates,
} from "./songStore";

let mongo;
let db;
beforeAll(async () => {
  mongo = await startMemoryMongo();
  db = mongo.db;
}, 120000);
afterAll(async () => {
  await mongo.stop();
});
beforeEach(async () => {
  for (const c of ["songs", "song_usage", "service_songs", "serviceDetails"])
    await db.collection(c).deleteMany({});
  await ensureIndexes(db);
});

const grace = {
  title: "amazing grace!",
  type: "hymn",
  hymnal: "cranberry",
  number: "779",
};

describe("createSong with a hymn's first line", () => {
  test("a title equal to a hymn's first line is that hymn, not a new song", async () => {
    const { insertedId } = await db.collection("songs").insertOne({
      title: "How Great Thou Art",
      firstLine: "O Lord My God, When I in Awesome Wonder",
      firstLineKey: "olordmygodwheniinawesomewonder",
      type: "hymn",
      hymnal: "cranberry",
      number: "856",
      identity: ["h|cranberry|t|howgreatthouart", "h|cranberry|n|856"],
    });
    const r = await createSong(db, {
      title: "O Lord My God, When I in Awesome Wonder",
      type: "contemporary",
    });
    expect(r.status).toBe("exists");
    expect(String(r.song._id)).toBe(String(insertedId));
    expect(await db.collection("songs").countDocuments()).toBe(1);
  });

  test("a title that is one hymn's title and another's first line goes to the titled one", async () => {
    await db.collection("songs").insertOne({
      title: "Holy, Holy, Holy",
      firstLine: "Holy, Holy, Holy, Lord God Almighty!",
      firstLineKey: "holyholyholylordgodalmighty",
      titleKey: "holyholyholy",
      type: "hymn",
      hymnal: "green",
      number: "165",
      identity: ["h|green|t|holyholyholy", "h|green|n|165"],
    });
    const { insertedId } = await db.collection("songs").insertOne({
      title: "Holy, Holy, Holy, Lord God Almighty!",
      titleKey: "holyholyholylordgodalmighty",
      type: "hymn",
      hymnal: "cranberry",
      number: "413",
      identity: [
        "h|cranberry|t|holyholyholylordgodalmighty",
        "h|cranberry|n|413",
      ],
    });
    const r = await createSong(db, {
      title: "Holy, Holy, Holy, Lord God Almighty",
      type: "hymn",
      hymnal: "cranberry",
      number: "413",
    });
    expect(r.status).toBe("exists");
    expect(String(r.song._id)).toBe(String(insertedId));
  });
});

describe("createSong", () => {
  test("cleans the title and fills defaults", async () => {
    const r = await createSong(db, grace);
    expect(r.status).toBe("created");
    expect(r.song).toMatchObject({
      title: "Amazing Grace!",
      titleKey: "amazinggrace",
      notes: "",
      usageCount: 0,
    });
    expect(r.song.created).toBeInstanceOf(Date);
  });

  test("a second create of the same hymn returns exists with the first _id", async () => {
    const a = await createSong(db, grace);
    const b = await createSong(db, { ...grace, title: "Amazing Grace" });
    expect(b.status).toBe("exists");
    expect(String(b.song._id)).toBe(String(a.song._id));
    expect(await db.collection("songs").countDocuments()).toBe(1);
  });

  test("invalid input returns errors", async () => {
    const r = await createSong(db, { title: "x" });
    expect(r.status).toBe("invalid");
    expect(r.errors).toContain("A song needs a type");
  });

  test("contemporary sharing a hymn title needs the artist and is suffixed", async () => {
    await createSong(db, {
      title: "O Holy Night",
      type: "hymn",
      hymnal: "green",
      number: "1",
    });
    const bad = await createSong(db, {
      title: "O Holy Night",
      type: "contemporary",
    });
    expect(bad).toEqual({
      status: "invalid",
      errors: ["This title is also a hymn — add the artist"],
    });
    const ok = await createSong(db, {
      title: "O Holy Night",
      type: "contemporary",
      author: "Chris Tomlin",
    });
    expect(ok.status).toBe("created");
    expect(ok.song.title).toBe("O Holy Night (Chris Tomlin)");
  });

  test("a contemporary song with an extra number stores no number or hymnal", async () => {
    const r = await createSong(db, {
      title: "Good Good Father",
      type: "contemporary",
      number: "12",
      hymnal: "green",
    });
    expect(r.song).not.toHaveProperty("number");
    expect(r.song).not.toHaveProperty("hymnal");
    const stored = await db.collection("songs").findOne({ _id: r.song._id });
    expect(stored).not.toHaveProperty("number");
  });
});

describe("updateSong", () => {
  test("missing id", async () => {
    expect(
      await updateSong(mongo.client, db, new ObjectId().toHexString(), {
        title: "x",
      }),
    ).toEqual({ status: "missing" });
  });

  test("two numbers in one hymnal may share a title; a taken number clashes", async () => {
    await createSong(db, grace);
    const b = await createSong(db, {
      title: "Be Thou My Vision",
      type: "hymn",
      hymnal: "cranberry",
      number: "793",
    });
    const same = await updateSong(mongo.client, db, String(b.song._id), {
      title: "Amazing Grace",
    });
    expect(same.status).toBe("updated");
    const r = await updateSong(mongo.client, db, String(b.song._id), {
      number: "779",
    });
    expect(r.status).toBe("clash");
    expect(r.song.title).toBe("Amazing Grace!");
  });

  test("rename keeps _id/notes and updates title in picks, selections and usage", async () => {
    const a = await createSong(db, { ...grace, notes: "keep me" });
    const id = String(a.song._id);
    await db.collection("song_usage").insertOne({
      songId: a.song._id,
      title: "Amazing Grace!",
      type: "hymn",
      uses: [],
    });
    await db.collection("service_songs").insertOne({
      date: "1/5/26",
      picks: {
        ln_aaaaaaaaaaaa: { songId: id, title: "Amazing Grace!", notes: "n1" },
        ln_bbbbbbbbbbbb: { songId: "other", title: "Other" },
      },
      unplaced: [{ songId: id, title: "Amazing Grace!", lineId: "ln_x" }],
    });
    await db.collection("serviceDetails").insertOne({
      date: "1/5/26",
      elements: [
        {
          id: "ln_aaaaaaaaaaaa",
          selection: { songId: id, title: "Amazing Grace!" },
        },
        {
          id: "ln_cccccccccccc",
          selection: { songId: "other", title: "Other" },
        },
        { id: "ln_dddddddddddd" },
      ],
    });
    const r = await updateSong(mongo.client, db, id, {
      title: "amazing grace (alt)",
    });
    expect(r.status).toBe("updated");
    expect(r.song.title).toBe("Amazing Grace (Alt)");
    expect(r.song.notes).toBe("keep me");
    expect(String(r.song._id)).toBe(id);
    const ss = await db.collection("service_songs").findOne({});
    expect(ss.picks.ln_aaaaaaaaaaaa).toMatchObject({
      title: "Amazing Grace (Alt)",
      notes: "n1",
    });
    expect(ss.picks.ln_bbbbbbbbbbbb.title).toBe("Other");
    expect(ss.unplaced[0].title).toBe("Amazing Grace (Alt)");
    const sd = await db.collection("serviceDetails").findOne({});
    expect(sd.elements[0].selection.title).toBe("Amazing Grace (Alt)");
    expect(sd.elements[1].selection.title).toBe("Other");
    const u = await db.collection("song_usage").findOne({});
    expect(u.title).toBe("Amazing Grace (Alt)");
  });

  test("rename re-renders the song line text on every service that picked it", async () => {
    const a = await createSong(db, grace);
    const id = String(a.song._id);
    const pick = {
      songId: id,
      title: "Amazing Grace!",
      type: "hymn",
      number: "779",
      hymnal: "cranberry",
      author: "",
      notes: "",
    };
    await db.collection("serviceDetails").insertOne({
      date: "1/5/26",
      elements: [
        {
          id: "ln_cccccccccccc",
          type: "song_hymn",
          content: "Prelude: Other #1 (Green)",
          selection: { songId: "other", title: "Other", content: "Prelude" },
        },
        {
          id: "ln_aaaaaaaaaaaa",
          type: "song_hymn",
          content: "Sending Song: Amazing Grace! #779 (Cranberry)",
          selection: { ...pick, content: "Sending Song" },
        },
      ],
    });
    await updateSong(mongo.client, db, id, { title: "amazing grace (alt)" });
    const sd = await db.collection("serviceDetails").findOne({});
    expect(sd.elements[1].content).toBe(
      "Sending Song: Amazing Grace (Alt) #779 (Cranberry)",
    );
    expect(sd.elements[1].selection.content).toBe("Sending Song");
    expect(sd.elements[0].content).toBe("Prelude: Other #1 (Green)");
  });

  test("switching a hymn to contemporary drops hymn fields", async () => {
    const a = await createSong(db, grace);
    const r = await updateSong(mongo.client, db, String(a.song._id), {
      type: "contemporary",
    });
    expect(r.status).toBe("updated");
    expect(r.song).not.toHaveProperty("number");
    expect(r.song).not.toHaveProperty("hymnal");
  });

  test("a tags-only update saves the tags and changes nothing else", async () => {
    const a = await createSong(db, grace);
    const r = await updateSong(mongo.client, db, String(a.song._id), {
      seasonalTags: ["advent", "lent"],
    });
    expect(r.status).toBe("updated");
    const saved = await db.collection("songs").findOne({ _id: a.song._id });
    expect(saved.seasonalTags).toEqual(["advent", "lent"]);
    expect(saved.title).toBe(a.song.title);
    expect(await db.collection("songs").countDocuments()).toBe(1);
  });

  test("invalid merged record", async () => {
    const a = await createSong(db, grace);
    const r = await updateSong(mongo.client, db, String(a.song._id), {
      title: "  ",
    });
    expect(r.status).toBe("invalid");
  });
});

describe("updateSong hymn-title rule scope", () => {
  // A contemporary song sharing a bare title with a hymn (inserted directly:
  // createSong would have refused or suffixed it).
  async function seed(author) {
    await createSong(db, grace);
    const p = prepareSong({
      title: "Amazing Grace",
      type: "contemporary",
      ...(author && { author }),
    });
    const doc = { ...p.song, notes: "", seasonalTags: [], usageCount: 0 };
    const { insertedId } = await db.collection("songs").insertOne(doc);
    const id = String(insertedId);
    await db.collection("song_usage").insertOne({
      songId: insertedId,
      title: "Amazing Grace",
      type: "contemporary",
      uses: [],
    });
    await db.collection("service_songs").insertOne({
      date: "1/5/26",
      picks: { ln_aaaaaaaaaaaa: { songId: id, title: "Amazing Grace" } },
      unplaced: [],
    });
    return id;
  }

  test("tags-only update with an author keeps the bare title everywhere", async () => {
    const id = await seed("Test Artist");
    const r = await updateSong(mongo.client, db, id, {
      seasonalTags: ["advent"],
    });
    expect(r.status).toBe("updated");
    expect(r.song.title).toBe("Amazing Grace");
    expect(r.song.seasonalTags).toEqual(["advent"]);
    const ss = await db.collection("service_songs").findOne({});
    expect(ss.picks.ln_aaaaaaaaaaaa.title).toBe("Amazing Grace");
    const u = await db
      .collection("song_usage")
      .findOne({ type: "contemporary" });
    expect(u.title).toBe("Amazing Grace");
  });

  test("tags-only update without an author is saved, not refused", async () => {
    const id = await seed(null);
    const r = await updateSong(mongo.client, db, id, {
      seasonalTags: ["easter"],
    });
    expect(r.status).toBe("updated");
    expect(r.song.title).toBe("Amazing Grace");
  });

  test("changing the title to a hymn-clashing title still applies the rule", async () => {
    await createSong(db, {
      title: "Be Thou My Vision",
      type: "hymn",
      hymnal: "cranberry",
      number: "793",
    });
    const id = await seed("Test Artist");
    const r = await updateSong(mongo.client, db, id, {
      title: "Be Thou My Vision",
    });
    expect(r.status).toBe("updated");
    expect(r.song.title).toBe("Be Thou My Vision (Test Artist)");
    const noAuthor = await seedOther();
    const r2 = await updateSong(mongo.client, db, noAuthor, {
      title: "Amazing Grace",
    });
    expect(r2.status).toBe("invalid");
  });

  async function seedOther() {
    const p = prepareSong({ title: "Other Song", type: "contemporary" });
    const { insertedId } = await db
      .collection("songs")
      .insertOne({ ...p.song, notes: "", seasonalTags: [], usageCount: 0 });
    return String(insertedId);
  }
});

describe("setSongLinks", () => {
  test("sets links only and ignores other fields", async () => {
    const a = await createSong(db, grace);
    const r = await setSongLinks(mongo.client, db, String(a.song._id), {
      youtubeLink: " https://youtu.be/x ",
      title: "Hacked",
    });
    expect(r.status).toBe("updated");
    expect(r.song.youtubeLink).toBe("https://youtu.be/x");
    expect(r.song.title).toBe("Amazing Grace!");
  });

  test("missing song", async () => {
    expect(
      await setSongLinks(mongo.client, db, new ObjectId().toHexString(), {}),
    ).toEqual({ status: "missing" });
  });

  test("does not copy links onto picks", async () => {
    const a = await createSong(db, grace);
    const id = String(a.song._id);
    await db.collection("service_songs").insertOne({
      date: "1/5/26",
      picks: { ln_aaaaaaaaaaaa: { songId: id, title: "Amazing Grace!" } },
      unplaced: [],
    });
    await setSongLinks(mongo.client, db, id, { hymnaryLink: "https://h/1" });
    const ss = await db.collection("service_songs").findOne({});
    expect(ss.picks.ln_aaaaaaaaaaaa).not.toHaveProperty("hymnaryLink");
    const song = await db.collection("songs").findOne({ _id: a.song._id });
    expect(song.hymnaryLink).toBe("https://h/1");
  });

  test("an empty link is removed", async () => {
    const a = await createSong(db, { ...grace, youtubeLink: "https://y/1" });
    const r = await setSongLinks(mongo.client, db, String(a.song._id), {
      youtubeLink: "",
    });
    expect(r.song).not.toHaveProperty("youtubeLink");
  });
});

describe("type and field validation", () => {
  test("create rejects a bad type and non-text fields", async () => {
    const bad = await createSong(db, { title: "X", type: "banana" });
    expect(bad.status).toBe("invalid");
    expect(await db.collection("songs").countDocuments()).toBe(0);
    const obj = await createSong(db, {
      title: "X",
      type: "contemporary",
      author: {},
    });
    expect(obj.status).toBe("invalid");
    const long = await createSong(db, {
      title: "x".repeat(201),
      type: "contemporary",
    });
    expect(long.status).toBe("invalid");
  });

  test("update rejects a bad type", async () => {
    const a = await createSong(db, grace);
    const r = await updateSong(mongo.client, db, String(a.song._id), {
      type: "banana",
    });
    expect(r.status).toBe("invalid");
  });
});

describe("exists picks the best match", () => {
  test("a numbered hymn is the song at that hymnal and number", async () => {
    const songs = db.collection("songs");
    await songs.insertMany([
      {
        title: "Other",
        titleKey: "other",
        type: "hymn",
        identity: ["h|cranberry|t|other", "h|cranberry|n|779"],
      },
      {
        title: "Amazing Grace!",
        titleKey: "amazinggrace",
        type: "hymn",
        identity: ["h|cranberry|t|amazinggrace"],
      },
    ]);
    const r = await createSong(db, grace);
    expect(r.status).toBe("exists");
    // Same title elsewhere in the hymnal is not a match: number 779 is.
    expect(r.song.titleKey).toBe("other");
  });
});

describe("catalogSongs", () => {
  test("projects catalog fields, omits empties, _id as hex", async () => {
    const a = await createSong(db, { ...grace, notes: "private", author: "" });
    const list = await catalogSongs(db);
    expect(list).toEqual([
      {
        _id: String(a.song._id),
        title: "Amazing Grace!",
        type: "hymn",
        hymnal: "cranberry",
        number: "779",
      },
    ]);
  });

  test("carries a hymn's first line for searching", async () => {
    const { insertedId } = await db.collection("songs").insertOne({
      title: "How Great Thou Art",
      firstLine: "O Lord My God, When I in Awesome Wonder",
      type: "hymn",
      hymnal: "cranberry",
      number: "856",
    });
    const [only] = await catalogSongs(db);
    expect(only._id).toBe(String(insertedId));
    expect(only.firstLine).toBe("O Lord My God, When I in Awesome Wonder");
  });
});

describe("mergeSongs", () => {
  const D1 = new Date(Date.UTC(2026, 0, 5, 12));
  const D2 = new Date(Date.UTC(2026, 0, 12, 12));
  const D3 = new Date(Date.UTC(2026, 0, 19, 12));

  async function seed() {
    const src = (
      await createSong(db, {
        title: "Shine Jesus Shine",
        type: "contemporary",
        youtubeLink: "https://youtu.be/src",
        songSelectLink: "https://songselect.example/src",
      })
    ).song;
    const tgt = (
      await createSong(db, {
        title: "Shine, Jesus, Shine",
        type: "hymn",
        hymnal: "cranberry",
        number: "671",
        youtubeLink: "https://youtu.be/kept",
      })
    ).song;
    const s = String(src._id);
    const t = String(tgt._id);
    await db.collection("song_usage").insertMany([
      {
        songId: src._id,
        title: src.title,
        type: "contemporary",
        uses: [{ dateUsed: D1 }, { dateUsed: D2 }],
      },
      {
        songId: tgt._id,
        title: tgt.title,
        type: "hymn",
        uses: [{ dateUsed: D3 }],
      },
    ]);
    const srcPick = {
      songId: s,
      title: src.title,
      type: "contemporary",
      number: "",
      hymnal: "",
      author: "",
    };
    await db.collection("service_songs").insertOne({
      date: "1/5/26",
      picks: {
        ln_aaaaaaaaaaaa: { ...srcPick, notes: "verses 1-3" },
        ln_bbbbbbbbbbbb: { songId: "other", title: "Other", notes: "x" },
      },
      unplaced: [
        {
          ...srcPick,
          notes: "unplaced note",
          lineId: "ln_gone",
          reason: "removed",
        },
      ],
    });
    await db.collection("serviceDetails").insertOne({
      date: "1/5/26",
      elements: [
        {
          id: "ln_bbbbbbbbbbbb",
          type: "song_hymn",
          content: "Prelude: Other",
          selection: { songId: "other", title: "Other", content: "Prelude" },
        },
        {
          id: "ln_aaaaaaaaaaaa",
          type: "song_hymn",
          content: "Gathering Song: Shine Jesus Shine",
          selection: {
            ...srcPick,
            notes: "verses 1-3",
            content: "Gathering Song",
          },
        },
      ],
    });
    return { src, tgt, s, t };
  }

  test("keeps every use and every pick's notes; no reference to the source remains", async () => {
    const { src, tgt, s, t } = await seed();
    const r = await mergeSongs(mongo.client, db, s, t);
    expect(r.status).toBe("merged");

    expect(await db.collection("songs").findOne({ _id: src._id })).toBeNull();
    const usage = await db.collection("song_usage").find({}).toArray();
    expect(usage).toHaveLength(1);
    expect(String(usage[0].songId)).toBe(t);
    expect(usage[0].uses.map((u) => u.dateUsed.getTime()).sort()).toEqual(
      [D1, D2, D3].map((d) => d.getTime()),
    );
    const kept = await db.collection("songs").findOne({ _id: tgt._id });
    expect(kept.usageCount).toBe(3);

    const ss = await db.collection("service_songs").findOne({});
    expect(ss.picks.ln_aaaaaaaaaaaa).toEqual({
      songId: t,
      title: "Shine, Jesus, Shine",
      type: "hymn",
      number: "671",
      hymnal: "cranberry",
      author: "",
      notes: "verses 1-3",
    });
    expect(ss.picks.ln_bbbbbbbbbbbb.title).toBe("Other");
    expect(ss.unplaced[0]).toMatchObject({
      songId: t,
      title: "Shine, Jesus, Shine",
      notes: "unplaced note",
      lineId: "ln_gone",
    });

    const sd = await db.collection("serviceDetails").findOne({});
    expect(sd.elements[1].selection).toMatchObject({
      songId: t,
      title: "Shine, Jesus, Shine",
      notes: "verses 1-3",
      content: "Gathering Song",
    });
    expect(sd.elements[1].content).toBe(
      "Gathering Song: Shine, Jesus, Shine #671 (Cranberry)",
    );
    expect(sd.elements[0].content).toBe("Prelude: Other");

    for (const c of ["service_songs", "serviceDetails"]) {
      const docs = await db.collection(c).find({}).toArray();
      expect(JSON.stringify(docs)).not.toContain(s);
    }
  });

  test("copies source links into empty target links only, never onto picks", async () => {
    const { tgt, s, t } = await seed();
    await mergeSongs(mongo.client, db, s, t);
    const kept = await db.collection("songs").findOne({ _id: tgt._id });
    expect(kept.youtubeLink).toBe("https://youtu.be/kept");
    expect(kept.songSelectLink).toBe("https://songselect.example/src");
    const ss = await db.collection("service_songs").findOne({});
    expect(ss.picks.ln_aaaaaaaaaaaa.songSelectLink).toBeUndefined();
  });

  test("a source with no history renames nothing in song_usage", async () => {
    const { src, tgt, s, t } = await seed();
    await db.collection("song_usage").deleteOne({ songId: src._id });
    await mergeSongs(mongo.client, db, s, t);
    const usage = await db.collection("song_usage").find({}).toArray();
    expect(usage).toHaveLength(1);
    expect(usage[0].uses).toHaveLength(1);
    expect(
      (await db.collection("songs").findOne({ _id: tgt._id })).usageCount,
    ).toBe(1);
  });

  test("a date both songs were used on keeps one use", async () => {
    const { src, tgt, s, t } = await seed();
    // same service day, another time-of-day convention (05:59 UTC next day)
    await db.collection("song_usage").updateOne(
      { songId: tgt._id },
      {
        $push: { uses: { dateUsed: new Date(Date.UTC(2026, 0, 6, 5, 59)) } },
      },
    );
    await db
      .collection("song_usage")
      .updateOne({ songId: src._id }, { $push: { uses: { dateUsed: D3 } } });
    await mergeSongs(mongo.client, db, s, t);
    const usage = await db
      .collection("song_usage")
      .findOne({ songId: tgt._id });
    // target: 1/6 (=1/5 service), 1/19; source adds 1/12 only
    expect(usage.uses).toHaveLength(3);
    const kept = await db.collection("songs").findOne({ _id: tgt._id });
    expect(kept.usageCount).toBe(3);
  });

  test("a target with no history takes the source's uses", async () => {
    const { tgt, s, t } = await seed();
    await db.collection("song_usage").deleteOne({ songId: tgt._id });
    await mergeSongs(mongo.client, db, s, t);
    const usage = await db.collection("song_usage").find({}).toArray();
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      title: "Shine, Jesus, Shine",
      type: "hymn",
    });
    expect(String(usage[0].songId)).toBe(t);
    expect(usage[0].uses).toHaveLength(2);
  });

  test("same id, bad id or missing song changes nothing", async () => {
    const { s, t } = await seed();
    expect((await mergeSongs(mongo.client, db, s, s)).status).toBe("same");
    expect((await mergeSongs(mongo.client, db, "nope", t)).status).toBe(
      "missing",
    );
    expect(
      (await mergeSongs(mongo.client, db, s, String(new ObjectId()))).status,
    ).toBe("missing");
    expect(await db.collection("songs").countDocuments()).toBe(2);
    expect(await db.collection("song_usage").countDocuments()).toBe(2);
  });
});

describe("songPickDates", () => {
  test("lists the service dates that pick the song, in date order", async () => {
    const id = new ObjectId();
    const other = new ObjectId();
    await db.collection("service_songs").insertMany([
      { date: "12/6/26", picks: { ln_a: { songId: String(id) } } },
      {
        date: "11/29/26",
        picks: {
          ln_b: { songId: String(other) },
          ln_c: { songId: String(id) },
        },
      },
      { date: "1/3/27", picks: { ln_d: { songId: String(other) } } },
      { date: "1/10/27" },
    ]);
    expect(await songPickDates(db, String(id))).toEqual([
      "11/29/26",
      "12/6/26",
    ]);
  });

  test("a song nobody picked has no dates", async () => {
    expect(await songPickDates(db, String(new ObjectId()))).toEqual([]);
  });
});

describe("mergeSongs keeps the source's notes, order and tags", () => {
  test("they fill the target's empty ones; the target's own win", async () => {
    const src = (
      await createSong(db, {
        title: "Merge Source Song",
        type: "contemporary",
        author: "Someone",
      })
    ).song;
    const tgt = (
      await createSong(db, {
        title: "Merge Target Song",
        type: "contemporary",
        author: "Someone",
      })
    ).song;
    await db.collection("songs").updateOne(
      { _id: src._id },
      {
        $set: {
          notes: "Play in D",
          songOrder: "V1 C V2 C",
          seasonalTags: ["advent"],
        },
      },
    );
    await db
      .collection("songs")
      .updateOne({ _id: tgt._id }, { $set: { songOrder: "V1 V2 C" } });
    const r = await mergeSongs(
      mongo.client,
      db,
      String(src._id),
      String(tgt._id),
    );
    expect(r.status).toBe("merged");
    const merged = await db.collection("songs").findOne({ _id: tgt._id });
    expect(merged.notes).toBe("Play in D");
    expect(merged.seasonalTags).toEqual(["advent"]);
    expect(merged.songOrder).toBe("V1 V2 C");
  });
});
