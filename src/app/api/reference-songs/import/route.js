import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb.js";
import { readJsonBody } from "@/lib/apiSchemas";
import { createSong } from "@/lib/songStore";
import { savePicks } from "@/lib/pickStore";

// Song creation, the pick save and Atlas reads can run past Vercel's 10s default
export const maxDuration = 60;

const LINE_GONE_MESSAGE =
  "This line was removed by the pastor — your card will reload.";

// Body: { referenceSongId, serviceDate, lineId, updatedBy?, songData }
export async function POST(request) {
  try {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const { referenceSongId, serviceDate, lineId, updatedBy, songData } =
      parsedBody.data;

    if (!referenceSongId || !serviceDate || !lineId) {
      return NextResponse.json(
        { message: "Missing required fields" },
        { status: 400 },
      );
    }

    if (!songData || !songData.title) {
      return NextResponse.json(
        { message: "Reference song data is missing or invalid" },
        { status: 400 },
      );
    }

    const client = await clientPromise;
    const db = client.db("church");

    // The service and the chosen line must exist before a song is created
    const service = await db
      .collection("serviceDetails")
      .findOne({ date: serviceDate }, { projection: { elements: 1 } });
    if (!service) {
      return NextResponse.json(
        { message: `No service found for date: ${serviceDate}` },
        { status: 404 },
      );
    }
    const lineExists = (service.elements || []).some(
      (el) => el.type === "song_hymn" && el.id === lineId,
    );
    if (!lineExists) {
      return NextResponse.json({ message: LINE_GONE_MESSAGE }, { status: 409 });
    }

    // The song store decides whether this is a new song or one we have
    // under another spelling ("exists" hands back that song).
    const created = await createSong(db, {
      title: songData.title,
      type: songData.type,
      hymnal: songData.hymnal,
      number: songData.number == null ? "" : String(songData.number),
      author: songData.author,
      youtubeLink: songData.youtube,
      notes: songData.notes,
    });
    if (created.status === "invalid") {
      return NextResponse.json(
        { message: created.errors.join("; "), errors: created.errors },
        { status: 400 },
      );
    }
    const song = created.song;
    const songId = String(song._id);

    // savePicks takes the date's full picks: send the current ones, plus this
    const saved = await db
      .collection("service_songs")
      .findOne({ date: serviceDate }, { projection: { picks: 1 } });
    const picks = Object.fromEntries(
      Object.entries(saved?.picks || {}).map(([id, p]) => [
        id,
        { songId: p.songId, notes: p.notes || "" },
      ]),
    );
    // What was just read is what this save expects: a save by someone else
    // in between makes savePicks refuse instead of undoing theirs.
    const expectedPicks = { ...picks };
    picks[lineId] = { songId, notes: "" };

    const result = await savePicks(client, db, {
      date: serviceDate,
      picks,
      expectedPicks,
      updatedBy: typeof updatedBy === "string" ? updatedBy : "",
    });
    if (result.status === "stale") {
      return NextResponse.json(
        {
          message:
            "Someone else changed this service's songs at the same moment — please try again.",
        },
        { status: 409 },
      );
    }
    if (result.status === "line-gone") {
      return NextResponse.json({ message: LINE_GONE_MESSAGE }, { status: 409 });
    }
    if (result.status !== "saved") {
      return NextResponse.json(
        { message: "That song is not in the Song Database." },
        { status: 400 },
      );
    }

    return NextResponse.json({
      message: `Successfully added "${song.title}" to the service on ${serviceDate}`,
      success: true,
      songId,
      wasExisting: created.status === "exists",
    });
  } catch (error) {
    console.error("Error importing reference song:", error);
    return NextResponse.json(
      { message: "Failed to import song", error: error.message },
      { status: 500 },
    );
  }
}
