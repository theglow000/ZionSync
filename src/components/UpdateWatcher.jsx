"use client";

import { useEffect } from "react";
import { watchForUpdates } from "../lib/updateCheck";

/** Reloads an open tab onto a new release when someone comes back to it. */
export default function UpdateWatcher() {
  useEffect(
    () => watchForUpdates({ loadedId: process.env.NEXT_PUBLIC_BUILD_ID }),
    [],
  );
  return null;
}
