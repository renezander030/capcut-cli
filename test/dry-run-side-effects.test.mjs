import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";

const FIXTURE = new URL("./draft_content.json", import.meta.url);

// Every path under dir, with the content of the files: what a dry run must leave exactly as it was.
function tree(dir) {
  const entries = {};
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    const path = join(entry.parentPath ?? entry.path, entry.name);
    entries[path.slice(dir.length + 1).replaceAll("\\", "/")] = entry.isDirectory()
      ? "directory"
      : readFileSync(path, "utf-8");
  }
  return entries;
}

// A folder with media, inputs, a bare draft, and a drafts store holding one registered project.
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "capcut-dry-run-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => spawnCli(args, { cwd: dir });
  const ok = (...args) => {
    const result = run(...args);
    assert.equal(result.status, 0, `${args.join(" ")}: ${result.stderr}`);
    return result;
  };
  // Previews the command twice; neither run may change anything on disk.
  const preview = (...args) => {
    const before = tree(dir);
    const first = ok(...args, "--dry-run");
    const second = ok(...args, "--dry-run");
    assert.deepEqual(tree(dir), before, `${args.join(" ")} --dry-run changed files`);
    assert.doesNotMatch(first.stderr + second.stderr, /Created|Compiled|Registered|restart/);
    return first;
  };
  writeFileSync(join(dir, "clip.mp4"), "not-a-real-video");
  writeFileSync(join(dir, "voice.mp3"), "not-a-real-audio");
  writeFileSync(join(dir, "subs.srt"), "1\n00:00:01,000 --> 00:00:02,000\nHello\n");
  const text = { type: "text", name: "t", items: [{ text: "Hi", start: 0, duration: 2 }] };
  const video = { type: "video", name: "v", items: [{ path: "clip.mp4", start: 0, duration: 2 }] };
  writeFileSync(join(dir, "spec.json"), JSON.stringify({ name: "new", tracks: [video, text] }));
  writeFileSync(join(dir, "rows.json"), JSON.stringify({ name: "row-{{n}}", tracks: [text] }));
  writeFileSync(join(dir, "rows.jsonl"), '{"n":1}\n{"n":2}\n');
  copyFileSync(FIXTURE, join(dir, "bare.json"));
  ok("init", "existing", "--drafts", "store", "--template", "bundled");
  ok("add-video", "store/existing", "clip.mp4", "0", "2", "--no-probe");
  ok("export-timeline", "store/existing", "--out", "cut.otio");
  return { dir, run, ok, preview };
}

