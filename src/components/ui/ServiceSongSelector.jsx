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
  SELECTABLE_SONG_TYPE,
} from "@/lib/serviceElements";
import { formatServiceDate } from "@/lib/avRotation";

// Constants
const hymnalVersions = [
  { id: "cranberry", name: "Cranberry" },
  { id: "green", name: "Green" },
  { id: "blue", name: "Blue" },
];

// Add this function near the top of the file
const checkForDuplicateSongs = async (songs, currentDate) => {
  const duplicates = [];
  const currentServiceDate = new Date(currentDate); // This might be the issue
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

// Add this function near the top
const cleanSongSelections = (selections) => {
  if (!selections) return {};

  const cleanedSelections = {};
  Object.entries(selections).forEach(([slot, selection]) => {
    if (selection?.title) {
      cleanedSelections[slot] = {
        ...selection,
        title: selection.title.trim(),
        number: selection.number?.trim() || "",
        hymnal: selection.hymnal?.trim() || "",
        author: selection.author?.trim() || "",
        sheetMusic: selection.sheetMusic?.trim() || "",
        youtube: selection.youtube?.trim() || "",
        notes: selection.notes?.trim() || "",
      };
    }
  });
  return cleanedSelections;
};

// INTERIM (Task 12 rewrites this card): the card still keys its song states
// "song_N" by position, while the server stores picks by line id. These two
// helpers translate at the edges, against the order of worship on screen.
const songLinesOf = (details) =>
  (details?.elements || []).filter((el) => el?.type === SELECTABLE_SONG_TYPE);

const slotsFromPicks = (details, picks) => {
  const slots = {};
  songLinesOf(details).forEach((el, i) => {
    if (el.id && picks?.[el.id]) slots[`song_${i}`] = picks[el.id];
  });
  return slots;
};

// Add near other helper functions
const isValidSongData = (song) => {
  if (!song) return false;

  // For hymns, require at least title and number
  if (song.type === "hymn") {
    return Boolean(song.title && song.number);
  }

  // For contemporary songs, require at least title
  return Boolean(song.title);
};

// Add this function near other helper functions
const checkForMissingLinks = (songSelections) => {
  const songsWithMissingLinks = songSelections
    .filter((song) => song?.title) // Only check songs with titles
    .map((song) => {
      const missingLinks = [];

      if (song.type === "hymn") {
        if (!song.sheetMusic) missingLinks.push("Hymnary.org");
      } else {
        // Contemporary
        if (!song.sheetMusic) missingLinks.push("SongSelect");
      }

      if (!song.youtube) missingLinks.push("YouTube");

      return {
        title: song.title,
        missingLinks,
      };
    })
    .filter((result) => result.missingLinks.length > 0);

  return songsWithMissingLinks;
};

const formatLinkWarning = (songsWithMissingLinks) => {
  const details = songsWithMissingLinks.map((song) => {
    return `"${song.title}" needs: ${song.missingLinks.join(", ")}`;
  });

  return {
    message: "Adding links helps team members find resources:",
    details,
  };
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
  availableSongs,
  header,
  isMobile = false, // Add this prop
}) => {
  // Set context for all logs in this component
  Logger.setContext("ServiceSongSelector");

  const { confirm, ConfirmDialog } = useConfirm();
  const serviceDetailsRef = useRef(serviceDetails);
  serviceDetailsRef.current = serviceDetails;
  const [serviceSongStates, setServiceSongStates] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // Every service's current picks, for each card's "Last sung" line.
  // null until loaded, so cards don't flash "No earlier record".
  const [allServiceSongs, setAllServiceSongs] = useState(null);
  const [showAlert, setShowAlert] = useState(false);
  const [alertMessage, setAlertMessage] = useState("");
  const [alertType, setAlertType] = useState("success");
  const [alertPosition, setAlertPosition] = useState({ x: 0, y: 0 });
  const formRef = useRef(null); // Add this ref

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

  // First, update useEffect for proper state initialization
  // Update the useEffect that handles fetching selections
  useEffect(() => {
    if (!expanded) return;

    const fetchSelections = async () => {
      setIsLoading(true);
      try {
        const selectionsResponse = await fetchWithTimeout(
          `/api/service-songs?date=${date}`,
        );
        if (!selectionsResponse.ok)
          throw new Error("Failed to fetch selections");
        const selectionsData = await selectionsResponse.json();

        if (selectionsData?.picks) {
          const current = serviceDetailsRef.current;
          const cleanedSelections = cleanSongSelections(
            slotsFromPicks(current?.[date] || current, selectionsData.picks),
          );
          setServiceSongStates(cleanedSelections);
        }
      } catch (error) {
        Logger.error("Failed to fetch selections:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchSelections();
    loadAllServiceSongs();
  }, [expanded, date, loadAllServiceSongs]);

  // Add near top of component
  useEffect(() => {}, [date, serviceDetails]);
  const handleSongStateUpdate = useCallback((slot, newState) => {
    setServiceSongStates((prev) => {
      // Create a clean state object preserving all existing valid song slots
      const cleanState = {};
      const songSlotRegex = /^song_\d+$/;

      // Keep all existing slots that follow the song pattern
      Object.keys(prev).forEach((key) => {
        if (songSlotRegex.test(key) && prev[key]) {
          cleanState[key] = prev[key];
        }
      });

      // Add new state
      return {
        ...cleanState,
        [slot]: {
          ...cleanState[slot],
          ...newState,
        },
      };
    });
  }, []);

  // Add this helper function near your other helper functions
  const getReadingSections = (serviceDetails) => {
    if (!serviceDetails?.elements) return [];

    return serviceDetails.elements
      .filter(
        (element) =>
          element.type === "reading" ||
          element.type === "message" ||
          (element.type === "liturgy" &&
            (element.content.toLowerCase().includes("reading:") ||
              element.content.toLowerCase().includes("sermon:") ||
              element.content.toLowerCase().includes("gospel:"))),
      )
      .map((element) => {
        const isSermon =
          element.type === "message" ||
          element.content.toLowerCase().includes("sermon:");

        let label = "";
        let content = element.content;

        // Split only on first colon
        const colonIndex = element.content.indexOf(":");
        if (colonIndex !== -1) {
          label = element.content.substring(0, colonIndex).trim();
          content = element.content.substring(colonIndex + 1).trim();
        } else {
          label = element.label || "";
        }

        return {
          id:
            element.id || `reading_${Math.random().toString(36).substr(2, 9)}`,
          label: label,
          content: content,
          reference: element.reference || "",
          type: element.type,
          isSermon,
        };
      });
  };

  // Add this after getReadingSections
  const getRequiredSongSections = (serviceDetails) => {
    if (!serviceDetails?.elements) return [];

    return serviceDetails.elements
      .filter((element) => element.type === "song_hymn")
      .map((element, index) => {
        // Ensure we always have a numeric index for the ID
        const songId = index.toString();

        return {
          id: `song_${songId}`, // Always use numeric index for consistency
          label: element.content?.split(":")[0]?.trim() || "Song",
          content: element.content || "",
          reference: element.reference || "",
          selection: element.selection || null,
        };
      });
  };

  // Memoize showAlertMessage
  const showAlertMessage = useCallback((message, type = "success") => {
    setAlertMessage(message);
    setAlertType(type);
    setShowAlert(true);

    // Make sure we're finding the form correctly
    if (formRef.current) {
      const rect = formRef.current.getBoundingClientRect();
      setAlertPosition({
        x: rect.left + rect.width / 2,
        y: rect.top,
      });
    }

    // Increase timeout and add cleanup
    const timeoutId = setTimeout(() => {
      setShowAlert(false);
    }, 3000);

    return () => clearTimeout(timeoutId);
  }, []); // Empty dependency array since it only uses setState functions

  // Handle form submission
  // Update the handleSubmit function to include duplicate song checking
  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSaving(true);

    try {
      // Check for duplicate songs before saving
      // IMPORTANT: Sort the keys to ensure consistent order (song_0, song_1, song_2, etc.)
      // Object.values() does NOT guarantee order, which can cause song order mismatches
      const sortedKeys = Object.keys(serviceSongStates).sort((a, b) => {
        const numA = parseInt(a.split("_")[1] || "0");
        const numB = parseInt(b.split("_")[1] || "0");
        return numA - numB;
      });
      const songSelections = sortedKeys.map((key) => serviceSongStates[key]);
      const duplicates = await checkForDuplicateSongs(songSelections, date);

      if (duplicates.length > 0) {
        // Create warning message
        const warning = formatDuplicateWarning(duplicates);

        // Show confirmation dialog
        const confirmUse = await confirm({
          title: "Duplicate Songs Detected",
          message: warning.message,
          details: warning.details,
          variant: "warning",
          confirmText: "Use Anyway",
          cancelText: "Cancel",
        });

        if (!confirmUse) {
          setIsSaving(false);
          return; // Exit without saving if user cancels
        }
      }

      // Add missing links check
      const songsWithMissingLinks = checkForMissingLinks(songSelections);
      if (songsWithMissingLinks.length > 0) {
        // Create warning message
        const warning = formatLinkWarning(songsWithMissingLinks);

        // Show confirmation dialog
        const confirmSave = await confirm({
          title: "Missing Links",
          message: warning.message,
          details: warning.details,
          variant: "warning",
          confirmText: "Save Anyway",
          cancelText: "Cancel",
        });

        if (!confirmSave) {
          setIsSaving(false);
          return; // Exit without saving if user cancels
        }
      }

      // Add this section to save songs to the songs collection.
      // INTERIM: the returned song id is what the pick is saved by.
      const songIdBySlot = {};
      await Promise.all(
        sortedKeys.map(async (slot) => {
          const song = serviceSongStates[slot];
          if (!isValidSongData(song)) return;

          try {
            const res = await fetchWithTimeout("/api/songs", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                title: song.title,
                type: song.type,
                number: song.number || "",
                hymnal: song.hymnal || "",
                author: song.author || "",
                hymnaryLink: song.type === "hymn" ? song.sheetMusic : "",
                songSelectLink:
                  song.type === "contemporary" ? song.sheetMusic : "",
                youtubeLink: song.youtube || "",
                // No notes: they belong to this service, not the song
                lastUpdated: new Date().toISOString(),
              }),
            });
            const data = res?.ok ? await res.json() : null;
            const id = data?.song?._id || song.songId;
            if (id) songIdBySlot[slot] = String(id);
          } catch (error) {
            console.error(`Failed to save song: ${song.title}`, error);
          }
        }),
      );

      // FIXED: Update how we access service details
      // First check if serviceDetails is an object with date keys or if it's already the data for this date
      const serviceDetailsForDate = serviceDetails[date] || serviceDetails;

      // Now check if we have elements
      if (!serviceDetailsForDate?.elements) {
        console.error("Service details structure:", serviceDetails);
        throw new Error(`No service elements found for date: ${date}`);
      }

      // Picks go to the server by line id; the server writes the song lines
      const picks = {};
      songLinesOf(serviceDetailsForDate).forEach((el, i) => {
        const slot = `song_${i}`;
        const songId = songIdBySlot[slot] || serviceSongStates[slot]?.songId;
        if (!el.id || !songId) return;
        picks[el.id] = {
          songId: String(songId),
          notes: serviceSongStates[slot]?.notes || "",
        };
      });

      const serviceSongsResponse = await fetchWithTimeout(
        "/api/service-songs",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date,
            picks,
            updatedBy: currentUser?.name,
          }),
        },
      );

      if (!serviceSongsResponse.ok) {
        const failure = await serviceSongsResponse.json().catch(() => ({}));
        throw new Error(failure?.error || "Failed to save to service_songs");
      }
      const saved = await serviceSongsResponse.json();
      const updatedElements = applyPicksToElements(
        serviceDetailsForDate.elements,
        saved?.picks || picks,
      );

      // Update local state - adapt based on the structure of serviceDetails
      if (serviceDetails[date]) {
        // If serviceDetails has dates as keys
        setServiceDetails((prev) => ({
          ...prev,
          [date]: {
            ...prev[date],
            elements: updatedElements,
          },
        }));
      } else {
        // If serviceDetails is already for the current date
        setServiceDetails((prev) => ({
          ...prev,
          elements: updatedElements,
        }));
      }
      showAlertMessage("Songs saved successfully");
      loadAllServiceSongs();
    } catch (error) {
      console.error("Error saving songs:", error);
      showAlertMessage("Failed to save songs", "error");
    } finally {
      setIsSaving(false);
    }
  };

  // Add this before the return statement - define readings variable
  const readings = getReadingSections(serviceDetails);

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
      const [month, day, year] = dateString.split("/").map(Number);
      const info = getLiturgicalInfo(new Date(2000 + year, month - 1, day));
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
                      getReadingSections(serviceDetails).map((section) => (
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
              ) : (
                <>
                  {getRequiredSongSections(serviceDetails).map((section) => (
                    <SongSection
                      key={section.id}
                      slot={section.id}
                      label={section.label}
                      songState={
                        serviceSongStates[section.id] || {
                          type: "hymn",
                          title: "",
                          number: "",
                          hymnal: "",
                          author: "",
                          sheetMusic: "",
                          youtube: "",
                          notes: "",
                        }
                      }
                      onSongStateUpdate={handleSongStateUpdate}
                      availableSongs={availableSongs}
                      currentUser={currentUser}
                      hymnalVersions={hymnalVersions}
                      isMobile={isMobile}
                      serviceSongs={allServiceSongs}
                      serviceDate={date}
                      today={formatServiceDate(new Date())}
                    />
                  ))}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isSaving}
                      className={`px-3 py-1 text-sm bg-purple-700 text-white rounded hover:bg-purple-800 
                      ${isSaving ? "opacity-50 cursor-not-allowed" : ""}`}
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
