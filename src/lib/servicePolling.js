/**
 * Background refresh of service details.
 *
 * Every open tab polls GET /api/service-details. Fetching the whole
 * collection every 30s from tabs nobody was looking at used up the
 * Vercel free-tier transfer allowance (account paused 2026-11-03), so
 * polls fetch only the years on screen and skip hidden or idle tabs.
 */
export const SERVICE_DETAILS_POLL_MS = 120000;

// A tab with no mouse/keyboard/touch activity for this long stops polling
// until someone interacts with it again.
export const IDLE_AFTER_MS = 15 * 60 * 1000;

const ACTIVITY_EVENTS = [
  "pointerdown",
  "pointermove",
  "keydown",
  "touchstart",
  "scroll",
  "wheel",
];

// The viewed year plus the next one, so late-December planning of
// January services still refreshes.
export function serviceDetailsUrl(year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2000) return "/api/service-details";
  return `/api/service-details?years=${y},${y + 1}`;
}

/**
 * Call `fetchFn` now, then every `intervalMs` while the tab is visible and
 * someone has used it within `idleAfterMs`. Returning to a hidden tab or
 * touching an idle one fetches immediately. Returns cleanup.
 */
export function pollWhileVisible(
  fetchFn,
  intervalMs = SERVICE_DETAILS_POLL_MS,
  idleAfterMs = IDLE_AFTER_MS,
) {
  const hasDocument = typeof document !== "undefined";
  const isHidden = () => hasDocument && document.visibilityState === "hidden";
  let lastActivity = Date.now();
  const isIdle = () => Date.now() - lastActivity > idleAfterMs;

  fetchFn();
  const intervalId = setInterval(() => {
    if (!isHidden() && !isIdle()) fetchFn();
  }, intervalMs);

  const onActivity = () => {
    const wasIdle = isIdle();
    lastActivity = Date.now();
    if (wasIdle) fetchFn();
  };
  const onVisibility = () => {
    if (isHidden()) return;
    lastActivity = Date.now();
    fetchFn();
  };

  if (hasDocument) {
    document.addEventListener("visibilitychange", onVisibility);
    ACTIVITY_EVENTS.forEach((e) =>
      window.addEventListener(e, onActivity, { passive: true }),
    );
  }

  return () => {
    clearInterval(intervalId);
    if (hasDocument) {
      document.removeEventListener("visibilitychange", onVisibility);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
    }
  };
}

/**
 * The refreshed list as date-keyed state. The server's copy wins outright
 * (a service deleted or a line removed elsewhere disappears here too); a
 * response that is not a list keeps what is on screen.
 */
export function serviceDetailsByDate(data, previous) {
  if (!Array.isArray(data)) return previous;
  const byDate = {};
  for (const detail of data) if (detail?.date) byDate[detail.date] = detail;
  return byDate;
}
