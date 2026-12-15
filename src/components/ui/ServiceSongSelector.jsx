import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  ChevronDown,
  ChevronUp,
  BookOpen,
  AlertCircle,
  Edit2,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import SongSection from "./SongSection";
import Logger from "@/utils/logger";
import { getLiturgicalInfo } from "../../lib/LiturgicalCalendarService";
import {
  LITURGICAL_SEASONS,
  MAJOR_FEAST_DAYS,
} from "../../lib/LiturgicalSeasons.js";
import { useConfirm } from "../../hooks/useConfirm";
import { LoadingSpinner } from "../shared";
import { fetchWithTimeout } from "../../lib/api-utils";
import {
  applyPicksToElements,
  labelForElement,
  SELECTABLE_SONG_TYPE,
} from "@/lib/serviceElements";
import { useSongCatalog } from "../../hooks/useSongCatalog";
import { setUnsavedWork } from "../../lib/updateCheck";
import { formatServiceDate, parseServiceDate } from "@/lib/serviceDate";
import { readingSections } from "@/lib/readings";

// Songs on this card already sung in the 4 weeks before the service.
const checkForDuplicateSongs = async (songs, currentDate) => {
  const duplicates = [];
  const currentServiceDate = parseServiceDate(currentDate);
  if (!currentServiceDate) return duplicates;
  for (const song of songs) {
    if (!song?.songId) continue;

    try {
      const response = await fetchWithTimeout(
        `/api/song-usage?songId=${encodeURIComponent(song.songId)}&months=1`,
      );
      if (!response.ok) {
        console.error(
          "Error response from song-usage API:",
          await response.text(),
        );
        continue;
      }

      const usage = await response.json();
      const fourWeeksAgo = new Date(currentServiceDate);
      fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 28);

      const recentUsage = usage.filter((u) => {
        const usageDate = new Date(u.dateUsed);
        // Add more detailed logging

        // Fix date comparison
        return usageDate >= fourWeeksAgo && usageDate < currentServiceDate;
      });

      if (recentUsage.length > 0) {
        duplicates.push({
          title: song.title,
          usedOn: recentUsage.map((u) => ({
            date: new Date(u.dateUsed).toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
            }),
            service: u.service || "Sunday Service",
          })),
        });
      }
    } catch (error) {
      console.error("Error checking song usage:", error);
    }
  }
  return duplicates;
};

const formatDuplicateWarning = (duplicates) => {
  const details = [];

  duplicates.forEach((d) => {
    // Add song title
    details.push(`"${d.title}" was used on:`);
    // Add each usage date indented
    d.usedOn.forEach((u) => {
      details.push(`  ${u.date} (${u.service})`);
    });
  });

  return {
    message: "These songs were used in the last 4 weeks:",
    details,
  };
};

// Picks whose song record is missing a link the team relies on.
const checkForMissingLinks = (songs) =>
  songs
    .filter((song) => song?.title)
    .map((song) => {
      const missingLinks = [];
      if (song.type === "hymn") {
        if (!song.hymnaryLink) missingLinks.push("Hymnary.org");
      } else if (!song.songSelectLink) {
        missingLinks.push("SongSelect");
      }
      if (!song.youtubeLink) missingLinks.push("YouTube");
      return { title: song.title, missingLinks };
    })
    .filter((result) => result.missingLinks.length > 0);

const formatLinkWarning = (songsWithMissingLinks) => {
  const details = songsWithMissingLinks.map((song) => {
    return `"${song.title}" needs: ${song.missingLinks.join(", ")}`;
  });

  return {
    message: "Adding links helps team members find resources:",
    details,
  };
};

// Card state: { [lineId]: { songId, notes } } from the server's picks.
const cardPicksFrom = (picks) => {
  const out = {};
  Object.entries(picks || {}).forEach(([lineId, p]) => {
    if (p?.songId)
      out[lineId] = { songId: String(p.songId), notes: p.notes || "" };
  });
  return out;
};

