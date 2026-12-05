import React, { useState } from "react";
import { similarSongs, firstLineMatches } from "../../lib/songSearch";
import {
  cleanTitle,
  titleKey,
  withArtistSuffix,
  MAIN_HYMNALS,
  hymnalLabel,
} from "../../lib/songIdentity";
import { pickLabel } from "./SongPicker";

const OTHER = "other";
const NEW_NAME = "__new__";
const SAVE_FAILED = "Could not save the song";

// What the add sends: hymns carry their book and number, contemporary songs
// their artist.
// Songs many artists sing: the card reads "Silent Night — any version".
export const ANY_VERSION = "any version";

function songBody(title, type, hymnal, number, author) {
  const body = { title, type };
  if (type === "hymn") {
    body.hymnal = hymnal;
    if (number.trim()) body.number = String(number).trim();
  } else if (author.trim()) {
    body.author = author.trim();
  }
  return body;
}

const AddSongForm = ({ initialTitle = "", songs, onCreated, onCancel }) => {
  const [title, setTitle] = useState(initialTitle);
  const [type, setType] = useState("hymn");
  const [hymnal, setHymnal] = useState("cranberry");
  const [otherChoice, setOtherChoice] = useState(NEW_NAME);
  const [otherName, setOtherName] = useState("");
  const [number, setNumber] = useState("");
  const [author, setAuthor] = useState("");
  const [anyVersion, setAnyVersion] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);
  const [existing, setExisting] = useState(null);

  const edit =
    (setter, read = (e) => e.target.value) =>
    (e) => {
      setter(read(e));
      setErrors([]);
      setExisting(null);
    };

  const list = songs || [];
  const cleaned = cleanTitle(title);
  const key = titleKey(cleaned);
  const similar = key ? similarSongs(list, cleaned) : [];
  // Hymns known by their opening words: shown with the line they begin with.
  const byFirstLine = key
    ? firstLineMatches(list, cleaned).filter((s) => !similar.includes(s))
    : [];
  const isMain = type === "hymn" && hymnal !== OTHER;
  const otherNames = [
    ...new Set(
      list
        .filter(
          (s) =>
            s.type === "hymn" &&
            s.hymnal &&
            !MAIN_HYMNALS.some((h) => h.id === String(s.hymnal).toLowerCase()),
        )
        .map((s) => s.hymnal),
    ),
  ];
  const matchesHymn = list.some(
    (s) => s.type === "hymn" && titleKey(s.title) === key,
  );
  const hymnalValue =
    hymnal !== OTHER
      ? hymnal
      : otherChoice === NEW_NAME
        ? otherName.trim()
        : otherChoice;

  let missing = null;
  if (!key) missing = "Enter a title";
  else if (type === "hymn" && !hymnalValue) missing = "Enter the hymnal name";
  else if (isMain && !number.trim()) missing = "This hymnal needs a number";
  else if (type === "contemporary" && matchesHymn && !author.trim())
    missing = "Add the artist — a hymn has this title";
  else if (type === "contemporary" && !author.trim() && !anyVersion)
    missing = "Add the artist, or tick “any version”";

  // Same contemporary title, different artist: the keeper decides whether it
  // is a separate version (saved with the artist in its title), never automatic,
  // so artist spelling differences can't quietly create duplicates.
  const typedArtist = anyVersion && !matchesHymn ? ANY_VERSION : author.trim();
  const isOtherVersion =
    existing &&
    type === "contemporary" &&
    existing.type !== "hymn" &&
    typedArtist &&
    typedArtist !== ANY_VERSION &&
    titleKey(existing.author) !== titleKey(typedArtist);

  const showResult = (data) => {
    if (data.status === "created") onCreated(data.song);
    else if (data.status === "exists") setExisting(data.song);
    else setErrors(data.errors || [data.error || SAVE_FAILED]);
  };

  const save = async (saveTitle) => {
    if (missing || busy) return;
    setBusy(true);
    setErrors([]);
    setExisting(null);
    const body = songBody(saveTitle, type, hymnalValue, number, typedArtist);
    try {
      const res = await fetch("/api/songs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      showResult(await res.json().catch(() => ({})));
    } catch (err) {
      setErrors([err.message || SAVE_FAILED]);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    save(cleaned);
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded border p-3">
      <label className="block">
        <span className="text-sm">Title</span>
        <input
          aria-label="Title"
          className="w-full rounded border px-2 py-1"
          value={title}
          onChange={edit(setTitle)}
        />
      </label>

      <div className="flex gap-4" role="radiogroup" aria-label="Song type">
        {[
          ["hymn", "Hymn"],
          ["contemporary", "Contemporary"],
        ].map(([v, label]) => (
          <label key={v} className="flex items-center gap-1">
            <input
              type="radio"
              name="song-type"
              checked={type === v}
              onChange={() => {
                setType(v);
                setErrors([]);
                setExisting(null);
              }}
            />
            {label}
          </label>
        ))}
      </div>

      {type === "hymn" && (
        <>
          <label className="block">
            <span className="text-sm">Hymnal</span>
            <select
              aria-label="Hymnal"
              className="w-full rounded border px-2 py-1"
              value={hymnal}
              onChange={edit(setHymnal)}
            >
              {MAIN_HYMNALS.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
              <option value={OTHER}>Other hymnal…</option>
            </select>
          </label>
          {hymnal === OTHER && (
            <div className="space-y-1">
              {otherNames.length > 0 && (
                <select
                  aria-label="Other hymnal name"
                  className="w-full rounded border px-2 py-1"
                  value={otherChoice}
                  onChange={edit(setOtherChoice)}
                >
                  {otherNames.map((n) => (
                    <option key={n} value={n}>
                      {hymnalLabel(n)}
                    </option>
                  ))}
                  <option value={NEW_NAME}>New name…</option>
                </select>
              )}
              {(otherNames.length === 0 || otherChoice === NEW_NAME) && (
                <input
                  aria-label="New hymnal name"
                  className="w-full rounded border px-2 py-1"
                  placeholder="Hymnal name"
                  value={otherName}
                  onChange={edit(setOtherName)}
                />
              )}
            </div>
          )}
          <label className="block">
            <span className="text-sm">
              Number{isMain ? " (required)" : " (optional)"}
            </span>
            <input
              aria-label="Number"
              className="w-full rounded border px-2 py-1"
              value={number}
              onChange={edit(setNumber)}
            />
          </label>
        </>
      )}

      {type === "contemporary" && (
        <div className="block">
          <span className="text-sm">
            Artist{matchesHymn ? " (required)" : ""}
          </span>
          <input
            aria-label="Artist"
            className="w-full rounded border px-2 py-1 disabled:bg-gray-100"
            value={anyVersion && !matchesHymn ? "" : author}
            disabled={anyVersion && !matchesHymn}
            onChange={edit(setAuthor)}
          />
          {!matchesHymn && (
            <label className="mt-1 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={anyVersion}
                onChange={edit(setAnyVersion, (e) => e.target.checked)}
              />
              No specific artist — any version is fine
            </label>
          )}
        </div>
      )}

      {similar.length + byFirstLine.length > 0 && (
        <div className="rounded bg-yellow-50 p-2 text-sm">
          <div>Did you mean…?</div>
          <ul>
            {[...similar, ...byFirstLine].map((s) => (
              <li
                key={s._id}
                className="flex items-center justify-between gap-2"
              >
                <span>
                  {pickLabel(s)}
                  {byFirstLine.includes(s) && (
                    <span className="text-gray-600">
                      {" "}
                      — begins &quot;{s.firstLine}&quot;
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="text-blue-700 underline"
                  onClick={() => onCreated(s)}
                >
                  Use this one
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {cleaned && (
        <div className="text-sm text-gray-600">
          Will be saved as:{" "}
          {type === "contemporary" && matchesHymn && author.trim()
            ? withArtistSuffix(cleaned, author.trim())
            : cleaned}
        </div>
      )}

      {existing && (
        <div className="rounded bg-blue-50 p-2 text-sm">
          <div>That song is already in the database:</div>
          <div className="flex items-center justify-between gap-2">
            <span>{pickLabel(existing)}</span>
            <button
              type="button"
              className="text-blue-700 underline"
              onClick={() => onCreated(existing)}
            >
              Use this one
            </button>
          </div>
          {isOtherVersion && (
            <button
              type="button"
              className="mt-1 text-blue-700 underline"
              disabled={busy}
              onClick={() => save(withArtistSuffix(cleaned, typedArtist))}
            >
              No, this is a different version
            </button>
          )}
        </div>
      )}

      {errors.length > 0 && (
        <ul role="alert" className="text-sm text-red-700">
          {errors.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          disabled={Boolean(missing) || busy}
          title={missing || undefined}
          className="rounded bg-blue-600 px-3 py-1 text-white disabled:opacity-50"
        >
          Save song
        </button>
      </div>
    </form>
  );
};

export default AddSongForm;
