import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDir } from "./helpers/tmp-draft.mjs";

// One project from a CapCut newer than the supported range used to win the
// seeding outright, so every new draft inherited its stamp and the write guard
// refused it — although a project the CLI can seed from sat right beside it.

function store(t, projects) {
  const { dir, cleanup } = tmpDir();
  t.after(cleanup);
  for (const [name, app_version, extra = {}] of projects) {
    mkdirSync(join(dir, name), { recursive: true });
    const platform = { app_id: 359289, app_source: "cc", app_version, os: "mac" };
    writeFileSync(
      join(dir, name, "draft_info.json"),
      JSON.stringify({
        ...{ id: name, name, duration: 0, fps: 30, canvas_config: { width: 1920, height: 1080, ratio: "16:9" } },
        ...{ platform, last_modified_platform: platform, version: 360000, new_version: "183.0.0" },
        ...{ tracks: [], materials: { videos: [], texts: [] } },
        ...extra,
      }),
    );
  }
  return dir;
}

function compile(dir) {
  const spec = join(dir, "spec.json");
  writeFileSync(
    spec,
    JSON.stringify({ name: "new", tracks: [{ type: "text", items: [{ text: "Hi", start: 0, duration: 1 }] }] }),
  );
  return spawnCli(["compile", spec, "--out", join(dir, "new")]);
}

const appVersion = (dir) => JSON.parse(readFileSync(join(dir, "new", "draft_info.json"), "utf-8")).platform.app_version;

describe("store seeding beside a project newer than the supported range", () => {
  for (const flags of [[], ["--template", "auto"], ["--template", "path"]]) {
    it(`init refuses a 10.2 donor before creating a folder (${flags.join(" ") || "default"})`, (t) => {
      const dir = store(t, [["newer", "10.2.0"]]);
      const args = flags.map((flag) => (flag === "path" ? join(dir, "newer") : flag));
      const before = readFileSync(join(dir, "newer", "draft_info.json"), "utf-8");
      const r = spawnCli(["init", "new", "--drafts", dir, ...args]);
      assert.equal(r.status, 1, r.stderr);
      assert.match(r.stderr, /version-boundary.*CapCut 10\.2\.0/s);
      assert.equal(existsSync(join(dir, "new")), false);
      assert.equal(existsSync(join(dir, "root_meta_info.json")), false);
      assert.equal(readFileSync(join(dir, "newer", "draft_info.json"), "utf-8"), before);
    });
  }

  it("init still permits a 10.1 seed with its warning", (t) => {
    const dir = store(t, [["current", "10.1.0"]]);
    const r = spawnCli(["init", "new", "--drafts", dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(appVersion(dir), "10.1.0");
    assert.match(r.stderr, /WARNING: CapCut 10\.1\.0/);
  });

  it("init only reads its donor, so an open editor does not refuse it", { skip: process.platform === "win32" }, (t) => {
    const root = store(t, [["com.lveditor.draft/current", "10.1.0"]]);
    const dir = join(root, "com.lveditor.draft");
    // A stand-in `ps` on the child's PATH lists an editor only this test sees.
    const bin = join(root, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "ps"), "#!/bin/sh\necho '  4242     1 /Applications/CapCut.app/Contents/MacOS/CapCut'\n");
    chmodSync(join(bin, "ps"), 0o755);
    const r = spawnCli(["init", "new", "--drafts", dir], {
      env: { PATH: `${bin}${delimiter}${process.env.PATH}` },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(appVersion(dir), "10.1.0");
  });

  it("init keeps the explicit force-write override for a 10.2 seed", (t) => {
    const dir = store(t, [["newer", "10.2.0"]]);
    const r = spawnCli(["init", "new", "--drafts", dir, "--force-write"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(appVersion(dir), "10.2.0");
    assert.match(r.stderr, /WARNING: CapCut 10\.2\.0/);
  });

  it("compile seeds from the newest supported project and names the one passed over", (t) => {
    const dir = store(t, [
      ["older", "9.3.0"],
      ["ordinary", "9.7.0"],
      ["stray", "15.4.0"],
    ]);
    const r = compile(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(appVersion(dir), "9.7.0");
    const warning = r.json.warnings.find((w) => w.includes("15.4.0"));
    assert.ok(warning, "the newer project is named in the JSON result");
    assert.ok(warning.includes(join(dir, "stray")));
    assert.ok(warning.includes("9.7.0"));
    assert.match(r.stderr, /WARNING: .*15\.4\.0/);
  });

  it("init reports the same warning beside the seed it used", (t) => {
    const dir = store(t, [
      ["stray", "15.4.0"],
      ["ordinary", "9.7.0"],
    ]);
    const r = spawnCli(["init", "new", "--drafts", dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.json.template.source, "store");
    assert.equal(r.json.template.path, join(dir, "ordinary"));
    assert.match(r.json.template.warning, /15\.4\.0/);
  });

  it("quickstart carries the warning in its create step", (t) => {
    const dir = store(t, [
      ["stray", "15.4.0"],
      ["ordinary", "9.7.0"],
    ]);
    const srt = join(dir, "captions.srt");
    writeFileSync(srt, "1\n00:00:00,000 --> 00:00:01,000\nHi\n");
    const r = spawnCli(["quickstart", "new", "--srt", srt, "--drafts", dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.json.steps.find((step) => step.step === "create").detail, /9\.7\.0 project.*15\.4\.0/);
  });

  it("passes over a project whose schema number is newer too", (t) => {
    const dir = store(t, [
      ["ordinary", "9.7.0"],
      ["stray", "9.8.0", { version: 990000 }],
    ]);
    const r = compile(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(appVersion(dir), "9.7.0");
  });

  it("migrate --from-store restamps from the supported project", (t) => {
    const dir = store(t, [
      ["ordinary", "9.7.0"],
      ["stray", "15.4.0"],
    ]);
    assert.equal(spawnCli(["init", "new", "--drafts", dir, "--template", "bundled"]).status, 0);
    const r = spawnCli(["migrate", join(dir, "new"), "--from-store"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.json.donor_app_version, "9.7.0");
  });

  it("still refuses when the newer project is the only one CapCut wrote", (t) => {
    const dir = store(t, [
      ["stray", "15.4.0"],
      ["cli-made", "9.7.0", { version: undefined, new_version: undefined, last_modified_platform: undefined }],
    ]);
    const r = compile(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /version-boundary/);
  });

  it("seeds from a 10.1 project, and the write warns that 10.1 is unproven", (t) => {
    const dir = store(t, [
      ["ordinary", "9.7.0"],
      ["current", "10.1.0"],
    ]);
    const r = compile(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(appVersion(dir), "10.1.0");
    assert.match(r.stderr, /WARNING: CapCut 10\.1\.0/);
  });

  it("says nothing when every project is in range", (t) => {
    const dir = store(t, [
      ["older", "9.3.0"],
      ["ordinary", "9.7.0"],
    ]);
    const r = spawnCli(["init", "new", "--drafts", dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.json.template.app_version, "9.7.0");
    assert.equal(r.json.template.warning, undefined);
    assert.doesNotMatch(r.stderr, /WARNING/);
  });
});
