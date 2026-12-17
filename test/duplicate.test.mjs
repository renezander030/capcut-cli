import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import { loadDraft } from "./helpers/load-fixture.mjs";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

/** Every id that must stay unique draft-wide: tracks, segments, materials, keyframes. */
function collectIds(draft) {
  const ids = [];
  for (const track of draft.tracks) {
    ids.push(track.id);
    for (const seg of track.segments) {
      ids.push(seg.id);
      for (const list of seg.common_keyframes ?? []) {
        ids.push(list.id);
        for (const kf of list.keyframe_list ?? []) ids.push(kf.id);
      }
    }
  }
  for (const arr of Object.values(draft.materials)) {
    if (!Array.isArray(arr)) continue;
    for (const mat of arr) if (mat?.id) ids.push(mat.id);
  }
  return ids;
}

describe("capcut duplicate (new track above the source)", () => {
  const fix = tmpDraft();
  after(() => fix.cleanup());

  const before = loadDraft(fix.path);
  const sourceTrack = before.tracks.find((t) => t.type === "video");
  const source = sourceTrack.segments[0];

  it("duplicates onto a fresh same-type track that renders above the source", () => {
    const r = spawnCli(["duplicate", fix.path, source.id]);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.new_track, true);
    assert.equal(r.json.track_name, `${sourceTrack.name}-copy`);
    assert.notEqual(r.json.new_segment_id, source.id);

    const draft = loadDraft(fix.path);
    // Track order after sortTracks: the copy track sits directly after (=
    // above, later same-type renders on top) the source video track.
    const names = draft.tracks.map((t) => t.name);
    assert.equal(names[names.indexOf(sourceTrack.name) + 1], `${sourceTrack.name}-copy`);
    assert.deepEqual(
      draft.tracks.map((t) => t.type),
      ["video", "video", "audio", "text"],
      "canonical layer order stays stable",
    );

    const copyTrack = draft.tracks.find((t) => t.name === `${sourceTrack.name}-copy`);
    assert.equal(copyTrack.type, "video");
    assert.equal(copyTrack.segments.length, 1);
    const copy = copyTrack.segments[0];
    assert.equal(copy.id, r.json.new_segment_id);
    assert.equal(copy.raw_segment_id, copyTrack.id);
    // Same timeline position/duration; project duration unchanged.
    assert.deepEqual(copy.target_timerange, source.target_timerange);
    assert.deepEqual(copy.source_timerange, source.source_timerange);
    assert.equal(draft.duration, before.duration);
  });

  it("clones the source video material entry (same file, fresh id) and every extra_material_refs companion", () => {
    const draft = loadDraft(fix.path);
    const copy = draft.tracks.find((t) => t.name === `${sourceTrack.name}-copy`).segments[0];

    // The media FILE stays shared, but the material entry is per-segment
    // state: a fresh id so crop/mix-mode on the copy never leak to the source.
    assert.notEqual(copy.material_id, source.material_id);
    assert.equal(draft.materials.videos.length, before.materials.videos.length + 1);
    const copyMat = draft.materials.videos.find((m) => m.id === copy.material_id);
    const srcMat = draft.materials.videos.find((m) => m.id === source.material_id);
    assert.ok(copyMat, "cloned video material is registered in materials.videos");
    assert.equal(copyMat.path, srcMat.path, "clone points at the same media file");

    // Companions are per-segment instances: same count, fresh ids.
    assert.equal(copy.extra_material_refs.length, source.extra_material_refs.length);
    for (const [i, ref] of copy.extra_material_refs.entries()) {
      assert.notEqual(ref, source.extra_material_refs[i], "aux material must not be shared");
    }
    assert.equal(draft.materials.speeds.length, before.materials.speeds.length + 1);
    const clonedSpeed = draft.materials.speeds.find((m) => copy.extra_material_refs.includes(m.id));
    assert.ok(clonedSpeed, "cloned speed companion is registered in materials.speeds");

    // The source keeps its own refs untouched.
    const src = draft.tracks.find((t) => t.name === sourceTrack.name).segments[0];
    assert.deepEqual(src.extra_material_refs, source.extra_material_refs);
  });

  it("crop on the copy never touches the source segment's material", () => {
    const fresh = tmpDraft();
    try {
      const dup = spawnCli(["duplicate", fresh.path, source.id]);
      assert.equal(dup.status, 0, `stderr: ${dup.stderr}`);
      const cropBefore = loadDraft(fresh.path).materials.videos.find((m) => m.id === source.material_id).crop;

      const r = spawnCli(["crop", fresh.path, dup.json.new_segment_id, "--rect", "0.25,0.25,0.5,0.5"]);
      assert.equal(r.status, 0, `stderr: ${r.stderr}`);

      const draft = loadDraft(fresh.path);
      const srcMat = draft.materials.videos.find((m) => m.id === source.material_id);
      const copyMat = draft.materials.videos.find((m) => m.id === dup.json.material_id);
      assert.equal(copyMat.crop.upper_left_x, 0.25, "copy's material got the crop");
      assert.deepEqual(srcMat.crop, cropBefore, "source material's crop is untouched");
    } finally {
      fresh.cleanup();
    }
  });

  it("reports the cloned companions in cloned_materials", () => {
    const fresh = tmpDraft();
    try {
      const r = spawnCli(["duplicate", fresh.path, source.id]);
      assert.equal(r.status, 0, `stderr: ${r.stderr}`);
      assert.deepEqual(
        r.json.cloned_materials.map((m) => ({ type: m.type, source_id: m.source_id })),
        [
          { type: "videos", source_id: source.material_id },
          ...source.extra_material_refs.map((ref) => ({ type: "speeds", source_id: ref })),
        ],
      );
      for (const m of r.json.cloned_materials) assert.notEqual(m.id, m.source_id);
    } finally {
      fresh.cleanup();
    }
  });

  it("keeps every id in the draft unique and lints clean", () => {
    const ids = collectIds(loadDraft(fix.path));
    assert.equal(new Set(ids).size, ids.length, "duplicate ids found in draft");

    // --no-check-paths: the fixture's media paths do not exist on disk, which
    // is the fixture's pre-existing (and only) lint complaint.
    const r = spawnCli(["lint", fix.path, "--no-check-paths"]);
    assert.equal(r.status, 0, `lint issues: ${r.stdout}`);
    assert.equal(r.json.summary.total, 0);
  });

  it("re-mints embedded keyframe ids on the copy", () => {
    const fresh = tmpDraft();
    try {
      const kf = spawnCli(["keyframe", fresh.path, source.id, "alpha", "1s", "50%"]);
      assert.equal(kf.status, 0, `stderr: ${kf.stderr}`);
      const r = spawnCli(["duplicate", fresh.path, source.id]);
      assert.equal(r.status, 0, `stderr: ${r.stderr}`);

      const draft = loadDraft(fresh.path);
      const src = draft.tracks.find((t) => t.name === sourceTrack.name).segments[0];
      const copy = draft.tracks.find((t) => t.name === `${sourceTrack.name}-copy`).segments[0];
      assert.equal(copy.common_keyframes.length, src.common_keyframes.length);
      assert.notEqual(copy.common_keyframes[0].id, src.common_keyframes[0].id);
      assert.notEqual(copy.common_keyframes[0].keyframe_list[0].id, src.common_keyframes[0].keyframe_list[0].id);
      assert.deepEqual(
        copy.common_keyframes[0].keyframe_list[0].values,
        src.common_keyframes[0].keyframe_list[0].values,
      );
    } finally {
      fresh.cleanup();
    }
  });

  it("names a second copy track uniquely", () => {
    const r = spawnCli(["duplicate", fix.path, source.id]);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.equal(r.json.track_name, `${sourceTrack.name}-copy-2`);
  });
});

