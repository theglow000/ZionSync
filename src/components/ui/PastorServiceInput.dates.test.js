import { getSundayInfo, getDefaultServiceType } from "./PastorServiceInput.jsx";

jest.mock("../../lib/api-utils", () => ({ fetchWithTimeout: jest.fn() }));

describe("pastor editor dates use the service's real year", () => {
  test("1/4/26 is the first Sunday of January 2026 (a Saturday in 2025)", () => {
    const info = getSundayInfo("1/4/26");
    expect(info.isSunday).toBe(true);
    expect(info.sundayNumber).toBe(1);
    expect(info.formattedDate).toBe("January 4th, 2026");
    expect(getDefaultServiceType("1/4/26")).toBe("communion");
  });

  test("1/17/27 is the third Sunday of January 2027: potluck", () => {
    expect(getSundayInfo("1/17/27").formattedDate).toBe("January 17th, 2027");
    expect(getDefaultServiceType("1/17/27")).toBe("communion_potluck");
  });

  test("a weekday service (Christmas Eve 2026, a Thursday) is not a Sunday", () => {
    expect(getSundayInfo("12/24/26").isSunday).toBe(false);
    expect(getDefaultServiceType("12/24/26")).toBe("no_communion");
  });
});

test("an unreadable date does not crash the editor header", () => {
  expect(getSundayInfo("bad").isSunday).toBe(false);
  expect(getDefaultServiceType("bad")).toBe("no_communion");
});
