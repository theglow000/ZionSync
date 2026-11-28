/**
 * @jest-environment node
 *
 * The shared readings reader gives exactly what the worship card's own copy
 * gave, for every stored service (real data, outside the repo):
 *   ZIONSYNC_FIXTURE=~/zionsync-fixtures/<time> npm run test:live
 * Skipped when ZIONSYNC_FIXTURE is unset.
 */
import fs from "fs";
import path from "path";
import { BSON } from "mongodb";
import { readingSections } from "@/lib/readings";

const FIXTURE = process.env.ZIONSYNC_FIXTURE;

// The worship card's copy before it moved to src/lib/readings.js (verbatim,
// except the random fallback id, which is compared separately).
const legacyReadingSections = (serviceDetails) => {
  if (!serviceDetails?.elements) return [];
  return serviceDetails.elements
    .filter(
      (element) =>
        element.type === "reading" ||
        element.type === "message" ||
        (element.type === "liturgy" &&
          (element.content.toLowerCase().includes("reading:") ||
            element.content.toLowerCase().includes("sermon:") ||
            element.content.toLowerCase().includes("gospel:"))),
    )
    .map((element) => {
      const isSermon =
        element.type === "message" ||
        element.content.toLowerCase().includes("sermon:");
      let label = "";
      let content = element.content;
      const colonIndex = element.content.indexOf(":");
      if (colonIndex !== -1) {
        label = element.content.substring(0, colonIndex).trim();
        content = element.content.substring(colonIndex + 1).trim();
      } else {
        label = element.label || "";
      }
      return {
        id: element.id || null,
        label,
        content,
        reference: element.reference || "",
        type: element.type,
        isSermon,
      };
    });
};

(FIXTURE ? describe : describe.skip)("readings on every stored service", () => {
  const services = FIXTURE
    ? BSON.EJSON.parse(
        fs.readFileSync(path.join(FIXTURE, "serviceDetails.json"), "utf8"),
        { relaxed: false },
      ).filter((d) => d.date)
    : [];

  test("the fixture has services", () => {
    expect(services.length).toBeGreaterThan(100);
  });

  test("shared reader == the card's old copy, for every service", () => {
    const differ = services.filter((s) => {
      const now = readingSections(s.elements).map((r) => ({
        ...r,
        id: s.elements.some((e) => e.id === r.id) ? r.id : null,
      }));
      return JSON.stringify(now) !== JSON.stringify(legacyReadingSections(s));
    });
    expect(differ.map((s) => s.date)).toEqual([]);
  });

  test("every service with reading or sermon lines shows at least one", () => {
    const missing = services.filter(
      (s) =>
        (s.elements || []).some((e) =>
          ["reading", "message"].includes(e.type),
        ) && readingSections(s.elements).length === 0,
    );
    expect(missing.map((s) => s.date)).toEqual([]);
  });
});
