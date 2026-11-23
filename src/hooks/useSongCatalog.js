import { useState, useEffect, useCallback } from "react";

// One fetch per page load, shared by every caller. The loaded list also lives
// at module level so adds/replaces reach every hook instance and remounts.
let catalogPromise = null;
let catalog = null;
let catalogError = null;
const listeners = new Set();
const errorListeners = new Set();

const publish = (next) => {
  catalog = next;
  listeners.forEach((fn) => fn(next));
};
const publishError = (e) => {
  catalogError = e;
  errorListeners.forEach((fn) => fn(e));
};

/** Test-only: forget the shared fetch and list. */
export function resetSongCatalogForTests() {
  catalogPromise = null;
  catalog = null;
  catalogError = null;
  listeners.clear();
  errorListeners.clear();
}

function loadCatalog() {
  if (!catalogPromise) {
    publishError(null);
    catalogPromise = fetch("/api/songs/catalog")
      .then((res) => {
        if (!res.ok) throw new Error(`Catalog request failed (${res.status})`);
        return res.json();
      })
      .then((body) => {
        // Songs added while the fetch was in flight win over the fetched copy.
        const fetched = body.songs || [];
        const extra = (catalog || []).filter(
          (s) => !fetched.some((f) => f._id === s._id),
        );
        publish([...fetched, ...extra]);
        return catalog;
      })
      .catch((e) => {
        catalogPromise = null; // let the next caller retry
        publishError(e);
        throw e;
      });
  }
  return catalogPromise;
}

const addSong = (song) => {
  const list = catalog || [];
  if (!list.some((s) => s._id === song._id)) publish([...list, song]);
};
const replaceSong = (song) => {
  if (catalog) publish(catalog.map((s) => (s._id === song._id ? song : s)));
};

const removeSong = (id) => {
  if (catalog) publish(catalog.filter((s) => s._id !== id));
};

// Loads again after a failure; every hook instance sees the result.
const retry = () => loadCatalog().catch(() => {});

export function useSongCatalog() {
  const [songs, setSongs] = useState(catalog);
  const [error, setError] = useState(catalogError);

  useEffect(() => {
    let live = true;
    listeners.add(setSongs);
    errorListeners.add(setError);
    loadCatalog().then(
      () => live && setSongs(catalog),
      () => {}, // the shared error reaches every instance via publishError
    );
    return () => {
      live = false;
      listeners.delete(setSongs);
      errorListeners.delete(setError);
    };
  }, []);

  return {
    songs,
    error,
    addSong: useCallback(addSong, []),
    replaceSong: useCallback(replaceSong, []),
    removeSong: useCallback(removeSong, []),
    retry: useCallback(retry, []),
  };
}

export default useSongCatalog;
