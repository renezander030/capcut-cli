import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDir, tmpDraft } from "./helpers/tmp-draft.mjs";

// CapCut draws a text's outline and drop shadow from `strokes` / `shadows` in
// each of `content`'s style blocks, switched on by bits of `check_flag`
// (8 outline, 32 shadow). The material's border_* / shadow_* fields alone show
// as plain text, so every command that styles text has to write both.

const BORDER = 8;
const SHADOW = 32;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

function withText(t, text = "Hello world") {
  const fix = tmpDraft();
  t.after(() => fix.cleanup());
  const added = spawnCli(["add-text", fix.path, "0s", "2s", text]);
  assert.equal(added.status, 0, added.stderr);
  const id = added.json.segment_id;
  const run = (...args) => {
    const r = spawnCli(args);
    assert.equal(r.status, 0, r.stderr);
    return r;
  };
  const material = (segmentId = id) => {
    const mat = spawnCli(["segment", fix.path, segmentId]).json._material;
    return { ...mat, styles: JSON.parse(mat.content).styles };
  };
  return { fix, id, run, material, style: (...flags) => run("text-style", fix.path, id, ...flags) };
}

describe("text-style — border and shadow are written where CapCut draws them", () => {
  it("writes the border into the style blocks and sets its flag bit", (t) => {
    const { style, material } = withText(t);
    style("--border-width", "0.05", "--border-color", "#FF0000", "--border-alpha", "0.5");
    const mat = material();
    assert.deepEqual(mat.styles[0].strokes, [{ content: { solid: { alpha: 0.5, color: [1, 0, 0] } }, width: 0.05 }]);
    assert.equal(mat.styles[0].shadows, undefined);
    assert.equal(mat.check_flag, 7 | BORDER);
  });

  it("writes the shadow, with its softness on the scale the style blocks use", (t) => {
    const { style, material } = withText(t);
    style(
      ...["--shadow", "--shadow-color", "#0000FF", "--shadow-alpha", "0.8", "--shadow-angle", "-30"],
      ...["--shadow-distance", "7", "--shadow-smoothing", "0.9"],
    );
    const mat = material();
    const [shadow] = mat.styles[0].shadows;
    near(shadow.diffuse, 0.05);
    delete shadow.diffuse;
    assert.deepEqual(shadow, { alpha: 0.8, angle: -30, content: { solid: { color: [0, 0, 1] } }, distance: 7 });
    assert.equal(mat.styles[0].strokes, undefined);
    assert.equal(mat.check_flag, 7 | SHADOW);
  });

  it("fills in CapCut's own defaults for what no flag gives", (t) => {
    const { style, material } = withText(t);
    style("--shadow", "--border-color", "#000000");
    const mat = material();
    assert.equal(mat.styles[0].strokes[0].width, 0.08);
    near(mat.styles[0].shadows[0].diffuse, 0.025);
    assert.equal(mat.styles[0].shadows[0].distance, 5);
    assert.deepEqual(
      [mat.shadow_alpha, mat.shadow_angle, mat.shadow_color, mat.shadow_distance, mat.shadow_smoothing],
      [0.9, -45, "#000000", 5, 0.45],
    );
    assert.equal(mat.check_flag, 7 | BORDER | SHADOW);
  });

  it("changes one setting without losing the others, and leaves the other effect alone", (t) => {
    const { style, material } = withText(t);
    style("--border-width", "0.1", "--border-color", "#FF0000", "--shadow", "--shadow-distance", "9");
    style("--border-color", "#00FF00");
    style("--shadow", "--shadow-alpha", "0.3");
    const mat = material();
    assert.deepEqual(mat.styles[0].strokes, [{ content: { solid: { alpha: 1, color: [0, 1, 0] } }, width: 0.1 }]);
    assert.equal(mat.styles[0].shadows[0].distance, 9);
    assert.equal(mat.styles[0].shadows[0].alpha, 0.3);
  });

  it("keeps an outline CapCut wrote itself (no has_border) when only the shadow changes", (t) => {
    const { fix, style, material } = withText(t);
    const draft = JSON.parse(readFileSync(fix.path, "utf-8"));
    const mat = draft.materials.texts.at(-1);
    const content = JSON.parse(mat.content);
    const strokes = [{ content: { solid: { alpha: 1, color: [0, 0, 0] } }, width: 0.06 }];
    content.styles[0].strokes = strokes;
    // What CapCut saves on a text whose shadow is off: empty colour, zeroes.
    Object.assign(mat, {
      ...{ content: JSON.stringify(content), check_flag: 15, border_width: 0.06, border_color: "#000000" },
      ...{ has_shadow: false, shadow_alpha: 0.8, shadow_angle: 0, shadow_color: "", shadow_distance: 0 },
    });
    writeFileSync(fix.path, JSON.stringify(draft));
    style("--shadow");
    const after = material();
    assert.deepEqual(after.styles[0].strokes, strokes);
    assert.equal(after.styles[0].shadows[0].distance, 5);
    assert.deepEqual(after.styles[0].shadows[0].content.solid.color, [0, 0, 0]);
    assert.equal(after.check_flag, 7 | BORDER | SHADOW);
  });

  it("draws black for an unreadable colour an earlier version let through", (t) => {
    const { fix, style, material } = withText(t);
    const draft = JSON.parse(readFileSync(fix.path, "utf-8"));
    Object.assign(draft.materials.texts.at(-1), { has_border: true, border_width: 0.1, border_color: "red" });
    writeFileSync(fix.path, JSON.stringify(draft));
    style("--border-alpha", "0.5");
    assert.deepEqual(material().styles[0].strokes[0].content.solid, { alpha: 0.5, color: [0, 0, 0] });
  });

  it("turns each off again: --no-shadow, and a border of width 0", (t) => {
    const { style, material } = withText(t);
    style("--shadow", "--border-width", "0.08");
    style("--no-shadow");
    assert.equal(material().styles[0].shadows, undefined);
    assert.equal(material().check_flag, 7 | BORDER);
    style("--border-width", "0");
    assert.equal(material().styles[0].strokes, undefined);
    assert.equal(material().check_flag, 7);
  });

  it("covers every style block of a text that already has ranges", (t) => {
    const { fix, id, run, style, material } = withText(t);
    run("text-ranges", fix.path, id, "--styles", JSON.stringify([{ start: 0, end: 5, font_color: "#FFD700" }]));
    style("--border-width", "0.08", "--shadow");
    const { styles } = material();
    assert.equal(styles.length, 2);
    for (const block of styles) assert.ok(block.strokes.length === 1 && block.shadows.length === 1);
  });

  for (const flag of ["--border-color", "--shadow-color"]) {
    it(`refuses a non-hex ${flag} and changes nothing`, (t) => {
      const { fix, id } = withText(t);
      const before = readFileSync(fix.path, "utf-8");
      const r = spawnCli(["text-style", fix.path, id, "--shadow", flag, "red"]);
      assert.notEqual(r.status, 0);
      assert.ok(r.stderr.includes(`${flag} must be #RRGGBB`), r.stderr);
      assert.equal(readFileSync(fix.path, "utf-8"), before);
    });
  }
});

