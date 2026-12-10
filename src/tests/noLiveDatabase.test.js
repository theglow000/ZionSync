/**
 * @jest-environment node
 */
// jest.setup.js removes the live database address before any test runs.
test("tests run without the live database address", () => {
  expect(process.env.MONGODB_URI).toBeUndefined();
});

test("app database module refuses to start without an address", () => {
  jest.isolateModules(() => {
    expect(() => require("@/lib/mongodb")).toThrow(/Mongo URI/);
  });
});
