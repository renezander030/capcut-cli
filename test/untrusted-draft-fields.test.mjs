import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDir } from "./helpers/tmp-draft.mjs";

// A draft can come from someone else. Its fields must not be able to pull other
// files of this machine into a render (#212) or into the project folder (#213).

const US = 1_000_000;

function project(t, { media = "clip.mp4", ...fields } = {}) {
  const { dir, cleanup } = tmpDir();
  t.after(cleanup);
  const outside = join(dir, "outside");
  const draftDir = join(dir, "draft");
  mkdirSync(outside);
  mkdirSync(draftDir);
  const path = join(outside, media);
  writeFileSync(path, "dummy");
  const timerange = { start: 0, duration: US };
  const draft = {
    ...{ id: "D", name: "d", duration: US, fps: 30, canvas_config: { width: 1080, height: 1920, ratio: "9:16" } },
    platform: { app_source: "cc", app_version: "8.7.0", os: "mac" },
    tracks: [
      {
        ...{ id: "T", type: "video", name: "v", attribute: 0 },
        segments: [{ id: "S", material_id: "V", target_timerange: timerange, source_timerange: timerange, speed: 1 }],
      },
    ],
    materials: { videos: [{ id: "V", type: "video", path, duration: US }], audios: [], texts: [], speeds: [] },
    ...fields,
  };
  const file = join(draftDir, "draft_content.json");
  writeFileSync(file, JSON.stringify(draft));
  return { dir, draftDir, file, path };
}

describe("render — numbers from the draft cannot add filters (#212)", () => {
  const render = (p, ...flags) =>
    spawnCli(["render", p.draftDir, "--out", join(p.dir, "o.mp4"), "--dry-run", ...flags]);
  const inject = "30,nullsink;movie=filename=/tmp/other.mp4,fps=30";

  for (const [field, fields] of [
    ["fps", { fps: inject }],
    ["fps", { fps: "30" }],
    ["fps", { fps: -5 }],
    ["fps", { fps: [30] }],
    ["canvas_config.width", { canvas_config: { width: inject, height: 1920 } }],
    ["canvas_config.height", { canvas_config: { width: 1080, height: null } }],
  ]) {
    it(`refuses ${JSON.stringify(fields).slice(0, 60)}`, (t) => {
      const r = render(project(t, fields));
      assert.notEqual(r.status, 0);
      assert.ok(r.stderr.includes(`the draft's ${field} must be a positive number`), r.stderr);
      assert.doesNotMatch(r.stdout, /movie=/);
    });
  }

  it("still renders a fractional rate, a missing one as 30, and an --fps override", (t) => {
    for (const [fields, flags, fps] of [
      [{ fps: 29.97 }, [], 29.97],
      [{ fps: undefined }, [], 30],
      [{ fps: 0 }, [], 30],
      [{ fps: inject }, ["--fps", "24"], 24],
    ]) {
      const r = render(project(t, fields), ...flags);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.json.filterComplex.includes(`fps=${fps},`));
      assert.doesNotMatch(r.json.filterComplex, /movie=/);
    }
  });
});

describe("lint --fix — copies only media into the project (#213)", () => {
  const issue = (r) => r.json.issues.find((i) => i.code === "media-outside-draft");
  const path = (p) => JSON.parse(readFileSync(p.file, "utf-8")).materials.videos[0].path;

  for (const media of ["id_ed25519", "passwd", "cookies.sqlite", ".env", "secret.ts", "clip.mp4.pem"]) {
    it(`leaves ${media} where it is and says so`, (t) => {
      const p = project(t, { media });
      const found = issue(spawnCli(["lint", p.draftDir, "--no-probe"]));
      assert.equal(found.fixable, false);
      assert.match(found.message, /--fix does not copy it/);
      spawnCli(["lint", p.draftDir, "--fix", "--no-probe"]);
      assert.equal(existsSync(join(p.draftDir, "assets")), false);
      assert.equal(path(p), p.path);
    });
  }

  for (const media of ["clip.mp4", "IMG_0001.MOV", "photo.heic", "song.wav"]) {
    it(`still stages ${media}`, (t) => {
      const p = project(t, { media });
      assert.equal(issue(spawnCli(["lint", p.draftDir, "--no-probe"])).fixable, true);
      spawnCli(["lint", p.draftDir, "--fix", "--no-probe"]);
      assert.deepEqual(readdirSync(join(p.draftDir, "assets", "video")), [media]);
      assert.equal(path(p), join(p.draftDir, "assets", "video", media));
    });
  }
});
