import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { parseServiceDate } from "@/lib/serviceDate";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const songId = searchParams.get("songId");
    const dateStr = searchParams.get("date");

    if (!songId || !ObjectId.isValid(songId) || !dateStr) {
      return NextResponse.json(
        { error: "songId and date are required" },
        { status: 400 },
      );
    }

    // Parse the date parts
    const dateToCheck = dateStr.includes("/")
      ? parseServiceDate(dateStr)
      : new Date(dateStr);
    if (!dateToCheck || isNaN(dateToCheck))
      return NextResponse.json(
        { error: "date is not readable" },
        { status: 400 },
      );

    // Set to start and end of day for range query
    const startOfDay = new Date(dateToCheck);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(dateToCheck);
    endOfDay.setHours(23, 59, 59, 999);

    const client = await clientPromise;
    const db = client.db("church");

    // Check if this song is already recorded for this date
    const existingRecord = await db.collection("song_usage").findOne({
      songId: new ObjectId(songId),
      "uses.dateUsed": {
        $gte: startOfDay,
        $lte: endOfDay,
      },
    });

    return NextResponse.json({
      exists: !!existingRecord,
      songId,
      date: dateStr,
    });
  } catch (e) {
    console.error("Error checking song usage:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
