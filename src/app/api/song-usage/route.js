// /src/app/api/song-usage/route.js
import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { createValidationResponse, formatIssues } from "@/lib/validation";
import { z } from "zod";
import { readJsonBody } from "@/lib/apiSchemas";
import { refreshSongStats } from "@/lib/songUsageSync";
import { parseServiceDate } from "@/lib/serviceDate";

const toId = (hex) =>
  typeof hex === "string" && /^[0-9a-f]{24}$/i.test(hex)
    ? new ObjectId(hex)
    : null;

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const songId = toId(searchParams.get("songId"));
  const monthsBack = parseInt(searchParams.get("months") || "3");

  if (!songId) {
    return NextResponse.json({ error: "songId is required" }, { status: 400 });
  }

  try {
    const client = await clientPromise;
    const db = client.db("church");

    // Standardize date comparison for the search
    const currentDate = new Date();
    currentDate.setHours(12, 0, 0, 0);
    const cutoffDate = new Date(currentDate);
    cutoffDate.setMonth(currentDate.getMonth() - monthsBack);

    const songUsage = await db.collection("song_usage").findOne({ songId });
    if (!songUsage?.uses?.length) return NextResponse.json([]);

    return NextResponse.json(
      songUsage.uses
        .filter((use) => {
          const useDate = new Date(use.dateUsed);
          return useDate >= cutoffDate && useDate <= currentDate;
        })
        .map((use) => ({
          songId: songId.toHexString(),
          title: songUsage.title,
          dateUsed: new Date(use.dateUsed).toISOString(),
          service: use.service,
          addedBy: use.addedBy,
        })),
    );
  } catch (e) {
    console.error("Error getting song usage:", e);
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

    // Validate input data
    const validation = z
      .object({
        songId: z.string().regex(/^[0-9a-f]{24}$/i, "songId must be a song id"),
        date: z
          .string()
          .regex(
            /^\d{1,2}\/\d{1,2}\/\d{2}$/,
            "Date must be in MM/DD/YY format",
          ),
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
      })
      .safeParse(body);

    if (!validation.success) {
      return createValidationResponse(formatIssues(validation.error));
    }

    const validatedData = validation.data;
    const songId = new ObjectId(validatedData.songId);

    // Noon UTC, the convention the server writes everywhere else
    const serviceDay = parseServiceDate(validatedData.date);
    if (!serviceDay)
      return NextResponse.json(
        { error: "date must be a M/D/YY service date" },
        { status: 400 },
      );
    const [year, month, day] = [
      serviceDay.getFullYear(),
      serviceDay.getMonth(),
      serviceDay.getDate(),
    ];
    const dateUsed = new Date(Date.UTC(year, month, day, 12));
    const dayStart = new Date(Date.UTC(year, month, day, 6));
    const window = {
      $gte: dayStart,
      $lt: new Date(dayStart.getTime() + 24 * 3600000),
    };

    const client = await clientPromise;
    const db = client.db("church");

    const song = await db.collection("songs").findOne({ _id: songId });
    if (!song) {
      return NextResponse.json({ message: "Song not found" }, { status: 404 });
    }

    // Only this song's own entry for that date is replaced; other songs
    // sung the same day are never touched.
    await db
      .collection("song_usage")
      .updateOne({ songId }, { $pull: { uses: { dateUsed: window } } });

    const result = await db.collection("song_usage").updateOne(
      { songId },
      {
        $setOnInsert: { title: song.title, type: song.type },
        $push: {
          uses: {
            dateUsed,
            service: validatedData.service,
            addedBy: validatedData.addedBy,
          },
        },
      },
      { upsert: true },
    );

    await refreshSongStats(db, [songId]);

    return NextResponse.json(result);
  } catch (e) {
    console.error("Error recording song usage:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
