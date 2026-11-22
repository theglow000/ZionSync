import React, { useState, useEffect } from "react";
import { Link, Youtube, ChevronDown, ChevronUp } from "lucide-react";
import LastUseNote from "./LastUseNote";
import SongPicker from "./SongPicker";
import AddSongForm from "./AddSongForm";
import { fetchWithTimeout } from "../../lib/api-utils";

const isValidUrl = (url) => {
  if (!url) return false;
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
};

/**
 * One song line on the worship card: the pastor's label, the song picked
 * from the catalog (title/number/hymnal are locked on the pick), the song's
 * links (saved to the SONG record on blur), and this service's notes.
 *
 * `song` is the catalog record when loaded, else the facts copied on the
 * pick; `linksEditable` is true only for the catalog record, so a link box
 * never saves over links it has not seen.
 */
const SongSection = ({
  lineId,
  label,
  song,
  linksEditable = false,
  notes = "",
  songs,
  onPick,
  onClear,
  onNotesChange,
  onSongAdded,
  onLinksSaved,
  isMobile = false,
  serviceSongs = null,
  serviceDate,
  today,
}) => {
  const [addingTitle, setAddingTitle] = useState(null);
  const [showDetails, setShowDetails] = useState(false);
  const [linkError, setLinkError] = useState("");

  const isHymn = song?.type === "hymn";
  const sheetField = isHymn ? "hymnaryLink" : "songSelectLink";
  const savedSheet = song?.[sheetField] || "";
  const savedYoutube = song?.youtubeLink || "";
  const [sheet, setSheet] = useState(savedSheet);
  const [youtube, setYoutube] = useState(savedYoutube);

  // Follow the song record when it changes (another card saved a link,
  // or a different song was picked).
  useEffect(() => setSheet(savedSheet), [savedSheet, song?._id]);
  useEffect(() => setYoutube(savedYoutube), [savedYoutube, song?._id]);

  const saveLink = async (field, value, saved) => {
    if (!linksEditable || !song?._id) return;
    if (value.trim() === saved) return;
    setLinkError("");
    try {
      const res = await fetchWithTimeout(`/api/songs/${song._id}/links`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.song) {
        throw new Error(data?.error || "Could not save the link");
      }
      onLinksSaved?.({ ...data.song, _id: String(data.song._id) });
    } catch (e) {
      setLinkError(e.message || "Could not save the link");
    }
  };

  return (
    <div className="border rounded p-1.5">
      <div className="flex items-center gap-2 mb-1">
        <h4 className="font-medium text-sm text-black">{label}</h4>
      </div>

      <div className="space-y-1.5">
        {addingTitle !== null ? (
          <AddSongForm
            initialTitle={addingTitle}
            songs={songs}
            onCreated={(created) => {
              setAddingTitle(null);
              onSongAdded(lineId, created);
            }}
            onCancel={() => setAddingTitle(null)}
          />
        ) : (
          <SongPicker
            pick={song}
            songs={songs}
            onPick={(picked) => onPick(lineId, picked)}
            onClear={() => onClear(lineId)}
            onAddNew={(title) => setAddingTitle(title)}
          />
        )}

        {song && (
          <LastUseNote
            songId={song._id || song.songId}
            serviceSongs={serviceSongs}
            serviceDate={serviceDate}
            today={today}
            notesEmpty={!notes?.trim()}
            onCopyNotes={(text) => {
              onNotesChange(lineId, text);
              setShowDetails(true); // on phones the notes box is folded away
            }}
          />
        )}

        {song && isMobile ? (
          <button
            type="button"
            onClick={() => setShowDetails(!showDetails)}
            className="w-full flex items-center justify-between text-xs text-purple-700 p-1 border border-purple-100 rounded bg-purple-50/30"
          >
            <span>{showDetails ? "Hide Details" : "Show Links & Notes"}</span>
            {showDetails ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>
        ) : null}

        {song && (!isMobile || showDetails) && (
          <>
            {linksEditable && (
              <div className="flex gap-1.5">
                <div className="flex-1 relative">
                  <input
                    type="text"
                    value={sheet}
                    onChange={(e) => setSheet(e.target.value)}
                    onBlur={() => saveLink(sheetField, sheet, savedSheet)}
                    placeholder={
                      isHymn ? "Hymnary.org link" : "SongSelect link"
                    }
                    className="w-full p-1 pl-7 text-sm border rounded text-black placeholder:text-gray-500"
                  />
                  {isValidUrl(sheet) ? (
                    <a
                      href={sheet}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute left-2 top-1/2 -translate-y-1/2"
                    >
                      <Link
                        className={`w-4 h-4 ${
                          isHymn
                            ? "text-[#7B1416] hover:text-[#5a0f10]"
                            : "text-blue-600 hover:text-blue-800"
                        }`}
                      />
                    </a>
                  ) : (
                    <Link className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-gray-500" />
                  )}
                </div>
                <div className="flex-1 relative">
                  <input
                    type="text"
                    value={youtube}
                    onChange={(e) => setYoutube(e.target.value)}
                    onBlur={() =>
                      saveLink("youtubeLink", youtube, savedYoutube)
                    }
                    placeholder="YouTube link"
                    className="w-full p-1 pl-7 text-sm border rounded text-black placeholder:text-gray-500"
                  />
                  {isValidUrl(youtube) ? (
                    <a
                      href={youtube}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute left-2 top-1/2 -translate-y-1/2"
                    >
                      <Youtube className="w-4 h-4 text-red-600 hover:text-red-700" />
                    </a>
                  ) : (
                    <Youtube className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-gray-500" />
                  )}
                </div>
              </div>
            )}
            {linkError && (
              <p role="alert" className="text-xs text-red-700">
                {linkError}
              </p>
            )}
            <textarea
              value={notes}
              onChange={(e) => onNotesChange(lineId, e.target.value)}
              placeholder="Notes (optional)"
              className="w-full p-1 text-sm border rounded text-black placeholder:text-gray-500"
              rows={isMobile ? 1 : 2}
            />
          </>
        )}
      </div>
    </div>
  );
};

export default React.memo(SongSection);
