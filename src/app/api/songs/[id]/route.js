import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { readJsonBody } from "@/lib/apiSchemas";
import { validateSongExtras, createValidationResponse } from "@/lib/validation";
import { updateSong } from "@/lib/songStore";

export const maxDuration = 60;

export async function PATCH(request, { params }) {
  try {
    const { id } = await params;
    if (!id || !ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Invalid song ID" }, { status: 400 });
    }
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const extras = validateSongExtras(parsedBody.data);
    if (!extras.success) return createValidationResponse(extras.errors);

    const client = await clientPromise;
    const result = await updateSong(
      client,
      client.db("church"),
      id,
      parsedBody.data,
    );
    if (result.status === "missing")
      return NextResponse.json({ error: "Song not found" }, { status: 404 });
    if (result.status === "clash")
      return NextResponse.json({ song: result.song }, { status: 409 });
    if (result.status === "invalid")
      return NextResponse.json(
        { error: result.errors.join("; "), errors: result.errors },
        { status: 400 },
      );
    return NextResponse.json({ status: "updated", song: result.song });
  } catch (e) {
    console.error("Error in PATCH /api/songs/[id]:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
