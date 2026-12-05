import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import SongPicker from "./SongPicker";

const songs = [
  {
    _id: "1",
    title: "Amazing Grace",
    type: "hymn",
    hymnal: "cranberry",
    number: "779",
  },
  {
    _id: "2",
    title: "Amazing Grace",
    type: "hymn",
    hymnal: "green",
    number: "448",
  },
  { _id: "3", title: "Way Maker", type: "contemporary", author: "Sinach" },
];
const setup = (props = {}) => {
  const fns = { onPick: jest.fn(), onClear: jest.fn(), onAddNew: jest.fn() };
  render(<SongPicker pick={null} songs={songs} {...fns} {...props} />);
  return fns;
};
const box = () => screen.getByPlaceholderText("Type a title or hymn #");

describe("SongPicker", () => {
  it("lists both Amazing Graces with their hymnals and picks one", () => {
    const { onPick } = setup();
    fireEvent.change(box(), { target: { value: "amaz" } });
    expect(screen.getByText("#779 Cranberry")).toBeInTheDocument();
    expect(screen.getByText("#448 Green")).toBeInTheDocument();
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith(songs[1]);
  });

  it("typing without choosing saves nothing, even after leaving the box", () => {
    const { onPick, onAddNew, onClear } = setup();
    fireEvent.change(box(), { target: { value: "Xyz Unknown Song" } });
    expect(screen.getByText("+ Add as new song")).toBeInTheDocument();
    fireEvent.blur(box());
    expect(onPick).not.toHaveBeenCalled();
    expect(onAddNew).not.toHaveBeenCalled();
    expect(onClear).not.toHaveBeenCalled();
    expect(box()).toHaveValue("Xyz Unknown Song");
    expect(screen.queryByLabelText("Clear song")).toBeNull();
  });

  it("offers add-new for an unknown title and reports the typed text", () => {
    const { onPick, onAddNew } = setup();
    fireEvent.change(box(), { target: { value: "Xyz Unknown Song" } });
    fireEvent.mouseDown(screen.getByText("+ Add as new song"));
    expect(onAddNew).toHaveBeenCalledWith("Xyz Unknown Song");
    expect(onPick).not.toHaveBeenCalled();
  });

  it("hides add-new when the title already exists or is too short", () => {
    setup();
    fireEvent.change(box(), { target: { value: "amazing grace" } });
    expect(screen.queryByText("+ Add as new song")).toBeNull();
    fireEvent.change(box(), { target: { value: "zq" } });
    expect(screen.queryByText("+ Add as new song")).toBeNull();
  });

  it("shows a locked pick with a clear button", () => {
    const { onClear } = setup({ pick: songs[0] });
    expect(
      screen.getByText("Amazing Grace #779 (Cranberry)"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Clear song"));
    expect(onClear).toHaveBeenCalled();
  });

  it("tags a picked song as Hymn or Contemporary", () => {
    const { unmount } = render(
      <SongPicker pick={songs[0]} songs={songs} onPick={jest.fn()} />,
    );
    expect(screen.getByText("Hymn")).toBeInTheDocument();
    unmount();
    render(<SongPicker pick={songs[2]} songs={songs} onPick={jest.fn()} />);
    expect(screen.getByText("Contemporary")).toBeInTheDocument();
  });

  it("tags every search result with its type", () => {
    setup();
    fireEvent.change(box(), { target: { value: "a" } });
    fireEvent.change(box(), { target: { value: "am" } });
    const rows = screen.getAllByRole("option");
    expect(rows[0]).toHaveTextContent(/^Hymn/);
    expect(rows[1]).toHaveTextContent(/^Hymn/);
    fireEvent.change(box(), { target: { value: "way" } });
    expect(screen.getAllByRole("option")[0]).toHaveTextContent(/^Contemporary/);
  });

  describe("two settings of one hymn in a hymnal", () => {
    const twice = [
      {
        _id: "a",
        title: "Praise God, from Whom All Blessings Flow",
        type: "hymn",
        hymnal: "cranberry",
        number: "885",
      },
      {
        _id: "b",
        title: "Praise God, from Whom All Blessings Flow",
        type: "hymn",
        hymnal: "cranberry",
        number: "884",
      },
      {
        _id: "c",
        title: "Praise God, from Whom All Blessings Flow",
        type: "hymn",
        hymnal: "green",
        number: "564",
      },
    ];

    it("labels each search result version 1/2, 2/2 by number", () => {
      render(<SongPicker pick={null} songs={twice} onPick={jest.fn()} />);
      fireEvent.change(box(), { target: { value: "praise god" } });
      const rows = screen.getAllByRole("option");
      const row = (n) => rows.find((r) => r.textContent.includes(`#${n}`));
      expect(row(884)).toHaveTextContent("version 1/2");
      expect(row(885)).toHaveTextContent("version 2/2");
      expect(row(564)).not.toHaveTextContent("version");
      const order = rows.map((r) => r.textContent.match(/#(\d+)/)?.[1]);
      expect(order.indexOf("884")).toBeLessThan(order.indexOf("885"));
      expect(order.indexOf("885") - order.indexOf("884")).toBe(1);
    });

    it("labels the picked line too", () => {
      render(<SongPicker pick={twice[0]} songs={twice} onPick={jest.fn()} />);
      expect(screen.getByText("version 2/2")).toBeInTheDocument();
    });

    it("a hymn printed once has no label", () => {
      render(<SongPicker pick={twice[2]} songs={twice} onPick={jest.fn()} />);
      expect(screen.queryByText(/version/)).toBeNull();
    });
  });
});
