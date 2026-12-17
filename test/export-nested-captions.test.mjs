import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadDraft } from "./helpers/load-fixture.mjs";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

function captionDraft(t) {
  const fix = tmpDraft();
  t.after(fix.cleanup);
  const draft = loadDraft(fix.path);
  const track = draft.tracks.find((item) => item.type === "text");
  const [first, second, third] = track.segments;
  const template = {
    id: "template-1",
    type: "text_template_subtitle",
    text_info_resources: [{ text_material_id: first.material_id }],
  };
  draft.materials.text_templates = [template];
  first.material_id = template.id;
  function cli(command, ...args) {
    const result = spawnCli([command, fix.path, ...args]);
    assert.equal(result.status, 0, result.stderr);
    return result;
  }
  return { ...fix, draft, track, first, second, third, template, cli };
}

describe("CapCut 8.9 nested caption exports", () => {
  for (const format of ["srt", "vtt"]) {
    it(`${format} preserves edited text and shared timings in timeline order across tracks`, (t) => {
      const { path, draft, track, first, second, third, template, cli } = captionDraft(t);
      track.segments = [second, third];
      draft.tracks.push({ ...track, id: "other", name: "Other", segments: [first] });
      third.material_id = "template-2";
      draft.materials.text_templates.push({ ...template, id: third.material_id });
      template.text_info_resources.unshift(null, {}, { text_material_id: 42 }, { text_material_id: "missing" });
      template.text_info_resources.push({ text_material_id: second.material_id });
      writeFileSync(path, JSON.stringify(draft));
      const text = "你好 🎬\nA & <B>";
      cli("set-text", first.id, text);
      const before = readFileSync(path, "utf8");
      const output = cli("export-srt", "--format", format).stdout;
      const direct = "Let me show you how this works";
      const escaped = "你好 🎬\nA &amp; &lt;B&gt;";
      assert.equal(
        output,
        format === "srt"
          ? `1\n00:00:00,700 --> 00:00:03,200\n${text}\n\n2\n00:00:04,700 --> 00:00:07,700\n${direct}\n\n3\n00:00:07,700 --> 00:00:09,700\n${text}\n`
          : `WEBVTT\n\n00:00:00.700 --> 00:00:03.200\n${escaped}\n\n00:00:04.700 --> 00:00:07.700\n${direct}\n\n00:00:07.700 --> 00:00:09.700\n${escaped}\n`,
      );
      assert.equal(readFileSync(path, "utf8"), before);
    });
  }

  it("skips unresolved templates and treats empty content like a direct text segment", (t) => {
    const { path, draft, track, first, second, third, template, cli } = captionDraft(t);
    draft.materials.texts[0].content = "";
    first.material_id = draft.materials.texts[0].id;
    track.segments = [first];
    writeFileSync(path, JSON.stringify(draft));
    const direct = cli("export-srt").stdout;
    first.material_id = template.id;
    second.material_id = "missing-template";
    third.material_id = "empty-template";
    draft.materials.text_templates.push({ id: third.material_id, text_info_resources: [] });
    track.segments.push(second, third);
    writeFileSync(path, JSON.stringify(draft));
    assert.equal(cli("export-srt").stdout, direct);
  });

  it("retains stored karaoke timings in word SRT, WebVTT and styled ASS files", (t) => {
    const { path, dir, draft, track, first, second, template, cli } = captionDraft(t);
    track.segments = [first, second];
    draft.materials.text_templates.push({
      ...template,
      id: "template-2",
      text_info_resources: [{ text_material_id: second.material_id }],
    });
    second.material_id = "template-2";
    for (const [i, range] of [
      [0, 3],
      [4, 7],
    ].entries()) {
      draft.materials.texts[i].content = JSON.stringify({ text: "one two", styles: [{ range, bold: true }] });
    }
    writeFileSync(path, JSON.stringify(draft));
    const before = readFileSync(path, "utf8");
    assert.equal(
      cli("export-srt", "--granularity", "word").stdout,
      "1\n00:00:00,700 --> 00:00:03,200\none\n\n2\n00:00:04,700 --> 00:00:07,700\ntwo\n",
    );
    assert.match(cli("export-srt", "--format", "vtt", "--granularity", "word").stdout, /one <00:00:04\.700>two/);
    const out = join(dir, "captions.ass");
    assert.equal(cli("export-ass", "--out", out).json.events, 2);
    assert.match(readFileSync(out, "utf8"), /Dialogue: .*one two/);
    assert.match(cli("export-ass", "--karaoke").stdout, /\{\\k400\}one \{\\k300\}two/);
    assert.equal(readFileSync(path, "utf8"), before);
  });

  it("includes the nested cue in opt-in OTIO markers only", (t) => {
    const { path, draft, cli } = captionDraft(t);
    writeFileSync(path, JSON.stringify(draft));
    assert.deepEqual(cli("export-timeline").json.tracks.markers, []);
    const markers = cli("export-timeline", "--captions", "markers").json.tracks.markers;
    assert.equal(markers.length, 3);
    assert.equal(markers[0].name, "Hello everyone");
  });

  it("includes nested captions in soft subtitles and burned overlays", (t) => {
    const { path, dir, draft, cli } = captionDraft(t);
    for (const video of draft.materials.videos) {
      video.path = join(dir, `${video.id}.mp4`);
      writeFileSync(video.path, "stub");
    }
    writeFileSync(path, JSON.stringify(draft));
    const plan = cli(
      "render",
      "--dry-run",
      "--soft-captions",
      "--burn-captions",
      "--out",
      join(dir, "preview.mp4"),
    ).json;
    assert.equal(plan.textOverlays, 3);
    assert.equal(plan.softCaptions.cues, 3);
    assert.match(plan.softCaptions.srt, /Hello everyone/);
  });
});
