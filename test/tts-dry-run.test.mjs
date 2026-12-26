import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { spawnCli } from "./helpers/spawn-cli.mjs";

// Every path under dir, with the content of the files.
function tree(dir) {
  const entries = {};
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    const path = join(entry.parentPath ?? entry.path, entry.name);
    entries[path.slice(dir.length + 1)] = entry.isDirectory() ? "directory" : readFileSync(path, "latin1");
  }
  return entries;
}

// A registered project and a fake TTS tool that calls a hosted service, as a cloud client would. The service is a
// fetch stub loaded into every process the CLI starts: no test touches the network.
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "capcut-tts-dry-run-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls = join(dir, "calls.log");
  writeFileSync(
    join(dir, "network.mjs"),
    `import { appendFileSync } from "node:fs";
globalThis.fetch = async (url) => {
  appendFileSync(${JSON.stringify(calls)}, "request " + url + "\\n");
  return new Response("synthesized audio");
};\n`,
  );
  writeFileSync(
    join(dir, "engine.mjs"),
    `import { appendFileSync, writeFileSync } from "node:fs";
appendFileSync(${JSON.stringify(calls)}, "engine\\n");
const response = await fetch("https://tts.invalid/synthesize");
writeFileSync(process.argv[2], await response.text());\n`,
  );
  const engine = `"${process.execPath}" "${join(dir, "engine.mjs")}"`;
  const env = { NODE_OPTIONS: `--import ${pathToFileURL(join(dir, "network.mjs"))}` };
  const store = join(dir, "store");
  const init = spawnCli(["init", "demo", "--drafts", store, "--template", "bundled"]);
  assert.equal(init.status, 0, init.stderr);
  const project = join(store, "demo");
  const tts = (...args) => spawnCli(["tts", project, ...args], { env });
  return {
    project,
    engine,
    tts,
    calls: () => (existsSync(calls) ? readFileSync(calls, "utf-8").trim().split("\n") : []),
    snapshot: () => tree(store),
    draft: () => JSON.parse(readFileSync(join(project, "draft_content.json"), "utf-8")),
  };
}

describe("tts --dry-run", () => {
  it("runs no engine, sends no request and writes nothing, however often it runs", (t) => {
    const { project, engine, tts, calls, snapshot } = workspace(t);
    const before = snapshot();
    const args = ["1", "2", "--text", "Hello there", "--tts-cmd", `${engine} {out} {text}`, "--dry-run"];
    const first = tts(...args);
    const second = tts(...args);
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(calls(), []);
    assert.deepEqual(snapshot(), before);
    assert.deepEqual(second.json, first.json);
    assert.deepEqual(first.json, {
      ok: true,
      executed: false,
      path: join(project, "assets", "audio", "voiceover.wav"),
      bytes: null,
      text_chars: 11,
      text_delivery: "argv",
      spoken_text: "Hello there",
      start_us: 1_000_000,
      duration_us: 2_000_000,
      duration_source: "argument",
      media_probe: null,
      dryRun: true,
    });
  });

  it("reports an unknown duration as null and the text the engine would hear", (t) => {
    const { engine, tts, calls } = workspace(t);
    const r = tts("--text", "I have 21 cats", "--normalize-numbers", "en", "--tts-cmd", `${engine} {out}`, "--dry-run");
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.json.duration_us, null);
    assert.equal(r.json.duration_source, null);
    assert.equal(r.json.start_us, 0);
    assert.equal(r.json.text_delivery, "stdin");
    assert.equal(r.json.spoken_text, "I have twenty one cats");
    assert.deepEqual(calls(), []);
  });

  it("keeps an earlier voiceover and previews the name the real run then uses", (t) => {
    const { project, engine, tts, calls, snapshot, draft } = workspace(t);
    const audio = join(project, "assets", "audio");
    mkdirSync(audio, { recursive: true });
    writeFileSync(join(audio, "voiceover.wav"), "earlier voiceover");
    const before = snapshot();
    const args = ["0", "2", "--text", "Hello", "--tts-cmd", `${engine} {out}`, "--no-probe"];
    const preview = tts(...args, "--dry-run");
    assert.equal(preview.status, 0, preview.stderr);
    assert.deepEqual(snapshot(), before);

    const real = tts(...args);
    assert.equal(real.status, 0, real.stderr);
    assert.deepEqual(calls(), ["engine", "request https://tts.invalid/synthesize"]);
    assert.equal(real.json.path, join(audio, "voiceover-2.wav"));
    for (const key of ["path", "text_chars", "text_delivery", "start_us", "duration_us", "duration_source"]) {
      assert.equal(preview.json[key], real.json[key], key);
    }
    assert.equal(readFileSync(join(audio, "voiceover.wav"), "utf-8"), "earlier voiceover");
    assert.equal(readFileSync(join(audio, "voiceover-2.wav"), "utf-8"), "synthesized audio");
    const segment = draft().tracks.find((track) => track.type === "audio").segments[0];
    assert.equal(segment.id, real.json.segment_id);
    assert.equal(segment.target_timerange.duration, 2_000_000);
    assert.match(readFileSync(join(project, "draft_meta_info.json"), "utf-8"), /voiceover-2\.wav/);
  });

  it("still refuses arguments the real run refuses, without running the engine", (t) => {
    const { engine, tts, calls, snapshot } = workspace(t);
    const before = snapshot();
    const cmd = ["--tts-cmd", `${engine} {out}`];
    for (const [error, ...args] of [
      [/Missing --text/, ...cmd],
      [/voiceover text is empty/, "--text", " ", ...cmd],
      [/Text file not found/, "--text-file", "gone.txt", ...cmd],
      [/Missing --tts-cmd/, "--text", "Hi"],
      [/lexicon file not found/, "--text", "Hi", "--lexicon", "gone.json", ...cmd],
      [/no \{out\} placeholder/, "--text", "Hi", "--tts-cmd", engine],
      [/Unbalanced/, "--text", "Hi", "--tts-cmd", '"tool {out}'],
      [/Invalid time: soon/, "soon", "--text", "Hi", ...cmd],
      [/Invalid time: long/, "0", "long", "--text", "Hi", ...cmd],
      [/Pass duration explicitly/, "0", "0", "--text", "Hi", ...cmd],
      [/Pass duration explicitly/, "0", "--text", "Hi", "--no-probe", ...cmd],
    ]) {
      const r = tts(...args, "--dry-run");
      assert.equal(r.status, 1, `${args.join(" ")}: ${r.stdout}`);
      assert.match(r.stderr, error);
    }
    assert.deepEqual(calls(), []);
    assert.deepEqual(snapshot(), before);
  });
});
