import {
  validateSongExtras,
  validateQueryParams,
  songUsageSchema,
  formatIssues,
} from "./validation";

describe("validation reads zod 4 issues", () => {
  test("bad song extras give a 400-style list, not a crash", () => {
    const result = validateSongExtras({ notes: "x".repeat(1001) });
    expect(result.success).toBe(false);
    expect(result.errors).toEqual([
      "notes: Notes must be less than 1000 characters",
    ]);
  });

  test("good song extras pass", () => {
    expect(validateSongExtras({ notes: "ok" })).toEqual({
      success: true,
      errors: null,
    });
  });

  test("validateQueryParams lists each problem", () => {
    const result = validateQueryParams(songUsageSchema, {
      title: "",
      date: "2026-12-20",
    });
    expect(result.success).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        "title: Title is required",
        "date: Date must be in MM/DD/YY format",
      ]),
    );
  });

  test("formatIssues falls back to the message", () => {
    expect(formatIssues(new Error("boom"))).toEqual(["boom"]);
    expect(formatIssues(undefined)).toEqual(["Validation failed"]);
  });
});
