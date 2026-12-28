import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

// OpenTimelineIO writes clips as Clip.2 since 0.15: instead of one
// media_reference, a clip has media_references by key and the key of the active
// one. The field layout below is what the opentimelineio 0.18.1 package writes.
const US = 1_000_000;

const time = (value) => ({ OTIO_SCHEMA: "RationalTime.1", rate: 30, value });
const range = (start, duration) => ({
  OTIO_SCHEMA: "TimeRange.1",
  start_time: time(start),
  duration: time(duration),
});
const media = (name) => ({
  OTIO_SCHEMA: "ExternalReference.1",
  metadata: {},
  name: "",
  available_range: range(0, 300),
  available_image_bounds: null,
  target_url: `/media/${name}.mp4`,
});
const missing = { OTIO_SCHEMA: "MissingReference.1", metadata: {}, name: "", available_range: null };

const clip2 = (
  name,
  start,
  duration,
  { refs = { DEFAULT_MEDIA: media(name) }, active = "DEFAULT_MEDIA", speed } = {},
) => ({
  OTIO_SCHEMA: "Clip.2",
  metadata: {},
  name,
  source_range: range(start, duration),
  effects: speed ? [{ OTIO_SCHEMA: "LinearTimeWarp.1", metadata: {}, name: "speed", time_scalar: speed }] : [],
  markers: [],
  enabled: true,
  color: null,
  media_references: refs,
  active_media_reference_key: active,
});
const gap = (duration) => ({ OTIO_SCHEMA: "Gap.1", name: "", source_range: range(0, duration) });
const track = (children, kind = "Video", name = "V1") => ({ OTIO_SCHEMA: "Track.1", kind, name, children });
const stack = (name, children) => ({ OTIO_SCHEMA: "Stack.1", name, children });
const timeline = (items) => ({
  OTIO_SCHEMA: "Timeline.1",
  global_start_time: time(0),
  metadata: {},
  name: "cut",
  tracks: stack("tracks", [track(items)]),
});

// The same document as an OpenTimelineIO downgrade to Clip.1 writes it.
function asClip1(node) {
  if (Array.isArray(node)) return node.map(asClip1);
  if (node === null || typeof node !== "object") return node;
  const { media_references, active_media_reference_key, ...rest } = node;
  const copy = Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, asClip1(value)]));
  if (node.OTIO_SCHEMA !== "Clip.2") return copy;
  const active = media_references[active_media_reference_key];
  return { ...copy, OTIO_SCHEMA: "Clip.1", ...(active ? { media_reference: active } : {}) };
}

function runImport(doc) {
  const fix = tmpDraft();
  try {
    const otioPath = join(fix.dir, "cut.otio");
    const outDir = join(fix.dir, "Imported");
    writeFileSync(otioPath, JSON.stringify(doc), "utf-8");
    const r = spawnCli(["import-timeline", otioPath, "--out", outDir]);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    const draft = JSON.parse(readFileSync(join(outDir, "draft_content.json"), "utf-8"));
    const paths = new Map(draft.materials.videos.map((m) => [m.id, m.path]));
    const segments = draft.tracks
      .filter((t) => t.type === "video")
      .flatMap((t) => t.segments)
      .map((s) => ({
        path: paths.get(s.material_id),
        start: s.target_timerange.start / US,
        duration: s.target_timerange.duration / US,
        sourceStart: s.source_timerange.start / US,
        source: s.source_timerange.duration / US,
        speed: s.speed,
      }))
      .sort((a, b) => a.start - b.start);
    return { segments, clips: r.json.clips, placeholders: r.json.placeholders, skipped: r.json.skipped };
  } finally {
    fix.cleanup();
  }
}

// Clip.2 has to import as expected, and exactly like its Clip.1 downgrade.
function importBoth(items) {
  const result = runImport(timeline(items));
  assert.deepEqual(result, runImport(asClip1(timeline(items))));
  return result;
}

const at = (path, start, duration, sourceStart = 0, speed = 1) => ({
  path,
  start,
  duration,
  sourceStart,
  source: duration * speed,
  speed,
});

describe("import-timeline reads Clip.2", () => {
  it("imports clips, gaps and speed changes", () => {
    const { segments, skipped } = importBoth([
      clip2("a", 15, 30),
      gap(15),
      clip2("fast", 0, 30, { speed: 2 }),
      clip2("slow", 0, 60, { speed: 0.5 }),
      clip2("b", 0, 30),
    ]);
    assert.deepEqual(segments, [
      at("/media/a.mp4", 0, 1, 0.5),
      at("/media/fast.mp4", 1.5, 1, 0, 2),
      at("/media/slow.mp4", 2.5, 2, 0, 0.5),
      at("/media/b.mp4", 4.5, 1),
    ]);
    assert.deepEqual(skipped, []);
  });

  it("uses the active one of several media references", () => {
    const refs = { high: media("high"), proxy: media("proxy") };
    const { segments } = importBoth([
      clip2("one", 0, 30, { refs, active: "proxy" }),
      clip2("two", 0, 30, { refs, active: "high" }),
    ]);
    assert.deepEqual(
      segments.map((s) => s.path),
      ["/media/proxy.mp4", "/media/high.mp4"],
    );
  });

  it("keeps a clip without usable media as a placeholder in its place", () => {
    const { segments, placeholders, skipped } = importBoth([
      clip2("gone", 0, 30, { refs: { DEFAULT_MEDIA: missing } }),
      clip2("unknown key", 0, 30, { active: "cloud" }),
      clip2("no media", 0, 30, { refs: {} }),
      clip2("after", 0, 30),
    ]);
    assert.deepEqual(segments, [at("", 0, 1), at("", 1, 1), at("", 2, 1), at("/media/after.mp4", 3, 1)]);
    assert.deepEqual(
      placeholders.slice(0, 3).map((p) => [p.clip, p.path]),
      [
        ["gone", null],
        ["unknown key", null],
        ["no media", null],
      ],
    );
    assert.deepEqual(
      skipped.map((s) => s.type),
      ["media_reference", "media_reference"],
      "a missing reference is ordinary; an active key that names no reference is reported",
    );
  });

  it("keeps the timing of nested stacks, including tracks it skips", () => {
    const scene = stack("scene", [track([clip2("in1", 0, 30), clip2("in2", 0, 60, { speed: 2 })])]);
    const titles = stack("titles", [track([clip2("title", 0, 45)], "Title", "T1")]);
    const { segments } = importBoth([clip2("before", 0, 30), scene, titles, clip2("after", 0, 30)]);
    assert.deepEqual(segments, [
      at("/media/before.mp4", 0, 1),
      at("/media/in1.mp4", 1, 1),
      at("/media/in2.mp4", 2, 2, 0, 2),
      at("/media/after.mp4", 5.5, 1),
    ]);
  });
});
