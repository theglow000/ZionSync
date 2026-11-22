import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { readJsonBody } from "@/lib/apiSchemas";
import { setSongLinks } from "@/lib/songStore";

export const maxDuration = 60;

export async function PATCH(request, { params }) {
  try {
    const { id } = await params;
    if (!id || !ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Invalid song ID" }, { status: 400 });
    }
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.success) return parsedBody.response;

    const client = await clientPromise;
    const result = await setSongLinks(
      client,
      client.db("church"),
      id,
      parsedBody.data,
    );
    if (result.status === "missing")
      return NextResponse.json({ error: "Song not found" }, { status: 404 });
    return NextResponse.json({ status: "updated", song: result.song });
  } catch (e) {
    console.error("Error in PATCH /api/songs/[id]/links:", e);
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
