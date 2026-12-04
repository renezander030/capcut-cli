import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { normalizeSpeech } from "../dist/number-speech.js";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

describe("Chinese spoken numbers", () => {
  it("converts each matched number without rewriting an earlier occurrence", () => {
    assert.equal(normalizeSpeech("总共21，拿1个。100和1个", "zh"), "总共二十一，拿一个。一百和一个");
  });
  it("handles zero positions and large four-digit groups", () => {
    assert.equal(
      normalizeSpeech("0 10 11 20 101 1001 1010 10000 10001 10010 100000 12345678", "zh"),
      "零 十 十一 二十 一百零一 一千零一 一千零一十 一万 一万零一 一万零一十 十万 一千二百三十四万五千六百七十八",
    );
  });
  it("retains decimal zeros and reads percentages", () => {
    assert.equal(
      normalizeSpeech("3.05和0.001，50%及12.50 %", "zh"),
      "三点零五和零点零零一，百分之五十及百分之十二点五零",
    );
  });
  it("preserves ambiguous identifiers, dates and unsupported forms", () => {
    const text = "1984年6月7日 café21 21é 1984-06-07 12:30 1/2 v2 H264 001 100000000 -12 192.168.1.1 +2 1,000";
    assert.equal(normalizeSpeech(text, "zh"), text);
    assert.equal(normalizeSpeech("21个"), "21个");
    assert.throws(() => normalizeSpeech("21", "fr"), /en or zh/);
  });
  it("changes spoken dubbing text while retaining subtitle and draft bytes", () => {
    const project = tmpDraft();
    try {
      const source = join(project.dir, "input.srt");
      const original = "1\n00:00:01,000 --> 00:00:03,000\n总共21，拿1个。\n";
      writeFileSync(source, original);
      const draft = readFileSync(project.path, "utf8");
      const result = spawnCli([
        "dub",
        project.path,
        source,
        "--normalize-numbers",
        "zh",
        "--tts-cmd",
        "missing-tts {out}",
        "--dry-run",
      ]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.json.planned_cues[0].text, "总共二十一，拿一个。");
      assert.equal(readFileSync(source, "utf8"), original);
      assert.equal(readFileSync(project.path, "utf8"), draft);
    } finally {
      project.cleanup();
    }
  });
});
