import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import {
  validateSongExtras,
  validateQueryParams,
  songQuerySchema,
  createValidationResponse,
} from "@/lib/validation";
import { readJsonBody } from "@/lib/apiSchemas";
import { createSong, songPickDates } from "@/lib/songStore";

export const maxDuration = 60;

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);

    // Only validate query parameters if they are provided
    const hasQueryParams =
      searchParams.has("recent") || searchParams.has("months");
    let recent = false;
    let months = 3;

    if (hasQueryParams) {
      // Validate query parameters
      const queryValidation = validateQueryParams(songQuerySchema, {
        recent: searchParams.get("recent") ?? undefined,
        months: searchParams.get("months") ?? undefined,
      });

      if (!queryValidation.success) {
        return createValidationResponse(queryValidation.errors);
      }

      ({ recent, months } = queryValidation.data);
    }

    const client = await clientPromise;
    const db = client.db("church");

    let query = {};

    // If requesting recent songs, filter by creation date
    if (recent) {
      const startDate = new Date();
      startDate.setMonth(startDate.getMonth() - months);

      query = {
        created: { $gte: startDate },
      };
    }

    const songs = await db
      .collection("songs")
      .find(query)
      .sort({ created: -1 })
      .toArray();

    return NextResponse.json(songs);
  } catch (e) {
    console.error("Error in GET /api/songs:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  try {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const body = parsedBody.data;

    const extras = validateSongExtras(body);
    if (!extras.success) return createValidationResponse(extras.errors);

    const client = await clientPromise;
    const db = client.db("church");
    const result = await createSong(db, body);
    if (result.status === "invalid") {
      return NextResponse.json(
        { error: result.errors.join("; "), errors: result.errors },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { status: result.status, song: result.song },
      { status: result.status === "created" ? 201 : 200 },
    );
  } catch (e) {
    console.error("Error in POST /api/songs:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}

export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id || !ObjectId.isValid(id)) {
      return NextResponse.json(
        { error: "A valid song ID is required" },
        { status: 400 },
      );
    }

    const client = await clientPromise;
    const db = client.db("church");

    // First, get the song to be deleted to know its title
    const songToDelete = await db.collection("songs").findOne({
      _id: new ObjectId(id),
    });

    if (!songToDelete) {
      return NextResponse.json({ error: "Song not found" }, { status: 404 });
    }

    // A picked song can't be deleted: its services would point at nothing
    const pickedOn = await songPickDates(db, id);
    if (pickedOn.length) {
      return NextResponse.json(
        {
          error: `"${songToDelete.title}" is picked on ${pickedOn.join(", ")}. Take it off those services, or merge it into another song, before deleting it.`,
          pickedOn,
        },
        { status: 409 },
      );
    }

    // Check if this song has usage history
    const usageHistory = await db.collection("song_usage").findOne({
      songId: new ObjectId(id),
    });

    // Delete the song from the songs collection
    const result = await db.collection("songs").deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return NextResponse.json({ error: "Song not found" }, { status: 404 });
    }

    // If this song has usage history, handle it by marking as deleted
    // but preserving the history for analytics
    if (usageHistory) {
      await db.collection("song_usage").updateOne(
        { songId: new ObjectId(id) },
        {
          $set: {
            status: "deleted",
            deletedAt: new Date(),
            originalData: songToDelete,
          },
        },
      );
    }

    return NextResponse.json({
      success: true,
      hadUsageHistory: !!usageHistory,
    });
  } catch (e) {
    console.error("Error in DELETE /api/songs:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
