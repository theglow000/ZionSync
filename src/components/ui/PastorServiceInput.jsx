import React, { useState, useEffect, useRef } from "react";
import { Card } from "@/components/ui/card";
import {
  ChevronDown,
  X,
  Edit2,
  Trash2,
  ArrowLeft,
  Save,
  FileText,
} from "lucide-react";
import AddCustomService from "./AddCustomService";
import useResponsive from "../../hooks/useResponsive";
import { useConfirm } from "../../hooks/useConfirm";
import { fetchWithTimeout } from "../../lib/api-utils";
import { classifyLine } from "@/lib/elementClassifier";
import { assignLineIds, picksWithoutLine } from "@/lib/lineIds";
import { labelForElement } from "@/lib/serviceElements";
import { parseServiceDate } from "@/lib/serviceDate";

// Helper functions
export const getSundayInfo = (dateStr) => {
  const fullDate = parseServiceDate(dateStr);
  if (!fullDate)
    return {
      sundayNumber: 0,
      isSunday: false,
      formattedDate: String(dateStr ?? ""),
      sundayInfo: "",
    };
  const day = fullDate.getDate();
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const firstDay = new Date(fullDate.getFullYear(), fullDate.getMonth(), 1);
  const firstSunday = 1 + ((7 - firstDay.getDay()) % 7);
  const sundayNumber = Math.ceil((fullDate.getDate() - firstSunday + 1) / 7);
  const isSunday = fullDate.getDay() === 0;

  const nthDay = (n) => {
    if (n > 3 && n < 21) return "th";
    switch (n % 10) {
      case 1:
        return "st";
      case 2:
        return "nd";
      case 3:
        return "rd";
      default:
        return "th";
    }
  };

  return {
    sundayNumber,
    isSunday,
    formattedDate: `${months[fullDate.getMonth()]} ${day}${nthDay(day)}, ${fullDate.getFullYear()}`,
    sundayInfo: `${sundayNumber}${nthDay(sundayNumber)} Sunday of the Month`,
  };
};

// Lines keep their permanent ids: an edited line is matched back to its
// stored element by text, then by label, so a song pick stays on its line.
export const parseServiceContent = (content, existingElements = []) => {
  if (!content) return [];
  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return assignLineIds(existingElements, lines, classifyLine);
};

// What the save sends. Song selections are written only by the server, from
// the worship team's picks, so none is sent.
export const buildSaveElements = (elements, details = {}) =>
  elements.map((element) => {
    const d = details[element.id] || {};
    return {
      id: element.id,
      type: element.type,
      content: element.content,
      reference: d.reference ?? element.reference ?? "",
      notes: d.notes ?? element.notes ?? "",
      required: element.required,
    };
  });

// Picks whose line would be gone after this save, labelled from the lines
// they were on.
export const songsComingOff = (elements, picks, previousElements = []) => {
  const labels = new Map(
    previousElements
      .filter((el) => el?.id)
      .map((el) => [el.id, labelForElement(el)]),
  );
  return picksWithoutLine(elements, picks).map((p) => ({
    ...p,
    label: p.label || labels.get(p.lineId) || "",
  }));
};

export const getDefaultServiceType = (dateStr) => {
  const { sundayNumber, isSunday } = getSundayInfo(dateStr);
  if (!isSunday) return "no_communion";
  if (sundayNumber === 3) return "communion_potluck";
  if (sundayNumber === 1) return "communion";
  return "no_communion";
};

const getLordsPrayerFormat = (dateStr) => {
  const { sundayNumber } = getSundayInfo(dateStr);
  return sundayNumber === 1 ? "The Lord's Prayer-Sung" : "The Lord's Prayer";
};

const mainServiceTypes = [
  { id: "no_communion", name: "No Communion" },
  { id: "communion", name: "Communion" },
  { id: "communion_potluck", name: "Communion with Potluck" },
];

