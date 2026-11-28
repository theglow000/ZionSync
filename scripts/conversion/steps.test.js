/**
 * @jest-environment node
 */
import { ObjectId } from "mongodb";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";
import { runConversion, verifyConversion, undecidedItems } from "./steps";

// Hand-built records mirroring the live cases (no real church data).
const HYMNALS = [
  {
    number: "596",
    title: "My Hope Is Built on Nothing Less",
    tune: "THE SOLID ROCK",
    book: "cranberry",
  },
  {
    number: "597",
    title: "My Hope Is Built on Nothing Less",
    tune: "MELITA",
    book: "cranberry",
  },
  {
    number: "638",
    title: "Blessed Assurance, Jesus Is Mine!",
    tune: "ASSURANCE",
    book: "cranberry",
  },
  {
    number: "779",
    title: "Amazing Grace!– How Sweet the Sound",
    tune: "NEW BRITAIN",
    book: "cranberry",
  },
  {
    number: "448",
    title: "Amazing Grace, How Sweet the Sound",
    tune: "NEW BRITAIN",
    book: "green",
  },
  {
    number: "699",
    title: "Blessed Assurance, Jesus Is Mine!",
    tune: "ASSURANCE",
    book: "blue",
  },
];

const ids = {
  hope596: new ObjectId(),
  hope597: new ObjectId(),
  blessed: new ObjectId(),
  grace: new ObjectId(),
  shine: new ObjectId(),
};

const song = (_id, fields) => ({
  _id,
  notes: "",
  usageCount: 0,
  youtubeLink: "",
  created: new Date("2025-01-01"),
  lastUpdated: new Date("2025-01-01"),
  rotationStatus: { status: "fresh" },
  ...fields,
});

const hymn = (title, hymnal, number, notes = "") => ({
  type: "hymn",
  title,
  hymnal,
  number,
  author: "",
  sheetMusic: "",
  youtube: "",
  notes,
});
const shine = (notes = "") => ({
  type: "contemporary",
  title: "Shine Jesus Shine",
  number: "",
  hymnal: "",
  author: "Graham Kendrick",
  sheetMusic: "https://songselect.example/shine",
  youtube: "",
  notes,
});

// date -> legacy selections (song_N order)
const SERVICES = {
  "1/19/25": [hymn("Blessed Assurance", "blue", "699", "verse 1-3")],
  "2/2/25": [hymn("My Hope is Built on Nothing Less", "cranberry", "596")],
  "5/4/25": [hymn("Blessed Assurance", "cranberry", "#638")],
  "7/13/25": [hymn("My Hope Is Built on Nothing Less", "cranberry", "597")],
  "8/3/25": [hymn("Amazing Grace", "", "")],
  "12/14/25": [hymn("Blessed Assurance", "cranberry", "638")],
  "1/11/26": [
    shine("key of A"),
    hymn("My Hope Is Built on Nothing Less", "cranberry", "597"),
  ],
};
const SHARED_ID_DATE = "9/7/25";

const element = (id, type, content, selection = null) => ({
  id,
  type,
  content,
  notes: "",
  required: true,
  selection,
});

function orderOfWorship(date, picks) {
  const elements = [element("a", "liturgy", "Welcome")];
  picks.forEach((p, i) => {
    elements.push(
      element(`s${i}`, "song_hymn", `Hymn ${i + 1}: ${p.title}`, {
        ...p,
        content: `Hymn ${i + 1}`,
      }),
    );
  });
  elements.push(element("a", "liturgy", "Blessing")); // a shared legacy id
  return { date, elements, type: "worship", liturgical: {} };
}

const selections = (picks) =>
  Object.fromEntries(picks.map((p, i) => [`song_${i}`, p]));

const day = (date) => {
  const [m, d, y] = date.split("/").map(Number);
  return new Date(Date.UTC(2000 + y, m - 1, d, 12));
};

