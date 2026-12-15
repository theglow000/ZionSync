import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { signupSchema, parseBody } from "@/lib/apiSchemas";
import { withTransaction } from "@/lib/dbTransaction";

// One presentation sign-up per date. Older records may still hold two for a
// date; the newest is the real one, so every read sorts oldest-first and the
// page keeps the last it sees.
const newestFirst = { timestamp: -1, _id: -1 };

export async function GET() {
  try {
    const client = await clientPromise;
    const db = client.db("church");
    const signups = await db
      .collection("signups")
      .find({}, { projection: { date: 1, name: 1, timestamp: 1 } })
      .sort({ timestamp: 1, _id: 1 })
      .toArray();
    return NextResponse.json(signups);
  } catch (e) {
    console.error("GET /api/signups error:", e);
    return NextResponse.json(
      { error: "Could not load sign-ups" },
      { status: 500 },
    );
  }
}

// Signing someone up for a date replaces whoever had it (and any old
// duplicates), in one transaction, so a removed person never reappears.
export async function POST(request) {
  try {
    const body = await request.json();
    const parsed = parseBody(signupSchema, body);
    if (!parsed.success) return parsed.response;
    const { date, name } = parsed.data;
    const client = await clientPromise;
    const db = client.db("church");

    const result = await withTransaction(client, async (session) => {
      const signups = db.collection("signups");
      await signups.deleteMany({ date }, { session });
      return signups.insertOne(
        { date, name, timestamp: new Date() },
        { session },
      );
    });

    return NextResponse.json({ insertedId: result.insertedId });
  } catch (e) {
    console.error("POST /api/signups error:", e);
    return NextResponse.json(
      { error: "Could not save the sign-up" },
      { status: 500 },
    );
  }
}

// Removes the date's sign-up if `name` is who currently has it (the newest
// record); every record for that date goes, so an old duplicate can't
// take its place.
export async function DELETE(request) {
  try {
    const body = await request.json();
    const parsed = parseBody(signupSchema, body);
    if (!parsed.success) return parsed.response;
    const { date, name } = parsed.data;
    const client = await clientPromise;
    const db = client.db("church");

    const result = await withTransaction(client, async (session) => {
      const signups = db.collection("signups");
      const current = await signups.findOne(
        { date },
        { session, sort: newestFirst, projection: { name: 1 } },
      );
      if (!current) return { deletedCount: 0 };
      if (current.name !== name) return { changed: true };
      return signups.deleteMany({ date }, { session });
    });

    if (result.changed)
      return NextResponse.json(
        {
          error:
            "Someone else changed this date's sign-up — reload to see who has it.",
        },
        { status: 409 },
      );
    return NextResponse.json({ deletedCount: result.deletedCount });
  } catch (e) {
    console.error("DELETE /api/signups error:", e);
    return NextResponse.json(
      { error: "Could not remove the sign-up" },
      { status: 500 },
    );
  }
}
