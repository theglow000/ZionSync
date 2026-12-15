/**
 * The one place that reads, compares and sorts service dates.
 *
 * Every record is identified by a "M/D/YY" string ("12/27/26"). As text
 * those sort wrongly ("12/27/26" > "1/3/27"), so nothing compares or sorts
 * them directly: go through these helpers, or through the stored
 * `sortDate` key ("YYYY-MM-DD") when the database must filter or sort.
 */

const PATTERN = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/;

function parts(str) {
  if (typeof str !== "string") return null;
  const match = PATTERN.exec(str.trim());
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const year =
    match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
  const probe = new Date(year, month - 1, day);
  if (probe.getMonth() !== month - 1 || probe.getDate() !== day) return null;
  return { year, month, day };
}

/** "M/D/YY" -> local Date at midnight, or null if unreadable. */
export function parseServiceDate(str) {
  const p = parts(str);
  return p ? new Date(p.year, p.month - 1, p.day) : null;
}

/** "M/D/YY" -> "YYYY-MM-DD" (sorts correctly as text), or null. */
export function serviceDateKey(str) {
  const p = parts(str);
  if (!p) return null;
  const pad = (n) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Four-digit year of a "M/D/YY" date, or null. */
export function serviceYear(str) {
  const p = parts(str);
  return p ? p.year : null;
}

/** Sort comparator for "M/D/YY" strings; unreadable dates go last. */
export function compareServiceDates(a, b) {
  const ka = serviceDateKey(a);
  const kb = serviceDateKey(b);
  if (ka === kb) return 0;
  if (ka === null) return 1;
  if (kb === null) return -1;
  return ka < kb ? -1 : 1;
}

/** Comparator for records with a date field: rows.sort(byServiceDate()). */
export function byServiceDate({ field = "date", newestFirst = false } = {}) {
  return (a, b) => {
    const order = compareServiceDates(a?.[field], b?.[field]);
    return newestFirst ? -order : order;
  };
}

/** Date -> "M/D/YY" (local calendar day, no padding). */
export function formatServiceDate(date) {
  return `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear() % 100}`;
}

// The church's time zone. "Today" is the church's calendar day wherever the
// code runs: Vercel runs in UTC, which turns over at 6 PM Central and would
// drop that evening's service (e.g. Christmas Eve) from upcoming lists.
export const CHURCH_TIME_ZONE = "America/Chicago";

/** Today in the church's time zone, as "M/D/YY". */
export function todayServiceDate(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: CHURCH_TIME_ZONE,
      year: "2-digit",
      month: "numeric",
      day: "numeric",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${Number(parts.month)}/${Number(parts.day)}/${Number(parts.year)}`;
}

/**
 * A service's calendar day for display. Reads the "M/D/YY" dateString when
 * there is one; otherwise formats the stored timestamp in the church's time
 * zone. (A stored midnight-UTC Sunday shown in the browser's own zone read
 * as Saturday.)
 */
export function displayServiceDay(dateString, storedDate, options) {
  const day = parseServiceDate(dateString);
  if (day) return day.toLocaleDateString("en-US", options);
  const stored = storedDate ? new Date(storedDate) : null;
  if (!stored || Number.isNaN(stored.getTime())) return dateString || "";
  return stored.toLocaleDateString("en-US", {
    ...options,
    timeZone: CHURCH_TIME_ZONE,
  });
}

/** Today in the church's time zone, as a local-midnight Date. */
export function churchToday(now = new Date()) {
  return parseServiceDate(todayServiceDate(now));
}

/** True when date `a` falls on or after date `b` (false if either is unreadable). */
export function isOnOrAfter(a, b) {
  const ka = serviceDateKey(a);
  const kb = serviceDateKey(b);
  return ka !== null && kb !== null && ka >= kb;
}
