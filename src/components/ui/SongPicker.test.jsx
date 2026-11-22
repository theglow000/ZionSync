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

  it("offers add-new for an unknown title and saves nothing on blur", () => {
    const { onPick, onAddNew } = setup();
    fireEvent.change(box(), { target: { value: "Xyz Unknown Song" } });
    fireEvent.blur(box());
    expect(onPick).not.toHaveBeenCalled();
    expect(onAddNew).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByText("+ Add as new song"));
    expect(onAddNew).toHaveBeenCalledWith("Xyz Unknown Song");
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
});
