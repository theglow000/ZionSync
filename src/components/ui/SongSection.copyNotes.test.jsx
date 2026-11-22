import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import SongSection from "./SongSection";

test("on a phone, copying last time's notes opens the notes box to show them", () => {
  const onNotesChange = jest.fn();
  render(
    <SongSection
      lineId="ln_open00000000"
      label="Opening Hymn"
      song={{ _id: "aa", type: "hymn", title: "A" }}
      linksEditable
      notes=""
      songs={[]}
      onPick={jest.fn()}
      onClear={jest.fn()}
      onNotesChange={onNotesChange}
      onSongAdded={jest.fn()}
      onLinksSaved={jest.fn()}
      isMobile
      serviceSongs={[
        {
          date: "2/8/26",
          picks: {
            ln_0: { songId: "aa", title: "A", notes: "Verses 1 and 2" },
          },
        },
      ]}
      serviceDate="10/18/26"
      today="10/13/26"
    />,
  );
  expect(
    screen.queryByPlaceholderText("Notes (optional)"),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: /copy last time's notes/i }),
  );
  expect(onNotesChange).toHaveBeenCalledWith(
    "ln_open00000000",
    "Verses 1 and 2",
  );
  expect(screen.getByPlaceholderText("Notes (optional)")).toBeInTheDocument();
});
