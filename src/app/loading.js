import React from "react";

// Shown while a page is loading, instead of a blank screen.
export default function Loading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <p className="text-gray-600 text-lg">Loading ZionSync…</p>
    </div>
  );
}
