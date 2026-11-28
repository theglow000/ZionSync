import React from "react";
import { render, screen } from "@testing-library/react";
import SplashScreen from "./SplashScreen";
import pkg from "../../package.json";

jest.mock("next/image", () => {
  const MockImage = (props) => <span aria-label={props.alt} />;
  return MockImage;
});

jest.mock("./DotMatrix", () => () => null);
jest.mock("./RotatingSlogan", () => () => null);

test("the front page shows the version from package.json", () => {
  render(<SplashScreen onEnter={jest.fn()} setActiveTab={jest.fn()} />);
  expect(screen.getByText(`v${pkg.version}`)).toBeInTheDocument();
});
