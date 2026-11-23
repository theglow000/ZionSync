/**
 * @jest-environment node
 */
import { ObjectId } from "mongodb";
import { startMemoryMongo } from "@/tests/helpers/memoryMongo";

let mockMongo;
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: { db: () => mockMongo.db },
}));
import { GET as comfort } from "./congregation-comfort/route";
import { GET as newSongs } from "./new-songs/route";
import { GET as check } from "./check/route";
import { GET as transition } from "../liturgical/seasonal-transition/route";

// Two songs with the same title: only the used one has history.
const used = new ObjectId();
const twin = new ObjectId();
const recent = new Date(Date.now() - 7 * 86400000);

beforeAll(async () => {
  mockMongo = await startMemoryMongo();
  const db = mockMongo.db;
  const all = [
    "Advent",
    "Christmas",
    "Epiphany",
    "Lent",
    "Easter",
    "Pentecost",
    "Ordinary Time",
  ];
  await db.collection("songs").insertMany([
    {
      _id: used,
      title: "Same Title",
      type: "hymn",
      seasonalTags: all,
      created: recent,
    },
    {
      _id: twin,
      title: "Same Title",
      type: "contemporary",
      seasonalTags: all,
      created: recent,
    },
  ]);
  await db.collection("song_usage").insertOne({
    songId: used,
    title: "Same Title",
    type: "hymn",
    uses: [1, 2, 3].map((d) => ({
      dateUsed: new Date(Date.now() - d * 86400000),
    })),
  });
}, 120000);
afterAll(async () => {
  await mockMongo.stop();
});

const req = (path) => new Request(`http://localhost/api/${path}`);
const byId = (list) => Object.fromEntries(list.map((s) => [String(s._id), s]));

test("congregation-comfort counts uses by song id", async () => {
  const body = await (
    await comfort(req("song-usage/congregation-comfort"))
  ).json();
  const songs = byId([
    ...body.groups.high,
    ...body.groups.learning,
    ...body.groups.low,
    ...body.groups.unknown,
  ]);
  expect(songs[String(used)].usageCount).toBe(3);
  expect(songs[String(twin)].usageCount).toBe(0);
});

test("new-songs counts uses by song id", async () => {
  const body = await (await newSongs(req("song-usage/new-songs"))).json();
  const songs = byId(body.newSongs);
  expect(songs[String(used)].usageCount).toBe(3);
  expect(songs[String(twin)].usageCount).toBe(0);
});

test("new-songs leaves out songs pre-loaded from a hymnal, used or not", async () => {
  const preloaded = new ObjectId();
  const preloadedUsed = new ObjectId();
  const songs = mockMongo.db.collection("songs");
  await songs.insertMany([
    {
      _id: preloaded,
      title: "Preloaded Hymn",
      type: "hymn",
      source: "cranberry",
      usageCount: 0,
      created: new Date(),
    },
    {
      _id: preloadedUsed,
      title: "Preloaded Sung Hymn",
      type: "hymn",
      source: "green",
      usageCount: 2,
      created: new Date(),
    },
  ]);
  try {
    const body = await (await newSongs(req("song-usage/new-songs"))).json();
    const ids = body.newSongs.map((s) => String(s._id));
    expect(ids).toContain(String(used));
    expect(ids).not.toContain(String(preloaded));
    expect(ids).not.toContain(String(preloadedUsed));
  } finally {
    await songs.deleteMany({ _id: { $in: [preloaded, preloadedUsed] } });
  }
});

test("check looks up history by songId", async () => {
  const d = new Date(Date.now() - 86400000);
  const date = `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`;
  const ask = async (id) =>
    (await check(req(`song-usage/check?songId=${id}&date=${date}`))).json();
  expect((await ask(used)).exists).toBe(true);
  expect((await ask(twin)).exists).toBe(false);
  expect(
    (await check(req(`song-usage/check?title=x&date=${date}`))).status,
  ).toBe(400);
});

test("seasonal-transition comfort follows song id", async () => {
  const body = await (await transition()).json();
  const practice = byId(body.songsNeedingPractice);
  expect(practice[String(used)].comfortScore).toBe(3);
  expect(practice[String(twin)]).toBeUndefined();
});
