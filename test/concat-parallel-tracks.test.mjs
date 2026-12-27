import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadDraft } from "./helpers/load-fixture.mjs";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

const SEC = 1_000_000;
const OTHER_OWNERS = ["", undefined, "elsewhere"];

function cli(...args) {
  const result = spawnCli(args);
  assert.equal(result.status, 0, result.stderr);
  return result;
}

// Writes a 10s draft with the given [type, name] tracks, bottom layer first. CapCut leaves the name of a track empty
// until the user renames it. Every track has clips at 1s+2s and 5s+3s, so any two tracks that merge overlap.
function writeDraft(dir, label, tracks) {
  const draft = loadDraft(join(dir, "draft_content.json"));
  const templates = Object.fromEntries(draft.tracks.map((track) => [track.type, track]));
  draft.tracks = tracks.map(([type, name], i) => {
    const track = structuredClone(templates[type]);
    const segments = [1, 5].map((start, n) => {
      const segment = structuredClone(track.segments[0]);
      const duration = (n + 2) * SEC;
      segment.id = `${label}${i}-${n}`;
      segment.speed = 1;
      // The CLI records the owning track here; CapCut writes "". Anything but the owning track is not concat's to touch.
      segment.raw_segment_id = n === 0 ? `${label}-track-${i}` : OTHER_OWNERS[i % 3];
      segment.extra_material_refs = [];
      segment.target_timerange = { start: start * SEC, duration };
      segment.source_timerange = { start: 0, duration };
      return segment;
    });
    return { ...track, id: `${label}-track-${i}`, name, future_field: label, segments };
  });
  const path = join(dir, `${label}.json`);
  writeFileSync(path, JSON.stringify(draft));
  return path;
}

// One line per track: its type and name, then the source track of each run of clips, e.g. "video '' A0 B0".
const layout = (draft) =>
  draft.tracks.map((track) => {
    const sources = new Set(track.segments.map((segment) => segment.id.split("-")[0]));
    return [track.type, track.name === undefined ? "none" : `'${track.name}'`, ...sources].join(" ");
  });

function assertOwners(draft) {
  for (const track of draft.tracks) {
    for (const segment of track.segments) {
      const [, i, n] = segment.id.match(/^.(\d)-(\d)$/);
      assert.equal(segment.raw_segment_id, n === "0" ? track.id : OTHER_OWNERS[i % 3], segment.id);
    }
  }
}

const overlaps = (path) =>
  spawnCli(["lint", path, "--no-check-files"]).json.issues.filter((issue) => issue.code === "segment-overlap");

const video = ["video", ""];
const audio = ["audio", ""];
const text = ["text", ""];

describe("concat with parallel tracks", () => {
  for (const { name, a, b, expected } of [
    {
      name: "pairs unnamed tracks of each type in layer order",
      a: [video, video, audio, audio, text, text],
      b: [video, video, audio, audio, text, text],
      expected: [
        "video '' A0 B0",
        "video '' A1 B1",
        "audio '' A2 B2",
        "audio '' A3 B3",
        "text '' A4 B4",
        "text '' A5 B5",
      ],
    },
    {
      name: "appends the unnamed tracks only the second draft has",
      a: [video, text],
      b: [video, video, video, audio, audio, text],
      expected: ["video '' A0 B0", "text '' A1 B5", "video '' B1", "video '' B2", "audio '' B3", "audio '' B4"],
    },
    {
      name: "leaves the unnamed tracks only the first draft has",
      a: [video, video, text, text],
      b: [video, text],
      expected: ["video '' A0 B0", "video '' A1", "text '' A2 B1", "text '' A3"],
    },
    {
      name: "still extends uniquely named tracks wherever they are, next to unnamed ones",
      a: [video, ["video", "pip"], ["text", "titles"]],
      b: [["text", "titles"], ["video", "pip"], video, video, ["audio", "pip"]],
      expected: ["video '' A0 B2", "video 'pip' A1 B1", "text 'titles' A2 B0", "video '' B3", "audio 'pip' B4"],
    },
    {
      name: "keeps tracks that repeat an explicit name apart",
      a: [["text", "text"]],
      b: [
        ["text", "text"],
        ["text", "text"],
      ],
      expected: ["text 'text' A0 B0", "text 'text' B1"],
    },
    {
      name: "does not treat a missing name as an empty one",
      a: [video, ["video", undefined]],
      b: [["video", undefined], ["video", undefined], video],
      expected: ["video '' A0 B2", "video none A1 B0", "video none B1"],
    },
  ]) {
    it(name, (t) => {
      const fix = tmpDraft();
      t.after(fix.cleanup);
      const sources = [writeDraft(fix.dir, "A", a), writeDraft(fix.dir, "B", b)];
      const before = sources.map((path) => readFileSync(path, "utf-8"));
      const out = join(fix.dir, "AB.json");
      cli("concat", ...sources, "--out", out);
      assert.deepEqual(
        sources.map((path) => readFileSync(path, "utf-8")),
        before,
      );

      const merged = loadDraft(out);
      assert.deepEqual(layout(merged), expected);
      assert.deepEqual(overlaps(out), []);
      assert.equal(merged.duration, 20 * SEC);
      assertOwners(merged);
      for (const track of merged.tracks) {
        assert.deepEqual(
          track.segments.map((segment) => segment.target_timerange.start / SEC),
          track.segments.map((segment) => (segment.id.startsWith("B") ? 10 : 0) + (segment.id.endsWith("0") ? 1 : 5)),
        );
        // A track keeps the metadata it came with, and the clips still reach the media they had.
        const source = loadDraft(sources[track.future_field === "A" ? 0 : 1]);
        assert.deepEqual({ ...track, segments: [] }, { ...source.tracks.find((s) => s.id === track.id), segments: [] });
        for (const segment of track.segments) {
          const materials = Object.values(merged.materials).flat();
          assert.equal(materials.filter((material) => material?.id === segment.material_id).length, 1);
        }
      }
    });
  }

  it("keeps layers apart through repeated in-place concats of project copies", (t) => {
    const fix = tmpDraft();
    t.after(fix.cleanup);
    const a = writeDraft(fix.dir, "A", [video, text]);
    const b = writeDraft(fix.dir, "B", [video, video, text, text]);
    const c = writeDraft(fix.dir, "C", [video, video, video, text, text]);
    // B is a copy of A with a text track added below the one it had: the copy's track id is A's.
    const copy = loadDraft(b);
    copy.tracks[3].id = "A-track-1";
    copy.tracks[3].segments[0].raw_segment_id = "A-track-1";
    writeFileSync(b, JSON.stringify(copy));

    cli("concat", a, b);
    cli("concat", a, c);
    const merged = loadDraft(a);
    assert.deepEqual(layout(merged), [
      "video '' A0 B0 C0",
      "video '' B1 C1",
      "video '' C2",
      "text '' A1 B2 C3",
      "text '' B3 C4",
    ]);
    assert.deepEqual(overlaps(a), []);
    assert.equal(merged.duration, 30 * SEC);
    assertOwners(merged);
    const ids = merged.tracks.map((track) => track.id);
    assert.equal(new Set(ids).size, ids.length, "track ids stay unique");
  });
});
