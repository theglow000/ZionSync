import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { idOnlySchema, parseBody, readJsonBody } from "@/lib/apiSchemas";

// Only these fields are stored, each of the right kind. (Element objects
// pass through whole: the editor stores several element shapes.)
function customServiceFields(body) {
  if (typeof body?.name !== "string" || !body.name.trim())
    return { error: "name is required" };
  if (!Array.isArray(body.elements))
    return { error: "elements must be a list" };
  const elements = body.elements.filter(
    (el) => el && typeof el === "object" && !Array.isArray(el),
  );
  return {
    name: body.name,
    elements,
    order: typeof body.order === "string" ? body.order : undefined,
    template:
      typeof body.template === "string"
        ? body.template
        : elements.map((el) => el.content ?? "").join("\n"),
  };
}

// Add PUT method for updating existing services
export async function PUT(request) {
  try {
    const body = await request.json();
    const parsed = parseBody(idOnlySchema, body);
    if (!parsed.success) return parsed.response;
    const { id } = parsed.data;

    const client = await clientPromise;
    const db = client.db("church");

    const fields = customServiceFields(body);
    if (fields.error)
      return NextResponse.json({ error: fields.error }, { status: 400 });
    const updateDoc = {
      name: fields.name,
      elements: fields.elements,
      order: fields.order,
      // the template always follows the elements on an edit
      template: fields.elements.map((el) => el.content ?? "").join("\n"),
      updatedAt: new Date(),
    };

    const result = await db
      .collection("custom_services")
      .updateOne({ id }, { $set: updateDoc });

    if (result.matchedCount === 0) {
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }

    // Return the updated document
    const updated = await db.collection("custom_services").findOne({ id });
    return NextResponse.json(updated);
  } catch (e) {
    console.error("Error in PUT /api/custom-services:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}

// GET custom services
export async function GET() {
  try {
    const client = await clientPromise;
    const db = client.db("church");
    const services = await db.collection("custom_services").find({}).toArray();
    return NextResponse.json(services);
  } catch (e) {
    console.error("Error in GET /api/custom-services:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}

// Update POST method to include better error handling
export async function POST(request) {
  try {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const body = parsedBody.data;

    if (typeof body?.id !== "string" || !body.id)
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    const fields = customServiceFields(body);
    if (fields.error)
      return NextResponse.json({ error: fields.error }, { status: 400 });
    const serviceDoc = {
      id: body.id,
      ...fields,
      createdAt: new Date(),
    };

    const client = await clientPromise;
    const db = client.db("church");
    const result = await db.collection("custom_services").insertOne(serviceDoc);

    // Important: Return the complete document
    return NextResponse.json({
      ...serviceDoc,
      _id: result.insertedId,
    });
  } catch (e) {
    console.error("Error in POST /api/custom-services:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}

// DELETE custom service
export async function DELETE(request) {
  try {
    const parsed = parseBody(idOnlySchema, await request.json());
    if (!parsed.success) return parsed.response;

    const client = await clientPromise;
    const db = client.db("church");

    const result = await db.collection("custom_services").deleteOne({
      id: parsed.data.id, // Use the string ID we created in POST
    });

    if (result.deletedCount === 0) {
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: "Service deleted successfully",
    });
  } catch (e) {
    console.error("Error in DELETE /api/custom-services:", e);
    return NextResponse.json(
      { error: "Something went wrong on the server. Please try again." },
      { status: 500 },
    );
  }
}