describe("--dry-run leaves no trace on disk", () => {
  const creators = {
    compile: (store) => ["compile", "spec.json", "--out", `${store}/new`],
    "compile --data": (store) => ["compile", "rows.json", "--data", "rows.jsonl", "--drafts", store],
    init: (store) => ["init", "new", "--drafts", store, "--ratio", "9:16"],
    "import-timeline --out": (store) => ["import-timeline", "cut.otio", "--out", `${store}/new`],
    quickstart: (store) =>
      ["quickstart", "new", "--drafts", store].concat(
        "--video",
        "clip.mp4",
        "--audio",
        "voice.mp3",
        "--srt",
        "subs.srt",
      ),
  };
  for (const [name, args] of Object.entries(creators)) {
    it(`${name} creates and registers nothing, and the real run then does`, (t) => {
      const { dir, ok, preview } = workspace(t);
      // A store with a project in it, then a folder that does not exist yet.
      for (const store of ["store", "missing/drafts"]) {
        const command = [...args(store), "--template", "bundled"];
        const previewed = preview(...command).json;
        const created = ok(...command).json;
        if (name === "quickstart") {
          assert.equal(previewed.registered, true);
          assert.deepEqual(previewed.added, created.added);
          assert.deepEqual(previewed.lint, created.lint);
          // next_actions is about the files on disk, and a preview has none.
          assert.deepEqual(previewed.store, { ...created.store, next_actions: [] });
          assert.match(previewed.open_hint.join(), /nothing was written/);
        } else {
          // The preview is the result of the real run, marked as one.
          assert.deepEqual(previewed, Array.isArray(created) ? created : { ...created, dryRun: true });
        }
        const index = JSON.parse(readFileSync(join(dir, store, "root_meta_info.json"), "utf-8"));
        const added = name === "compile --data" ? ["row-1", "row-2"] : ["new"];
        assert.deepEqual(
          index.all_draft_store.map((entry) => entry.draft_name).filter((draft) => draft !== "existing"),
          added,
        );
        for (const draft of added) {
          const { tracks } = JSON.parse(readFileSync(join(dir, store, draft, "draft_content.json"), "utf-8"));
          assert.equal(tracks.length > 0, name !== "init");
        }
      }
    });
  }

  it("previews a draft seeded from the store's newest project", (t) => {
    const { dir, ok, preview } = workspace(t);
    for (const file of ["draft_content.json", "draft_info.json"]) {
      const path = join(dir, "store/existing", file);
      const draft = JSON.parse(readFileSync(path, "utf-8"));
      draft.platform.app_version = "8.5.0";
      writeFileSync(path, JSON.stringify(draft));
    }
    const command = ["compile", "spec.json", "--out", "store/new"];
    const previewed = preview(...command).json;
    assert.equal(previewed.template.source, "store");
    assert.deepEqual(previewed, { ...ok(...command).json, dryRun: true });
  });

  it("still refuses what the real run refuses", (t) => {
    const { dir, run } = workspace(t);
    writeFileSync(join(dir, "bad.json"), JSON.stringify({ name: "bad", tracks: [{ type: "video", items: [{}] }] }));
    writeFileSync(
      join(dir, "gone.json"),
      JSON.stringify({
        name: "gone",
        tracks: [{ type: "audio", items: [{ path: "gone.mp3", start: 0, duration: 1 }] }],
      }),
    );
    mkdirSync(join(dir, "empty-template"));
    const before = tree(dir);
    for (const [error, ...args] of [
      [/Draft already exists/, "init", "existing", "--drafts", "store"],
      [/Draft already exists/, "compile", "spec.json", "--out", "store/existing"],
      [/Draft already exists/, "import-timeline", "cut.otio", "--out", "store/existing"],
      [/No draft_info\.json or draft_content\.json/, "init", "x", "--drafts", "store", "--template", "empty-template"],
      [/compile: /, "compile", "bad.json", "--out", "store/bad"],
      [/media file not found/, "compile", "gone.json", "--out", "store/gone"],
      [/not found/, "quickstart", "x", "--video", "gone.mp4", "--drafts", "store"],
      [/End time must be after start time/, "cut", "bare.json", "2", "1", "--out", "out.json"],
      [/Segment not found/, "save-template", "bare.json", "nope", "x", "--out", "out.json"],
    ]) {
      const previewed = run(...args, "--dry-run");
      assert.equal(previewed.status, 1, args.join(" "));
      assert.match(previewed.stderr, error);
      assert.equal(previewed.stderr, run(...args).stderr);
    }
    assert.deepEqual(tree(dir), before);
  });

  it("previews a template that ships only some material lists", (t) => {
    const { dir, ok, preview } = workspace(t);
    mkdirSync(join(dir, "sparse"));
    writeFileSync(join(dir, "sparse/draft_content.json"), JSON.stringify({ tracks: [], materials: { texts: [] } }));
    const command = ["quickstart", "new", "--srt", "subs.srt", "--drafts", "store", "--template", "sparse"];
    assert.deepEqual(preview(...command).json.lint, ok(...command).json.lint);
  });

  it("reports a project index that the draft cannot be added to", (t) => {
    const { dir, ok, preview } = workspace(t);
    mkdirSync(join(dir, "broken"));
    writeFileSync(join(dir, "broken/root_meta_info.json"), "null");
    const init = ["init", "one", "--drafts", "broken", "--template", "bundled"];
    assert.equal(preview(...init).json.registered, false);
    assert.equal(ok(...init).json.registered, false);
    const compile = ["compile", "spec.json", "--out", "broken/two", "--template", "bundled"];
    const { warnings } = preview(...compile).json;
    assert.match(warnings.join(), /registration failed/);
    assert.deepEqual(warnings, ok(...compile).json.warnings);
  });

  it("warns when a different file already has the asset's name", (t) => {
    const { dir, ok, preview } = workspace(t);
    mkdirSync(join(dir, "elsewhere"));
    writeFileSync(join(dir, "elsewhere/clip.mp4"), "a different video");
    const command = ["add-video", "store/existing", "elsewhere/clip.mp4", "2", "1", "--no-probe"];
    assert.match(preview(...command).stderr, /already exists from a different source file; would copy/);
    assert.match(ok(...command).stderr, /already exists from a different source file; copied/);
  });

  it("--out files are neither created nor overwritten", (t) => {
    const { dir, ok, preview } = workspace(t);
    writeFileSync(join(dir, "kept.out"), "keep me");
    for (const args of [
      ["cut", "bare.json", "0", "1"],
      ["concat", "bare.json", "store/existing"],
      ["save-template", "bare.json", "cccccc01", "caption"],
      ["export-ass", "bare.json"],
      ["export-timeline", "bare.json"],
    ]) {
      preview(...args, "--out", "absent.out");
      const previewed = preview(...args, "--out", "kept.out").json;
      const written = ok(...args, "--out", `${args[0]}.out`).json;
      assert.deepEqual(previewed, { ...written, out: "kept.out", dryRun: true });
      assert.ok(readFileSync(join(dir, `${args[0]}.out`), "utf-8").length > 0);
    }
  });

  it("adding media to a project copies no asset and registers nothing", (t) => {
    const { dir, ok, preview } = workspace(t);
    writeFileSync(join(dir, "other.mp4"), "another video");
    for (const [asset, ...args] of [
      ["video/other.mp4", "add-video", "store/existing", "other.mp4", "2", "1", "--no-probe"],
      ["audio/voice.mp3", "add-audio", "store/existing", "voice.mp3", "0", "1", "--no-probe"],
    ]) {
      const previewed = preview(...args).json;
      assert.equal(previewed.registration, "draft_materials");
      ok(...args);
      assert.ok(`store/existing/assets/${asset}` in tree(dir));
    }
    // A project that has not registered this clip yet.
    ok("init", "target", "--drafts", "store", "--template", "bundled");
    preview("import-timeline", "cut.otio", "--into", "store/target");
  });
});
