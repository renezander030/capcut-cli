import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { macosExportArgs, windowsExportScript } from "../dist/export-batch.js";

describe("batch export input selection", () => {
  it("opens the available modern draft on both automation adapters", () => {
    const dir = mkdtempSync(join(os.tmpdir(), "capcut-export-info-"));
    try {
      writeFileSync(join(dir, "draft_info.json"), "{}");
      assert.equal(macosExportArgs(dir, "capcut")[2], `${dir}/draft_info.json`);
      assert.ok(windowsExportScript(dir, "capcut").includes("draft_info.json"));
      writeFileSync(join(dir, "draft_content.json"), "{}");
      assert.equal(macosExportArgs(dir, "capcut")[2], `${dir}/draft_content.json`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