describe("border and shadow survive the other text commands", () => {
  it("text-ranges keeps them on every block", (t) => {
    const { fix, id, run, style, material } = withText(t);
    style("--border-width", "0.08", "--shadow");
    const { strokes, shadows } = material().styles[0];
    assert.ok(strokes && shadows);
    run("text-ranges", fix.path, id, "--styles", JSON.stringify([{ start: 0, end: 5, font_color: "#FFD700" }]));
    const { styles } = material();
    assert.equal(styles.length, 2);
    for (const block of styles) {
      assert.deepEqual(block.strokes, strokes);
      assert.deepEqual(block.shadows, shadows);
    }
  });

  it("a preset carries them to another text, and one without them clears them", (t) => {
    const { fix, id, run, style, material } = withText(t);
    const plain = join(fix.dir, "plain.json");
    const outlined = join(fix.dir, "outlined.json");
    style("--no-shadow", "--border-width", "0");
    run("make-preset", fix.path, id, "--out", plain);
    style("--border-width", "0.08", "--border-color", "#123456", "--shadow");
    run("make-preset", fix.path, id, "--out", outlined);
    const wanted = material();
    assert.ok(wanted.styles[0].strokes && wanted.styles[0].shadows);

    const other = run("add-text", fix.path, "3s", "1s", "Other").json.segment_id;
    run("text-style", fix.path, other, "--preset", outlined);
    assert.deepEqual(material(other).styles[0].strokes, wanted.styles[0].strokes);
    assert.deepEqual(material(other).styles[0].shadows, wanted.styles[0].shadows);
    assert.equal(material(other).check_flag, wanted.check_flag);

    run("text-style", fix.path, other, "--preset", plain);
    assert.equal(material(other).styles[0].strokes, undefined);
    assert.equal(material(other).styles[0].shadows, undefined);
    assert.equal(material(other).check_flag, 7);
  });

  it("a preset taken from an outline CapCut wrote itself carries it too", (t) => {
    const { fix, id, run, style, material } = withText(t);
    style("--border-width", "0.06", "--border-color", "#123456");
    const draft = JSON.parse(readFileSync(fix.path, "utf-8"));
    delete draft.materials.texts.at(-1).has_border; // CapCut drops the field when it saves
    writeFileSync(fix.path, JSON.stringify(draft));
    const preset = join(fix.dir, "preset.json");
    run("make-preset", fix.path, id, "--out", preset);
    const other = run("add-text", fix.path, "3s", "1s", "Other").json.segment_id;
    run("text-style", fix.path, other, "--preset", preset);
    assert.deepEqual(material(other).styles[0].strokes, material().styles[0].strokes);
    assert.equal(material(other).check_flag, 7 | BORDER);
  });
});

