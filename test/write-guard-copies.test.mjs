import assert from "node:assert/strict";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDir } from "./helpers/tmp-draft.mjs";

// A project keeps several copies of its timeline, and a write replaces more
// than the one it read. One copy saved by a CapCut beyond the evidence is
// enough to refuse, wherever it sits and whichever copy the CLI reads.

const CONTENT = "draft_content.json";
const TEMPLATE = "template-2.tmp";
const NESTED = "Timelines/T1/draft_content.json";
const NESTED_TEMPLATE = "Timelines/T1/template-2.tmp";

/** A copy made in CapCut 9.9.0 and last saved by `saved`. */
function copy(saved, extra = {}) {
  const platform = { app_source: "cc", app_version: "9.9.0", os: "windows" };
  return {
    id: "T1",
    name: "copies",
    duration: 1_000_000,
    fps: 30,
    canvas_config: { width: 1080, height: 1920, ratio: "9:16" },
    version: 360000,
    platform,
    last_modified_platform: { ...platform, app_version: saved },
    tracks: [],
    materials: { videos: [], audios: [], texts: [], speeds: [], material_animations: [], transitions: [] },
    ...extra,
  };
}

// One time for every copy: sync-timelines refuses a mirror that is newer than
// the copy it reads before it looks at versions.
const SAVED_AT = new Date("2026-12-31T12:00:00Z");

function project(t, copies) {
  const { dir, cleanup } = tmpDir();
  t.after(cleanup);
  for (const [name, draft] of Object.entries(copies)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), JSON.stringify(draft));
    utimesSync(join(dir, name), SAVED_AT, SAVED_AT);
  }
  const read = () => Object.keys(copies).map((name) => readFileSync(join(dir, name), "utf-8"));
  return { dir, read };
}

function assertRefused(t, copies, { version, reason, input = "" }) {
  const { dir, read } = project(t, copies);
  const before = read();

  const write = spawnCli(["add-text", join(dir, input), "0", "1s", "text"]);
  assert.equal(write.status, 1, "the write must be refused");
  assert.match(write.stderr, /refused \[version-boundary\]/);
  assert.match(write.stderr, reason);
  assert.deepEqual(read(), before, "no copy may change");

  const preview = spawnCli(["add-text", join(dir, input), "0", "1s", "text", "--dry-run"]);
  assert.equal(preview.status, 0);
  assert.match(preview.stderr, reason, "--dry-run names what the write would refuse");

  const diagnosed = spawnCli(["diagnose", dir]).json;
  assert.equal(diagnosed.version, version);
  assert.equal(diagnosed.write_guard, "refuse");
  const described = spawnCli(["version", dir]).json;
  assert.equal(described.effective_app_version, version);
  assert.equal(described.support.write_guard, "refuse");
}

const NEWER_APP = { version: "10.2.0", reason: /CapCut 10\.2\.0 is newer than/ };
const NEWER_SCHEMA = { version: "10.1.0", reason: /schema integer 360001/ };
const ok = copy("10.1.0");
const newerApp = copy("10.2.0");
const newerSchema = copy("10.1.0", { version: 360001 });

