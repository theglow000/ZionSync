import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import AVTeam from "./AVTeam";

jest.mock("../../hooks/useResponsive", () => () => ({ isMobile: false }));
jest.mock("next/image", () => {
  const Img = (props) => <span data-alt={props.alt} />;
  return Img;
});
jest.mock("../liturgical/LiturgicalStyling", () => ({
  getSpecialServiceType: () => null,
  SpecialServiceIndicator: () => null,
  formatServiceTitle: () => "Service",
  getHeaderClass: () => "",
}));
jest.mock("../../lib/api-utils", () => ({
  fetchWithTimeout: jest.fn(),
  apiPost: jest.fn(),
  apiDelete: jest.fn(),
}));
import { fetchWithTimeout } from "../../lib/api-utils";

const ok = (data) => ({ ok: true, status: 200, json: async () => data });

beforeEach(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
});

test("a failed A/V load shows an error with Retry, not the old rotation", async () => {
  let avCalls = 0;
  fetchWithTimeout.mockImplementation(async (url) => {
    if (url.startsWith("/api/service-dates"))
      return ok([{ date: "12/20/26", title: "Advent 4", type: "regular" }]);
    if (url === "/api/av-team") {
      avCalls += 1;
      if (avCalls === 1)
        return { ok: false, status: 504, json: async () => ({}) };
      return ok({ assignments: [], rotationEpochs: [] });
    }
    if (url.startsWith("/api/av-users")) return ok([]);
    return ok({});
  });
  render(
    <AVTeam
      selectedYear={2026}
      setSelectedYear={jest.fn()}
      availableYears={[2026]}
    />,
  );
  expect(
    await screen.findByText(/A\/V schedule didn.t load/),
  ).toBeInTheDocument();
  expect(screen.queryByText("12/20/26")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findAllByText(/12\/20\/26/)).not.toHaveLength(0);
  expect(screen.queryByText(/A\/V schedule didn.t load/)).toBeNull();
});
