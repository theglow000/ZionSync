import { renderHook, act } from "@testing-library/react";
import { useDebounce } from "./useDebounce";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("two quick ticks on different dates both run", () => {
  const fn = jest.fn();
  const { result } = renderHook(() => useDebounce(fn, 300, (date) => date));
  act(() => {
    result.current[0]("12/20/26");
    result.current[0]("12/27/26");
    jest.advanceTimersByTime(300);
  });
  expect(fn.mock.calls).toEqual([["12/20/26"], ["12/27/26"]]);
});

test("quick calls for the same key collapse into the last", () => {
  const fn = jest.fn();
  const { result } = renderHook(() => useDebounce(fn, 300, (date) => date));
  act(() => {
    result.current[0]("12/20/26", "Ann");
    result.current[0]("12/20/26", "Bob");
    jest.advanceTimersByTime(300);
  });
  expect(fn.mock.calls).toEqual([["12/20/26", "Bob"]]);
});

test("without a key every call shares one timer", () => {
  const fn = jest.fn();
  const { result } = renderHook(() => useDebounce(fn, 300));
  act(() => {
    result.current[0]("a");
    result.current[0]("b");
    jest.advanceTimersByTime(300);
  });
  expect(fn.mock.calls).toEqual([["b"]]);
});

test("cancel stops every pending call", () => {
  const fn = jest.fn();
  const { result } = renderHook(() => useDebounce(fn, 300, (d) => d));
  act(() => {
    result.current[0]("a");
    result.current[0]("b");
    result.current[1]();
    jest.advanceTimersByTime(300);
  });
  expect(fn).not.toHaveBeenCalled();
});

test("the latest callback runs, not the one from the first render", () => {
  const first = jest.fn();
  const second = jest.fn();
  const { result, rerender } = renderHook(
    ({ cb }) => useDebounce(cb, 300, (d) => d),
    { initialProps: { cb: first } },
  );
  act(() => result.current[0]("a"));
  rerender({ cb: second });
  act(() => jest.advanceTimersByTime(300));
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledWith("a");
});
