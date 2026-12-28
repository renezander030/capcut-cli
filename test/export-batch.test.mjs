import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnCli } from "./helpers/spawn-cli.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(__dirname, "..", "test", "draft_content.json");

describe("capcut export --batch", () => {
  describe("empty directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "capcut-export-empty-"));
    after(() => rmSync(dir, { recursive: true, force: true }));

    it("returns warning when no drafts found", () => {
      const r = spawnCli(["export", dir, "--batch", "--dry-run"]);
      assert.ok(r.json);
      assert.equal(r.json.ok, false);
      assert.match(r.json.warning, /No draft directories found/);
    });
  });

  describe("directory with drafts in --dry-run", () => {
    const parent = mkdtempSync(join(tmpdir(), "capcut-export-"));
    const projectA = join(parent, "projectA");
    mkdirSync(projectA);
    copyFileSync(FIXTURE, join(projectA, "draft_content.json"));
    after(() => rmSync(parent, { recursive: true, force: true }));

    it("enumerates drafts and skips with --dry-run", () => {
      const r = spawnCli(["export", parent, "--batch", "--dry-run"]);
      assert.ok(r.json);
      assert.equal(r.json.drafts.length, 1);
      assert.equal(r.json.results.length, 1);
      assert.equal(r.json.results[0].status, "skipped");
      assert.match(r.json.warning, /EXPERIMENTAL/);
      assert.equal(r.status, 0);
    });
  });

  describe("exit code", () => {
    const root = mkdtempSync(join(tmpdir(), "capcut-export-exit-"));
    const empty = join(root, "empty");
    const parent = join(root, "drafts");
    mkdirSync(empty);
    for (const name of ["a", "b"]) {
      mkdirSync(join(parent, name), { recursive: true });
      copyFileSync(FIXTURE, join(parent, name, "draft_content.json"));
    }
    // Stands in for the editor in the spawned CLI, so no test opens an app on any OS:
    // each launch takes the next status from LAUNCHES.
    const preload = join(root, "fake-editor.mjs");
    writeFileSync(
      preload,
      `import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
const launches = process.env.LAUNCHES.split(",").map(Number);
os.platform = () => process.env.FAKE_PLATFORM;
childProcess.spawnSync = () => ({ status: launches.shift(), stdout: "", stderr: "" });
syncBuiltinESMExports();
`,
    );
    const exportOn = (platform, launches) =>
      spawnCli(["export", parent, "--batch"], {
        env: {
          NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`,
          FAKE_PLATFORM: platform,
          LAUNCHES: launches,
        },
      });
    after(() => rmSync(root, { recursive: true, force: true }));

    it("is 1 with the same JSON when the folder holds no drafts", () => {
      const r = spawnCli(["export", empty, "--batch"]);
      assert.deepEqual(r.json, {
        ok: false,
        platform: process.platform,
        drafts: [],
        results: [],
        warning: `No draft directories found in ${empty} (expected subdirs containing draft_content.json or draft_info.json)`,
      });
      assert.equal(r.status, 1);
    });

    it("is 1 when one draft fails, and the JSON still lists every draft", () => {
      const r = exportOn("win32", "3,0");
      assert.equal(r.json?.ok, false, r.stderr);
      assert.deepEqual(
        r.json.results.map((entry) => entry.status),
        ["error", "queued"],
      );
      assert.equal(r.status, 1);
    });

    it("is 1 where the editor does not run", () => {
      const r = exportOn("linux", "");
      assert.equal(r.json?.ok, false, r.stderr);
      assert.equal(r.json.drafts.length, 2);
      assert.match(r.json.warning, /do not run natively on linux/);
      assert.equal(r.status, 1);
    });

    it("is 0 when every draft is queued", () => {
      const r = exportOn("win32", "0,0");
      assert.equal(r.json?.ok, true, r.stderr);
      assert.deepEqual(
        r.json.results.map((entry) => entry.status),
        ["queued", "queued"],
      );
      assert.equal(r.status, 0);
    });
  });
});
