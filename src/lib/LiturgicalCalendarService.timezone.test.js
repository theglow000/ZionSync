/**
 * Runs with the browser's time zone set to US Central (where the church is):
 * a "YYYY-MM-DD" string read by new Date() is UTC midnight, which is the
 * evening before in Central time.
 */
const originalTz = process.env.TZ;
process.env.TZ = "America/Chicago";
afterAll(() => {
  process.env.TZ = originalTz;
});

const {
  getLiturgicalInfoForService,
  getSeasonForDate,
  getCurrentSeason,
} = require("./LiturgicalCalendarService");

describe("season for a service date, on US time", () => {
  test("Advent 1 2026 (11/29/26) on the phone card is Advent", () => {
    expect(getLiturgicalInfoForService("11/29/26").season).toBe("ADVENT");
  });

  test("Ash Wednesday 2027 (2/10/27) is Lent", () => {
    expect(getSeasonForDate("2027-02-10")).toBe("LENT");
  });

  test("the phone card's lookup does not leave a wrong season for the computer view", () => {
    getLiturgicalInfoForService("11/28/27"); // Advent 1 2027
    expect(getCurrentSeason(new Date(2027, 10, 28))).toBe("ADVENT");
  });
});
