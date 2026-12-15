// /api/worship-assignments/route.js

import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { readJsonBody } from "@/lib/apiSchemas";
import { byServiceDate, isOnOrAfter } from "@/lib/serviceDate";

// Single formatDate function for consistency
function formatDate(dateStr) {
  try {
    if (!dateStr) return null;

    let date;
    // Handle M/D/YY format
    if (dateStr.includes("/")) {
      const [month, day, year] = dateStr
        .split("/")
        .map((num) => parseInt(num, 10));
      // Keep two-digit year format for consistency with UI
      return `${month}/${day}/${year < 100 ? year : year % 100}`;
    } else {
      // Handle other date formats
      date = new Date(dateStr);
      if (isNaN(date)) return null;
      const year = date.getFullYear() % 100; // Convert to two-digit year
      return `${date.getMonth() + 1}/${date.getDate()}/${year}`;
    }
  } catch (e) {
    console.error("Date formatting error:", e);
    return null;
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const limit = searchParams.get("limit")
      ? parseInt(searchParams.get("limit"), 10)
      : null;

    const client = await clientPromise;
    const db = client.db("church");

    // Single date query
    if (date) {
      const formattedDate = formatDate(date);
      const assignment = await db
        .collection("worship_assignments")
        .findOne({ date: formattedDate });
      return NextResponse.json(assignment || null);
    }

    // Date range query
    if (startDate || endDate) {
      // M/D/YY strings do not compare as text, so the range is applied here
      const from = startDate && formatDate(startDate);
      const to = endDate && formatDate(endDate);
      const assignments = (
        await db.collection("worship_assignments").find({}).toArray()
      )
        .filter(
          (a) =>
            (!from || isOnOrAfter(a.date, from)) &&
            (!to || isOnOrAfter(to, a.date)),
        )
        .sort(byServiceDate());

      // Deduplicate assignments by date
      const uniqueAssignments = Array.from(
        new Map(
          assignments.map((item) => [
            item.date,
            {
              date: item.date,
              team: item.team,
              lastUpdated: item.lastUpdated,
              service: item.service || null, // Preserve special service times
            },
          ]),
        ).values(),
      );

      return NextResponse.json(uniqueAssignments);
    }

    // Get all assignments
    const assignments = (
      await db.collection("worship_assignments").find({}).toArray()
    ).sort(byServiceDate());

    // Deduplicate assignments by date while preserving all fields
    const uniqueAssignments = Array.from(
      new Map(
        assignments.map((item) => [
          item.date,
          {
            date: item.date,
            team: item.team,
            lastUpdated: item.lastUpdated,
          },
        ]),
      ).values(),
    );

    // Apply limit if provided
    const finalAssignments = limit
      ? uniqueAssignments.slice(0, limit)
      : uniqueAssignments;

    return NextResponse.json(finalAssignments);
  } catch (e) {
    console.error("Error in GET /api/worship-assignments:", e);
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
    const formattedDate = formatDate(body.date);

    // Missing database connection
    const client = await clientPromise; // Add this line
    const db = client.db("church"); // Add this line

    const updateData = {
      date: formattedDate,
      lastUpdated: new Date().toISOString(),
      ...(body.team && { team: body.team }),
      ...(body.songsApproved !== undefined && {
        songsApproved: Boolean(body.songsApproved),
      }),
    };

    await db
      .collection("worship_assignments")
      .updateOne(
        { date: formattedDate },
        { $set: updateData },
        { upsert: true },
      );

    return NextResponse.json({
      success: true,
      data: updateData,
    });
  } catch (e) {
    console.error("Error:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