async function seed(db) {
  await db.collection("songs").insertMany([
    song(ids.hope596, {
      title: "My Hope is Built on Nothing Less",
      type: "hymn",
      hymnal: "cranberry",
      number: "596",
      usageCount: 3,
    }),
    song(ids.hope597, {
      title: "My Hope Is Built on Nothing Less",
      type: "hymn",
      hymnal: "cranberry",
      number: "597",
      usageCount: 3,
    }),
    song(ids.blessed, {
      title: "Blessed Assurance",
      type: "hymn",
      hymnal: "cranberry",
      number: "638",
      notes: "team favourite",
    }),
    song(ids.grace, {
      title: "Amazing Grace",
      type: "hymn",
      hymnal: "cranberry",
      number: "779",
    }),
    song(ids.shine, {
      title: "Shine, Jesus, Shine",
      type: "contemporary",
      author: "Graham Kendrick",
    }),
  ]);

  for (const [date, picks] of Object.entries(SERVICES)) {
    await db
      .collection("serviceDetails")
      .insertOne(orderOfWorship(date, picks));
    await db.collection("service_songs").insertOne({
      date,
      selections: selections(picks),
      liturgical: {},
      updatedBy: "tester",
    });
  }
  // Two song lines sharing one legacy id.
  const shared = orderOfWorship(SHARED_ID_DATE, [
    shine(),
    hymn("Blessed Assurance", "cranberry", "638"),
  ]);
  shared.elements.forEach((el) => {
    if (el.type === "song_hymn") el.id = "dup";
  });
  await db.collection("serviceDetails").insertOne(shared);
  await db.collection("service_songs").insertOne({
    date: SHARED_ID_DATE,
    selections: selections([
      shine("capo 2"),
      hymn("Blessed Assurance", "cranberry", "638", "last verse a cappella"),
    ]),
    liturgical: {},
    updatedBy: "tester",
  });

  const uses = (...dates) =>
    dates.map((d) => ({ dateUsed: day(d), service: d, addedBy: "tester" }));
  const usageDoc = (title, type, songData, list, extra = {}) => ({
    title,
    type,
    songData,
    uses: list,
    ...extra,
  });
  await db.collection("song_usage").insertMany([
    usageDoc(
      "My Hope is Built on Nothing Less",
      "hymn",
      { hymnal: "cranberry", number: "596" },
      uses("2/2/25"),
    ),
    // carries #596's number, but its dates are #597's picks
    usageDoc(
      "My Hope Is Built on Nothing Less",
      "hymn",
      { hymnal: "cranberry", number: "596" },
      uses("7/13/25", "1/11/26"),
    ),
    usageDoc(
      "Blessed Assurance",
      "hymn",
      { hymnal: "blue", number: "699" },
      uses("1/19/25", "5/4/25", "12/14/25", SHARED_ID_DATE),
    ),
    usageDoc(
      "blessed assurance",
      "hymn",
      { hymnal: "cranberry", number: "638" },
      uses("12/14/25"),
      { status: "deleted", deletedAt: new Date("2026-01-01") },
    ),
    usageDoc(
      "Shine Jesus Shine",
      "contemporary",
      {},
      uses("1/11/26", SHARED_ID_DATE),
    ),
    usageDoc(
      "Amazing Grace",
      "hymn",
      { hymnal: "", number: "" },
      uses("8/3/25"),
    ),
  ]);
}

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
  await db.dropDatabase();
  await seed(db);
});

const GRACE_ITEM = "pick|8/3/25|song_0";
// "Blessed Assurance" (Blue #699) only resembles the book's printed title,
// so it is a keeper item proposing that song, never applied silently.
const BLUE_ITEM = "pick|1/19/25|song_0";
const BLUE = { choice: "song", hymnal: "blue", number: "699" };
const DECIDED = {
  [GRACE_ITEM]: { choice: "song", hymnal: "green", number: "448" },
  [BLUE_ITEM]: BLUE,
};
const run = (decisions = {}) =>
  runConversion(db, { client: mongo.client, hymnals: HYMNALS, decisions });

