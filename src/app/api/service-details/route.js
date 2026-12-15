import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { getLiturgicalInfo } from "@/lib/LiturgicalCalendarService";
import { readJsonBody } from "@/lib/apiSchemas";
import { parseServiceDate } from "@/lib/serviceDate";
import { deleteService, saveOrder } from "@/lib/pickStore";

// Song history sync and Atlas reads can run past Vercel's 10s default
export const maxDuration = 60;

// Reads never write: every stored service already has its elements and
// liturgical info, and saves compute liturgical info (POST below).
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");

    const client = await clientPromise;
    const db = client.db("church");

    if (date) {
      const details = await db.collection("serviceDetails").findOne({ date });
      return NextResponse.json(details || null);
    }

    // ?years=2026,2027 limits the list to those years (matched on the
    // date's year suffix); without it every service is returned.
    const years = (searchParams.get("years") || "")
      .split(",")
      .filter((y) => /^\d{4}$/.test(y))
      .map((y) => y.slice(-2));
    const filter = years.length
      ? { date: { $regex: `/(${years.join("|")})$` } }
      : {};
    const details = await db
      .collection("serviceDetails")
      .find(filter)
      .toArray();
    return NextResponse.json(details);
  } catch (e) {
    console.error("GET Error:", e);
    // An error, not an empty list: a refreshing screen keeps what it shows
    return NextResponse.json(
      { error: "Could not load services" },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  try {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const body = parsedBody.data;

    if (typeof body.date !== "string" || !body.date) {
      return NextResponse.json(
        { error: "Date is required", errors: ["Date is required"] },
        { status: 400 },
      );
    }

    // Add liturgical information to the POST data
    let liturgical = body.liturgical;
    if (!liturgical) {
      const serviceDate = parseServiceDate(body.date);
      if (!serviceDate)
        return NextResponse.json(
          {
            error: "Date must be a M/D/YY service date",
            errors: ["Date must be a M/D/YY service date"],
          },
          { status: 400 },
        );
      const liturgicalInfo = getLiturgicalInfo(serviceDate);
      liturgical = {
        season: liturgicalInfo.seasonId,
        seasonName: liturgicalInfo.season.name,
        color: liturgicalInfo.color,
        specialDay: liturgicalInfo.specialDayId,
        specialDayName: liturgicalInfo.specialDay?.name || null,
      };
    }

    const client = await clientPromise;
    const db = client.db("church");

    // Song lines' selections come only from the worship team's saved picks
    const result = await saveOrder(client, db, {
      date: body.date,
      type: body.type,
      content: body.content,
      setting: body.setting,
      elements: body.elements,
      liturgical,
      loadedLineIds: body.loadedLineIds,
    });

    if (result.status === "reload")
      return NextResponse.json(
        {
          error:
            "This order of worship changed since the page was loaded. Reload the page and make your change again.",
          reload: true,
        },
        { status: 409 },
      );

    if (result.status === "invalid")
      return NextResponse.json(
        {
          error: "The order of worship could not be saved.",
          errors: result.errors,
        },
        { status: 400 },
      );
    return NextResponse.json({ status: "saved", unplaced: result.unplaced });
  } catch (e) {
    console.error("POST Error:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}

export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");

    if (!date) {
      return NextResponse.json({ error: "Date is required" }, { status: 400 });
    }

    const client = await clientPromise;
    const db = client.db("church");

    // The order of worship, its song picks and that date's song history
    const result = await deleteService(client, db, date);

    if (result.status === "not-found") {
      return NextResponse.json(
        { error: "Service details not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({
      message: "Service details deleted successfully",
      historyCleared: result.historyCleared,
    });
  } catch (e) {
    console.error("DELETE Error:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