export const getStandardServiceElements = (date) => ({
  no_communion: [
    { content: "Prelude & Lighting of Candles", type: "liturgy" },
    { content: "Welcome & Announcements", type: "liturgy" },
    { content: "Opening Hymn:", type: "song_hymn" },
    { content: "Confession and Forgiveness (pg. 94-96)", type: "liturgy" },
    { content: "Greeting", type: "liturgy" },
    { content: "Kyrie & Hymn of Praise", type: "liturgical_song" },
    { content: "Prayer of the Day", type: "liturgy" },
    { content: "Children's Message", type: "liturgy" },
    { content: "First Reading:", type: "reading" },
    { content: "Psalm Reading:", type: "reading" },
    { content: "Second Reading:", type: "reading" },
    {
      content: "Gospel Acclamation - Alleluia (pg. 102)",
      type: "liturgical_song",
    },
    { content: "Gospel Reading:", type: "reading" },
    { content: "Sermon:", type: "message" },
    { content: "Hymn of the Day:", type: "song_hymn" },
    { content: "The Apostle's Creed", type: "liturgy" },
    { content: "Prayers of the Church", type: "liturgy" },
    { content: "Sharing of the Peace", type: "liturgy" },
    {
      content: 'Offering & Offertory - "Create In Me" (#186)',
      type: "liturgical_song",
    },
    { content: "Offering Prayer", type: "liturgy" },
    { content: "Blessing", type: "liturgy" },
    { content: "Sending Song:", type: "song_hymn" },
    { content: "Dismissal", type: "liturgy" },
    { content: "Postlude", type: "liturgy" },
  ],

  communion: [
    { content: "Prelude & Lighting of Candles", type: "liturgy" },
    { content: "Welcome & Announcements", type: "liturgy" },
    { content: "Opening Hymn:", type: "song_hymn" },
    { content: "Confession and Forgiveness (pg. 94-96)", type: "liturgy" },
    { content: "Greeting", type: "liturgy" },
    { content: "Kyrie & Hymn of Praise", type: "liturgical_song" },
    { content: "Prayer of the Day", type: "liturgy" },
    { content: "Children's Message", type: "liturgy" },
    { content: "First Reading:", type: "reading" },
    { content: "Psalm Reading:", type: "reading" },
    { content: "Second Reading:", type: "reading" },
    {
      content: "Gospel Acclamation - Alleluia (pg. 102)",
      type: "liturgical_song",
    },
    { content: "Gospel Reading:", type: "reading" },
    { content: "Sermon:", type: "message" },
    { content: "Hymn of the Day:", type: "song_hymn" },
    { content: "The Apostle's Creed", type: "liturgy" },
    { content: "Prayers of the Church", type: "liturgy" },
    { content: "Sharing of the Peace", type: "liturgy" },
    {
      content: 'Offering & Offertory -"Create In Me" (#186)',
      type: "liturgical_song",
    },
    { content: "Offering Prayer", type: "liturgy" },
    { content: "Words of Institution", type: "liturgy" },
    { content: getLordsPrayerFormat(date), type: "liturgical_song" },
    {
      content:
        'Communion Preparation Hymn - "Change My Heart O God" (#801 Cranberry)',
      type: "liturgical_song",
    },
    { content: "Distribution of Communion", type: "liturgy" },
    { content: "Blessing", type: "liturgy" },
    { content: "Sending Song:", type: "song_hymn" },
    { content: "Dismissal", type: "liturgy" },
    { content: "Postlude", type: "liturgy" },
  ],

  communion_potluck: [
    { content: "Prelude & Lighting of Candles", type: "liturgy" },
    { content: "Welcome & Announcements", type: "liturgy" },
    { content: "Opening Hymn:", type: "song_hymn" },
    { content: "Confession and Forgiveness (pg. 94-96)", type: "liturgy" },
    { content: "Greeting", type: "liturgy" },
    { content: "Kyrie & Hymn of Praise", type: "liturgical_song" },
    { content: "Prayer of the Day", type: "liturgy" },
    { content: "Children's Message", type: "liturgy" },
    { content: "First Reading:", type: "reading" },
    { content: "Psalm Reading:", type: "reading" },
    { content: "Second Reading:", type: "reading" },
    {
      content: "Gospel Acclamation - Alleluia (pg. 102)",
      type: "liturgical_song",
    },
    { content: "Gospel Reading:", type: "reading" },
    { content: "Sermon:", type: "message" },
    { content: "Hymn of the Day:", type: "song_hymn" },
    { content: "The Apostle's Creed", type: "liturgy" },
    { content: "Prayers of the Church", type: "liturgy" },
    { content: "Sharing of the Peace", type: "liturgy" },
    {
      content: 'Offering & Offertory -"Create In Me" (#186)',
      type: "liturgical_song",
    },
    { content: "Offering Prayer", type: "liturgy" },
    { content: "Words of Institution", type: "liturgy" },
    { content: getLordsPrayerFormat(date), type: "liturgical_song" },
    {
      content:
        'Communion Preparation Hymn - "Change My Heart O God" (#801 Cranberry)',
      type: "liturgical_song",
    },
    { content: "Distribution of Communion", type: "liturgy" },
    { content: "Blessing", type: "liturgy" },
    { content: "Sending Song:", type: "song_hymn" },
    { content: "Table Prayer", type: "liturgy" },
    { content: "Dismissal", type: "liturgy" },
    { content: "Postlude", type: "liturgy" },
  ],
});

