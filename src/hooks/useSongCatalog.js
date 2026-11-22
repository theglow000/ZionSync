import { useState, useEffect, useCallback } from "react";

// One fetch per page load, shared by every caller.
let catalogPromise = null;

/** Test-only: forget the shared fetch. */
export function resetSongCatalogForTests() {
  catalogPromise = null;
}

function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = fetch("/api/songs/catalog")
      .then((res) => {
        if (!res.ok) throw new Error(`Catalog request failed (${res.status})`);
        return res.json();
      })
      .then((body) => body.songs || [])
      .catch((e) => {
        catalogPromise = null; // let the next caller retry
        throw e;
      });
  }
  return catalogPromise;
}

export function useSongCatalog() {
  const [songs, setSongs] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    loadCatalog().then(
      (list) => live && setSongs(list),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, []);

  const addSong = useCallback(
    (song) =>
      setSongs((prev) =>
        prev && !prev.some((s) => s._id === song._id) ? [...prev, song] : prev,
      ),
    [],
  );
  const replaceSong = useCallback(
    (song) =>
      setSongs((prev) =>
        prev ? prev.map((s) => (s._id === song._id ? song : s)) : prev,
      ),
    [],
  );

  return { songs, error, addSong, replaceSong };
}

export default useSongCatalog;