describe("compile — border and shadow", () => {
  it("reach the text, its ranges and the captions styled after it", (t) => {
    const { dir, cleanup } = tmpDir();
    t.after(cleanup);
    writeFileSync(join(dir, "captions.srt"), "1\n00:00:00,000 --> 00:00:01,000\nHi\n");
    const style = {
      ...{ shadow: true, shadowColor: "#000000", shadowAlpha: 0.8, shadowAngle: -45, shadowDistance: 5 },
      ...{ shadowSmoothing: 0.45, borderWidth: 0.08, borderColor: "#000000", borderAlpha: 1 },
    };
    const spec = {
      name: "T",
      tracks: [{ type: "text", items: [{ ref: "t", text: "Hello", start: 0, duration: 2 }] }],
      operations: [
        { op: "text-style", target: "t", style },
        { op: "text-ranges", target: "t", ranges: [{ start: 0, end: 2, font_color: "#FFD700" }] },
        { op: "captions", path: "captions.srt", styleRef: "t" },
      ],
    };
    writeFileSync(join(dir, "spec.json"), JSON.stringify(spec));
    const out = join(dir, "Built");
    const r = spawnCli(["compile", join(dir, "spec.json"), "--out", out, "--template", "bundled"]);
    assert.equal(r.status, 0, r.stderr);
    const { texts } = JSON.parse(readFileSync(join(out, "draft_content.json"), "utf-8")).materials;
    assert.equal(texts.length, 2);
    for (const mat of texts) {
      assert.equal(mat.check_flag, 7 | BORDER | SHADOW);
      for (const block of JSON.parse(mat.content).styles) {
        assert.deepEqual(block.strokes, [{ content: { solid: { alpha: 1, color: [0, 0, 0] } }, width: 0.08 }]);
        near(block.shadows[0].diffuse, 0.025);
        assert.equal(block.shadows[0].alpha, 0.8);
      }
    }
  });
});
