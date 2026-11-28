"use client";

import React, { useEffect } from "react";
import ErrorScreen from "@/components/ErrorScreen";

// Next.js shows this when a page crashes outside the per-tab boundaries.
export default function AppError({ error, reset }) {
  useEffect(() => {
    console.error("App error:", error);
  }, [error]);
  return (
    <div className="min-h-screen bg-gray-50">
      <ErrorScreen error={error} onTryAgain={reset} />
    </div>
  );
}
