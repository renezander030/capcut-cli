import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { normalizeEnglishNumbers } from "../dist/number-speech.js";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

describe("English spoken numbers", () => {
  it("expands ordinals and preserves decimal zeros", () => {
    assert.equal(
      normalizeEnglishNumbers("1st, 2nd, 3rd, 21st: 0.001 and 3.05"),
      "first, second, third, twenty first: zero point zero zero one and three point zero five",
    );
  });
  it("handles grouped integers and percentages without changing words", () => {
    assert.equal(
      normalizeEnglishNumbers("1,234 at 50 %; H264, v2, 1stly"),
      "one thousand two hundred thirty four at fifty percent; H264, v2, 1stly",
    );
  });
  it("leaves ambiguous identifiers, dates and unsupported magnitudes intact", () => {
    assert.equal(
      normalizeEnglishNumbers("1984-06-07 192.168.1.1 12:30 1/2 1000000000"),
      "1984-06-07 192.168.1.1 12:30 1/2 1000000000",
    );
  });
  it("normalizes a dubbing plan while preserving the original subtitles and draft", () => {
    const project = tmpDraft();
    try {
      const source = join(project.dir, "input.srt");
      const original = "1\n00:00:01,000 --> 00:00:03,000\nMy 21st test is 3.05\n";
      writeFileSync(source, original);
      const draft = readFileSync(project.path, "utf8");
      const r = spawnCli([
        "dub",
        project.path,
        source,
        "--normalize-numbers",
        "en",
        "--tts-cmd",
        "missing-tts {out}",
        "--dry-run",
      ]);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.json.planned_cues[0].text, "My twenty first test is three point zero five");
      assert.equal(readFileSync(source, "utf8"), original);
      assert.equal(readFileSync(project.path, "utf8"), draft);
    } finally {
      project.cleanup();
    }
  });
});
