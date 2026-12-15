import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { readJsonBody } from "@/lib/apiSchemas";

export async function GET() {
  try {
    const client = await clientPromise;
    const db = client.db("church");
    const completed = await db.collection("completed").find({}).toArray();

    return NextResponse.json(completed);
  } catch (e) {
    console.error("GET /api/completed error:", e);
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
    // Only a date and a true/false are accepted (and nothing else is stored)
    if (typeof body?.date !== "string" || !body.date)
      return NextResponse.json({ error: "date is required" }, { status: 400 });
    if (typeof body.completed !== "boolean")
      return NextResponse.json(
        { error: "completed must be true or false" },
        { status: 400 },
      );
    const client = await clientPromise;
    const db = client.db("church");

    const result = await db
      .collection("completed")
      .updateOne(
        { date: body.date },
        { $set: { completed: body.completed } },
        { upsert: true },
      );

    return NextResponse.json(result);
  } catch (e) {
    console.error("POST /api/completed error:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