describe("capcut duplicate --track (existing track placement)", () => {
  const fix = tmpDraft();
  after(() => fix.cleanup());

  const before = loadDraft(fix.path);
  const videoTrack = before.tracks.find((t) => t.type === "video");
  const [first, second] = videoTrack.segments;

  it("errors with exit 1 when the target range is occupied", () => {
    const r = spawnCli(["duplicate", fix.path, first.id, "--track", videoTrack.name]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /occupied/);
    // Nothing written.
    assert.deepEqual(loadDraft(fix.path), before);
  });

  it("places onto an existing same-type track when the range is free", () => {
    const mk = spawnCli(["duplicate", fix.path, first.id]); // creates "<name>-copy" holding [0s,5s)
    assert.equal(mk.status, 0, `stderr: ${mk.stderr}`);
    const r = spawnCli(["duplicate", fix.path, second.id, "--track", mk.json.track_name]);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.equal(r.json.new_track, false);
    assert.equal(r.json.track_name, mk.json.track_name);

    const draft = loadDraft(fix.path);
    assert.equal(draft.tracks.length, before.tracks.length + 1, "no extra track created");
    const target = draft.tracks.find((t) => t.name === mk.json.track_name);
    assert.equal(target.segments.length, 2);
  });

  it("errors on a missing track", () => {
    const r = spawnCli(["duplicate", fix.path, first.id, "--track", "no-such-track"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Track not found/);
  });

  it("errors on a track-type mismatch", () => {
    const textTrack = before.tracks.find((t) => t.type === "text");
    const r = spawnCli(["duplicate", fix.path, first.id, "--track", textTrack.name]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /text track.*video track/);
  });

  it("rejects --track combined with --new-track", () => {
    const r = spawnCli(["duplicate", fix.path, first.id, "--track", videoTrack.name, "--new-track"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /mutually exclusive/);
  });
});

describe("capcut duplicate (CapCut 8.9 caption templates)", () => {
  function captionDraft(t) {
    const fix = tmpDraft();
    t.after(fix.cleanup);
    const draft = loadDraft(fix.path);
    const [source, other] = draft.tracks.find((track) => track.type === "text").segments;
    const template = {
      id: "caption-template-1",
      type: "text_template_subtitle",
      text_info_resources: [{ text_material_id: source.material_id, layout: { line: 1 } }],
    };
    draft.materials.text_templates = [template];
    source.material_id = template.id;
    return { path: fix.path, draft, source, other, template };
  }

  function run(command, path, ...args) {
    const result = spawnCli([command, path, ...args]);
    assert.equal(result.status, 0, result.stderr);
    return result.json;
  }

  it("isolates edits in both directions, including a copy of a copy", (t) => {
    const { path, draft, source } = captionDraft(t);
    writeFileSync(path, JSON.stringify(draft));
    run("set-text", path, source.id, "Keep");
    const copy = run("duplicate", path, source.id);
    const again = run("duplicate", path, copy.new_segment_id);
    const ids = [source.id, copy.new_segment_id, again.new_segment_id];
    const captions = () => {
      const rows = run("texts", path);
      return ids.map((id) => rows.find((row) => row.id === id).text);
    };
    assert.deepEqual(captions(), ["Keep", "Keep", "Keep"]);
    run("set-text", path, copy.new_segment_id, "Edited");
    assert.deepEqual(captions(), ["Keep", "Edited", "Keep"]);
    run("set-text", path, source.id, "Original");
    assert.deepEqual(captions(), ["Original", "Edited", "Keep"]);
    run("set-text", path, again.new_segment_id, "Third");
    assert.deepEqual(captions(), ["Original", "Edited", "Third"]);
  });

  it("clones each distinct text once, preserving styles, resource metadata and shared source text", (t) => {
    const { path, draft, source, other, template } = captionDraft(t);
    const [first, second] = draft.materials.texts;
    first.base_content = first.content;
    first.recognize_text = "Hello everyone";
    first.custom = { nested: [1, 2] };
    template.text_info_resources.push({ text_material_id: other.material_id }, { text_material_id: first.id });
    writeFileSync(path, JSON.stringify(draft));

    const copy = run("duplicate", path, source.id);
    const after = loadDraft(path);
    const ids = collectIds(after);
    assert.equal(new Set(ids).size, ids.length);
    const { texts, text_templates: templates } = after.materials;
    assert.equal(templates.length, 2);
    assert.deepEqual(templates[0], template);
    assert.equal(templates[1].id, copy.material_id);
    assert.equal(texts.length, draft.materials.texts.length + 2);
    assert.deepEqual(texts.slice(0, draft.materials.texts.length), draft.materials.texts);
    const [a, b, repeated] = templates[1].text_info_resources;
    assert.deepEqual(a.layout, { line: 1 });
    assert.equal(repeated.text_material_id, a.text_material_id);
    assert.deepEqual(copy.cloned_materials, [
      { type: "text_templates", id: copy.material_id, source_id: template.id },
      { type: "texts", id: a.text_material_id, source_id: first.id },
      { type: "texts", id: b.text_material_id, source_id: second.id },
    ]);
    for (const [resource, original] of [
      [a, first],
      [b, second],
    ]) {
      const id = resource.text_material_id;
      assert.notEqual(id, original.id);
      assert.deepEqual(
        texts.find((text) => text.id === id),
        { ...original, id },
      );
    }
  });

  it("skips malformed resources and drops dangling text links without matching prefixes or other categories", (t) => {
    const { path, draft, source, template } = captionDraft(t);
    template.text_info_resources.unshift(
      null,
      {},
      { text_material_id: 42 },
      { text_material_id: "missing", x: 1 },
      { text_material_id: "mat-video-01" },
      { text_material_id: "mat-text-" },
    );
    writeFileSync(path, JSON.stringify(draft));
    const copy = run("duplicate", path, source.id);
    const { materials } = loadDraft(path);
    assert.deepEqual(materials.text_templates[0], template);
    const resources = materials.text_templates[1].text_info_resources;
    assert.deepEqual(resources.slice(0, -1), [null, {}, { text_material_id: 42 }, { x: 1 }, {}, {}]);
    assert.equal(copy.cloned_materials.length, 2);
    assert.equal(resources.at(-1).text_material_id, copy.cloned_materials[1].id);
    assert.deepEqual(materials.videos, draft.materials.videos);
  });

  it("leaves templates without a resource list intact", (t) => {
    const { path, draft, source, template } = captionDraft(t);
    delete template.text_info_resources;
    writeFileSync(path, JSON.stringify(draft));
    const copy = run("duplicate", path, source.id);
    assert.equal(copy.cloned_materials.length, 1);
    assert.deepEqual(loadDraft(path).materials.text_templates[1], { ...template, id: copy.material_id });
  });

  it("removing a copy sweeps exactly its reported clones when the source text is also used directly", (t) => {
    const { path, draft, source, other, template } = captionDraft(t);
    template.text_info_resources[0].text_material_id = other.material_id;
    draft.materials.texts.shift(); // The first caption now shares the second caption's text.
    writeFileSync(path, JSON.stringify(draft));
    const copy = run("duplicate", path, source.id);
    run("set-text", path, copy.new_segment_id, "Edited");
    const removed = run("remove", path, copy.new_segment_id);
    assert.equal(removed.materials_removed, copy.cloned_materials.length);
    assert.equal(removed.materials_by_type.texts.removed, 1);
    assert.equal(removed.materials_by_type.text_templates.removed, 1);
    assert.deepEqual(loadDraft(path).materials, draft.materials);
  });
});

describe("capcut duplicate (non-media primaries and safety)", () => {
  const fix = tmpDraft();
  after(() => fix.cleanup());

  const before = loadDraft(fix.path);
  const textSeg = before.tracks.find((t) => t.type === "text").segments[0];

  it("duplicates and removes exactly one audio material for a clip without companions", (t) => {
    const fresh = tmpDraft();
    t.after(fresh.cleanup);
    const audio = before.tracks.find((track) => track.type === "audio").segments[0];
    const copy = spawnCli(["duplicate", fresh.path, audio.id]);
    assert.equal(copy.status, 0, copy.stderr);
    assert.deepEqual(copy.json.cloned_materials, [
      { type: "audios", id: copy.json.material_id, source_id: audio.material_id },
    ]);
    const removed = spawnCli(["remove", fresh.path, copy.json.new_segment_id]);
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(removed.json.materials_removed, 1);
    assert.deepEqual(loadDraft(fresh.path).materials, before.materials);
  });

  it("clones a text segment's primary material (per-segment instance, never shared)", () => {
    const r = spawnCli(["duplicate", fix.path, textSeg.id]);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.notEqual(r.json.material_id, textSeg.material_id);
    assert.ok(
      r.json.cloned_materials.some((m) => m.type === "texts" && m.source_id === textSeg.material_id),
      "text primary listed in cloned_materials",
    );
    const draft = loadDraft(fix.path);
    assert.equal(draft.materials.texts.length, before.materials.texts.length + 1);
  });

  it("errors on an unknown segment id", () => {
    const r = spawnCli(["duplicate", fix.path, "ffffffff"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Segment not found/);
  });

  it("--dry-run previews without writing", () => {
    const raw = readFileSync(fix.path, "utf-8");
    const r = spawnCli(["duplicate", fix.path, textSeg.id, "--dry-run"]);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.equal(r.json.dryRun, true);
    assert.equal(readFileSync(fix.path, "utf-8"), raw, "draft file must be untouched");
  });
});
