import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { catalogSongs } from "@/lib/songStore";

export const maxDuration = 60;

export async function GET() {
  try {
    const client = await clientPromise;
    const songs = await catalogSongs(client.db("church"));
    return NextResponse.json(
      { songs },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=600",
        },
      },
    );
  } catch (e) {
    console.error("Error in GET /api/songs/catalog:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
