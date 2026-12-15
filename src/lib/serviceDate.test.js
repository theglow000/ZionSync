import {
  parseServiceDate,
  serviceDateKey,
  compareServiceDates,
  byServiceDate,
  formatServiceDate,
  todayServiceDate,
  isOnOrAfter,
  serviceYear,
} from "./serviceDate";

describe("parseServiceDate", () => {
  it("reads M/D/YY as a local date in the 2000s", () => {
    const d = parseServiceDate("12/27/26");
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([
      2026, 11, 27,
    ]);
    expect(d.getHours()).toBe(0);
  });

  it("reads a four-digit year (one stored record has 1/5/2025)", () => {
    const d = parseServiceDate("1/5/2025");
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2025, 0, 5]);
  });

  it.each([
    "",
    null,
    undefined,
    "2026-12-27",
    "13/1/26",
    "2/30/26",
    "0/5/26",
    "12/27",
    "a/b/c",
  ])("returns null for %p", (bad) => {
    expect(parseServiceDate(bad)).toBeNull();
  });
});

describe("serviceDateKey", () => {
  it("gives a sortable YYYY-MM-DD key", () => {
    expect(serviceDateKey("1/3/27")).toBe("2027-01-03");
    expect(serviceDateKey("12/27/26")).toBe("2026-12-27");
    expect(serviceDateKey("1/5/2025")).toBe("2025-01-05");
  });

  it("keys sort the same way the dates do, across a year change", () => {
    expect(serviceDateKey("12/27/26") < serviceDateKey("1/3/27")).toBe(true);
    expect(serviceDateKey("9/7/26") < serviceDateKey("10/4/26")).toBe(true);
  });

  it("returns null for a bad date", () => {
    expect(serviceDateKey("12/27")).toBeNull();
  });
});

describe("compareServiceDates / byServiceDate", () => {
  it("orders across a year change (text order gets this wrong)", () => {
    const dates = ["1/3/27", "12/27/26", "12/24/26", "10/4/26", "9/7/26"];
    expect([...dates].sort(compareServiceDates)).toEqual([
      "9/7/26",
      "10/4/26",
      "12/24/26",
      "12/27/26",
      "1/3/27",
    ]);
  });

  it("puts unreadable dates last instead of throwing", () => {
    expect(["junk", "1/3/27", "12/27/26"].sort(compareServiceDates)).toEqual([
      "12/27/26",
      "1/3/27",
      "junk",
    ]);
  });

  it("byServiceDate sorts records by their date field", () => {
    const rows = [{ date: "1/3/27" }, { date: "12/27/26" }];
    expect(rows.sort(byServiceDate()).map((r) => r.date)).toEqual([
      "12/27/26",
      "1/3/27",
    ]);
  });

  it("byServiceDate can sort newest first", () => {
    const rows = [{ date: "12/27/26" }, { date: "1/3/27" }];
    expect(
      rows.sort(byServiceDate({ newestFirst: true })).map((r) => r.date),
    ).toEqual(["1/3/27", "12/27/26"]);
  });
});

describe("formatServiceDate / todayServiceDate", () => {
  it("writes a Date as M/D/YY without padding", () => {
    expect(formatServiceDate(new Date(2027, 0, 3))).toBe("1/3/27");
    expect(formatServiceDate(new Date(2026, 11, 27))).toBe("12/27/26");
  });

  it("round-trips through parseServiceDate", () => {
    expect(formatServiceDate(parseServiceDate("3/8/26"))).toBe("3/8/26");
  });

  it("today is the church's (Central) day, not the UTC day", () => {
    // 7 PM Central on Christmas Eve is already Dec 25 in UTC
    expect(todayServiceDate(new Date("2026-12-25T01:00:00Z"))).toBe("12/24/26");
    expect(todayServiceDate(new Date("2027-01-03T15:00:00Z"))).toBe("1/3/27");
  });
});

describe("isOnOrAfter", () => {
  it("compares by calendar day, across a year change", () => {
    expect(isOnOrAfter("1/3/27", "12/27/26")).toBe(true);
    expect(isOnOrAfter("12/27/26", "1/3/27")).toBe(false);
    expect(isOnOrAfter("12/27/26", "12/27/26")).toBe(true);
  });

  it("an unreadable date is never on or after anything", () => {
    expect(isOnOrAfter("junk", "1/1/26")).toBe(false);
  });
});

describe("serviceYear", () => {
  it("gives the four-digit year", () => {
    expect(serviceYear("1/3/27")).toBe(2027);
    expect(serviceYear("bad")).toBeNull();
  });
});

describe("displayServiceDay", () => {
  const { displayServiceDay } = require("./serviceDate");
  const opts = { weekday: "long", month: "short", day: "numeric" };

  test("reads the M/D/YY day, whatever the stored time", () => {
    // Midnight UTC on Sunday 12/20/26 is Saturday evening in Central
    expect(
      displayServiceDay("12/20/26", "2026-12-20T00:00:00.000Z", opts),
    ).toBe("Sunday, Dec 20");
  });

  test("without a dateString, the stored time is read in Central time", () => {
    expect(displayServiceDay(undefined, "2026-12-20T18:00:00.000Z", opts)).toBe(
      "Sunday, Dec 20",
    );
    expect(displayServiceDay(undefined, "2026-12-20T03:00:00.000Z", opts)).toBe(
      "Saturday, Dec 19",
    );
  });

  test("nothing readable shows what there is", () => {
    expect(displayServiceDay("junk", null, opts)).toBe("junk");
    expect(displayServiceDay(undefined, "bad", opts)).toBe("");
  });
});

describe("churchToday", () => {
  const { churchToday } = require("./serviceDate");
  test("Saturday evening Central is still Saturday (UTC is already Sunday)", () => {
    const d = churchToday(new Date("2026-11-29T02:00:00Z")); // Sat 8 PM CST
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([
      2026, 11, 28,
    ]);
  });
});
