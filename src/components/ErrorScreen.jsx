"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { hasUnsavedWork } from "../lib/updateCheck";

/**
 * What anyone sees when part of the app crashes: a plain message, "Try
 * again" (re-draws just the broken part, nothing reloads) and "Reload page".
 * Used by the per-tab ErrorBoundary and the app-level error screens.
 */
export default function ErrorScreen({ onTryAgain, error }) {
  // Read after the crashed part has unmounted: its own cards clear their
  // unsaved flag then (their picks are already gone), so only cards still
  // on screen elsewhere count.
  const [unsaved, setUnsaved] = useState(false);
  useEffect(() => {
    setUnsaved(hasUnsavedWork());
  }, []);
  return (
    <div className="min-h-[50vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8 text-center">
        <div className="flex justify-center mb-6">
          <div className="rounded-full bg-red-100 p-4">
            <AlertTriangle className="w-12 h-12 text-red-600" />
          </div>
        </div>

        <h1 className="text-2xl font-bold text-gray-900 mb-3">
          Something went wrong
        </h1>
        <p className="text-gray-600 mb-6">
          This part of ZionSync hit a problem. Try again first; if it keeps
          happening, reload the page.
        </p>
        {unsaved && (
          <p className="text-amber-700 bg-amber-50 rounded-md p-3 mb-6 text-sm">
            A song card has unsaved song picks. Reloading would lose them, so
            try again first.
          </p>
        )}

        {process.env.NODE_ENV === "development" && error && (
          <details className="mb-6 text-left">
            <summary className="cursor-pointer text-sm text-gray-500 mb-2">
              Error details
            </summary>
            <pre className="bg-gray-50 rounded-md p-3 text-xs overflow-auto max-h-40 text-red-600">
              {String(error)}
            </pre>
          </details>
        )}

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button
            type="button"
            onClick={onTryAgain}
            className="inline-flex items-center justify-center px-6 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center px-6 py-2.5 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 font-medium"
          >
            <RefreshCw className="w-4 h-4 mr-2" />
            Reload page
          </button>
        </div>
      </div>
    </div>
  );
}
