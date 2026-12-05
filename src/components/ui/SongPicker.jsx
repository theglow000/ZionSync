import React, { useState } from "react";
import { X as XIcon } from "lucide-react";
import { searchSongs } from "../../lib/songSearch";
import { titleKey, hymnalLabel } from "../../lib/songIdentity";

export const songDetail = (s) =>
  s.type === "hymn"
    ? `#${s.number || "?"} ${hymnalLabel(s.hymnal)}`
    : s.author || "";

export const pickLabel = (s) =>
  s.type === "hymn"
    ? `${s.title} #${s.number || "?"} (${hymnalLabel(s.hymnal)})`
    : s.author
      ? `${s.title} — ${s.author}`
      : s.title;

// Same blue/green as the Song Database's type badges. Fixed width so titles
// line up; on the highlighted (blue) search row the hymn tag turns white so
// it stays visible.
export const TypeTag = ({ type, onBlue = false }) => {
  const isHymn = type === "hymn";
  const color = isHymn
    ? `${onBlue ? "bg-white" : "bg-blue-100"} text-blue-700`
    : "bg-green-100 text-green-700";
  return (
    <span
      className={`inline-block w-24 flex-shrink-0 rounded-full py-0.5 text-center text-xs font-semibold ${color}`}
    >
      {isHymn ? "Hymn" : "Contemporary"}
    </span>
  );
};

const SongPicker = ({ pick, songs, onPick, onClear, onAddNew }) => {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  if (pick) {
    return (
      <div className="flex items-start gap-2 rounded border px-2 py-1">
        <span className="mt-0.5 flex">
          <TypeTag type={pick.type} />
        </span>
        <span className="flex-1">{pickLabel(pick)}</span>
        <button type="button" aria-label="Clear song" onClick={onClear}>
          <XIcon size={16} />
        </button>
      </div>
    );
  }

  const q = query.trim();
  const matches = searchSongs(songs || [], q, 8);
  const qKey = titleKey(q);
  const showAdd =
    q.length >= 3 && !matches.some((s) => titleKey(s.title) === qKey);
  const rowCount = matches.length + (showAdd ? 1 : 0);

  const choose = (i) => {
    if (i < matches.length) {
      onPick(matches[i]);
      setQuery("");
    } else if (showAdd) {
      onAddNew(q);
    }
  };

  const onKeyDown = (e) => {
    if (!rowCount) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, rowCount - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(Math.min(active, rowCount - 1));
    }
  };

  return (
    <div className="relative">
      <input
        type="text"
        className="w-full rounded border px-2 py-1"
        placeholder="Type a title or hymn #"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      {rowCount > 0 && (
        <ul role="listbox" className="mt-1 rounded border bg-white shadow">
          {matches.map((s, i) => (
            <li
              key={s._id || `${s.title}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`flex cursor-pointer items-start gap-2 px-2 py-1 ${i === active ? "bg-blue-100" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(i);
              }}
            >
              <span className="mt-0.5 flex">
                <TypeTag type={s.type} onBlue={i === active} />
              </span>
              <span>
                <span className="font-medium">{s.title}</span>
                <span className="ml-2 text-sm text-gray-500">
                  {songDetail(s)}
                </span>
              </span>
            </li>
          ))}
          {showAdd && (
            <li
              role="option"
              aria-selected={active === matches.length}
              className={`cursor-pointer px-2 py-1 text-blue-700 ${active === matches.length ? "bg-blue-100" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(matches.length);
              }}
            >
              + Add as new song
            </li>
          )}
        </ul>
      )}
    </div>
  );
};

export default SongPicker;
