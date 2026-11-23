import {
  MAIN_HYMNALS,
  titleKey,
  cleanTitle,
  normalizeHymnNumber,
  hymnalLabel,
  withArtistSuffix,
  identityKeys,
  prepareSong,
} from "./songIdentity";

describe("cleanTitle", () => {
  it.each([
    [
      "  amazing   grace, how sweet the sound ",
      "Amazing Grace, How Sweet the Sound",
    ],
    ["on eagle’s wings", "On Eagle's Wings"],
    ["o come, all ye faithful", "O Come, All Ye Faithful"],
    ["i can only imagine (MercyMe)", "I Can Only Imagine (MercyMe)"],
    ["10,000 reasons (bless the lord)", "10,000 Reasons (Bless the Lord)"],
    ["lord of all hopefulness", "Lord of All Hopefulness"],
    ["god-given grace", "God-Given Grace"],
    ["how great: the love of", "How Great: The Love Of"],
    ["a mighty fortress — is our god", "A Mighty Fortress — Is Our God"],
    [
      "people, look east. the time is near",
      "People, Look East. The Time Is Near",
    ],
    ["hark! the herald angels sing", "Hark! The Herald Angels Sing"],
    ["jesus, come! for we invite you", "Jesus, Come! For We Invite You"],
    ["who is he? a child", "Who Is He? A Child"],
    ['he said, "go." and they went', 'He Said, "Go." And They Went'],
    ["the 10th psalm of joy", "The 10th Psalm of Joy"],
    ["21st century hymn", "21st Century Hymn"],
    ["psalm (23rd)", "Psalm (23rd)"],
  ])("%s", (raw, want) => expect(cleanTitle(raw)).toBe(want));
});

describe("identity helpers", () => {
  it("builds keys and numbers", () => {
    expect(MAIN_HYMNALS.map((h) => h.id)).toEqual([
      "cranberry",
      "green",
      "blue",
    ]);
    expect(titleKey("Shine, Jesus, Shine!")).toBe("shinejesusshine");
    expect(normalizeHymnNumber(" #0638 ")).toBe("638");
    expect(hymnalLabel("cranberry")).toBe("Cranberry");
    expect(hymnalLabel("Lutheran Service Book")).toBe("Lutheran Service Book");
    expect(withArtistSuffix("O Holy Night", "Chris Tomlin")).toBe(
      "O Holy Night (Chris Tomlin)",
    );
  });

  it("identityKeys", () => {
    expect(
      identityKeys({
        type: "hymn",
        title: "Amazing Grace",
        hymnal: "cranberry",
        number: "779",
      }),
    ).toEqual(["h|cranberry|t|amazinggrace", "h|cranberry|n|779"]);
    expect(
      identityKeys({
        type: "hymn",
        title: "Old Rugged Cross",
        hymnal: "Lutheran Service Book",
      }),
    ).toEqual(["h|lutheranservicebook|t|oldruggedcross"]);
    expect(
      identityKeys({
        type: "contemporary",
        title: "O Holy Night (Chris Tomlin)",
      }),
    ).toEqual(["c|t|oholynightchristomlin"]);
  });
});

describe("prepareSong", () => {
  it("validates", () => {
    expect(prepareSong({ type: "hymn", title: "x", hymnal: "green" })).toEqual({
      ok: false,
      errors: ["A Green hymn needs its number"],
    });
    expect(
      prepareSong({ type: "hymn", title: "", hymnal: "green", number: "1" })
        .errors,
    ).toContain("A song needs a title");
    expect(prepareSong({ title: "x" }).errors).toContain("A song needs a type");
    expect(prepareSong({ type: "hymn", title: "x" }).errors).toContain(
      "A hymn needs its hymnal",
    );
  });

  it("cleans", () => {
    expect(
      prepareSong({
        type: "hymn",
        title: "sweet hour of prayer",
        hymnal: "lutheran service book",
      }).song,
    ).toMatchObject({
      title: "Sweet Hour of Prayer",
      hymnal: "Lutheran Service Book",
      titleKey: "sweethourofprayer",
    });
    const { song } = prepareSong({
      type: "hymn",
      title: "amazing grace",
      hymnal: "cranberry",
      number: "#0779",
      author: " J ",
      link: " x ",
    });
    expect(song).toMatchObject({
      number: "779",
      author: "J",
      identity: ["h|cranberry|t|amazinggrace", "h|cranberry|n|779"],
    });
  });
});

describe("prepareSong field hygiene", () => {
  it("contemporary drops hymn fields", () => {
    const { song } = prepareSong({
      type: "contemporary",
      title: "x",
      hymnal: "green",
      number: "4",
      tune: "T",
    });
    expect(song).not.toHaveProperty("hymnal");
    expect(song).not.toHaveProperty("number");
    expect(song).not.toHaveProperty("tune");
  });
  it("an Other-hymnal hymn without a number has no number key", () => {
    const { song } = prepareSong({
      type: "hymn",
      title: "x",
      hymnal: "Some Book",
      number: "",
    });
    expect(song).not.toHaveProperty("number");
  });
});
