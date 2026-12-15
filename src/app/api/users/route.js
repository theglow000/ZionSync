import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { nameOnlySchema, parseBody } from "@/lib/apiSchemas";

export async function GET() {
  try {
    const client = await clientPromise;
    const db = client.db("church");
    const users = await db.collection("users").find({}).toArray();
    return NextResponse.json(users);
  } catch (e) {
    console.error("Error in GET /api/users:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const parsed = parseBody(nameOnlySchema, body);
    if (!parsed.success) return parsed.response;
    const { name } = parsed.data;
    const client = await clientPromise;
    const db = client.db("church");

    const result = await db.collection("users").insertOne({
      name,
      timestamp: new Date(),
    });

    return NextResponse.json(result);
  } catch (e) {
    console.error("Error in POST /api/users:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}

export async function DELETE(request) {
  try {
    const body = await request.json();
    const parsed = parseBody(nameOnlySchema, body);
    if (!parsed.success) return parsed.response;
    const { name } = parsed.data;
    const client = await clientPromise;
    const db = client.db("church");

    // Delete user
    await db.collection("users").deleteOne({ name });

    // Also delete all signups for this user
    await db.collection("signups").deleteMany({ name });

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("Error in DELETE /api/users:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
