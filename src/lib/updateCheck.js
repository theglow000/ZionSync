/**
 * Reload open tabs onto a new release.
 *
 * A tab left open across a release keeps running the old code against the
 * new server. When someone comes back to the tab (it becomes visible, or is
 * touched after a long gap), ask the server which version is live; if it
 * differs from the one this page was built with, reload — but never while
 * an editor, dialog or typed field is open, or a song card has unsaved
 * picks. A busy page is checked again on the next return.
 */

export const IDLE_CHECK_AFTER_MS = 15 * 60 * 1000;

const unsaved = new Set();

/** Song cards report unsaved picks here so a reload never drops them. */
export function setUnsavedWork(key, isUnsaved) {
  if (isUnsaved) unsaved.add(key);
  else unsaved.delete(key);
}

/** True while a song card has picks that are not saved yet. */
export function hasUnsavedWork() {
  return unsaved.size > 0;
}

/** True while reloading would interrupt or lose someone's work. */
export function pageIsBusy() {
  if (unsaved.size) return true;
  if (typeof document === "undefined") return true;
  const active = document.activeElement;
  if (
    active &&
    (active.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName))
  )
    return true;
  return !!document.querySelector('[role="dialog"], .fixed.inset-0');
}

/** The version the server is running now, or "" if it can't be told. */
export async function fetchLiveVersion() {
  const res = await fetch("/api/version", { cache: "no-store" });
  if (!res.ok) return "";
  const data = await res.json();
  return typeof data?.version === "string" ? data.version : "";
}

/**
 * Starts watching. Returns cleanup.
 * @param {{ loadedId: string, fetchServerId?: () => Promise<string>,
 *   reload?: () => void, isBusy?: () => boolean, idleAfterMs?: number }} opts
 */
export function watchForUpdates({
  loadedId,
  fetchServerId = fetchLiveVersion,
  reload = () => window.location.reload(),
  isBusy = pageIsBusy,
  idleAfterMs = IDLE_CHECK_AFTER_MS,
}) {
  let lastActivity = Date.now();
  let checking = false;

  const check = async () => {
    if (!loadedId || checking) return;
    checking = true;
    try {
      const serverId = await fetchServerId();
      if (serverId && serverId !== loadedId && !isBusy()) reload();
    } catch {
      // Offline or server hiccup: try again on the next return
    } finally {
      checking = false;
    }
  };

  const onVisibility = () => {
    if (document.visibilityState === "hidden") return;
    lastActivity = Date.now();
    check();
  };
  const onActivity = () => {
    const wasIdle = Date.now() - lastActivity > idleAfterMs;
    lastActivity = Date.now();
    if (wasIdle) check();
  };

  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pointerdown", onActivity, { passive: true });
  window.addEventListener("keydown", onActivity);

  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pointerdown", onActivity);
    window.removeEventListener("keydown", onActivity);
  };
}
