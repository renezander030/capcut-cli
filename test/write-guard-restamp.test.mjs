import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDir } from "./helpers/tmp-draft.mjs";

// `migrate --like` replaces the very markers the write guard judges. The guard
// must see them as they were on disk, or a restamp talks its way past it.

const CONTENT = "draft_content.json";
const TEMPLATE = "template-2.tmp";
const NESTED = "Timelines/T1/draft_content.json";

function draft(app_version, { source, saved = app_version, schema = 360000 }) {
  const marker = (version) => ({ app_source: source, app_version: version, os: "windows" });
  return {
    id: "T1",
    name: "restamp",
    duration: 1_000_000,
    fps: 30,
    canvas_config: { width: 1080, height: 1920, ratio: "9:16" },
    version: schema,
    new_version: "195.0.0",
    platform: marker(app_version),
    last_modified_platform: marker(saved),
    tracks: [],
    materials: { videos: [], audios: [], texts: [], speeds: [], material_animations: [], transitions: [] },
  };
}

function restamp(t, copies, donor, ...flags) {
  const { dir, cleanup } = tmpDir();
  t.after(cleanup);
  const write = (name, value) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), JSON.stringify(value));
  };
  for (const [name, value] of Object.entries(copies)) write(join("target", name), value);
  write(join("donor", CONTENT), donor);
  const read = () => Object.keys(copies).map((name) => readFileSync(join(dir, "target", name), "utf-8"));
  const before = read();
  const source = flags.includes("--from-store") ? [] : ["--like", join(dir, "donor")];
  const r = spawnCli(["migrate", join(dir, "target"), ...source, ...flags]);
  return { r, before, after: read() };
}

const TARGETS = {
  "made in CapCut 10.2": [draft("10.2.0", { source: "cc" }), /CapCut 10\.2\.0 is newer than/],
  "last saved by CapCut 10.2": [draft("9.9.0", { source: "cc", saved: "10.2.0" }), /CapCut 10\.2\.0 is newer than/],
  "with a newer schema": [draft("9.5.0", { source: "cc", schema: 360001 }), /schema integer 360001/],
  "made in JianYing 6.0": [draft("6.0.0", { source: "lv" }), /JianYing 6\.0\.0 is known-broken/],
};
const DONOR = draft("9.5.0", { source: "cc" });

describe("migrate --like is judged by the target's own markers", () => {
  for (const [what, [newer, reason]] of Object.entries(TARGETS)) {
    const places = {
      "the only copy": { [CONTENT]: newer },
      "the copy that is read": { [CONTENT]: DONOR, [TEMPLATE]: newer },
      "another root copy": { [CONTENT]: newer, [TEMPLATE]: DONOR },
      "a Timelines copy": { [CONTENT]: DONOR, [TEMPLATE]: DONOR, [NESTED]: newer },
    };
    for (const [place, copies] of Object.entries(places)) {
      it(`refuses when ${place} is ${what}`, (t) => {
        const { r, before, after } = restamp(t, copies, draft("9.7.0", { source: "cc" }));
        assert.equal(r.status, 1, r.stderr);
        assert.match(r.stderr, reason);
        assert.deepEqual(after, before, "no copy may change");
      });
    }

    it(`--force-write still restamps a target ${what}`, (t) => {
      const { r, after } = restamp(t, { [CONTENT]: newer }, DONOR, "--force-write");
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /WARNING/);
      const written = JSON.parse(after[0]);
      assert.deepEqual(written.platform, DONOR.platform);
      assert.equal(written.version, 360000);
    });
  }

  // No recognized app, but refused since these versions were first guarded.
  for (const [what, source, reason] of [
    ["an unrecognized app", "custom", /version 20\.0\.0 of another app/],
    ["no app name", undefined, /CapCut 20\.0\.0 is newer than/],
  ]) {
    it(`refuses a target with ${what} at version 20`, (t) => {
      const { r, before, after } = restamp(t, { [CONTENT]: draft("20.0.0", { source }) }, DONOR);
      assert.equal(r.status, 1, r.stderr);
      assert.match(r.stderr, reason);
      assert.deepEqual(after, before, "no copy may change");
    });
  }

  it("refuses the same restamp as a serve job", (t) => {
    const { dir, cleanup } = tmpDir();
    t.after(cleanup);
    for (const [name, value] of [
      ["target", draft("10.2.0", { source: "cc" })],
      ["donor", DONOR],
    ]) {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, CONTENT), JSON.stringify(value));
    }
    const before = readFileSync(join(dir, "target", CONTENT), "utf-8");
    const job = { cmd: "migrate", project: join(dir, "target"), args: ["--like", join(dir, "donor")] };
    writeFileSync(join(dir, "queue.jsonl"), `${JSON.stringify(job)}\n`);
    const r = spawnCli(["serve", "--queue", join(dir, "queue.jsonl")]);
    assert.match(r.stdout + r.stderr, /CapCut 10\.2\.0 is newer than/);
    assert.match(r.stdout, /"ok":false/);
    assert.equal(readFileSync(join(dir, "target", CONTENT), "utf-8"), before);
  });

  it("--from-store is judged the same way", (t) => {
    const { r, before, after } = restamp(t, { [CONTENT]: draft("10.2.0", { source: "cc" }) }, DONOR, "--from-store");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /CapCut 10\.2\.0 is newer than/);
    assert.deepEqual(after, before);
  });

  for (const [what, target, donor, warns] of [
    ["lowers the version inside the range", "9.7.0", "9.5.0", false],
    ["raises the version inside the range", "9.5.0", "9.9.0", false],
    ["warns for a 10.1 target", "10.1.0", "9.5.0", true],
  ]) {
    it(what, (t) => {
      const { r, after } = restamp(t, { [CONTENT]: draft(target, { source: "cc" }) }, draft(donor, { source: "cc" }));
      assert.equal(r.status, 0, r.stderr);
      assert.equal(/WARNING: CapCut 10\.1\.0/.test(r.stderr), warns, r.stderr);
      assert.equal(JSON.parse(after[0]).platform.app_version, donor);
    });
  }

  it("refuses a donor beyond the range", (t) => {
    const { r, before, after } = restamp(
      t,
      { [CONTENT]: draft("9.5.0", { source: "cc" }) },
      draft("10.2.0", { source: "cc" }),
    );
    assert.equal(r.status, 1);
    assert.match(r.stderr, /CapCut 10\.2\.0 is newer than/);
    assert.deepEqual(after, before);
  });
});
