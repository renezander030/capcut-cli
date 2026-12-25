import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

// OTIO: a clip's source_range duration is its length on the timeline, and a
// LinearTimeWarp "does not affect the duration of the item this effect is
// attached to". The expected values below follow that rule directly instead of
// reading an export back, which would also pass if both directions were wrong.
const US = 1_000_000;

function segment(id, startUs, durationUs, speed) {
  return {
    id,
    material_id: "vid-1",
    target_timerange: { start: startUs, duration: durationUs },
    source_timerange: { start: 0, duration: durationUs * speed },
    speed,
    volume: 1,
    visible: true,
    clip: null,
    extra_material_refs: [],
    render_index: 0,
  };
}

// 2x for 1s, 0.5x for 2s, then a normal clip that starts at 3s.
function seedDraft(fix) {
  const draft = JSON.parse(readFileSync(fix.path, "utf-8"));
  draft.fps = 30;
  draft.duration = 4 * US;
  draft.tracks = [
    {
      id: "TV",
      type: "video",
      name: "Video 1",
      attribute: 0,
      segments: [
        segment("seg-fast", 0, 1 * US, 2),
        segment("seg-slow", 1 * US, 2 * US, 0.5),
        segment("seg-normal", 3 * US, 1 * US, 1),
      ],
    },
  ];
  draft.materials = {
    ...draft.materials,
    videos: [{ id: "vid-1", path: "", material_name: "a", type: "video", duration: 10 * US, width: 0, height: 0 }],
  };
  writeFileSync(fix.path, JSON.stringify(draft), "utf-8");
}

const time = (value) => ({ OTIO_SCHEMA: "RationalTime.1", rate: 30, value });
const range = (start, duration) => ({
  OTIO_SCHEMA: "TimeRange.1",
  start_time: time(start),
  duration: time(duration),
});
const clip = (name, start, duration, speed) => ({
  OTIO_SCHEMA: "Clip.1",
  name,
  source_range: range(start, duration),
  effects: speed === 1 ? [] : [{ OTIO_SCHEMA: "LinearTimeWarp.1", name: "speed", time_scalar: speed }],
  markers: [],
  media_reference: { OTIO_SCHEMA: "MissingReference.1", name },
});
const track = (children) => ({ OTIO_SCHEMA: "Track.1", kind: "Video", name: "V1", children });
const timeline = (children, metadata = {}) => ({
  OTIO_SCHEMA: "Timeline.1",
  global_start_time: time(0),
  metadata,
  name: "retimed",
  tracks: { OTIO_SCHEMA: "Stack.1", name: "tracks", children },
});

function importSegments(fix, doc) {
  const otioPath = join(fix.dir, "cut.otio");
  const outDir = join(fix.dir, "Imported");
  writeFileSync(otioPath, JSON.stringify(doc), "utf-8");
  const r = spawnCli(["import-timeline", otioPath, "--out", outDir]);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  const draft = JSON.parse(readFileSync(join(outDir, "draft_content.json"), "utf-8"));
  return draft.tracks
    .filter((t) => t.type === "video")
    .map((t) =>
      t.segments.map((s) => ({
        start: s.target_timerange.start,
        duration: s.target_timerange.duration,
        source: s.source_timerange.duration,
        speed: s.speed,
      })),
    );
}

describe("OTIO duration of clips with a speed change", () => {
  it("export-timeline writes the timeline duration, so later clips keep their start", () => {
    const fix = tmpDraft();
    try {
      seedDraft(fix);
      const r = spawnCli(["export-timeline", fix.path, "--quiet"]);
      assert.equal(r.status, 0, `stderr: ${r.stderr}`);
      const clips = JSON.parse(r.stdout).tracks.children[0].children;
      assert.deepEqual(
        clips.map((c) => c.source_range.duration.value),
        [30, 60, 30],
        "1s at 2x, 2s at 0.5x and 1s at 1x last 30, 60 and 30 frames",
      );
      assert.deepEqual(
        clips.map((c) => c.effects.map((e) => e.time_scalar)),
        [[2], [0.5], []],
      );
    } finally {
      fix.cleanup();
    }
  });

  it("import-timeline keeps the clip length and derives how much media it plays", () => {
    const fix = tmpDraft();
    try {
      const doc = timeline([track([clip("fast", 15, 30, 2), clip("slow", 0, 60, 0.5), clip("normal", 0, 30, 1)])]);
      assert.deepEqual(importSegments(fix, doc), [
        [
          { start: 0, duration: 1 * US, source: 2 * US, speed: 2 },
          { start: 1 * US, duration: 2 * US, source: 1 * US, speed: 0.5 },
          { start: 3 * US, duration: 1 * US, source: 1 * US, speed: 1 },
        ],
      ]);
    } finally {
      fix.cleanup();
    }
  });

  it("import-timeline places the item after a skipped track of retimed clips correctly", () => {
    const fix = tmpDraft();
    try {
      const titles = { ...track([clip("title", 0, 30, 2)]), kind: "Title", name: "titles" };
      const nested = { OTIO_SCHEMA: "Stack.1", name: "scene", children: [titles] };
      const [segments] = importSegments(fix, timeline([track([nested, clip("after", 0, 30, 1)])]));
      assert.equal(segments[0].start, 1 * US);
    } finally {
      fix.cleanup();
    }
  });

  it("import-timeline still reads files written by export-timeline before this rule", () => {
    const fix = tmpDraft();
    try {
      const exportedBy = { capcut: { exported_by: "capcut-cli export-timeline" } };
      const doc = timeline([track([clip("fast", 0, 60, 2), clip("normal", 0, 30, 1)])], exportedBy);
      assert.deepEqual(importSegments(fix, doc), [
        [
          { start: 0, duration: 1 * US, source: 2 * US, speed: 2 },
          { start: 1 * US, duration: 1 * US, source: 1 * US, speed: 1 },
        ],
      ]);
    } finally {
      fix.cleanup();
    }
  });
});
