import { NextResponse } from "next/server";
import { getLiturgicalInfo } from "@/lib/LiturgicalCalendarService";
import { churchToday } from "@/lib/serviceDate";

export async function GET() {
  try {
    // The church's day, not UTC (which flips the season Saturday evening)
    const currentDate = churchToday();
    const liturgicalInfo = getLiturgicalInfo(currentDate);

    return NextResponse.json(liturgicalInfo);
  } catch (e) {
    console.error("Error in GET /api/liturgical/current:", e);
    return NextResponse.json(
      { error: "Could not work out the liturgical season" },
      { status: 500 },
    );
  }
}