const PastorServiceInput = ({ date, onClose, onSave, serviceDetails }) => {
  // Add the responsive hook
  const { isMobile } = useResponsive();
  const { confirm, ConfirmDialog } = useConfirm();

  // Create refs for dynamic layout adjustments
  const cardRef = useRef(null);
  const editorRef = useRef(null);
  const elementsListRef = useRef(null);

  // State management
  const [selectedType, setSelectedType] = useState(() =>
    getDefaultServiceType(date),
  );
  const [showCustomDropdown, setShowCustomDropdown] = useState(false);
  const [orderOfWorship, setOrderOfWorship] = useState("");
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [customServices, setCustomServices] = useState([]);
  const customServicesRef = useRef(customServices);
  customServicesRef.current = customServices;
  const [hasExistingContent, setHasExistingContent] = useState(false);
  const [isCustomService, setIsCustomService] = useState(false);
  // The saved order loads once per date. Until it has, the editor is
  // read-only and Save is off, so neither a late answer overwrites the
  // pastor's typing nor a save replaces an order the pastor never saw.
  const [contentLoaded, setContentLoaded] = useState(false);
  const [contentLoadError, setContentLoadError] = useState(null);
  const loadedTypeRef = useRef(null);

  // Add state for the new two-step workflow
  const [currentStep, setCurrentStep] = useState("main"); // 'main', 'editor'
  const [serviceElementLines, setServiceElementLines] = useState([]);
  const [elementDetails, setElementDetails] = useState({});

  // Add this at the start of the component
  const standardServiceElements = getStandardServiceElements(date);

  // Service Templates
  const getServiceTemplates = () => ({
    no_communion: `Prelude & Lighting of Candles
Welcome & Announcements
Opening Hymn: 
Confession and Forgiveness (pg. 94-96)
Greeting
Kyrie & Hymn of Praise
Prayer of the Day
Children's Message
First Reading: 
Psalm Reading:
Second Reading: 
Gospel Acclamation - Alleluia (pg. 102)
Gospel Reading: 
Sermon: 
Hymn of the Day: 
The Apostle's Creed
Prayers of the Church
Sharing of the Peace
Offering & Offertory - "Create In Me" (#186)
Offering Prayer
Blessing
Sending Song: 
Dismissal
Postlude`,

    communion: `Prelude & Lighting of Candles
Welcome & Announcements
Opening Hymn: 
Confession and Forgiveness (pg. 94-96)
Greeting
Kyrie & Hymn of Praise
Prayer of the Day
Children's Message
First Reading: 
Psalm Reading:
Second Reading: 
Gospel Acclamation - Alleluia (pg. 102)
Gospel Reading: 
Sermon: 
Hymn of the Day: 
The Apostle's Creed
Prayers of the Church
Sharing of the Peace
Offering & Offertory -"Create In Me" (#186)
Offering Prayer
Words of Institution
${getLordsPrayerFormat(date)}
Communion Preparation Hymn - "Change My Heart O God" (#801 Cranberry)
Distribution of Communion
Blessing
Sending Song: 
Dismissal
Postlude`,

    communion_potluck: `Prelude & Lighting of Candles
Welcome & Announcements
Opening Hymn: 
Confession and Forgiveness (pg. 94-96)
Greeting
Kyrie & Hymn of Praise
Prayer of the Day
Children's Message
First Reading: 
Psalm Reading:
Second Reading: 
Gospel Acclamation - Alleluia (pg. 102)
Gospel Reading: 
Sermon: 
Hymn of the Day: 
The Apostle's Creed
Prayers of the Church
Sharing of the Peace
Offering & Offertory -"Create In Me" (#186)
Offering Prayer
Words of Institution
${getLordsPrayerFormat(date)}
Communion Preparation Hymn - "Change My Heart O God" (#801 Cranberry)
Distribution of Communion
Blessing
Sending Song: 
Table Prayer
Dismissal
Postlude`,
  });

  // Fetch custom services
  useEffect(() => {
    const fetchCustomServices = async () => {
      try {
        const response = await fetchWithTimeout("/api/custom-services");
        if (response.ok) {
          const data = await response.json();
          setCustomServices(data);
        }
      } catch (error) {
        console.error("Error fetching custom services:", error);
      }
    };

    fetchCustomServices();
  }, []);

  // Update useEffect to load service content
  useEffect(() => {
    let isMounted = true; // Prevent state updates after unmount

    const fetchExistingContent = async () => {
      setContentLoaded(false);
      setContentLoadError(null);
      try {
        const response = await fetchWithTimeout(
          `/api/service-details?date=${date}`,
        );
        if (!isMounted) return;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = await response.json();
        if (!isMounted) return;

        if (data && data.content) {
          // Existing content found - batch all state updates.
          // Whether its type is a custom service is settled again when the
          // custom-services list arrives (effect below).
          loadedTypeRef.current = data.type || null;
          const isCustom = customServicesRef.current.some(
            (s) => s.id === data.type,
          );
          const parsedElements = parseServiceContent(
            data.content,
            data.elements,
          );

          // Initialize element details from existing data
          const details = {};
          if (data.elements) {
            data.elements.forEach((element) => {
              details[element.id] = {
                reference: element.reference || "",
                notes: element.notes || "",
              };
            });
          }

          // Batch state updates using functional updates to prevent race conditions
          setOrderOfWorship(data.content);
          setSelectedType(data.type || getDefaultServiceType(date));
          setIsCustomService(isCustom);
          setHasExistingContent(true);
          setServiceElementLines(parsedElements);
          setElementDetails(details);
        } else if (!hasExistingContent) {
          // No existing content - set defaults with batched updates
          const defaultType = getDefaultServiceType(date);
          const defaultContent = getServiceTemplates()[defaultType];
          const parsedElements = parseServiceContent(defaultContent);

          setSelectedType(defaultType);
          setOrderOfWorship(defaultContent);
          setServiceElementLines(parsedElements);
          setIsCustomService(false);
        }
        setContentLoaded(true);
      } catch (error) {
        if (!isMounted) return;
        console.error("Error fetching existing content:", error);
        setContentLoadError(
          "The saved order of worship didn't load. Close this and open it again.",
        );
      }
    };

    fetchExistingContent();

    return () => {
      isMounted = false; // Cleanup to prevent state updates on unmounted component
    };
  }, [date]);

  // A loaded custom-service type is recognised once the list arrives
  useEffect(() => {
    if (loadedTypeRef.current)
      setIsCustomService(
        customServices.some((s) => s.id === loadedTypeRef.current),
      );
  }, [customServices]);

  // Add a cleanup effect when the component unmounts
  useEffect(() => {
    return () => {
      // Reset states when component unmounts
      setSelectedType(getDefaultServiceType(date));
      setIsCustomService(false);
      setOrderOfWorship("");
      setHasExistingContent(false);
    };
  }, []);

  // Add this effect to persist custom service selection
  useEffect(() => {
    // A loaded order is the pastor's own text: never replace it with the
    // template (the custom-services list often arrives after it).
    if (hasExistingContent) return;
    if (isCustomService && selectedType) {
      const customService = customServices.find((s) => s.id === selectedType);
      if (customService) {
        const content = customService.order || customService.template;
        setOrderOfWorship(content);
        setHasExistingContent(false);

        setServiceElementLines((prev) => parseServiceContent(content, prev));
      }
    }
  }, [isCustomService, selectedType, customServices, date, hasExistingContent]);

  // Update the handleServiceTypeChange to preserve selections when possible
  const handleServiceTypeChange = async (typeId) => {
    if (!hasExistingContent) {
      const elements = standardServiceElements[typeId];
      const content = elements.map((el) => el.content).join("\n");
      const parsedElements = parseServiceContent(content, serviceElementLines);

      // Batch state updates to prevent race conditions
      setSelectedType(typeId);
      setIsCustomService(false);
      setOrderOfWorship(content);
      setServiceElementLines(parsedElements);
      setHasExistingContent(false);
      return;
    }

    const confirmed = await confirm({
      title: "Change Service Type",
      message:
        "Changing service type will reset the order of worship. Continue?",
      variant: "warning",
      confirmText: "Continue",
      cancelText: "Cancel",
    });

    if (confirmed) {
      const elements = standardServiceElements[typeId];
      const content = elements.map((el) => el.content).join("\n");
      const parsedElements = parseServiceContent(content, serviceElementLines);

      // Batch state updates to prevent race conditions
      setSelectedType(typeId);
      setIsCustomService(false);
      setOrderOfWorship(content);
      setServiceElementLines(parsedElements);
      setHasExistingContent(false);
    }
  };

  // Replace the custom service selection handler
  const handleCustomServiceSelection = async (service) => {
    if (!hasExistingContent) {
      const content = service.order || service.template;
      const parsedElements = parseServiceContent(content, serviceElementLines);

      // Batch state updates
      setSelectedType(service.id);
      setIsCustomService(true);
      setOrderOfWorship(content);
      setServiceElementLines(parsedElements);
      setShowCustomDropdown(false);
      return;
    }

    const confirmed = await confirm({
      title: "Change Service Type",
      message:
        "Changing service type will reset the order of worship. Continue?",
      variant: "warning",
      confirmText: "Continue",
      cancelText: "Cancel",
    });

    if (confirmed) {
      const content = service.order || service.template;
      const parsedElements = parseServiceContent(content, serviceElementLines);

      // Batch state updates
      setSelectedType(service.id);
      setIsCustomService(true);
      setOrderOfWorship(content);
      setServiceElementLines(parsedElements);
      setShowCustomDropdown(false);
    }
  };

  // Add a new function to handle toggling to the editor view
  const openOrderEditor = () => {
    setCurrentStep("editor");
  }; // Add a function to handle saving the order of worship and returning to main view
  // The stored line ids this editor loaded. The server refuses a save that
  // shares no id with the stored order unless it names one here (a tab
  // opened before the line-id conversion can't, and would wipe the picks).
  const loadedLineIds = () => [
    ...new Set(
      [...(serviceDetails?.[date]?.elements || []), ...serviceElementLines]
        .map((el) => el?.id)
        .filter(Boolean),
    ),
  ];

  // Lists the worship team's picks that this save would take off the order
  // of worship (e.g. a renamed song line gets a new id) and asks the pastor.
  // Returns the line ids the pastor agreed to drop, or null to cancel.
  const confirmSongsComingOff = async (elements) => {
    let picks = {};
    try {
      const response = await fetchWithTimeout(
        `/api/service-songs?date=${date}`,
      );
      if (response.ok) picks = (await response.json())?.picks || {};
    } catch (error) {
      // The server still reports any song it takes off after the save.
      console.error("Error loading song picks:", error);
    }

    const previous = [
      ...(serviceDetails?.[date]?.elements || []),
      ...serviceElementLines,
    ];
    const comingOff = songsComingOff(elements, picks, previous);
    if (comingOff.length === 0) return [];

    const confirmed = await confirm({
      title: "Songs Coming Off",
      message: "These songs will come off the order of worship:",
      details: comingOff.map(({ label, title }) =>
        label ? `${label} — ${title}` : title,
      ),
      variant: "warning",
      confirmText: "Save Anyway",
      cancelText: "Cancel",
    });
    return confirmed ? comingOff.map((p) => p.lineId) : null;
  };

  const saveOrderAndReturnToMain = async () => {
    try {
      const parsedElements = parseServiceContent(
        orderOfWorship,
        serviceElementLines,
      );
      const finalElements = buildSaveElements(parsedElements, elementDetails);

      const droppedLineIds = await confirmSongsComingOff(finalElements);
      if (!droppedLineIds) return;

      const updatedDetails = {};
      finalElements.forEach(({ id, reference, notes }) => {
        updatedDetails[id] = { reference, notes };
      });
      setServiceElementLines(parsedElements);
      setElementDetails(updatedDetails);

      await onSave({
        type: selectedType,
        content: orderOfWorship,
        elements: finalElements,
        droppedLineIds,
        loadedLineIds: loadedLineIds(),
      });

      // Return to main view only after successful save
      setCurrentStep("main");
    } catch (error) {
      console.error("Error saving order of worship:", error);
      // Show error to user using confirm dialog
      await confirm({
        title: "Save Failed",
        message: "Failed to save changes. Please try again.",
        details: [error.message || "An unexpected error occurred"],
        variant: "error",
        confirmText: "OK",
        cancelText: null,
      });
    }
  };

  // A type change keeps the line's id, so its notes and pick stay with it
  const handleElementTypeChange = (elementIndex, newType) => {
    setServiceElementLines((prev) =>
      prev.map((element, i) =>
        i === elementIndex ? { ...element, type: newType } : element,
      ),
    );
  };

  // Add a function to update element details
  const updateElementDetail = (elementId, field, value) => {
    // This function ensures updates are isolated to the specific element only
    setElementDetails((prev) => {
      // Create a new object to avoid reference issues
      const newDetails = { ...prev };

      // Make sure we're updating only the specific element
      newDetails[elementId] = {
        ...(prev[elementId] || {}),
        [field]: value,
      };

      return newDetails;
    });
  };

  // Update the handleSave function to use serviceElementLines when available
  const handleSave = async () => {
    try {
      // Validation checks
      if (!orderOfWorship || !orderOfWorship.trim()) {
        await confirm({
          title: "No Content",
          message:
            "Order of worship is empty. Please add content before saving.",
          variant: "error",
          confirmText: "OK",
          cancelText: null,
        });
        return;
      }

      if (!serviceElementLines || serviceElementLines.length === 0) {
        await confirm({
          title: "No Elements",
          message:
            "No service elements found. Please edit the order of worship first.",
          variant: "error",
          confirmText: "OK",
          cancelText: null,
        });
        return;
      }

      const elements = buildSaveElements(serviceElementLines, elementDetails);

      const droppedLineIds = await confirmSongsComingOff(elements);
      if (!droppedLineIds) return;

      // Call onSave with validated data
      await onSave({
        type: selectedType,
        content: orderOfWorship,
        elements,
        droppedLineIds,
        loadedLineIds: loadedLineIds(),
      });
    } catch (error) {
      console.error("Error in handleSave:", error);
      await confirm({
        title: "Save Failed",
        message: "Failed to save service details. Please try again.",
        details: [error.message || "An unexpected error occurred"],
        variant: "error",
        confirmText: "OK",
        cancelText: null,
      });
    }
  };

  // Function to adjust layout sizes based on available space
  const adjustLayoutSizes = () => {
    if (!cardRef.current) return;

    const cardHeight = cardRef.current.offsetHeight;
    const headerHeight = 70; // Approximate header height
    const footerHeight = 70; // Approximate footer height
    const serviceTypeHeight = 220; // Approximate height of service type selection
    const orderTitleHeight = 40; // Height of order of worship title
    const padding = 32; // Total vertical padding

    // Calculate available height for elements list - use a larger portion of the available space
    const availableHeight =
      cardHeight -
      headerHeight -
      footerHeight -
      serviceTypeHeight -
      orderTitleHeight -
      padding;
    const editorHeight = Math.max(300, Math.min(600, availableHeight));

    if (editorRef.current) {
      editorRef.current.style.height = `${editorHeight}px`;
    }

    if (elementsListRef.current) {
      // Use more screen space for the elements list
      elementsListRef.current.style.maxHeight = `${Math.max(400, availableHeight)}px`;
      elementsListRef.current.style.height = `${Math.max(400, availableHeight)}px`;
    }
  };

  // Track window resize for optimal layout
  useEffect(() => {
    const handleResize = () => {
      adjustLayoutSizes();
    };

    window.addEventListener("resize", handleResize);

    // Initial adjustment after component mounts
    setTimeout(adjustLayoutSizes, 100);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, [isMobile]);

  // Helper function for rendering the editor view
  const renderEditorView = () => (
    <>
      <div className="p-4 border-b">
        <div className="flex justify-between items-center">
          <div className="flex items-center">
            <button
              onClick={() => setCurrentStep("main")}
              className="mr-3 p-1 rounded-full hover:bg-gray-100"
              title="Return to main view"
            >
              <ArrowLeft className="w-5 h-5 text-[#6B8E23]" />
            </button>
            <div>
              <h2
                className={`${isMobile ? "text-xl" : "text-2xl"} font-bold text-[#6B8E23]`}
              >
                Edit Order of Worship
              </h2>
              <p className="text-sm text-gray-500">
                {getSundayInfo(date).formattedDate} |{" "}
                {getSundayInfo(date).sundayInfo}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-[#6B8E23] hover:bg-[#6B8E23] hover:bg-opacity-20 rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-hidden p-4 flex flex-col">
        <div className="mb-3 text-sm text-gray-600">
          <p className="mb-1 font-medium">
            Enter or paste your complete order of worship below:
          </p>
          <p>
            Each line will become a separate element in your service. When
            you're done, click "Save & Continue" to review and refine element
            types.
          </p>
        </div>

        <div className="border rounded overflow-hidden flex flex-col flex-1">
          <div className="bg-gray-50 px-3 py-2 border-b flex justify-between items-center">
            <span className="font-medium text-sm">Order of Worship</span>
            <div className="flex gap-2">
              <button
                className="text-xs px-2 py-1 bg-gray-100 hover:bg-gray-200 rounded border text-gray-700"
                onClick={async () => {
                  // Reset to default template
                  const confirmed = await confirm({
                    title: "Reset to Template",
                    message:
                      "Reset to default template? This will replace your current content.",
                    variant: "warning",
                    confirmText: "Reset",
                    cancelText: "Cancel",
                  });

                  if (confirmed) {
                    const defaultContent = getServiceTemplates()[selectedType];
                    setOrderOfWorship(defaultContent);
                  }
                }}
              >
                Reset to Template
              </button>
            </div>
          </div>
          <div className="flex-1 flex">
            <textarea
              ref={editorRef}
              aria-label="Order of worship"
              readOnly={!contentLoaded}
              value={orderOfWorship}
              onChange={(e) => setOrderOfWorship(e.target.value)}
              className="w-full p-3 border-0 font-mono text-sm focus:ring-0 focus:outline-none"
              style={{
                height: "100%",
                flex: "1",
                resize: "none",
              }}
              placeholder="Enter your order of worship here..."
            />
          </div>
        </div>
      </div>
      <div
        className={`p-4 border-t bg-[#FFD700] bg-opacity-10 flex justify-between gap-3 ${isMobile ? "safe-area-bottom" : ""}`}
      >
        <button
          onClick={() => setCurrentStep("main")}
          className="px-4 py-2 border border-gray-300 text-gray-700 rounded hover:bg-gray-100"
        >
          Cancel
        </button>
        <button
          onClick={saveOrderAndReturnToMain}
          disabled={!contentLoaded}
          className="px-4 py-2 bg-[#6B8E23] text-white rounded hover:bg-[#556B2F] flex items-center disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Save className="w-4 h-4 mr-1" />
          Save & Continue
        </button>
      </div>{" "}
    </>
  );

  // Helper function for rendering service element detail fields
  const renderElementDetailFields = (element) => {
    switch (element.type) {
      case "reading":
        // Now handling reading fields in the main element rendering
        return null;

      case "message":
        // Now handling message fields in the main element rendering
        return null;
      case "song_hymn":
        return (
          <div className="text-blue-500 text-sm">
            {element.selection?.title ? (
              <div className="flex justify-between items-center">
                <div>
                  {element.selection.type === "hymn" ? (
                    <span>
                      {element.selection.title} #
                      {element.selection.number || ""}{" "}
                      {element.selection.hymnal
                        ? `(${element.selection.hymnal.charAt(0).toUpperCase() + element.selection.hymnal.slice(1)})`
                        : "(Hymnal)"}
                    </span>
                  ) : (
                    <span>
                      {element.selection.title}{" "}
                      {element.selection.author
                        ? `- ${element.selection.author}`
                        : ""}
                    </span>
                  )}
                </div>
                <div className="text-xs text-gray-500">
                  Will be selected by worship team
                </div>
              </div>
            ) : (
              <div className="italic text-gray-500">
                Song will be selected by worship team
              </div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  // Helper function for rendering the main view
  const renderMainView = () => (
    <>
      <div className="p-4 border-b">
        <div className="flex justify-between items-center">
          <div>
            <h2
              className={`${isMobile ? "text-xl" : "text-2xl"} font-bold text-[#6B8E23]`}
            >
              {getSundayInfo(date).formattedDate}
            </h2>
            <p
              className={`${isMobile ? "text-base" : "text-lg"} text-[#6B8E23]`}
            >
              {getSundayInfo(date).sundayInfo}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-[#6B8E23] hover:bg-[#6B8E23] hover:bg-opacity-20 rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto flex-1">
        {!isMobile && (
          <div className="flex justify-end">
            <div className="text-right text-sm text-gray-600 bg-[#FFD700] bg-opacity-10 p-3 rounded">
              <h4 className="font-medium text-[#6B8E23] mb-1">
                Standard Schedule:
              </h4>
              <p>1st Sunday: Communion & Sing Lord's Prayer</p>
              <p>3rd Sunday: Communion with Potluck</p>
            </div>
          </div>
        )}

        <div>
          <h3 className="text-base font-bold text-[#6B8E23] mb-2">
            Service Type
          </h3>
          <div
            className={`grid ${isMobile ? "grid-cols-1" : "grid-cols-3"} gap-3 mb-4`}
          >
            {mainServiceTypes.map((type) => (
              <label
                key={type.id}
                className={`flex items-center p-2 border rounded cursor-pointer ${
                  selectedType === type.id && !isCustomService
                    ? "bg-[#6B8E23] text-white"
                    : "text-black hover:bg-[#FFD700] hover:bg-opacity-20"
                }`}
              >
                <input
                  type="radio"
                  name="serviceType"
                  checked={selectedType === type.id && !isCustomService}
                  onChange={() => handleServiceTypeChange(type.id)}
                  className="w-4 h-4 mr-2"
                />
                {type.name}
              </label>
            ))}
          </div>

          <h3 className="text-base font-bold text-[#6B8E23] mb-2">
            Or Select Custom Service
          </h3>
          <div className="relative mb-5">
            <button
              onClick={() => setShowCustomDropdown(!showCustomDropdown)}
              className={`w-full p-2 border rounded text-left flex items-center justify-between ${
                isCustomService
                  ? "bg-[#6B8E23] bg-opacity-20 border-[#6B8E23]"
                  : "text-black hover:bg-[#FFD700] hover:bg-opacity-20"
              }`}
            >
              <span
                className={isCustomService ? "text-[#6B8E23] font-medium" : ""}
              >
                {isCustomService
                  ? customServices.find((s) => s.id === selectedType)?.name
                  : "Select custom service..."}
              </span>
              <ChevronDown
                className={`w-5 h-5 ${isCustomService ? "text-[#6B8E23]" : ""}`}
              />
            </button>

            {showCustomDropdown && (
              <div
                className={`absolute top-full left-0 right-0 mt-1 bg-white border rounded shadow-lg z-10 ${isMobile ? "max-h-48 overflow-y-auto" : ""}`}
              >
                {customServices.map((service) => (
                  <div
                    key={service.id}
                    className="flex items-center justify-between p-2 hover:bg-[#FFD700] hover:bg-opacity-20"
                  >
                    <button
                      onClick={() => handleCustomServiceSelection(service)}
                      className="flex-1 text-left text-black font-normal"
                    >
                      {service.name}
                    </button>
                    <div className="flex gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingService(service);
                          setShowAddCustom(true);
                          setShowCustomDropdown(false);
                        }}
                        className="p-1 hover:bg-[#6B8E23] hover:bg-opacity-20 rounded"
                        aria-label={`Edit ${service.name}`}
                      >
                        <Edit2 className="w-4 h-4 text-[#6B8E23]" />
                      </button>
                      <button
                        onClick={async (e) => {
                          e.stopPropagation();
                          const confirmed = await confirm({
                            title: "Delete Custom Service",
                            message: `Delete ${service.name}?`,
                            variant: "danger",
                            confirmText: "Delete",
                            cancelText: "Cancel",
                          });

                          if (confirmed) {
                            try {
                              await fetchWithTimeout("/api/custom-services", {
                                method: "DELETE",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: service.id }),
                              });
                              setCustomServices((prev) =>
                                prev.filter((s) => s.id !== service.id),
                              );
                              if (selectedType === service.id) {
                                setSelectedType("no_communion");
                                setIsCustomService(false);
                                setOrderOfWorship(
                                  getServiceTemplates().no_communion,
                                );
                              }
                              setShowCustomDropdown(false);
                            } catch (error) {
                              console.error(
                                "Error deleting custom service:",
                                error,
                              );
                              alert(
                                "Error deleting custom service. Please try again.",
                              );
                            }
                          }
                        }}
                        className="p-1 hover:bg-red-100 rounded"
                        aria-label={`Delete ${service.name}`}
                      >
                        <Trash2 className="w-4 h-4 text-red-500" />
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  className="w-full p-2 text-[#6B8E23] text-left border-t hover:bg-[#FFD700] hover:bg-opacity-20"
                  onClick={() => {
                    setEditingService(null);
                    setShowAddCustom(true);
                    setShowCustomDropdown(false);
                  }}
                >
                  + Add New Custom Service
                </button>
              </div>
            )}
          </div>
        </div>

        {contentLoadError && (
          <div
            role="alert"
            className="mb-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800"
          >
            {contentLoadError}
          </div>
        )}
        {/* Order of Worship Section */}
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-base font-bold text-[#6B8E23]">
              Order of Worship
            </h3>
            <button
              onClick={openOrderEditor}
              className="px-3 py-1.5 bg-[#6B8E23] text-white rounded-md hover:bg-[#556B2F] flex items-center text-sm"
            >
              <FileText className="w-4 h-4 mr-1" />
              Edit Order
            </button>
          </div>

          {serviceElementLines.length === 0 ? (
            <div className="bg-gray-50 border rounded p-4 text-center">
              <p className="text-gray-500 mb-2">
                No order of worship has been created yet
              </p>
              <button
                onClick={openOrderEditor}
                className="px-4 py-2 bg-[#6B8E23] text-white rounded hover:bg-[#556B2F]"
              >
                Create Order of Worship
              </button>
            </div>
          ) : (
            <div
              className="border rounded overflow-hidden"
              ref={elementsListRef}
            >
              <div className="bg-gray-50 px-3 py-2 border-b">
                <div className="flex justify-between items-center">
                  <span className="font-medium text-sm">Service Elements</span>
                  <span className="text-xs text-gray-500">
                    {serviceElementLines.length} items
                  </span>
                </div>{" "}
              </div>{" "}
              <div
                className="divide-y overflow-y-auto"
                style={{ maxHeight: "calc(100vh - 250px)", minHeight: "500px" }}
              >
                {" "}
                {serviceElementLines.map((element, index) => {
                  // Create a stable, predictable ID based on date and content
                  if (!element.id) {
                    // Format date as MMDDYYYY
                    const formattedDate = date.replace(/\//g, "");
                    // Clean the content for use in ID (remove spaces, special chars)
                    const cleanContent = element.content.replace(
                      /[^a-zA-Z0-9]/g,
                      "",
                    );
                    // Create a stable ID that won't change between renders
                    element.id = `${formattedDate}_${element.type}_${cleanContent}`;
                  }

                  return (
                    <div
                      key={element.id}
                      className="py-2 px-2 hover:bg-gray-50"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex-1">
                          <div className="font-medium text-sm flex items-center space-x-2">
                            <span>{element.content}</span>
                            {(element.type === "reading" ||
                              element.type === "message") && (
                              <input
                                type="text"
                                value={
                                  (elementDetails[element.id] || {})
                                    .reference || ""
                                }
                                onChange={(e) =>
                                  updateElementDetail(
                                    element.id,
                                    "reference",
                                    e.target.value,
                                  )
                                }
                                className="border-gray-200 focus:ring-[#6B8E23] focus:border-[#6B8E23] rounded-sm text-sm ml-2 w-64"
                                placeholder={
                                  element.type === "reading"
                                    ? "Enter scripture reference (e.g. John 3:16-21)"
                                    : "Enter sermon title"
                                }
                              />
                            )}
                          </div>
                        </div>
                        <div className="ml-2">
                          <select
                            value={element.type}
                            onChange={(e) =>
                              handleElementTypeChange(index, e.target.value)
                            }
                            className="text-xs border border-gray-300 rounded focus:border-[#6B8E23] focus:ring-[#6B8E23] h-8 font-medium"
                            style={{
                              backgroundColor:
                                element.type === "song_hymn"
                                  ? "#f0f9e8"
                                  : element.type === "reading"
                                    ? "#f0f0f9"
                                    : element.type === "message"
                                      ? "#f9f0e8"
                                      : element.type === "liturgical_song"
                                        ? "#e8f0f9"
                                        : "#f9f9f9",
                            }}
                          >
                            <option value="liturgy">Liturgy</option>
                            <option value="song_hymn">Song/Hymn</option>
                            <option value="liturgical_song">
                              Liturgical Song
                            </option>
                            <option value="reading">Reading</option>
                            <option value="message">Message/Sermon</option>
                          </select>
                        </div>{" "}
                      </div>

                      {(element.type === "song_hymn" ||
                        element.type === "liturgical_song") && (
                        <div className="mt-1 pl-2">
                          {renderElementDetailFields(element, index)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {/* Icon legend removed to declutter the interface */}
            </div>
          )}
        </div>
      </div>
      <div
        className={`p-4 border-t bg-[#FFD700] bg-opacity-10 flex justify-end gap-3 ${isMobile ? "safe-area-bottom" : ""}`}
      >
        <button
          onClick={onClose}
          className="px-4 py-2 border border-[#6B8E23] text-[#6B8E23] rounded hover:bg-[#6B8E23] hover:text-white"
        >
          Cancel
        </button>
        <button
          onClick={handleSave}
          className="px-4 py-2 bg-[#6B8E23] text-white rounded hover:bg-[#556B2F] flex items-center disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={serviceElementLines.length === 0 || !contentLoaded}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-4 w-4 mr-1"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M5 13l4 4L19 7"
            />
          </svg>
          Save Service Details
        </button>
      </div>
    </>
  );

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[200]">
      <Card
        ref={cardRef}
        className={`w-full ${isMobile ? "max-w-full" : "max-w-4xl"} bg-white shadow-xl flex flex-col ${isMobile ? "rounded-none" : "rounded-lg"}`}
        style={
          isMobile
            ? { marginBottom: "56px", height: "calc(100vh - 20px)" }
            : { maxHeight: "90vh", height: "min(90vh, 90%)" }
        }
      >
        {currentStep === "editor" ? renderEditorView() : renderMainView()}
      </Card>

      {/* Custom Service Modal */}
      {showAddCustom && (
        <AddCustomService
          existingService={editingService}
          onClose={() => {
            setShowAddCustom(false);
            setEditingService(null);
          }}
          setSelectedType={setSelectedType}
          setIsCustomService={setIsCustomService}
          setOrderOfWorship={setOrderOfWorship}
          setHasExistingContent={setHasExistingContent}
          setCustomServices={setCustomServices}
        />
      )}
      <ConfirmDialog />
    </div>
  );
};

export default PastorServiceInput;
