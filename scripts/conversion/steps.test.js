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
const run = (decisions = {}) =>
  runConversion(db, { client: mongo.client, hymnals: HYMNALS, decisions });

const songByNumber = (hymnal, number) =>
  db.collection("songs").findOne({ type: "hymn", hymnal, number });

describe("runConversion", () => {
  it("splits My Hope #596/#597 into two tune-suffixed songs counted 1 and 2", async () => {
    await run({
      [GRACE_ITEM]: { choice: "song", hymnal: "green", number: "448" },
    });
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
    const result = await run({
      [GRACE_ITEM]: { choice: "song", hymnal: "green", number: "448" },
    });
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
    expect(undecidedItems(result.keeperList, {})).toHaveLength(1);
    expect(
      undecidedItems(result.keeperList, {
        [GRACE_ITEM]: { choice: "song", hymnal: "green", number: "448" },
      }),
    ).toHaveLength(0);
  });

  it("gives two lines that shared a legacy id two ids, each keeping its own pick", async () => {
    await run({
      [GRACE_ITEM]: { choice: "song", hymnal: "green", number: "448" },
    });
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
    const result = await run({
      [GRACE_ITEM]: { choice: "song", hymnal: "green", number: "448" },
    });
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
    await run({
      [GRACE_ITEM]: { choice: "song", hymnal: "green", number: "448" },
    });
    const s = await db.collection("songs").findOne({ _id: ids.shine });
    expect(s.songSelectLink).toBe("https://songselect.example/shine");
  });
});
