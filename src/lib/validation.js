import { z } from "zod";

// Song fields not owned by prepareSong (title, type, hymnal, number, author
// and links are cleaned and checked there).
const songExtrasSchema = z.object({
  notes: z
    .string()
    .max(1000, "Notes must be less than 1000 characters")
    .optional(),
  songOrder: z
    .string()
    .max(500, "Song order must be less than 500 characters")
    .optional(),
  seasonalTags: z.array(z.string()).optional(),
  seasonalTagsConfidence: z
    .record(z.string(), z.number().min(0).max(1))
    .optional(),
});

// zod 4 lists problems on `.issues` (zod 3's `.errors` is gone; reading it
// threw, so bad input answered 500 instead of 400).
export function formatIssues(error) {
  const issues = error?.issues;
  if (!Array.isArray(issues) || issues.length === 0) {
    return [error?.message || "Validation failed"];
  }
  return issues.map((issue) =>
    issue.path?.length
      ? `${issue.path.join(".")}: ${issue.message}`
      : issue.message,
  );
}

export function validateSongExtras(data) {
  const result = songExtrasSchema.safeParse(data || {});
  if (result.success) return { success: true, errors: null };
  return {
    success: false,
    errors: formatIssues(result.error),
  };
}

// Query parameter validation schemas
export const songQuerySchema = z.object({
  recent: z
    .string()
    .optional()
    .transform((val) => val === "true"),
  months: z
    .string()
    .optional()
    .transform((val) => {
      const num = parseInt(val || "3");
      return isNaN(num) ? 3 : Math.max(1, Math.min(num, 24)); // Limit between 1-24 months
    }),
});

export const suggestionQuerySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((val) => {
      const num = parseInt(val || "10");
      return isNaN(num) ? 10 : Math.max(1, Math.min(num, 100)); // Limit between 1-100
    }),
  unusedMonths: z
    .string()
    .optional()
    .transform((val) => {
      const num = parseInt(val || "6");
      return isNaN(num) ? 6 : Math.max(1, Math.min(num, 24)); // Limit between 1-24 months
    }),
  type: z.string().optional().default("all"),
  season: z.string().optional(),
  refresh: z
    .string()
    .optional()
    .transform((val) => val === "true"),
});

// Song usage validation schema for the existing API format
export const songUsageSchema = z.object({
  title: z
    .string()
    .min(1, "Title is required")
    .max(200, "Title must be less than 200 characters"),
  date: z
    .string()
    .regex(/^\d{1,2}\/\d{1,2}\/\d{2}$/, "Date must be in MM/DD/YY format"),
  service: z
    .string()
    .max(100, "Service name must be less than 100 characters")
    .optional()
    .default(""),
  addedBy: z
    .string()
    .max(100, "Added by must be less than 100 characters")
    .optional()
    .default(""),
  type: z.string().optional(),
  number: z.string().optional(),
  hymnal: z.string().optional(),
  author: z.string().optional(),
  hymnaryLink: z.string().url().optional().or(z.literal("")),
  songSelectLink: z.string().url().optional().or(z.literal("")),
  youtubeLink: z.string().url().optional().or(z.literal("")),
  notes: z
    .string()
    .max(500, "Notes must be less than 500 characters")
    .optional()
    .default(""),
});

// Validation helper functions
export function validateQueryParams(schema, params) {
  try {
    return {
      success: true,
      data: schema.parse(params),
      errors: null,
    };
  } catch (error) {
    return {
      success: false,
      data: null,
      errors: formatIssues(error),
    };
  }
}

export function createValidationResponse(errors, status = 400) {
  return new Response(
    JSON.stringify({
      error: "Validation failed",
      details: errors,
    }),
    {
      status,
      headers: { "Content-Type": "application/json" },
    },
  );
}
