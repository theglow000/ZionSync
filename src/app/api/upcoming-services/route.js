import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { createValidationResponse } from "@/lib/liturgical-validation";
import { serviceDateKey, todayServiceDate } from "@/lib/serviceDate";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get("limit")) || 8; // Default to 8 upcoming services

    // Validate limit parameter
    if (isNaN(limit) || limit < 1 || limit > 100) {
      return NextResponse.json(
        createValidationResponse([
          { message: "Limit must be between 1 and 100" },
        ]),
        { status: 400 },
      );
    }

    const client = await clientPromise;
    const db = client.db("church");

    // sortDate ("YYYY-MM-DD") sorts correctly, so the database picks the
    // next services itself instead of the route reading every service.
    const todayKey = serviceDateKey(todayServiceDate());
    const upcomingServices = await db
      .collection("serviceDetails")
      .find({ sortDate: { $gte: todayKey } })
      .sort({ sortDate: 1 })
      .limit(limit)
      .toArray();

    // Format the services for the frontend
    const formattedServices = upcomingServices.map((service) => {
      return {
        date: service.date,
        title:
          service.title ||
          `${service.liturgical?.seasonName || "Sunday"} Service - ${service.date}`,
        liturgical: service.liturgical || null,
        type: service.type || "regular",
        elements: service.elements || [],
      };
    });

    return NextResponse.json(formattedServices);
  } catch (e) {
    console.error("Error in GET /api/upcoming-services:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
