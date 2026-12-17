import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";
import { extractText } from "../dist/draft.js";
import { parseSrt, parseVtt } from "../dist/srt.js";
import { loadDraft } from "./helpers/load-fixture.mjs";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

function textSetup(t) {
  const fix = tmpDraft();
  t.after(fix.cleanup);
  const draft = loadDraft(fix.path);
  const track = draft.tracks.find((item) => item.type === "text");
  assert.ok(track?.segments?.length >= 3, "fixture needs three text segments");
  return { ...fix, draft, track, first: track.segments[0], second: track.segments[1], third: track.segments[2] };
}

function run(...args) {
  const options = args.at(-1);
  const spawnOptions = options && typeof options === "object" && !Array.isArray(options) ? args.pop() : {};
  const result = spawnCli(args, spawnOptions);
  assert.equal(result.status, 0, result.stderr);
  return result;
}

describe("empty caption text", () => {
  it("extracts string payloads without confusing empty text with missing text", () => {
    assert.equal(extractText(JSON.stringify({ text: "" })), "");
    assert.equal(extractText(JSON.stringify({ text: "  \n\t" })), "  \n\t");
    assert.equal(extractText(JSON.stringify({ text: "你好 🎬\nsecond" })), "你好 🎬\nsecond");
    assert.equal(extractText(JSON.stringify({ text: "visible" })), "visible");
  });

  it("keeps missing, null and malformed JSON on their established fallback paths", () => {
    const missing = JSON.stringify({ styles: [] });
    const nullText = JSON.stringify({ text: null });
    assert.equal(extractText(missing), missing);
    assert.equal(extractText(nullText), nullText);
    assert.equal(extractText(JSON.stringify({ text: 0 })), JSON.stringify({ text: 0 }));
    assert.equal(extractText("<b>legacy</b>[plain]"), "legacyplain");
    assert.equal(extractText("legacy plain text"), "legacy plain text");
    assert.equal(extractText('{"text":"unterminated}'), '{"text":"unterminated}');
  });

  it("clearing and restoring a caption keeps texts and exports user-facing", (t) => {
    const { path, draft, first } = textSetup(t);
    const material = draft.materials.texts.find((item) => item.id === first.material_id);
    const clear = run("set-text", path, first.id, "");
    assert.equal(clear.json.new, "");

    const stored = loadDraft(path).materials.texts.find((item) => item.id === material.id);
    assert.equal(JSON.parse(stored.content).text, "");
    const serializedEmptyMaterial = stored.content;
    assert.equal(run("texts", path).json.find((row) => row.id === first.id).text, "");

    const afterClear = readFileSync(path, "utf8");
    for (const args of [
      ["export-srt", path],
      ["export-srt", path, "--format", "vtt"],
      ["export-ass", path],
    ]) {
      const output = run(...args).stdout;
      assert.ok(!output.includes(serializedEmptyMaterial));
      assert.ok(!output.includes('"styles"'));
      assert.equal(readFileSync(path, "utf8"), afterClear);
    }

    const restored = "你好 🎬\nrestored & <caption>";
    run("set-text", path, first.id, restored);
    assert.equal(run("texts", path).json.find((row) => row.id === first.id).text, restored);
  });

  it("batch set-text clears and restores the same material as direct set-text", (t) => {
    const { path, first } = textSetup(t);
    run("batch", path, { input: `${JSON.stringify({ cmd: "set-text", id: first.id, text: "" })}\n` });
    assert.equal(run("texts", path).json.find((row) => row.id === first.id).text, "");

    const restored = "batch restore";
    run("batch", path, { input: `${JSON.stringify({ cmd: "set-text", id: first.id, text: restored })}\n` });
    assert.equal(run("texts", path).json.find((row) => row.id === first.id).text, restored);
  });

  it("preserves non-empty captions, ordering and timing beside an empty caption", (t) => {
    const { path, first, second, third } = textSetup(t);
    run("set-text", path, first.id, "");
    const draft = loadDraft(path);
    const secondText = extractText(draft.materials.texts.find((item) => item.id === second.material_id).content);
    const thirdText = extractText(draft.materials.texts.find((item) => item.id === third.material_id).content);

    const srt = run("export-srt", path).stdout;
    const cues = parseSrt(srt);
    assert.deepEqual(
      cues.map((cue) => cue.text),
      ["", secondText, thirdText],
    );
    assert.deepEqual(
      cues.map((cue) => cue.startUs),
      [700_000, 4_700_000, 7_700_000],
    );
    assert.ok(!srt.includes('"styles"'));

    const vtt = run("export-srt", path, "--format", "vtt").stdout;
    assert.deepEqual(
      parseVtt(vtt).map((cue) => cue.text),
      ["", secondText, thirdText],
    );
    assert.ok(!vtt.includes('"styles"'));
  });

  it("clears nested caption text through the upstream-supported commands", (t) => {
    const { path, draft, track, first } = textSetup(t);
    const textMaterialId = first.material_id;
    draft.materials.text_templates ??= [];
    draft.materials.text_templates.push({
      id: "EMPTY-CAPTION-TEMPLATE",
      type: "text_template_subtitle",
      text_info_resources: [{ text_material_id: textMaterialId }],
    });
    first.material_id = "EMPTY-CAPTION-TEMPLATE";
    track.segments[0] = first;
    writeFileSync(path, JSON.stringify(draft));

    run("set-text", path, first.id, "");
    const row = run("texts", path).json.find((item) => item.id === first.id);
    assert.equal(row.text, "");
    assert.equal(row.text_material_id, textMaterialId);
    assert.equal(
      JSON.parse(loadDraft(path).materials.texts.find((item) => item.id === textMaterialId).content).text,
      "",
    );
  });
});
