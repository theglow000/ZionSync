/**
 * @jest-environment node
 */
import { ObjectId } from "mongodb";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { ensureIndexes } from "@/lib/dbIndexes";
import {
  createSong,
  updateSong,
  setSongLinks,
  catalogSongs,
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

  test("renaming to another song's title clashes", async () => {
    await createSong(db, grace);
    const b = await createSong(db, {
      title: "Be Thou My Vision",
      type: "hymn",
      hymnal: "cranberry",
      number: "793",
    });
    const r = await updateSong(mongo.client, db, String(b.song._id), {
      title: "Amazing Grace",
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

  test("invalid merged record", async () => {
    const a = await createSong(db, grace);
    const r = await updateSong(mongo.client, db, String(a.song._id), {
      title: "  ",
    });
    expect(r.status).toBe("invalid");
  });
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
  test("two songs match by identity: the one matching most keys wins", async () => {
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
    // Tie at one key each? Other matches 1 (number), the title one matches 1:
    // the title-key match wins the tie.
    expect(r.song.titleKey).toBe("amazinggrace");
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
});
