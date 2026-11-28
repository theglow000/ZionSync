/**
 * The readings and sermon shown at the top of the worship card, on phone and
 * computer alike. The one place that decides which order-of-worship lines
 * count as readings.
 */
const READING_WORDS = ["reading:", "sermon:", "gospel:"];

const isReadingLine = (el) =>
  el?.type === "reading" ||
  el?.type === "message" ||
  (el?.type === "liturgy" &&
    typeof el.content === "string" &&
    READING_WORDS.some((w) => el.content.toLowerCase().includes(w)));

/**
 * @param {Array} elements a service's order-of-worship lines
 * @returns {Array<{id,label,content,reference,type,isSermon}>}
 */
export function readingSections(elements) {
  if (!Array.isArray(elements)) return [];
  return elements.filter(isReadingLine).map((el, i) => {
    const text = typeof el.content === "string" ? el.content : "";
    const colon = text.indexOf(":");
    return {
      id: el.id || `reading_${i}`,
      label: colon === -1 ? el.label || "" : text.substring(0, colon).trim(),
      content: colon === -1 ? text : text.substring(colon + 1).trim(),
      reference: el.reference || "",
      type: el.type,
      isSermon: el.type === "message" || text.toLowerCase().includes("sermon:"),
    };
  });
}
