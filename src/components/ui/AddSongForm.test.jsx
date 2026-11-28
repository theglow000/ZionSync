import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import AddSongForm from "./AddSongForm";

const songs = [
  {
    _id: "1",
    title: "Amazing Grace",
    type: "hymn",
    hymnal: "cranberry",
    number: "779",
  },
];
const setup = (props = {}) => {
  const fns = { onCreated: jest.fn(), onCancel: jest.fn() };
  render(<AddSongForm initialTitle="" songs={songs} {...fns} {...props} />);
  return fns;
};
const respond = (body) => {
  global.fetch = jest
    .fn()
    .mockResolvedValue({ ok: true, json: async () => body });
};

describe("AddSongForm", () => {
  it("previews the cleaned title", () => {
    setup({ initialTitle: "on eagle’s wings" });
    expect(
      screen.getByText(/Will be saved as: On Eagle's Wings/),
    ).toBeInTheDocument();
  });

  it("blocks a Green hymn without a number", () => {
    setup({ initialTitle: "Some Hymn" });
    fireEvent.change(screen.getByLabelText("Hymnal"), {
      target: { value: "green" },
    });
    expect(screen.getByText("Save song")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Number"), {
      target: { value: "12" },
    });
    expect(screen.getByText("Save song")).toBeEnabled();
  });

  it("sends the number as a string and reports the created song", async () => {
    respond({ status: "created", song: { _id: "9", title: "Some Hymn" } });
    const { onCreated } = setup({ initialTitle: "Some Hymn" });
    fireEvent.change(screen.getByLabelText("Number"), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByText("Save song"));
    await waitFor(() =>
      expect(onCreated).toHaveBeenCalledWith({ _id: "9", title: "Some Hymn" }),
    );
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
      title: "Some Hymn",
      type: "hymn",
      hymnal: "cranberry",
      number: "12",
    });
  });

  it("renders Use this one for an exists response", async () => {
    respond({ status: "exists", song: songs[0] });
    const { onCreated } = setup({ initialTitle: "Some Hymn" });
    fireEvent.change(screen.getByLabelText("Number"), {
      target: { value: "779" },
    });
    fireEvent.click(screen.getByText("Save song"));
    fireEvent.click(await screen.findByText("Use this one"));
    expect(onCreated).toHaveBeenCalledWith(songs[0]);
  });

  it("offers a hymn whose first line contains the typed words", () => {
    const hymn = {
      _id: "856",
      title: "How Great Thou Art",
      firstLine: "O Lord My God, When I in Awesome Wonder",
      type: "hymn",
      hymnal: "cranberry",
      number: "856",
    };
    const { onCreated } = setup({
      initialTitle: "Lord my God",
      songs: [...songs, hymn],
    });
    expect(
      screen.getByText(/begins "O Lord My God, When I in Awesome Wonder"/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("Use this one"));
    expect(onCreated).toHaveBeenCalledWith(hymn);
  });

  it("shows server errors for invalid", async () => {
    respond({ errors: ["Nope"] });
    setup({ initialTitle: "Some Hymn" });
    fireEvent.change(screen.getByLabelText("Number"), {
      target: { value: "1" },
    });
    fireEvent.click(screen.getByText("Save song"));
    expect(await screen.findByText("Nope")).toBeInTheDocument();
  });

  it("requires an artist when a hymn has the title", () => {
    setup({ initialTitle: "Amazing Grace" });
    fireEvent.click(screen.getByLabelText("Contemporary"));
    expect(screen.getByText("Save song")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Artist"), {
      target: { value: "Chris" },
    });
    expect(screen.getByText("Save song")).toBeEnabled();
  });
});

it("clears the exists panel when a field changes", async () => {
  respond({ status: "exists", song: songs[0] });
  setup({ initialTitle: "Some Hymn" });
  fireEvent.change(screen.getByLabelText("Number"), {
    target: { value: "779" },
  });
  fireEvent.click(screen.getByText("Save song"));
  await screen.findByText("Use this one");
  fireEvent.change(screen.getByLabelText("Number"), {
    target: { value: "780" },
  });
  expect(screen.queryByText(/already in the database/)).toBeNull();
});
