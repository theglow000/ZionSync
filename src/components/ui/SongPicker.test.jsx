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
});
