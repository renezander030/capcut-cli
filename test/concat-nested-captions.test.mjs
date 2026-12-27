import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadDraft } from "./helpers/load-fixture.mjs";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

const PART_US = 10_000_000; // the fixture's duration, so part n of a concat starts at n * 10s

function cli(...args) {
  const result = spawnCli(args);
  assert.equal(result.status, 0, result.stderr);
  return result;
}

const allMaterials = (draft) => Object.values(draft.materials).filter(Array.isArray).flat();

// Writes one source draft. Every draft written here has the same ids, as copies of a project do; only its texts
// differ. The first and last captions are 8.9 templates sharing a text, the middle one is an ordinary text segment.
function writeDraft(dir, name, edit = () => {}) {
  const draft = loadDraft(join(dir, "draft_content.json"));
  const [first, , third] = draft.tracks.find((track) => track.type === "text").segments;
  const texts = draft.materials.texts;
  const [shared, , extra] = texts;
  for (const [i, text] of texts.entries()) {
    text.content = JSON.stringify({ text: `${name}${i} 🎬`, styles: [{ range: [0, 2], size: 10 + i, custom: name }] });
    text.future_field = { from: name };
  }
  draft.materials.text_templates = [
    {
      id: "template-1",
      type: "text_template_subtitle",
      name,
      text_info_resources: [
        null,
        { text_material_id: 42 },
        { text_material_id: "missing" },
        { text_material_id: shared.id, order_in_layer: 1 },
        { text_material_id: extra.id, order_in_layer: 2 },
        { text_material_id: shared.id, order_in_layer: 3 },
      ],
    },
    { id: "template-2", type: "text_template_subtitle", text_info_resources: [{ text_material_id: shared.id }] },
    { id: "template-3", type: "text_template_subtitle" },
  ];
  first.material_id = "template-1";
  third.material_id = "template-2";
  edit(draft);
  const path = join(dir, `${name}.json`);
  writeFileSync(path, JSON.stringify(draft));
  return path;
}

// The segments of one concatenated part with every reference replaced by the material it resolves to and ids dropped,
// so a part can be compared with the draft it came from.
function resolvedPart(draft, part = 0) {
  const byId = new Map(allMaterials(draft).map((material) => [material.id, material]));
  const bare = (id) => (byId.has(id) ? { ...byId.get(id), id: null } : id);
  return draft.tracks.flatMap((track) =>
    track.segments
      .filter((segment) => Math.floor(segment.target_timerange.start / PART_US) === part)
      .map((segment) => {
        const material = bare(segment.material_id);
        if (Array.isArray(material.text_info_resources)) {
          material.text_info_resources = material.text_info_resources.map(
            (resource) => resource && { ...resource, text_material_id: bare(resource.text_material_id) },
          );
        }
        const start = segment.target_timerange.start - part * PART_US;
        return {
          ...segment,
          id: null,
          target_timerange: { ...segment.target_timerange, start },
          material_id: material,
          extra_material_refs: segment.extra_material_refs.map(bare),
        };
      }),
  );
}

const captions = (path) => cli("texts", path).json.map((caption) => caption.text);

describe("concat with CapCut 8.9 nested captions", () => {
  it("keeps each draft's own texts when three drafts share every id", (t) => {
    const fix = tmpDraft();
    t.after(fix.cleanup);
    const sources = [
      writeDraft(fix.dir, "A"),
      writeDraft(fix.dir, "B"),
      // The order materials are stored in must not matter.
      writeDraft(fix.dir, "C", (draft) => {
        for (const list of Object.values(draft.materials)) if (Array.isArray(list)) list.reverse();
        draft.materials = Object.fromEntries(Object.entries(draft.materials).reverse());
      }),
    ];
    const before = sources.map((path) => readFileSync(path, "utf-8"));
    const ab = join(fix.dir, "AB.json");
    const abc = join(fix.dir, "ABC.json");
    cli("concat", sources[0], sources[1], "--out", ab);
    cli("concat", ab, sources[2], "--out", abc);
    assert.deepEqual(
      sources.map((path) => readFileSync(path, "utf-8")),
      before,
    );

    const merged = loadDraft(abc);
    for (const [part, path] of sources.entries()) {
      assert.deepEqual(resolvedPart(merged, part), resolvedPart(loadDraft(path)), `part ${part}`);
    }
    // Copies are neither shared between drafts nor multiplied within one.
    const ids = allMaterials(merged).map((material) => material.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(merged.materials.texts.length, 3 * loadDraft(sources[0]).materials.texts.length);

    const expected = ["A0 🎬", "A1 🎬", "A0 🎬", "B0 🎬", "B1 🎬", "B0 🎬", "C0 🎬", "C1 🎬", "C0 🎬"];
    assert.deepEqual(captions(abc), expected);
    const cues = cli("export-srt", abc).stdout.trim().split("\n\n");
    assert.deepEqual(
      cues.map((cue) => cue.split("\n")[2]),
      expected,
    );
    const times = cues.map((cue) => cue.split("\n")[1]);
    assert.deepEqual(times, [...times].sort());
    assert.equal(times[3], "00:00:10,700 --> 00:00:13,200");

    // Nothing a caption uses is an orphan, and an edit reaches only the captions that shared the text in B.
    cli("prune", abc);
    assert.deepEqual(captions(abc), expected);
    for (const part of [0, 1, 2]) {
      assert.deepEqual(resolvedPart(loadDraft(abc), part), resolvedPart(merged, part), `part ${part} after prune`);
    }
    cli("set-text", abc, cli("texts", abc).json[3].id, "edited");
    assert.deepEqual(
      captions(abc),
      expected.map((text) => (text === "B0 🎬" ? "edited" : text)),
    );
  });

  it("leaves references alone when no id collides", (t) => {
    const fix = tmpDraft();
    t.after(fix.cleanup);
    const a = writeDraft(fix.dir, "A");
    const b = writeDraft(fix.dir, "B");
    const renamed = JSON.parse(readFileSync(b, "utf-8"), (key, value) =>
      ["id", "material_id", "text_material_id"].includes(key) && typeof value === "string" ? `b-${value}` : value,
    );
    for (const track of renamed.tracks) {
      for (const segment of track.segments) {
        segment.extra_material_refs = segment.extra_material_refs.map((id) => `b-${id}`);
      }
    }
    writeFileSync(b, JSON.stringify(renamed));

    assert.equal(cli("concat", a, b).json.remapped_ids, 0);
    const merged = loadDraft(a);
    assert.deepEqual(merged.materials.text_templates.slice(3), renamed.materials.text_templates);
    assert.deepEqual(resolvedPart(merged, 1), resolvedPart(renamed));
    assert.deepEqual(captions(a), ["A0 🎬", "A1 🎬", "A0 🎬", "B0 🎬", "B1 🎬", "B0 🎬"]);
  });
});
