import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { readJsonBody } from "@/lib/apiSchemas";
import { mergeSongs } from "@/lib/songStore";

// A merge rewrites every service that picked the song
export const maxDuration = 60;

const FAIL = {
  missing: [404, "One or both songs not found"],
  same: [400, "A song cannot be merged into itself"],
};

export async function POST(request) {
  try {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const { sourceId, targetId } = parsedBody.data;

    if (
      !sourceId ||
      !targetId ||
      typeof sourceId !== "string" ||
      typeof targetId !== "string"
    ) {
      return NextResponse.json(
        { error: "Source and target song IDs are required" },
        { status: 400 },
      );
    }

    const client = await clientPromise;
    const db = client.db("church");
    const result = await mergeSongs(client, db, sourceId, targetId);
    if (FAIL[result.status]) {
      const [status, error] = FAIL[result.status];
      return NextResponse.json({ error }, { status });
    }

    return NextResponse.json({
      success: true,
      message: "Songs merged successfully",
    });
  } catch (e) {
    console.error("Error merging songs:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
