import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { exportBatch } from "../dist/export-batch.js";

describe("batch export completion", () => {
  it("reports a failed launch while continuing the other projects", (t) => {
    const dir = mkdtempSync(join(os.tmpdir(), "capcut-export-result-"));
    let calls = 0;
    try {
      for (const name of ["a", "b"]) {
        mkdirSync(join(dir, name));
        writeFileSync(join(dir, name, "draft_content.json"), "{}");
      }
      t.mock.method(os, "platform", () => "win32");
      t.mock.method(childProcess, "spawnSync", () => ({ status: ++calls === 1 ? 3 : 0, stdout: "", stderr: "" }));
      syncBuiltinESMExports();
      const result = exportBatch({ draftsDir: dir });
      assert.equal(result.ok, false);
      assert.deepEqual(
        result.results.map((entry) => entry.status),
        ["error", "queued"],
      );
      assert.equal(calls, 2);
    } finally {
      t.mock.restoreAll();
      syncBuiltinESMExports();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
