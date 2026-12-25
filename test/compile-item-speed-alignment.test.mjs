import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDir } from "./helpers/tmp-draft.mjs";

// Two item properties `compile` accepted and then dropped: `speed` reached the
// segment but not its speed material (the one CapCut plays from), and
// `alignment` on a text item was ignored without a word.

function build(t, tracks, operations = []) {
  const { dir, cleanup } = tmpDir();
  t.after(cleanup);
  writeFileSync(join(dir, "clip.mp4"), "");
  writeFileSync(join(dir, "music.mp3"), "");
  const spec = join(dir, "spec.json");
  writeFileSync(spec, JSON.stringify({ name: "T", tracks, operations }));
  const out = join(dir, "Built");
  const result = spawnCli(["compile", spec, "--out", out, "--template", "bundled"]);
  const draft = result.status === 0 ? JSON.parse(readFileSync(join(out, "draft_content.json"), "utf-8")) : null;
  return { result, draft, out };
}

function speedMaterials(draft, segment) {
  return draft.materials.speeds.filter((m) => segment.extra_material_refs.includes(m.id)).map((m) => m.speed);
}

describe("compile — an item's speed reaches the speed material", () => {
  for (const [type, path] of [
    ["video", "clip.mp4"],
    ["audio", "music.mp3"],
  ]) {
    it(`sets the ${type} segment's speed material, and only that segment's`, (t) => {
      const { result, draft, out } = build(t, [
        {
          type,
          items: [
            { path, start: 0, duration: 2, speed: 0.85 },
            { path, start: 2, duration: 2 },
          ],
        },
      ]);
      assert.equal(result.status, 0, result.stderr);
      const [slowed, plain] = draft.tracks.find((track) => track.type === type).segments;
      assert.equal(slowed.speed, 0.85);
      assert.equal(slowed.source_timerange.duration, 1_700_000);
      assert.deepEqual(speedMaterials(draft, slowed), [0.85]);
      assert.deepEqual(speedMaterials(draft, plain), [1]);

      const lint = spawnCli(["lint", out, "--no-check-paths"]);
      assert.doesNotMatch(lint.stdout, /speed-material-mismatch/);
    });
  }
});

describe("compile — alignment on a text item", () => {
  const text = (extra) => [{ type: "text", items: [{ ref: "t", text: "Left", start: 0, duration: 2, ...extra }] }];

  for (const alignment of [0, 1, 2]) {
    it(`writes alignment ${alignment}`, (t) => {
      const { result, draft } = build(t, text({ alignment }));
      assert.equal(result.status, 0, result.stderr);
      assert.equal(draft.materials.texts[0].alignment, alignment);
    });
  }

  it("stays centred when omitted, and a text-style operation still wins", (t) => {
    assert.equal(build(t, text({})).draft.materials.texts[0].alignment, 1);
    const styled = build(t, text({ alignment: 0 }), [{ op: "text-style", target: "t", style: { alignment: 2 } }]);
    assert.equal(styled.draft.materials.texts[0].alignment, 2);
  });

  for (const alignment of [3, -1, 0.5, "0", null]) {
    it(`refuses alignment ${JSON.stringify(alignment)} before writing anything`, (t) => {
      const { result, out } = build(t, text({ alignment }));
      assert.equal(result.status, 1);
      assert.match(result.stderr, /tracks\[0\]\.items\[0\]\.alignment must be 0, 1 or 2/);
      assert.equal(existsSync(out), false);
    });
  }
});
