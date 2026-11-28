/**
 * @jest-environment node
 */
import { spawnSync } from "child_process";
import path from "path";

const root = path.resolve(__dirname, "../..");
const env = { ...process.env };
delete env.MONGODB_URI;

// Runs the script the documented way (under jiti). Never touches a database:
// each case fails before connecting.
const run = (...args) =>
  spawnSync("node", [path.join(root, "node_modules/.bin/jiti"), ...args], {
    cwd: root,
    env,
    encoding: "utf8",
  });

test("convert script runs main and refuses without MONGODB_URI", () => {
  const r = run("scripts/convert-song-identity.js");
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/MONGODB_URI/);
}, 60000);

test("restore script with no args prints usage and fails", () => {
  const r = run("scripts/restore-song-identity.js");
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/usage/i);
}, 60000);

test("restore script with a missing backup dir fails with a message", () => {
  const r = run("scripts/restore-song-identity.js", "/nonexistent-backup-dir");
  expect(r.status).not.toBe(0);
  expect(r.stderr.trim().length).toBeGreaterThan(0);
}, 60000);
