import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import songSuggestionEngine from "@/lib/SongSuggestionEngine.js";
import {
  validateQueryParams,
  suggestionQuerySchema,
  createValidationResponse,
} from "@/lib/validation";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);

    // Validate query parameters
    // A missing parameter is undefined, not null (the schema's optional()
    // rejects null: "All Seasons" sends no season and got a 400)
    const param = (name) => searchParams.get(name) ?? undefined;
    const queryValidation = validateQueryParams(suggestionQuerySchema, {
      limit: param("limit"),
      unusedMonths: param("unusedMonths"),
      type: param("type"),
      season: param("season"),
      refresh: param("refresh"),
    });

    if (!queryValidation.success) {
      return createValidationResponse(queryValidation.errors);
    }

    const {
      limit,
      unusedMonths,
      type,
      season: seasonId,
      refresh: forceRefresh,
    } = queryValidation.data;

    // Connect to database
    const client = await clientPromise;
    const db = client.db("church");

    // Get all songs from the database
    const allSongs = await db.collection("songs").find({}).toArray();

    // One history doc per songId: its use count and latest use
    const usageData = await db
      .collection("song_usage")
      .aggregate([
        { $match: { songId: { $exists: true } } },
        {
          $project: {
            _id: 0,
            songId: 1,
            count: { $size: { $ifNull: ["$uses", []] } },
            lastUsed: { $max: "$uses.dateUsed" },
          },
        },
        { $sort: { count: -1 } },
      ])
      .toArray();

    // Replace the manual filtering code with the actual engine call
    const suggestions = await songSuggestionEngine.getSuggestions({
      allSongs,
      usageData: { frequency: usageData },
      currentDate: new Date().toLocaleDateString("en-US", {
        month: "numeric",
        day: "numeric",
        year: "2-digit",
      }),
      seasonId,
      unusedMonths,
      type,
      balanceTypes: true,
      limit,
      forceRefresh,
    });

    // Return the suggestions
    return NextResponse.json({
      suggestions,
      count: suggestions.length,
      unusedMonths,
      seasonId: seasonId || "auto-detected",
    });
  } catch (error) {
    console.error("Error getting song suggestions:", error);
    return NextResponse.json(
      { error: "Failed to get song suggestions", message: error.message },
      { status: 500 },
    );
  }
}
