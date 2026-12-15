import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import MainLayout from "./MainLayout";

jest.mock("next/navigation", () => {
  const params = { get: () => "presentation" }; // stable, like the real hook
  return { useSearchParams: () => params };
});
jest.mock("../hooks/useResponsive", () => () => ({ isMobile: false }));
jest.mock("./ui/SignupSheet", () => {
  const Sheet = ({ serviceDetails }) => (
    <div>Sheet with {Object.keys(serviceDetails).length} services</div>
  );
  return Sheet;
});
jest.mock("./ui/WorshipTeam", () => () => <div>Worship tab body</div>);
jest.mock("./ui/AVTeam", () => () => <div>AV</div>);
jest.mock("./Settings", () => () => <div>Settings</div>);
jest.mock("./SplashScreen", () => () => <div>Splash</div>);
jest.mock("../lib/servicePolling", () => ({
  serviceDetailsUrl: (y) => `/api/service-details?year=${y}`,
  pollWhileVisible: (fn) => {
    fn();
    return () => {};
  },
  serviceDetailsByDate: (data) =>
    Object.fromEntries(data.map((d) => [d.date, d])),
}));
jest.mock("../lib/api-utils", () => ({ fetchWithTimeout: jest.fn() }));
import { fetchWithTimeout } from "../lib/api-utils";

const ok = (data) => ({ ok: true, status: 200, json: async () => data });
const timeout = () => {
  const e = new Error("Request timeout");
  e.name = "TimeoutError";
  return e;
};

beforeEach(() => fetchWithTimeout.mockReset());

test("a failed first load shows an error with Retry, not empty services", async () => {
  let detailCalls = 0;
  fetchWithTimeout.mockImplementation(async (url) => {
    if (url.includes("available-years")) return ok({ years: [2026] });
    detailCalls += 1;
    if (detailCalls === 1) return { ok: false, status: 500, statusText: "x" };
    return ok([{ date: "12/20/26" }]);
  });
  render(<MainLayout />);
  expect(
    await screen.findByText("The services didn't load."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Sheet with/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Sheet with 1 services")).toBeInTheDocument();
});

test("a timeout says so and retries by itself", async () => {
  jest.useFakeTimers();
  try {
    let detailCalls = 0;
    fetchWithTimeout.mockImplementation(async (url) => {
      if (url.includes("available-years")) return ok({ years: [2026] });
      detailCalls += 1;
      if (detailCalls === 1) throw timeout();
      return ok([{ date: "12/20/26" }]);
    });
    render(<MainLayout />);
    await waitFor(() =>
      expect(
        screen.getByText("The services are taking too long to load."),
      ).toBeInTheDocument(),
    );
    jest.advanceTimersByTime(5000);
    await waitFor(() =>
      expect(screen.getByText("Sheet with 1 services")).toBeInTheDocument(),
    );
  } finally {
    jest.useRealTimers();
  }
});

test("desktop tabs are buttons with names, reachable from the keyboard", async () => {
  fetchWithTimeout.mockImplementation(async (url) =>
    url.includes("available-years") ? ok({ years: [2026] }) : ok([]),
  );
  render(<MainLayout />);
  await screen.findByText("Sheet with 0 services");
  const worship = screen.getByRole("button", { name: "Worship" });
  expect(worship.tagName).toBe("BUTTON");
  fireEvent.click(worship);
  expect(await screen.findByText("Worship tab body")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Worship" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});
