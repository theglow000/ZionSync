import { useCallback, useEffect, useRef } from "react";

/**
 * Returns a debounced version of a function, with one timer per key.
 *
 * `keyOf(...args)` names what a call is about (a date, a date + position).
 * Quick calls for the same key collapse into the last one; calls for
 * different keys each run. With one shared timer, ticking two dates in a row
 * silently dropped the first.
 *
 * @param {Function} callback - The function to debounce (latest one is used)
 * @param {number} delay - Delay in milliseconds
 * @param {Function} [keyOf] - Key for a call; omitted = one key for all calls
 * @returns {[Function, Function]} [debounced, cancelAll]
 */
export const useDebounce = (callback, delay, keyOf) => {
  const timers = useRef(new Map());
  const latest = useRef(callback);
  const keyRef = useRef(keyOf);
  useEffect(() => {
    latest.current = callback;
    keyRef.current = keyOf;
  });

  const debouncedCallback = useCallback(
    (...args) => {
      const key = keyRef.current ? String(keyRef.current(...args)) : "";
      clearTimeout(timers.current.get(key));
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key);
          latest.current(...args);
        }, delay),
      );
    },
    [delay],
  );

  const cancel = useCallback(() => {
    for (const id of timers.current.values()) clearTimeout(id);
    timers.current.clear();
  }, []);

  return [debouncedCallback, cancel];
};

export default useDebounce;