describe("the write guard judges every copy of a project", () => {
  it("refuses when only draft_content.json was saved by 10.2", (t) =>
    assertRefused(t, { [CONTENT]: newerApp, [TEMPLATE]: ok }, NEWER_APP));

  it("refuses when only template-2.tmp was saved by 10.2", (t) =>
    assertRefused(t, { [CONTENT]: ok, [TEMPLATE]: newerApp }, NEWER_APP));

  for (const name of [NESTED, NESTED_TEMPLATE]) {
    it(`refuses when only ${name} was saved by 10.2`, (t) =>
      assertRefused(
        t,
        { [CONTENT]: ok, [TEMPLATE]: ok, [NESTED]: ok, [NESTED_TEMPLATE]: ok, [name]: newerApp },
        NEWER_APP,
      ));
  }

  it("refuses a write to a nested copy when only a root copy was saved by 10.2", (t) =>
    assertRefused(t, { [CONTENT]: newerApp, [TEMPLATE]: ok, [NESTED]: ok }, { ...NEWER_APP, input: NESTED }));

  it("refuses when only draft_content.json has a newer schema", (t) =>
    assertRefused(t, { [CONTENT]: newerSchema, [TEMPLATE]: ok }, NEWER_SCHEMA));

  it("refuses when only template-2.tmp has a newer schema", (t) =>
    assertRefused(t, { [CONTENT]: ok, [TEMPLATE]: newerSchema }, NEWER_SCHEMA));

  it("refuses when only a Timelines copy has a newer schema", (t) =>
    assertRefused(t, { [CONTENT]: ok, [TEMPLATE]: ok, [NESTED]: newerSchema }, NEWER_SCHEMA));

  it("judges each copy by the app that saved it", (t) => {
    const jianying = { app_source: "lv", app_version: "6.0.0", os: "windows" };
    const lv = copy("6.0.0", { platform: jianying, last_modified_platform: jianying });
    assertRefused(
      t,
      { [CONTENT]: lv, [TEMPLATE]: copy("9.9.0") },
      { version: "9.9.0", reason: /JianYing 6\.0\.0 is known-broken/ },
    );
  });

  it("refuses a JianYing 5.9 project with a copy from a later CapCut", (t) => {
    const jianying = { app_source: "lv", app_version: "5.9.0", os: "windows" };
    const lv = copy("5.9.0", { platform: jianying, last_modified_platform: jianying });
    assertRefused(
      t,
      { [CONTENT]: lv, "draft_info.json": copy("9.9.0") },
      { version: "9.9.0", reason: /version 9\.9\.0 of another app/, input: CONTENT },
    );
  });

  // A version belongs to CapCut only when it may be CapCut's own.
  const custom = (made, saved = made) => {
    const marker = (app_version) => ({ app_source: "custom", app_version, os: "windows" });
    return copy(saved, { platform: marker(made), last_modified_platform: marker(saved) });
  };
  const capcut = copy("9.5.0");
  const savedByCustom = (version) =>
    copy(version, { last_modified_platform: { app_source: "custom", app_version: version, os: "windows" } });

  for (const [what, copies] of [
    ["another copy made in 7.5 and last saved in 20", { [CONTENT]: custom("7.5.0", "20.0.0"), [TEMPLATE]: capcut }],
    ["another copy made in 7.5", { [CONTENT]: custom("7.5.0"), [TEMPLATE]: capcut }],
    ["another copy last saved in 20", { [CONTENT]: savedByCustom("20.0.0"), [TEMPLATE]: capcut }],
    ["the read copy last saved in 7.5", { [CONTENT]: savedByCustom("7.5.0") }],
    ["a Timelines copy made in 20", { [CONTENT]: capcut, [TEMPLATE]: capcut, [NESTED]: custom("20.0.0") }],
  ]) {
    it(`writes with a warning when an unrecognized app is named by ${what}`, (t) => {
      const { dir } = project(t, copies);
      const r = spawnCli(["add-text", dir, "0", "1s", "text"]);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /WARNING: Unrecognized app source "custom"/);
      assert.doesNotMatch(r.stderr, /CapCut (7\.5|20)/);
      const root = Object.keys(copies).filter((name) => !name.startsWith("Timelines/"));
      for (const name of root) {
        assert.equal(JSON.parse(readFileSync(join(dir, name), "utf-8")).tracks.length, 1, name);
      }
    });
  }

  for (const [what, copies, version] of [
    ["another root copy was made in 20", { [CONTENT]: custom("20.0.0"), [TEMPLATE]: capcut }, "20.0.0"],
    ["another root copy was made in 10.1", { [CONTENT]: custom("10.1.0"), [TEMPLATE]: capcut }, "10.1.0"],
    ["the read copy was last saved in 20", { [CONTENT]: savedByCustom("20.0.0") }, "20.0.0"],
  ]) {
    it(`refuses without calling it a CapCut version when, in an unrecognized app, ${what}`, (t) => {
      const { dir, read } = project(t, copies);
      const before = read();
      const r = spawnCli(["add-text", dir, "0", "1s", "text"]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, new RegExp(`version ${version.replaceAll(".", "\\.")} of another app`));
      assert.ok(!r.stderr.includes(`CapCut ${version}`), r.stderr);
      assert.deepEqual(read(), before, "no copy may change");
      assert.equal(spawnCli(["diagnose", dir]).json.write_guard, "refuse");
    });
  }

  it("counts a version without an app name as the project's own", (t) => {
    const unnamed = copy("20.0.0", {
      platform: { app_version: "9.5.0", os: "windows" },
      last_modified_platform: { app_version: "20.0.0", os: "windows" },
    });
    assertRefused(
      t,
      { [CONTENT]: unnamed, [TEMPLATE]: capcut },
      { version: "20.0.0", reason: /CapCut 20\.0\.0 is newer/ },
    );
  });

  it("refuses an edit of T1 when only T2 was saved by 10.2 and the project has no root document", (t) => {
    const T2 = "Timelines/T2/draft_content.json";
    const pointer = { id: "T1", main_timeline_id: "T1", timelines: [{ id: "T1" }, { id: "T2" }] };
    const { dir, read } = project(t, { "Timelines/project.json": pointer, [NESTED]: capcut, [T2]: newerApp });
    const before = read();
    for (const input of [NESTED, dirname(NESTED)]) {
      const r = spawnCli(["add-text", join(dir, input), "0", "1s", "text"]);
      assert.equal(r.status, 1, input);
      assert.match(r.stderr, NEWER_APP.reason);
      assert.deepEqual(read(), before, "no copy may change");
    }
  });

  // A one-clip OpenTimelineIO file: what import-timeline --into adds to a project.
  const otio = (dir) => {
    const time = (value) => ({ OTIO_SCHEMA: "RationalTime.1", rate: 30, value });
    const range = { OTIO_SCHEMA: "TimeRange.1", start_time: time(0), duration: time(30) };
    const media = { OTIO_SCHEMA: "ExternalReference.1", target_url: join(dir, "clip.mp4"), available_range: range };
    const clip = { OTIO_SCHEMA: "Clip.1", name: "clip", source_range: range, media_reference: media };
    const track = { OTIO_SCHEMA: "Track.1", name: "video", kind: "Video", children: [clip] };
    const file = join(dir, "cut.otio");
    writeFileSync(join(dir, "clip.mp4"), "not a real video");
    writeFileSync(
      file,
      JSON.stringify({
        OTIO_SCHEMA: "Timeline.1",
        name: "cut",
        tracks: { OTIO_SCHEMA: "Stack.1", name: "tracks", children: [track] },
      }),
    );
    return file;
  };

  for (const [what, copies] of [
    ["another copy was last saved by 10.2", { [CONTENT]: newerApp, [TEMPLATE]: capcut }],
    [
      "the only copy was made in 10.2",
      { [CONTENT]: copy("10.2.0", { platform: { ...ok.platform, app_version: "10.2.0" } }) },
    ],
  ]) {
    it(`refuses import-timeline --into when ${what}`, (t) => {
      const { dir, read } = project(t, copies);
      const before = read();
      const source = tmpDir();
      t.after(source.cleanup);
      const r = spawnCli(["import-timeline", otio(source.dir), "--into", dir]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, NEWER_APP.reason);
      assert.deepEqual(read(), before, "no copy may change");
    });
  }

  it("import-timeline --into still adds to a project saved by 9.5", (t) => {
    const { dir } = project(t, { [CONTENT]: capcut, [TEMPLATE]: capcut });
    const source = tmpDir();
    t.after(source.cleanup);
    const r = spawnCli(["import-timeline", otio(source.dir), "--into", dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(JSON.parse(readFileSync(join(dir, CONTENT), "utf-8")).tracks.length > 0);
  });

  it("refuses sync-timelines --apply when only a Timelines copy was saved by 10.2", (t) => {
    const { dir, read } = project(t, { [CONTENT]: ok, [TEMPLATE]: ok, [NESTED]: newerApp });
    const before = read();
    const r = spawnCli(["sync-timelines", dir, "--nested", "--apply"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /CapCut 10\.2\.0 is newer than/);
    assert.deepEqual(read(), before);
  });

  it("writes with a warning when every copy was saved by 10.1 with the known schema", (t) => {
    const { dir } = project(t, { [CONTENT]: ok, [TEMPLATE]: ok, [NESTED]: ok });
    const r = spawnCli(["add-text", dir, "0", "1s", "text"]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /WARNING: CapCut 10\.1\.0/);
    for (const name of [CONTENT, TEMPLATE]) {
      assert.equal(JSON.parse(readFileSync(join(dir, name), "utf-8")).tracks.length, 1, name);
    }
    assert.equal(spawnCli(["diagnose", dir]).json.write_guard, "warn");
  });

  it("writes without a warning when every copy was saved by 9.9", (t) => {
    const { dir } = project(t, { [CONTENT]: copy("9.9.0"), [TEMPLATE]: copy("9.9.0"), [NESTED]: copy("9.9.0") });
    const r = spawnCli(["add-text", dir, "0", "1s", "text"]);
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /WARNING/);
  });

  // Timelines/<id>/ addressed by its own path: part of a project, or a project
  // of its own in a drafts folder that happens to be called Timelines?
  const MINE = "Timelines/mine/draft_content.json";
  const OTHER = "Timelines/other/draft_content.json";
  const addToMine = (dir) => spawnCli(["add-text", join(dir, "Timelines", "mine"), "0", "1s", "text"]);

  for (const [what, above] of [
    ["nothing above it", {}],
    ["a draft_meta_info.json without a timeline above it", { "draft_meta_info.json": { drafts: [] } }],
  ]) {
    it(`does not count a neighbour in a drafts folder called Timelines, with ${what}`, (t) => {
      const { dir, read } = project(t, { [MINE]: copy("9.5.0"), [OTHER]: newerApp, ...above });
      const before = read();
      const r = addToMine(dir);
      assert.equal(r.status, 0, r.stderr);
      const after = read();
      assert.equal(JSON.parse(after[0]).tracks.length, 1);
      assert.deepEqual(after.slice(1), before.slice(1), "nothing else changes");
    });
  }

  for (const [what, above] of [
    ["an unreadable draft_content.json", { [CONTENT]: "encrypted" }],
    ["an unreadable draft_info.json", { "draft_info.json": "encrypted" }],
    ["an unreadable template-2.tmp", { [TEMPLATE]: "encrypted" }],
    ["only Timelines/project.json", { "Timelines/project.json": { main_timeline_id: "mine" } }],
    ["a timeline in draft_meta_info.json", { "draft_meta_info.json": copy("9.5.0") }],
  ]) {
    it(`counts every Timelines copy of a project with ${what}`, (t) => {
      const { dir, read } = project(t, { [MINE]: copy("9.5.0"), [OTHER]: newerApp, ...above });
      const before = read();
      const r = addToMine(dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, NEWER_APP.reason);
      assert.deepEqual(read(), before, "no copy may change");
    });
  }

  // Which copy is read stays as it was: a project made before 8.7 keeps
  // draft_content.json, even when a later CapCut saved it.
  it("does not change which copy is read", (t) => {
    const platform = { app_source: "cc", app_version: "8.5.0", os: "windows" };
    const { dir } = project(t, {
      [CONTENT]: copy("9.9.0", { platform }),
      [TEMPLATE]: copy("9.9.0", { platform }),
    });
    const r = spawnCli(["diagnose", dir]).json;
    assert.equal(r.canonical, CONTENT);
    assert.equal(r.modern_storage, false);
    assert.equal(r.version, "9.9.0");
  });
});
