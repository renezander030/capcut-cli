import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { lintDraft } from "../dist/lint.js";
import { platformSafeZone } from "../dist/platform-safe-zone.js";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

function fixture() {
  const draft = JSON.parse(readFileSync(new URL("./draft_content.json", import.meta.url), "utf8"));
  draft.canvas_config = { width: 1080, height: 1920 };
  draft.tracks = [
    {
      id: "titles",
      name: "titles",
      type: "text",
      segments: [
        {
          id: "title",
          material_id: "missing",
          target_timerange: { start: 0, duration: 1000000 },
          clip: { transform: { x: 0, y: -0.5 } },
        },
      ],
    },
  ];
  return draft;
}
const opts = { safePlatform: "instagram-reels-ads", checkLocalPaths: false, probeMedia: false };
const warnings = (draft, options = opts) =>
  lintDraft(draft, options).filter((i) => i.code === "anchor-outside-platform-safe-zone");

test("Meta percentage margins map to center-relative coordinates and pixel oracle", () => {
  for (const name of ["instagram-reels-ads", "facebook-reels-ads", "instagram-stories-ads"]) {
    const zone = platformSafeZone(name);
    assert.equal(zone.left, -0.88);
    assert.equal(zone.right, 0.88);
    assert.ok(Math.abs(zone.bottom + 0.3) < 1e-12);
    assert.equal(zone.top, 0.72);
    assert.ok(Math.abs(((1 - zone.top) * 1920) / 2 - 268.8) < 1e-9);
    assert.equal(((1 - zone.bottom) * 1920) / 2, 1248);
  }
});
test("unknown platforms and non-9:16 canvases refuse rather than guess", () => {
  assert.throws(() => platformSafeZone("toString"), /Unknown safe platform/);
  const draft = fixture();
  draft.canvas_config.height = 1080;
  assert.throws(() => warnings(draft), /9:16/);
});
test("audit reports a bottom anchor, includes titles and never repairs", () => {
  const draft = fixture();
  const before = JSON.stringify(draft);
  const issues = warnings(draft);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].fixable, false);
  assert.match(issues[0].message, /rendered bounds and animation/);
  assert.equal(JSON.stringify(draft), before);
});
test("asymmetric top and side boundaries include their edges", () => {
  const draft = fixture();
  for (const [x, y, count] of [
    [0, 0.72, 0],
    [0.88, 0, 0],
    [-0.88, 0, 0],
    [0, -0.29, 0],
    [0, 0.73, 1],
    [0.89, 0, 1],
    [0, -0.31, 1],
  ]) {
    draft.tracks[0].segments[0].clip.transform = { x, y };
    assert.equal(warnings(draft).length, count);
  }
});
test("background is excluded while overlay videos and stickers are audited", () => {
  const draft = fixture();
  const segment = draft.tracks[0].segments[0];
  draft.tracks = ["video", "video", "sticker", "audio"].map((type, i) => ({
    type,
    id: String(i),
    name: String(i),
    segments: [{ ...segment, id: String(i) }],
  }));
  assert.equal(warnings(draft).length, 2);
  assert.equal(warnings(draft, { checkLocalPaths: false, probeMedia: false }).length, 0);
});
test("actual lint CLI accepts the placement and emits the anchor warning", (t) => {
  const tmp = tmpDraft();
  t.after(tmp.cleanup);
  writeFileSync(tmp.path, JSON.stringify(fixture()));
  const result = spawnCli([
    "lint",
    tmp.path,
    "--safe-platform",
    "instagram-reels-ads",
    "--no-check-paths",
    "--no-probe",
  ]);
  const report = JSON.parse(result.stdout);
  assert.equal(report.issues.filter((i) => i.code === "anchor-outside-platform-safe-zone").length, 1);
});

test("every audit includes an anchor-only scope notice, including centered scale-100 titles", () => {
  const draft = fixture();
  const segment = draft.tracks[0].segments[0];
  segment.clip.scale = { x: 100, y: 100 };
  for (const y of [0, -0.5]) {
    segment.clip.transform = { x: 0, y };
    const issues = lintDraft(draft, opts);
    const notices = issues.filter((issue) => issue.code === "platform-safe-zone-scope");
    assert.equal(notices.length, 1);
    assert.equal(notices[0].severity, "info");
    assert.match(notices[0].message, /checks anchors only/);
    assert.equal(warnings(draft).length, y === 0 ? 0 : 1);
  }
});

test("passing JSON and human CLI audits state the anchor-only limitation", (t) => {
  const tmp = tmpDraft();
  t.after(tmp.cleanup);
  const draft = fixture();
  const segment = draft.tracks[0].segments[0];
  segment.material_id = "title-material";
  segment.clip.transform = { x: 0, y: 0 };
  segment.clip.scale = { x: 100, y: 100 };
  draft.materials.texts = [
    { id: "title-material", type: "text", content: JSON.stringify({ text: "Title", styles: [] }), font_size: 15 },
  ];
  writeFileSync(tmp.path, JSON.stringify(draft));
  const args = [
    "lint",
    tmp.path,
    "--safe-platform",
    "instagram-reels-ads",
    "--safe-area",
    "0",
    "--no-check-paths",
    "--no-probe",
  ];
  for (const extra of [[], ["--fix"]]) {
    const result = spawnCli([...args, ...extra]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.summary.warnings, 0);
    assert.ok(
      report.issues.some(
        (issue) => issue.code === "platform-safe-zone-scope" && /checks anchors only/.test(issue.message),
      ),
    );
    const human = spawnCli([...args, ...extra, "-H"]);
    assert.equal(human.status, 0, human.stderr + human.stdout);
    assert.match(human.stdout, /checks anchors only/);
  }
});