const songByNumber = (hymnal, number) =>
  db.collection("songs").findOne({ type: "hymn", hymnal, number });

describe("runConversion", () => {
  it("splits My Hope #596/#597 into two tune-suffixed songs counted 1 and 2", async () => {
    await run(DECIDED);
    const a = await songByNumber("cranberry", "596");
    const b = await songByNumber("cranberry", "597");
    expect(a._id).toEqual(ids.hope596);
    expect(b._id).toEqual(ids.hope597);
    expect(a.title).toBe("My Hope Is Built on Nothing Less (Solid Rock)");
    expect(b.title).toBe("My Hope Is Built on Nothing Less (Melita)");
    expect(a.usageCount).toBe(1);
    expect(b.usageCount).toBe(2);
    expect(a.rotationStatus).toBeUndefined();
    expect(a.identity).toEqual(expect.arrayContaining(["h|cranberry|n|596"]));
  });

  it("puts Blessed Assurance's spellings and numbers in one history doc per hymnal song", async () => {
    const result = await run(DECIDED);
    const cran = await songByNumber("cranberry", "638");
    const blue = await songByNumber("blue", "699");
    expect(cran._id).toEqual(ids.blessed);
    expect(cran.title).toBe("Blessed Assurance, Jesus Is Mine!");
    expect(cran.notes).toBe("team favourite");
    const docs = await db
      .collection("song_usage")
      .find({ songId: { $in: [cran._id, blue._id] } })
      .toArray();
    expect(docs).toHaveLength(2);
    const byId = Object.fromEntries(
      docs.map((d) => [String(d.songId), d.uses.map((u) => u.service).sort()]),
    );
    expect(byId[String(cran._id)]).toEqual(
      ["12/14/25", "5/4/25", SHARED_ID_DATE].sort(),
    );
    expect(byId[String(blue._id)]).toEqual(["1/19/25"]);
    expect(cran.usageCount).toBe(3);
    expect(result.duplicateUses).toEqual([
      expect.objectContaining({ date: "12/14/25" }),
    ]);
    expect(
      result.titleChanges.some(
        (c) => c.to === "Blessed Assurance, Jesus Is Mine!",
      ),
    ).toBe(true);
  });

  it("lists a number-less Amazing Grace with no hymnal once, when two books have it", async () => {
    const result = await run();
    const items = result.keeperList.filter((i) =>
      /amazing grace/i.test(i.summary),
    );
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(GRACE_ITEM);
    expect(items[0].options).toEqual(expect.arrayContaining(["song"]));
    expect(items[0].proposal.candidates).toHaveLength(2);
    expect(undecidedItems(result.keeperList, {})).toHaveLength(2);
    const blue = result.keeperList.find((i) => i.id === BLUE_ITEM);
    expect(blue.proposal.reason).toBe("only a similar title");
    expect(blue.proposal.song).toMatchObject({ hymnal: "blue", number: "699" });
    expect(undecidedItems(result.keeperList, DECIDED)).toHaveLength(0);
  });

  it("gives two lines that shared a legacy id two ids, each keeping its own pick", async () => {
    await run(DECIDED);
    const sd = await db
      .collection("serviceDetails")
      .findOne({ date: SHARED_ID_DATE });
    const lines = sd.elements.filter((e) => e.type === "song_hymn");
    expect(lines[0].id).not.toBe(lines[1].id);
    expect(lines.every((l) => /^ln_[a-z0-9]{12}$/.test(l.id))).toBe(true);
    const all = sd.elements.map((e) => e.id);
    expect(new Set(all).size).toBe(all.length);
    const ss = await db
      .collection("service_songs")
      .findOne({ date: SHARED_ID_DATE });
    expect(ss.picks[lines[0].id]).toMatchObject({
      songId: String(ids.shine),
      title: "Shine, Jesus, Shine",
      notes: "capo 2",
    });
    expect(ss.picks[lines[1].id]).toMatchObject({
      songId: String(ids.blessed),
      notes: "last verse a cappella",
    });
    expect(lines[1].content).toBe(
      "Hymn 2: Blessed Assurance, Jesus Is Mine! #638 (Cranberry)",
    );
    expect(ss.selections.song_0.title).toBe("Shine Jesus Shine"); // untouched
  });

  it("verify passes on converted data and fails when a pick loses its songId", async () => {
    const result = await run(DECIDED);
    expect(result.failures).toEqual([]);
    expect(await verifyConversion(db, result.baseline)).toEqual([]);
    const ss = await db.collection("service_songs").findOne({ date: "2/2/25" });
    const [lineId] = Object.keys(ss.picks);
    await db
      .collection("service_songs")
      .updateOne(
        { _id: ss._id },
        { $unset: { [`picks.${lineId}.songId`]: "" } },
      );
    const failures = await verifyConversion(db, result.baseline);
    expect(failures.length).toBeGreaterThan(0);
    expect(failures.join("\n")).toMatch(/2\/2\/25/);
  });

  it("never renames a hymn by number alone", async () => {
    const _id = new ObjectId();
    await db.collection("songs").insertOne(
      song(_id, {
        title: "Wonderful Merciful Savior",
        type: "hymn",
        hymnal: "cranberry",
        number: "556",
      }),
    );
    const rows = [
      ...HYMNALS,
      {
        number: "556",
        title: "Morning Has Broken",
        tune: "BUNESSAN",
        book: "cranberry",
      },
    ];
    const result = await runConversion(db, {
      client: mongo.client,
      hymnals: rows,
      decisions: {},
    });
    const item = result.keeperList.find((i) => i.id === `hymn|${_id}`);
    expect(item.kind).toBe("hymn-number-title");
    expect((await db.collection("songs").findOne({ _id })).title).toBe(
      "Wonderful Merciful Savior",
    );
    expect(
      await db
        .collection("songs")
        .countDocuments({ title: "Morning Has Broken" }),
    ).toBe(0);
  });

  it("copies a pick's link onto a song that has none", async () => {
    await run(DECIDED);
    const s = await db.collection("songs").findOne({ _id: ids.shine });
    expect(s.songSelectLink).toBe("https://songselect.example/shine");
  });

  it("lists a pick linked to a differently titled song", async () => {
    const result = await run(DECIDED);
    expect(result.resolvedTitles).toEqual(
      expect.arrayContaining([
        {
          where: "1/19/25 song_0",
          from: "Blessed Assurance",
          to: "Blessed Assurance, Jesus Is Mine!",
        },
      ]),
    );
  });

  it("reads song_1..song_3 by order when they match the shown lines", async () => {
    const picks = [shine(), hymn("Amazing Grace", "cranberry", "779")];
    await db
      .collection("serviceDetails")
      .insertOne(orderOfWorship("3/8/26", picks));
    await db.collection("service_songs").insertOne({
      date: "3/8/26",
      selections: { song_1: picks[0], song_2: picks[1] },
      liturgical: {},
      updatedBy: "tester",
    });
    const result = await run(DECIDED);
    expect(result.failures).toEqual([]);
    expect(result.counts.servicesReadByOrder).toBe(1);
    const ss = await db.collection("service_songs").findOne({ date: "3/8/26" });
    expect(ss.unplaced).toEqual([]);
    const sd = await db
      .collection("serviceDetails")
      .findOne({ date: "3/8/26" });
    const lines = sd.elements.filter((e) => e.type === "song_hymn");
    expect(ss.picks[lines[0].id].songId).toBe(String(ids.shine));
    expect(ss.picks[lines[1].id].songId).toBe(String(ids.grace));
  });
});

