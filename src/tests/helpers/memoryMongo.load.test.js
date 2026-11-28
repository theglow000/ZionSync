/**
 * @jest-environment node
 */
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

test("memoryMongo helper loads outside jest (scripts import it)", () => {
  const root = path.resolve(__dirname, "../../..");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-load-"));
  const file = path.join(dir, "load.js");
  fs.writeFileSync(
    file,
    `require(${JSON.stringify(path.join(root, "src/tests/helpers/memoryMongo.js"))});`,
  );
  const r = spawnSync(
    "node",
    [path.join(root, "node_modules/.bin/jiti"), file],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  fs.rmSync(dir, { recursive: true, force: true });
  expect(r.stderr).not.toMatch(/jest is not defined/);
  expect(r.status).toBe(0);
}, 60000);
