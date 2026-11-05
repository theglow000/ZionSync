import { pollWhileVisible, serviceDetailsUrl } from "./servicePolling";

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
