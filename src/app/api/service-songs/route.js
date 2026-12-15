import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import {
  validateDate,
  createValidationResponse,
} from "@/lib/liturgical-validation";
import { readJsonBody } from "@/lib/apiSchemas";
import { savePicks } from "@/lib/pickStore";
import { serviceDateKey } from "@/lib/serviceDate";

// Song history sync and Atlas reads can run past Vercel's 10s default
export const maxDuration = 60;

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");

    const client = await clientPromise;
    const db = client.db("church");

    if (date) {
      // Validate date parameter
      try {
        validateDate(date);
      } catch (error) {
        return NextResponse.json(
          createValidationResponse([
            { message: `Invalid date parameter: ${error.message}` },
          ]),
          { status: 400 },
        );
      }

      const doc = await db
        .collection("service_songs")
        .findOne({ date }, { projection: { picks: 1, unplaced: 1 } });
      return NextResponse.json({
        date,
        picks: doc?.picks || {},
        unplaced: doc?.unplaced || [],
      });
    }

    // Last-sung lookups need only each date's picks
    const docs = await db
      .collection("service_songs")
      .find({}, { projection: { _id: 0, date: 1, picks: 1 } })
      .toArray();
    return NextResponse.json(
      docs.map((d) => ({ date: d.date, picks: d.picks || {} })),
    );
  } catch (e) {
    console.error("Error in GET /api/service-songs:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}

const LINE_GONE_MESSAGE =
  "This line was removed by the pastor — your card will reload.";
const STALE_PICKS_MESSAGE =
  "Someone else changed this service's songs since you opened it — your card will reload with their changes.";

// Body: { date, picks: { [lineId]: { songId, notes } },
//   expectedPicks: (the picks the card loaded, same shape), updatedBy }
function validatePicksBody(body) {
  // Service identifiers are M/D/YY
  if (!serviceDateKey(body?.date)) return "date must be a M/D/YY service date";
  const picks = body.picks;
  if (!picks || typeof picks !== "object" || Array.isArray(picks))
    return "picks must be an object keyed by line id";
  const expected = body.expectedPicks;
  if (
    expected != null &&
    (typeof expected !== "object" || Array.isArray(expected))
  )
    return "expectedPicks must be an object keyed by line id";
  for (const [lineId, pick] of Object.entries(picks)) {
    if (typeof pick?.songId !== "string" || !pick.songId)
      return `The pick for line ${lineId} needs a songId`;
    if (pick.notes != null && typeof pick.notes !== "string")
      return `The notes for line ${lineId} must be text`;
  }
  return null;
}

export async function POST(request) {
  try {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const body = parsedBody.data;
    const invalid = validatePicksBody(body);
    if (invalid)
      return NextResponse.json(
        createValidationResponse([{ message: invalid }]),
        { status: 400 },
      );

    const client = await clientPromise;
    const db = client.db("church");
    const result = await savePicks(client, db, {
      date: body.date,
      picks: body.picks,
      expectedPicks: body.expectedPicks,
      updatedBy: typeof body.updatedBy === "string" ? body.updatedBy : "",
    });

    if (result.status === "stale")
      return NextResponse.json(
        { error: STALE_PICKS_MESSAGE, stale: true },
        { status: 409 },
      );
    if (result.status === "line-gone")
      return NextResponse.json(
        { error: LINE_GONE_MESSAGE, lineIds: result.lineIds },
        { status: 409 },
      );
    if (result.status === "unknown-song")
      return NextResponse.json(
        {
          error: "That song is not in the Song Database.",
          songIds: result.songIds,
        },
        { status: 400 },
      );
    return NextResponse.json(result);
  } catch (e) {
    console.error("Error in POST /api/service-songs:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
