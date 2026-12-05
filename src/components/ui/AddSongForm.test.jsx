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

describe("contemporary artist", () => {
  it("needs an artist or 'any version' before saving", () => {
    setup({ initialTitle: "Silent Night Medley" });
    fireEvent.click(screen.getByLabelText("Contemporary"));
    expect(screen.getByText("Save song")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Artist"), {
      target: { value: "Chris Tomlin" },
    });
    expect(screen.getByText("Save song")).toBeEnabled();
  });

  it("saves 'any version' as the artist when the box is ticked", async () => {
    respond({ status: "created", song: { _id: "9", title: "Go Tell It" } });
    setup({ initialTitle: "Go Tell It Medley" });
    fireEvent.click(screen.getByLabelText("Contemporary"));
    fireEvent.click(screen.getByLabelText(/No specific artist/));
    expect(screen.getByLabelText("Artist")).toBeDisabled();
    fireEvent.click(screen.getByText("Save song"));
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
      title: "Go Tell It Medley",
      type: "contemporary",
      author: "any version",
    });
  });

  it("a hymn's title still needs a real artist", () => {
    setup({ initialTitle: "Amazing Grace" });
    fireEvent.click(screen.getByLabelText("Contemporary"));
    expect(screen.queryByLabelText(/No specific artist/)).toBeNull();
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

describe("same contemporary title, different artist", () => {
  const wayMaker = {
    _id: "w1",
    title: "Way Maker",
    type: "contemporary",
    author: "Sinach",
  };
  const typeContemporary = (title, artist) => {
    const fns = setup({ initialTitle: title });
    fireEvent.click(screen.getByLabelText("Contemporary"));
    if (artist)
      fireEvent.change(screen.getByLabelText("Artist"), {
        target: { value: artist },
      });
    fireEvent.click(screen.getByText("Save song"));
    return fns;
  };

  it("shows the existing song's artist and offers a different version", async () => {
    respond({ status: "exists", song: wayMaker });
    typeContemporary("Way Maker", "Leeland");
    expect(await screen.findByText("Way Maker — Sinach")).toBeInTheDocument();
    expect(
      screen.getByText("No, this is a different version"),
    ).toBeInTheDocument();
  });

  it("saves the different version with the artist in its title", async () => {
    respond({ status: "exists", song: wayMaker });
    const { onCreated } = typeContemporary("Way Maker", "Leeland");
    const created = {
      _id: "w2",
      title: "Way Maker (Leeland)",
      type: "contemporary",
      author: "Leeland",
    };
    respond({ status: "created", song: created });
    fireEvent.click(await screen.findByText("No, this is a different version"));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
      title: "Way Maker (Leeland)",
      type: "contemporary",
      author: "Leeland",
    });
  });

  it("no different-version button when the artist matches (ignoring case/spaces)", async () => {
    respond({ status: "exists", song: wayMaker });
    typeContemporary("Way Maker", " sinach ");
    await screen.findByText("Use this one");
    expect(screen.queryByText("No, this is a different version")).toBeNull();
  });

  it("no different-version button for 'any version'", async () => {
    respond({ status: "exists", song: wayMaker });
    setup({ initialTitle: "Way Maker" });
    fireEvent.click(screen.getByLabelText("Contemporary"));
    fireEvent.click(screen.getByLabelText(/No specific artist/));
    fireEvent.click(screen.getByText("Save song"));
    await screen.findByText("Use this one");
    expect(screen.queryByText("No, this is a different version")).toBeNull();
  });

  it("no different-version button for hymns", async () => {
    respond({ status: "exists", song: songs[0] });
    setup({ initialTitle: "Amazing Grace" });
    fireEvent.change(screen.getByLabelText("Number"), {
      target: { value: "779" },
    });
    fireEvent.click(screen.getByText("Save song"));
    await screen.findByText("Use this one");
    expect(screen.queryByText("No, this is a different version")).toBeNull();
  });
});
