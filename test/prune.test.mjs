import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import { loadDraft } from "./helpers/load-fixture.mjs";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

// `prune` removes only materials no segment references — and must NOT delete
// materials referenced indirectly via extra_material_refs.
describe("prune (#17)", () => {
  it("removes orphans, keeps directly- and indirectly-referenced materials", () => {
    const fix = tmpDraft();
    after(() => fix.cleanup());

    const d = JSON.parse(readFileSync(fix.path, "utf-8"));
    d.materials.texts.push({ id: "ORPHAN_TEXT" }); // referenced by nobody
    d.materials.stickers = [{ id: "REFD_VIA_EXTRA" }]; // referenced only via extra_material_refs
    d.tracks[0].segments[0].extra_material_refs.push("REFD_VIA_EXTRA");
    const directId = d.tracks[0].segments[0].material_id; // referenced via material_id
    writeFileSync(fix.path, JSON.stringify(d, null, 2));

    const r = spawnCli(["prune", fix.path]);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.equal(r.json.removed, 1, "exactly the one orphan should be removed");

    const after_ = JSON.parse(readFileSync(fix.path, "utf-8"));
    assert.ok(!after_.materials.texts.some((m) => m.id === "ORPHAN_TEXT"), "orphan must be gone");
    assert.ok(
      after_.materials.stickers.some((m) => m.id === "REFD_VIA_EXTRA"),
      "extra_material_refs target must survive",
    );
    assert.ok(
      Object.values(after_.materials)
        .flat()
        .some((m) => m && m.id === directId),
      "material_id-referenced material must survive",
    );
    // segments untouched
    assert.deepEqual(after_.tracks[0].segments.length, d.tracks[0].segments.length);
  });

  it("honors --dry-run (reports removals, writes nothing)", () => {
    const fix = tmpDraft();
    after(() => fix.cleanup());
    const d = JSON.parse(readFileSync(fix.path, "utf-8"));
    d.materials.texts.push({ id: "ORPHAN_X" });
    writeFileSync(fix.path, JSON.stringify(d, null, 2));
    const before = readFileSync(fix.path, "utf-8");

    const r = spawnCli(["prune", fix.path, "--dry-run"]);
    assert.equal(r.status, 0);
    assert.equal(r.json.removed, 1);
    assert.equal(r.json.dryRun, true);
    assert.equal(readFileSync(fix.path, "utf-8"), before, "dry-run must not change the file");
  });
});

describe("CapCut 8.9 caption-template cleanup", () => {
  function captionDraft(t) {
    const fix = tmpDraft();
    t.after(fix.cleanup);
    const draft = loadDraft(fix.path);
    const [caption, second] = draft.tracks.find((track) => track.type === "text").segments;
    const template = {
      id: "template-1",
      type: "text_template_subtitle",
      text_info_resources: [{ text_material_id: caption.material_id }],
    };
    draft.materials.text_templates = [template];
    caption.material_id = template.id;
    return { path: fix.path, draft, caption, second, template };
  }

  it("prune preserves editable captions and direct text, sweeping only the unused template and its text", (t) => {
    const { path, draft, caption, template } = captionDraft(t);
    const texts = [...draft.materials.texts];
    draft.materials.text_templates.push({
      ...template,
      id: "unused",
      text_info_resources: [{ text_material_id: "old" }],
    });
    draft.materials.texts.push({ id: "old" });
    writeFileSync(path, JSON.stringify(draft));

    const result = spawnCli(["prune", path]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.json.removed, 2);
    assert.deepEqual(result.json.by_type.texts, { removed: 1, kept: 3 });
    assert.deepEqual(result.json.by_type.text_templates, { removed: 1, kept: 1 });
    const { materials } = loadDraft(path);
    assert.deepEqual(materials.texts, texts);
    assert.deepEqual(materials.text_templates, [template]);
    const before = readFileSync(path, "utf8");
    assert.equal(spawnCli(["prune", path]).json.removed, 0);
    assert.equal(readFileSync(path, "utf8"), before);

    const edit = spawnCli(["set-text", path, caption.id, "Corrected"]);
    assert.equal(edit.status, 0, edit.stderr);
    assert.equal(edit.json.old, "Hello everyone");
    assert.equal(spawnCli(["texts", path]).json.find((row) => row.id === caption.id).text, "Corrected");
  });

  it("removing an unrelated video sweeps its speed companion and preserves the caption", (t) => {
    const { path, draft, caption } = captionDraft(t);
    writeFileSync(path, JSON.stringify(draft));
    const result = spawnCli(["remove", path, "aaaaaa01"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(spawnCli(["texts", path]).json.find((row) => row.id === caption.id).text, "Hello everyone");
    assert.equal(result.json.materials_removed, 2);
    assert.equal(result.json.materials_by_type.speeds.removed, 1);
    assert.deepEqual(result.json.materials_by_type.texts, { removed: 0, kept: 3 });
  });

  it("keeps shared text until the last template owner is removed, including all valid resources", (t) => {
    const { path, draft, caption, second, template } = captionDraft(t);
    draft.materials.text_templates.push({
      ...template,
      id: "template-2",
      text_info_resources: [{ text_material_id: second.material_id }, null, {}, ...template.text_info_resources],
    });
    second.material_id = "template-2";
    writeFileSync(path, JSON.stringify(draft));

    const first = spawnCli(["remove", path, caption.id]);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.json.materials_removed, 1);
    assert.deepEqual(loadDraft(path).materials.texts, draft.materials.texts);
    const last = spawnCli(["remove", path, second.id]);
    assert.equal(last.status, 0, last.stderr);
    assert.equal(last.json.materials_removed, 3);
    assert.deepEqual(last.json.materials_by_type.texts, { removed: 2, kept: 1 });
    assert.deepEqual(loadDraft(path).materials.text_templates, []);
  });

  it("--keep-materials leaves the removed owner's template and text for a later prune", (t) => {
    const { path, draft, caption } = captionDraft(t);
    writeFileSync(path, JSON.stringify(draft));
    const result = spawnCli(["remove", path, caption.id, "--keep-materials"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.json.materials_removed, 0);
    assert.deepEqual(loadDraft(path).materials, draft.materials);
    assert.equal(spawnCli(["prune", path]).json.removed, 2);
  });

  it("ignores malformed resources and cannot keep unrelated materials alive through a text ID", (t) => {
    const { path, draft, caption, template } = captionDraft(t);
    template.text_info_resources.push(42, { text_material_id: 1 }, { text_material_id: "unused" });
    draft.materials.text_templates.push(
      { id: "unused" },
      { id: "empty", text_info_resources: [] },
      { id: "missing" },
      { id: "invalid", text_info_resources: { text_material_id: "old" } },
    );
    caption.extra_material_refs.push("empty", "missing", "invalid");
    draft.materials.texts.push({ id: "old" });
    writeFileSync(path, JSON.stringify(draft));
    const result = spawnCli(["prune", path]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.json.by_type.text_templates, { removed: 1, kept: 4 });
    assert.deepEqual(result.json.by_type.texts, { removed: 1, kept: 3 });
    assert.ok(!loadDraft(path).materials.texts.some((text) => text.id === "old"));
  });
});