// One test per decision kind: what the keeper decides is what happens.
describe("keeper decisions", () => {
  const addService = async (date, picks) => {
    await db
      .collection("serviceDetails")
      .insertOne(orderOfWorship(date, picks));
    await db.collection("service_songs").insertOne({
      date,
      selections: selections(picks),
      liturgical: {},
      updatedBy: "tester",
    });
  };
  const contemporary = (title, notes = "") => ({
    ...shine(notes),
    title,
    author: "Matt Redman",
    sheetMusic: "",
  });

  it("merge: one song left, both songs' notes and history kept", async () => {
    const a = new ObjectId();
    const b = new ObjectId();
    const seedPair = async () => {
      await db.collection("songs").insertMany([
        song(a, {
          title: "10,000 Reasons",
          type: "contemporary",
          author: "Matt Redman",
          notes: "start soft",
        }),
        song(b, {
          title: "10,000 reasons",
          type: "contemporary",
          author: "Matt Redman",
          notes: "key of G",
        }),
      ]);
      await addService("2/1/26", [contemporary("10,000 Reasons", "pick note")]);
      await addService("2/8/26", [contemporary("10,000 reasons")]);
      const use = (d) => [{ dateUsed: day(d), service: "", addedBy: "" }];
      await db.collection("song_usage").insertMany([
        { title: "10,000 Reasons", type: "contemporary", uses: use("2/1/26") },
        { title: "10,000 reasons", type: "contemporary", uses: use("2/8/26") },
      ]);
    };
    await seedPair();
    const id = `merge|${[String(a), String(b)].sort().join(",")}`;
    const first = await run(DECIDED);
    expect(first.keeperList.find((i) => i.id === id)).toBeTruthy();

    await db.dropDatabase();
    await seed(db);
    await seedPair();
    const result = await run({ ...DECIDED, [id]: { choice: "merge" } });
    expect(result.failures).toEqual([]);
    const left = await db
      .collection("songs")
      .find({ _id: { $in: [a, b] } })
      .toArray();
    expect(left).toHaveLength(1);
    expect(left[0].notes).toContain("start soft");
    expect(left[0].notes).toContain("key of G");
    expect(left[0].usageCount).toBe(2);
    const usage = await db
      .collection("song_usage")
      .findOne({ songId: left[0]._id });
    expect(usage.uses.map((u) => u.dateUsed)).toEqual([
      day("2/1/26"),
      day("2/8/26"),
    ]);
    const ss = await db.collection("service_songs").findOne({ date: "2/1/26" });
    expect(Object.values(ss.picks)[0]).toMatchObject({
      songId: String(left[0]._id),
      notes: "pick note",
    });
  });

  it("merge: a target that is not one of the songs is an invalid decision; a member target is used", async () => {
    const a = new ObjectId();
    const b = new ObjectId();
    const seedPair = async () => {
      await db.collection("songs").insertMany([
        song(a, {
          title: "10,000 Reasons",
          type: "contemporary",
          author: "Matt Redman",
        }),
        song(b, {
          title: "10,000 reasons",
          type: "contemporary",
          author: "Matt Redman",
        }),
      ]);
    };
    await seedPair();
    const id = `merge|${[String(a), String(b)].sort().join(",")}`;
    const bad = { ...DECIDED, [id]: { choice: "merge", target: "nope" } };
    const result = await run(bad);
    expect(result.invalidDecisions).toContain(id);
    expect(undecidedItems(result.keeperList, bad).map((i) => i.id)).toContain(
      id,
    );
    expect(
      await db.collection("songs").countDocuments({ _id: { $in: [a, b] } }),
    ).toBe(2);

    await db.dropDatabase();
    await seed(db);
    await seedPair();
    const good = await run({
      ...DECIDED,
      [id]: { choice: "merge", target: String(b) },
    });
    expect(good.invalidDecisions).toEqual([]);
    const left = await db
      .collection("songs")
      .find({ _id: { $in: [a, b] } })
      .toArray();
    expect(left.map((s) => String(s._id))).toEqual([String(b)]);
  });

  it("tune-suffix: the keeper's titles are used when a tune is missing", async () => {
    const rows = [
      ...HYMNALS,
      { number: "10", title: "Test Hymn Alpha", tune: "", book: "green" },
      { number: "11", title: "Test Hymn Alpha", tune: "", book: "green" },
    ];
    const titles = {
      10: "Test Hymn Alpha (First)",
      11: "Test Hymn Alpha (Second)",
    };
    const result = await runConversion(db, {
      client: mongo.client,
      hymnals: rows,
      decisions: {
        ...DECIDED,
        "tune|green|testhymnalpha": { choice: "titles", titles },
      },
    });
    expect(result.failures).toEqual([]);
    expect((await songByNumber("green", "10")).title).toBe(titles[10]);
    expect((await songByNumber("green", "11")).title).toBe(titles[11]);
  });

  it("create: a pick with no candidate becomes a new song", async () => {
    await addService("3/1/26", [contemporary("A Brand New Test Song")]);
    const id = "pick|3/1/26|song_0";
    const result = await run({ ...DECIDED, [id]: { choice: "create" } });
    expect(result.keeperList.find((i) => i.id === id).proposal.reason).toBe(
      "no candidate song",
    );
    expect(result.failures).toEqual([]);
    const created = await db
      .collection("songs")
      .findOne({ title: "A Brand New Test Song" });
    expect(created.identity).toEqual(["c|t|abrandnewtestsong"]);
    const ss = await db.collection("service_songs").findOne({ date: "3/1/26" });
    expect(Object.values(ss.picks)[0].songId).toBe(String(created._id));
  });

  it("link: a differing pick link replaces the song's only when decided", async () => {
    await db
      .collection("songs")
      .updateOne(
        { _id: ids.shine },
        { $set: { songSelectLink: "https://songselect.example/old" } },
      );
    const id = `link|${ids.shine}|songSelectLink`;
    const undecided = await run(DECIDED);
    expect(undecided.keeperList.find((i) => i.id === id)).toBeTruthy();
    expect(
      (await db.collection("songs").findOne({ _id: ids.shine })).songSelectLink,
    ).toBe("https://songselect.example/old");

    await db.dropDatabase();
    await seed(db);
    await db
      .collection("songs")
      .updateOne(
        { _id: ids.shine },
        { $set: { songSelectLink: "https://songselect.example/old" } },
      );
    await run({
      ...DECIDED,
      [id]: { choice: "link", link: "https://songselect.example/shine" },
    });
    expect(
      (await db.collection("songs").findOne({ _id: ids.shine })).songSelectLink,
    ).toBe("https://songselect.example/shine");
  });

  it("contemporary: a hymn filed under a wrong number becomes contemporary", async () => {
    const _id = new ObjectId();
    await db.collection("songs").insertOne(
      song(_id, {
        title: "Wonderful Merciful Savior",
        type: "hymn",
        hymnal: "cranberry",
        number: "556",
      }),
    );
    const rows = [
      ...HYMNALS,
      { number: "556", title: "Morning Has Broken", book: "cranberry" },
    ];
    const result = await runConversion(db, {
      client: mongo.client,
      hymnals: rows,
      decisions: { ...DECIDED, [`hymn|${_id}`]: { choice: "contemporary" } },
    });
    expect(result.failures).toEqual([]);
    const s = await db.collection("songs").findOne({ _id });
    expect(s.type).toBe("contemporary");
    expect(s.title).toBe("Wonderful Merciful Savior");
    expect(s.hymnal).toBeUndefined();
    expect(s.number).toBeUndefined();
    expect(s.identity).toEqual(["c|t|wonderfulmercifulsavior"]);
    // the hymnal's own #556 is still loaded
    const row = await db
      .collection("songs")
      .findOne({ hymnal: "cranberry", number: "556" });
    expect(row.title).toBe("Morning Has Broken");
  });

  it("create: the keeper can file a new song under Other hymnal", async () => {
    await addService("3/1/26", [
      { ...hymn("Test Gospel Hymn", "", ""), number: "" },
    ]);
    const id = "pick|3/1/26|song_0";
    const result = await run({
      ...DECIDED,
      [id]: { choice: "create", hymnal: "other" },
    });
    expect(result.failures).toEqual([]);
    const created = await db
      .collection("songs")
      .findOne({ title: "Test Gospel Hymn" });
    expect(created.type).toBe("hymn");
    expect(created.hymnal).toBe("Other");
    const ss = await db.collection("service_songs").findOne({ date: "3/1/26" });
    expect(Object.values(ss.picks)[0].songId).toBe(String(created._id));
  });

  it("create: the keeper can make a new song contemporary", async () => {
    await addService("3/1/26", [
      hymn("Test Misfiled Song", "cranberry", "634"),
    ]);
    const id = "pick|3/1/26|song_0";
    const result = await run({
      ...DECIDED,
      [id]: { choice: "create", type: "contemporary" },
    });
    expect(result.failures).toEqual([]);
    const created = await db
      .collection("songs")
      .findOne({ title: "Test Misfiled Song" });
    expect(created.type).toBe("contemporary");
    expect(created.number).toBeUndefined();
  });

  it("matches a hymn typed by its first line and keeps the first line", async () => {
    const _id = new ObjectId();
    await db.collection("songs").insertOne(
      song(_id, {
        title: "O Lord My God, When I in Awesome Wonder",
        type: "hymn",
        hymnal: "cranberry",
        number: "856",
      }),
    );
    const rows = [
      ...HYMNALS,
      {
        number: "856",
        title: "How Great Thou Art",
        firstLine: "O Lord My God, When I in Awesome Wonder",
        book: "cranberry",
      },
      {
        number: "857",
        title: "Test Printed Title",
        firstLine: "Test First Line of the Hymn",
        book: "cranberry",
      },
    ];
    const result = await runConversion(db, {
      client: mongo.client,
      hymnals: rows,
      decisions: DECIDED,
    });
    expect(result.failures).toEqual([]);
    expect(result.keeperList.find((i) => i.id === `hymn|${_id}`)).toBeFalsy();
    const s = await db.collection("songs").findOne({ _id });
    expect(s.title).toBe("How Great Thou Art");
    expect(s.firstLine).toBe("O Lord My God, When I in Awesome Wonder");
    expect(s.firstLineKey).toBe("olordmygodwheniinawesomewonder");
    const loaded = await db
      .collection("songs")
      .findOne({ hymnal: "cranberry", number: "857" });
    expect(loaded.title).toBe("Test Printed Title");
    expect(loaded.firstLine).toBe("Test First Line of the Hymn");
    expect(loaded.firstLineKey).toBe("testfirstlineofthehymn");
  });

  it("hymn-not-in-books: the keeper's hymnal is recorded", async () => {
    const _id = new ObjectId();
    await db
      .collection("songs")
      .insertOne(
        song(_id, { title: "Test Old Hymn", type: "hymn", hymnal: "" }),
      );
    const result = await run({
      ...DECIDED,
      [`hymn|${_id}`]: { choice: "hymnal", hymnal: "hymns of glory" },
    });
    expect(result.keeperList.find((i) => i.id === `hymn|${_id}`).kind).toBe(
      "hymn-not-in-books",
    );
    const s = await db.collection("songs").findOne({ _id });
    expect(s.hymnal).toBe("Hymns of Glory");
    expect(s.identity).toEqual(["h|hymnsofglory|t|testoldhymn"]);
  });
});
