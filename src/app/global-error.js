"use client";

import React, { useEffect } from "react";
import "./globals.css";
import ErrorScreen from "@/components/ErrorScreen";

// Shown when even the root layout crashes; it replaces the layout, so it
// brings its own <html> and <body>.
export default function GlobalError({ error, reset }) {
  useEffect(() => {
    console.error("Global error:", error);
  }, [error]);
  return (
    <html lang="en">
      <body className="min-h-screen bg-gray-50">
        <ErrorScreen error={error} onTryAgain={reset} />
      </body>
    </html>
  );
}
