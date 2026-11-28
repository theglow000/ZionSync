import { NextResponse } from "next/server";

// Open tabs ask this on return to see whether a newer release is live
// (src/lib/updateCheck.js). Vercel sets the commit at build and run time.
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { version: process.env.VERCEL_GIT_COMMIT_SHA || "" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