// Same songs and notes on the same lines
const samePicks = (a, b) => {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    (k) => b[k]?.songId === a[k].songId && b[k]?.notes === a[k].notes,
  );
};

// Song facts copied on the server's picks, by song id: shown until the
// catalog has loaded.
const factsFrom = (picks) => {
  const out = {};
  Object.values(picks || {}).forEach((p) => {
    if (p?.songId) out[String(p.songId)] = { ...p, _id: String(p.songId) };
  });
  return out;
};

const ServiceSongSelector = ({
  date,
  currentUser,
  serviceDetails,
  setServiceDetails,
  expanded,
  onToggleExpand,
  team,
  onEditTeam,
  customServices,
  header,
  isMobile = false, // Add this prop
}) => {
  // Set context for all logs in this component
  Logger.setContext("ServiceSongSelector");

  const { confirm, ConfirmDialog } = useConfirm();
  const {
    songs: catalog,
    error: catalogError,
    retry: retryCatalog,
    addSong,
    replaceSong,
  } = useSongCatalog();
  // This card's unsaved picks. Only loaded on open/date change and after a
  // save, so a background refresh never replaces someone's edits.
  const [cardPicks, setCardPicks] = useState({});
  // The picks as last loaded or saved, to tell when the card has unsaved ones
  const [savedPicks, setSavedPicks] = useState({});
  const [pickFacts, setPickFacts] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  // Save stays off until this date's picks have loaded: saving an empty,
  // unloaded card would clear the date's other songs.
  const [picksLoaded, setPicksLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const loadRequest = useRef(0);
  const [isSaving, setIsSaving] = useState(false);
  // Every service's current picks, for each card's "Last sung" line.
  // null until loaded, so cards don't flash "No earlier record".
  const [allServiceSongs, setAllServiceSongs] = useState(null);
  const [showAlert, setShowAlert] = useState(false);
  const [alertMessage, setAlertMessage] = useState("");
  const [alertType, setAlertType] = useState("success");
  const [alertPosition, setAlertPosition] = useState({ x: 0, y: 0 });
  const formRef = useRef(null);

  const loadAllServiceSongs = useCallback(async () => {
    try {
      const response = await fetchWithTimeout("/api/service-songs");
      if (!response.ok) throw new Error("Failed to fetch song history");
      const docs = await response.json();
      setAllServiceSongs(Array.isArray(docs) ? docs : []);
    } catch (error) {
      Logger.error("Failed to fetch song history:", error);
    }
  }, []);

  const applyServerPicks = useCallback((picks) => {
    const fromServer = cardPicksFrom(picks);
    setCardPicks(fromServer);
    setSavedPicks(fromServer);
    setPickFacts(factsFrom(picks));
  }, []);

  const loadCardPicks = useCallback(async () => {
    const request = ++loadRequest.current;
    setIsLoading(true);
    setPicksLoaded(false);
    setLoadError(null);
    try {
      const response = await fetchWithTimeout(
        `/api/service-songs?date=${date}`,
      );
      if (!response.ok) throw new Error("Failed to fetch selections");
      const data = await response.json();
      if (request !== loadRequest.current) return; // a newer load is running
      // `unplaced` is never shown on the card
      applyServerPicks(data?.picks);
      setPicksLoaded(true);
    } catch (error) {
      if (request !== loadRequest.current) return;
      Logger.error("Failed to fetch selections:", error);
      setLoadError(
        "This service's songs didn't load, so they can't be changed yet.",
      );
    } finally {
      if (request === loadRequest.current) setIsLoading(false);
    }
  }, [date, applyServerPicks]);

  // Unsaved picks hold off an update reload (src/lib/updateCheck.js)
  useEffect(() => {
    const key = `song-card-${date}`;
    setUnsavedWork(key, expanded && !samePicks(cardPicks, savedPicks));
    return () => setUnsavedWork(key, false);
  }, [date, expanded, cardPicks, savedPicks]);

  useEffect(() => {
    if (!expanded) return;
    loadCardPicks();
    loadAllServiceSongs();
  }, [expanded, loadCardPicks, loadAllServiceSongs]);

  const songById = useCallback(
    (songId) =>
      (catalog || []).find((s) => s._id === songId) ||
      pickFacts[songId] ||
      null,
    [catalog, pickFacts],
  );

  const handlePick = useCallback((lineId, song) => {
    setCardPicks((prev) => ({
      ...prev,
      [lineId]: { songId: String(song._id), notes: prev[lineId]?.notes || "" },
    }));
  }, []);

  const handleSongAdded = useCallback(
    (lineId, song) => {
      addSong({ ...song, _id: String(song._id) });
      handlePick(lineId, song);
    },
    [addSong, handlePick],
  );

  const handleClear = useCallback((lineId) => {
    setCardPicks((prev) => {
      const next = { ...prev };
      delete next[lineId];
      return next;
    });
  }, []);

  const handleNotesChange = useCallback((lineId, notes) => {
    setCardPicks((prev) =>
      prev[lineId] ? { ...prev, [lineId]: { ...prev[lineId], notes } } : prev,
    );
  }, []);

  // A link saved to a song reaches the catalog, so every open pick of that
  // song (on any card) shows it.
  const handleLinksSaved = useCallback(
    (song) => {
      replaceSong(song);
      setPickFacts((prev) =>
        prev[song._id] ? { ...prev, [song._id]: song } : prev,
      );
    },
    [replaceSong],
  );

  // The song lines of this service, by permanent line id.
  const songLines = (serviceDetails?.elements || [])
    .filter((el) => el?.type === SELECTABLE_SONG_TYPE && el.id)
    .map((el) => ({ id: el.id, label: labelForElement(el) || "Song" }));

  const showAlertMessage = useCallback((message, type = "success") => {
    setAlertMessage(message);
    setAlertType(type);
    setShowAlert(true);

    if (formRef.current) {
      const rect = formRef.current.getBoundingClientRect();
      setAlertPosition({
        x: rect.left + rect.width / 2,
        y: rect.top,
      });
    }

    const timeoutId = setTimeout(() => {
      setShowAlert(false);
    }, 4000);

    return () => clearTimeout(timeoutId);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!picksLoaded) {
      showAlertMessage(
        "This service's songs haven't loaded yet — nothing was saved.",
        "error",
      );
      return;
    }
    setIsSaving(true);

    try {
      // Picks in the order of worship, for the warnings
      const ordered = songLines
        .map((line) => cardPicks[line.id])
        .filter(Boolean)
        .map((p) => ({ songId: p.songId, ...songById(p.songId) }));

      const duplicates = await checkForDuplicateSongs(ordered, date);
      if (duplicates.length > 0) {
        const warning = formatDuplicateWarning(duplicates);
        const confirmUse = await confirm({
          title: "Duplicate Songs Detected",
          message: warning.message,
          details: warning.details,
          variant: "warning",
          confirmText: "Use Anyway",
          cancelText: "Cancel",
        });
        if (!confirmUse) return;
      }

      const songsWithMissingLinks = checkForMissingLinks(ordered);
      if (songsWithMissingLinks.length > 0) {
        const warning = formatLinkWarning(songsWithMissingLinks);
        const confirmSave = await confirm({
          title: "Missing Links",
          message: warning.message,
          details: warning.details,
          variant: "warning",
          confirmText: "Save Anyway",
          cancelText: "Cancel",
        });
        if (!confirmSave) return;
      }

      // The date's full set: a line left out goes back to awaiting.
      const picks = {};
      Object.entries(cardPicks).forEach(([lineId, p]) => {
        if (p?.songId)
          picks[lineId] = { songId: p.songId, notes: p.notes || "" };
      });

      const response = await fetchWithTimeout("/api/service-songs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          picks,
          // What this card loaded: the server refuses the save if someone
          // else has changed the date's songs since.
          expectedPicks: savedPicks,
          updatedBy: currentUser?.name,
        }),
      });
      const result = await response.json().catch(() => ({}));

      if (response.status === 409) {
        showAlertMessage(
          result?.error ||
            "This line was removed by the pastor — your card will reload.",
          "error",
        );
        loadCardPicks();
        return;
      }
      if (!response.ok) {
        throw new Error(result?.error || "Failed to save songs");
      }

      applyServerPicks(result?.picks);
      // Show the saved songs on this date's lines right away; the server
      // already wrote them, so the next refresh agrees.
      setServiceDetails((prev) =>
        prev?.[date]?.elements
          ? {
              ...prev,
              [date]: {
                ...prev[date],
                elements: applyPicksToElements(
                  prev[date].elements,
                  result?.picks,
                ),
              },
            }
          : prev,
      );
      showAlertMessage("Songs saved successfully");
      loadAllServiceSongs();
    } catch (error) {
      console.error("Error saving songs:", error);
      showAlertMessage(error.message || "Failed to save songs", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const readings = readingSections(serviceDetails?.elements);

  // Add this helper function to the component (before the return statement)
  const getSeasonInfo = (dateString) => {
    // First check if we already have season info from serviceDetails
    if (serviceDetails?.liturgical) {
      return {
        seasonName: serviceDetails.liturgical.seasonName || "Ordinary Time",
        seasonColor: serviceDetails.liturgical.color || "#556B2F",
        specialDay: serviceDetails.liturgical.specialDay,
      };
    }

    // If header is provided, extract season from header class
    if (header) {
      const seasonClass =
        header?.props?.className?.match(/season-header-(\w+)/)?.[1];

      if (seasonClass) {
        // Convert CSS class to proper season format (e.g., "advent" to "ADVENT")
        const seasonId = seasonClass.toUpperCase();
        const season = LITURGICAL_SEASONS[seasonId];

        if (season) {
          return {
            seasonName: season.name,
            seasonColor: season.color,
            specialDay: null,
          };
        }
      }
    }

    // If we couldn't get season info from other sources, get it from the date
    try {
      const when = parseServiceDate(dateString);
      const info = when ? getLiturgicalInfo(when) : null;
      if (info?.season) {
        return {
          seasonName: info.season.name,
          seasonColor: info.color,
          specialDay: info.specialDayId,
        };
      }
    } catch (error) {
      console.error("Error getting liturgical info:", error);
    }

    // Default fallback
    return {
      seasonName: "Ordinary Time",
      seasonColor: "#556B2F",
      specialDay: null,
    };
  };

  return (
    <div className="border rounded-lg shadow-sm bg-white flex flex-col relative">
      {" "}
      {/* Add relative */}
      {showAlert && (
        <Alert
          className={`fixed z-[60] w-80 bg-white border-${alertType === "success" ? "purple" : "red"}-700 shadow-lg rounded-lg`}
          style={{
            top: `${alertPosition.y}px`,
            left: `${alertPosition.x}px`,
            transform: "translate(-50%, -120%)",
            position: "fixed", // Make sure position is fixed
          }}
        >
          <div className="flex items-center gap-2 p-2">
            <AlertCircle
              className={`w-5 h-5 text-${alertType === "success" ? "purple" : "red"}-700`}
            />
            <AlertDescription className="text-black font-medium">
              {alertMessage}
            </AlertDescription>
          </div>
        </Alert>
      )}
      {/* Only show this header if not in mobile mode or if no header is provided */}
      {!isMobile &&
        (header ? (
          // Use the header directly with all its styling classes intact
          header
        ) : (
          // Default header if none provided
          <div className="flex items-center justify-between w-full">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-medium text-black truncate">
                  {serviceDetails?.title || "Service Title"}
                </h3>
                {serviceDetails?.type ? (
                  <span className="text-xs px-2 py-0.5 rounded flex-shrink-0 text-gray-600 bg-gray-100">
                    {serviceDetails.type === "communion"
                      ? "Communion"
                      : serviceDetails.type === "communion_potluck"
                        ? "Communion & Potluck"
                        : serviceDetails.type === "no_communion"
                          ? "No Communion"
                          : (serviceDetails.type.startsWith("service_") &&
                              customServices?.find(
                                (s) => s.id === serviceDetails.type,
                              )?.name) ||
                            serviceDetails.name ||
                            "Custom Service"}
                  </span>
                ) : (
                  <span className="text-xs px-2 py-0.5 rounded flex-shrink-0 text-amber-600 bg-amber-50 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />
                    Awaiting Pastor Input
                  </span>
                )}
              </div>
              <div className="text-xs text-gray-600">{date}</div>
            </div>

            <div className="flex items-center gap-4 flex-shrink-0 ml-4">
              <div className="flex items-center gap-2">
                <div
                  className="flex items-center gap-1 bg-purple-100 rounded px-2 py-0.5 cursor-pointer hover:bg-purple-200"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onEditTeam) {
                      onEditTeam(date); // Pass the date when calling onEditTeam
                    }
                  }}
                >
                  <span className="text-xs text-purple-700">
                    {team || "No team assigned"}
                  </span>
                  <Edit2 className="w-3 h-3 flex-shrink-0 text-purple-700" />
                </div>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleExpand(date);
                }}
                className="ml-2"
              >
                {expanded ? (
                  <ChevronUp className="w-5 h-5 text-purple-700" />
                ) : (
                  <ChevronDown className="w-5 h-5 text-purple-700" />
                )}
              </button>
            </div>
          </div>
        ))}
      {expanded && (
        <div
          className={`grid ${isMobile ? "grid-cols-1" : "grid-cols-3"} gap-4 p-3 overflow-y-auto`}
        >
          {/* Season indicator */}
          <div className="col-span-full mb-2">
            {(() => {
              const seasonInfo = getSeasonInfo(date);
              return (
                <div className="flex items-center gap-2 text-sm">
                  <div
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: seasonInfo.seasonColor }}
                  ></div>
                  <span className="font-medium">{seasonInfo.seasonName}</span>
                  {seasonInfo.specialDay && (
                    <span className="text-gray-600 ml-1">
                      • {MAJOR_FEAST_DAYS[seasonInfo.specialDay]?.name}
                    </span>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Rest of existing content */}
          {(!isMobile || (isMobile && readings.length > 0)) && (
            <div
              className={`${isMobile ? "col-span-1" : "col-span-1"} flex flex-col h-full`}
            >
              {isMobile ? (
                /* Mobile collapsible readings section */
                <details className="mb-2 group">
                  <summary className="flex items-center justify-between cursor-pointer text-purple-700 p-2 bg-gray-50 rounded font-medium text-sm">
                    <div className="flex items-center gap-1">
                      <BookOpen className="w-4 h-4" />
                      <span>Readings & Sermon</span>
                    </div>
                    <ChevronDown className="w-4 h-4 group-open:rotate-180 transition-transform" />
                  </summary>
                  <div className="p-2 text-xs bg-gray-50 rounded-b mt-1">
                    {readings.map((section) => (
                      <p
                        key={section.id}
                        className={`text-black ${section.isSermon ? "mt-2 pt-1 border-t text-purple-700" : ""}`}
                      >
                        {section.label && (
                          <span className="font-medium">{section.label}:</span>
                        )}
                        <span className="text-gray-900">
                          {" "}
                          {section.content}
                        </span>
                        {section.reference && (
                          <span className="text-gray-600 italic ml-1">
                            ({section.reference})
                          </span>
                        )}
                      </p>
                    ))}
                  </div>
                </details>
              ) : (
                /* Desktop readings section - keep as is */
                <div className="flex-1 bg-gray-50 rounded p-2 text-xs">
                  <div className="flex items-center gap-1 mb-1 text-purple-700">
                    <BookOpen className="w-3 h-3" />
                    <span className="font-medium">Readings</span>
                  </div>
                  <div className="space-y-1">
                    {serviceDetails ? (
                      readings.map((section) => (
                        <p
                          key={section.id}
                          className={`text-black ${section.isSermon ? "mt-2 pt-1 border-t text-purple-700" : ""}`}
                        >
                          {section.label && (
                            <span className="font-medium">
                              {section.label}:
                            </span>
                          )}
                          <span className="text-gray-900">
                            {" "}
                            {section.content}
                          </span>
                          {section.reference && (
                            <span className="text-gray-600 italic ml-1">
                              ({section.reference})
                            </span>
                          )}
                        </p>
                      ))
                    ) : (
                      <p className="text-black italic">
                        Readings not yet available. Songs can be updated later.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Keep reference links - more compact for mobile */}
              {isMobile ? (
                <div className="flex justify-center gap-3 text-xs p-1">
                  <a
                    href="https://hymnary.org"
                    target="_blank"
                    className="text-purple-700"
                  >
                    Hymnary
                  </a>
                  <a
                    href="https://songselect.ccli.com"
                    target="_blank"
                    className="text-purple-700"
                  >
                    SongSelect
                  </a>
                  <a
                    href="https://youtube.com"
                    target="_blank"
                    className="text-purple-700"
                  >
                    YouTube
                  </a>
                </div>
              ) : (
                /* Desktop reference links - keep as is */
                <div className="mt-auto p-2 text-xs">
                  <div className="flex gap-2 text-gray-500">
                    <span>Reference:</span>
                    <a
                      href="https://hymnary.org"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-purple-700 hover:underline"
                    >
                      Hymnary.org
                    </a>
                    <span>•</span>
                    <a
                      href="https://songselect.ccli.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-purple-700 hover:underline"
                    >
                      SongSelect
                    </a>
                    <span>•</span>
                    <a
                      href="https://youtube.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-purple-700 hover:underline"
                    >
                      YouTube
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Song selection area - full width on mobile */}
          <div className={`${isMobile ? "col-span-1" : "col-span-2"}`}>
            <form ref={formRef} onSubmit={handleSubmit} className="space-y-2">
              {isLoading ? (
                <div className="flex justify-center py-4">
                  <LoadingSpinner size="md" className="border-purple-700" />
                </div>
              ) : loadError ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800"
                >
                  <span>{loadError}</span>
                  <button
                    type="button"
                    onClick={loadCardPicks}
                    className="font-medium underline"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <>
                  {catalogError && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800"
                    >
                      <span>The song list didn&apos;t load —</span>
                      <button
                        type="button"
                        onClick={retryCatalog}
                        className="font-medium underline"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                  {songLines.map((line) => {
                    const pick = cardPicks[line.id];
                    const catalogSong =
                      pick &&
                      (catalog || []).find((s) => s._id === pick.songId);
                    return (
                      <SongSection
                        key={line.id}
                        lineId={line.id}
                        label={line.label}
                        song={pick ? songById(pick.songId) : null}
                        linksEditable={Boolean(catalogSong)}
                        notes={pick?.notes || ""}
                        songs={catalog}
                        onPick={handlePick}
                        onClear={handleClear}
                        onNotesChange={handleNotesChange}
                        onSongAdded={handleSongAdded}
                        onLinksSaved={handleLinksSaved}
                        isMobile={isMobile}
                        serviceSongs={allServiceSongs}
                        serviceDate={date}
                        today={formatServiceDate(new Date())}
                      />
                    );
                  })}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isSaving || !picksLoaded}
                      className={`px-3 py-1 text-sm bg-purple-700 text-white rounded hover:bg-purple-800 
                      ${isSaving || !picksLoaded ? "opacity-50 cursor-not-allowed" : ""}`}
                    >
                      {isSaving ? "Saving..." : "Save Songs"}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}
      <ConfirmDialog />
    </div>
  );
};

export default React.memo(ServiceSongSelector);
