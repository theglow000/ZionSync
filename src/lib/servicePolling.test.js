import {
  pollWhileVisible,
  serviceDetailsUrl,
  serviceDetailsByDate,
} from "./servicePolling";

describe("pollWhileVisible", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("stops polling an idle tab and resumes on activity", () => {
    const fetchFn = jest.fn();
    const stop = pollWhileVisible(fetchFn, 1000, 5000);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(5000); // polls while active
    expect(fetchFn).toHaveBeenCalledTimes(6);

    jest.advanceTimersByTime(10000); // idle: no polls
    expect(fetchFn).toHaveBeenCalledTimes(6);

    window.dispatchEvent(new Event("pointerdown")); // wakes immediately
    expect(fetchFn).toHaveBeenCalledTimes(7);
    jest.advanceTimersByTime(1000);
    expect(fetchFn).toHaveBeenCalledTimes(8);

    stop();
    jest.advanceTimersByTime(10000);
    expect(fetchFn).toHaveBeenCalledTimes(8);
  });

  it("does not refetch on activity while already active", () => {
    const fetchFn = jest.fn();
    const stop = pollWhileVisible(fetchFn, 1000, 5000);
    window.dispatchEvent(new Event("keydown"));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe("serviceDetailsUrl", () => {
  it("requests the viewed year and the next", () => {
    expect(serviceDetailsUrl(2026)).toBe(
      "/api/service-details?years=2026,2027",
    );
    expect(serviceDetailsUrl(null)).toBe("/api/service-details");
  });
});

describe("serviceDetailsByDate", () => {
  const prev = {
    "1/4/26": { date: "1/4/26", type: "old" },
    "1/11/26": { date: "1/11/26" },
  };

  test("the server's list replaces what is on screen, keyed by date", () => {
    const next = serviceDetailsByDate(
      [{ date: "1/4/26", type: "new" }, { _id: "modification-tracker" }],
      prev,
    );
    expect(next).toEqual({ "1/4/26": { date: "1/4/26", type: "new" } });
  });

  test("an error answer (not a list) keeps what is on screen", () => {
    expect(serviceDetailsByDate({ error: "x" }, prev)).toBe(prev);
  });
});
