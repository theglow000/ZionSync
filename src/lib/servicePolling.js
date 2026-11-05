/**
 * Background refresh of service details.
 *
 * Every open tab polls GET /api/service-details. Fetching the whole
 * collection every 30s from tabs nobody was looking at used up the
 * Vercel free-tier transfer allowance (account paused 2026-11-03), so
 * polls fetch only the years on screen and skip hidden tabs.
 */
export const SERVICE_DETAILS_POLL_MS = 120000;

// The viewed year plus the next one, so late-December planning of
// January services still refreshes.
export function serviceDetailsUrl(year) {
  const y = Number(year);
  if (!Number.isInteger(y)) return "/api/service-details";
  return `/api/service-details?years=${y},${y + 1}`;
}

/**
 * Call `fetchFn` now, every `intervalMs` while the tab is visible, and
 * immediately when a hidden tab becomes visible again. Returns cleanup.
 */
export function pollWhileVisible(
  fetchFn,
  intervalMs = SERVICE_DETAILS_POLL_MS,
) {
  const isHidden = () =>
    typeof document !== "undefined" && document.visibilityState === "hidden";

  fetchFn();
  const intervalId = setInterval(() => {
    if (!isHidden()) fetchFn();
  }, intervalMs);

  const onVisibility = () => {
    if (!isHidden()) fetchFn();
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }

  return () => {
    clearInterval(intervalId);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
  };
}
