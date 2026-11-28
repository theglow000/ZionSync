import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import ErrorBoundary from "./ErrorBoundary";
import AppError from "../app/error";
import GlobalError from "../app/global-error";
import { setUnsavedWork } from "../lib/updateCheck";

let shouldThrow;
function Flaky() {
  if (shouldThrow) throw new Error("boom");
  return <p>tab content</p>;
}

beforeEach(() => {
  shouldThrow = true;
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  console.error.mockRestore();
  setUnsavedWork("card-1", false);
});

describe("a crash inside a tab", () => {
  test("shows a plain message with Try again and Reload, not a blank page", () => {
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /try again/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reload/i })).toBeInTheDocument();
    expect(screen.queryByText(/contact support/i)).not.toBeInTheDocument();
  });

  test("Try again brings the tab back without reloading the page", () => {
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    );
    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(screen.getByText("tab content")).toBeInTheDocument();
  });

  test("warns before Reload when another card has unsaved song picks", () => {
    setUnsavedWork("card-1", true);
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/unsaved song picks/i)).toBeInTheDocument();
  });
});

describe("a crash outside the tabs (app-level screens)", () => {
  test("app/error shows the same screen and Try again calls reset", () => {
    const reset = jest.fn();
    render(<AppError error={new Error("boom")} reset={reset} />);
    expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalled();
  });

  test("app/global-error shows the screen too", () => {
    // global-error renders its own <html>/<body>; render its body content
    const { container } = render(
      <GlobalError error={new Error("boom")} reset={jest.fn()} />,
      { container: document.documentElement },
    );
    expect(container.textContent).toMatch(/something went wrong/i);
  });
});
