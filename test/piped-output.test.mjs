import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.js");
// The commands below write more than this, so a lost tail shows.
const PIPE_BUFFER = 65_536;

/** Run the CLI on real pipes. The reader starts late, or closes its end without reading. */
function piped(args, { stream = "stdout", close = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
    const chunks = { stdout: [], stderr: [] };
    const other = stream === "stdout" ? "stderr" : "stdout";
    child[other].on("data", (chunk) => chunks[other].push(chunk));
    if (close) child[stream].destroy();
    else {
      // Also start on exit: output that fits the pipe ends the command first, and Node drops what nobody reads.
      const late = setTimeout(read, 500);
      child.on("exit", read);
      function read() {
        clearTimeout(late);
        if (child[stream].listenerCount("data") === 0) child[stream].on("data", (chunk) => chunks[stream].push(chunk));
      }
    }
    child.on("error", reject);
    child.on("close", (status) =>
      resolve({
        status,
        stdout: Buffer.concat(chunks.stdout).toString("utf-8"),
        stderr: Buffer.concat(chunks.stderr).toString("utf-8"),
      }),
    );
  });
}

describe("output through a pipe (#205)", () => {
  it("describe arrives whole when the reader is slow", async () => {
    const file = spawnCli(["describe"]);
    assert.ok(file.stdout.length > PIPE_BUFFER);
    const pipe = await piped(["describe"]);
    assert.equal(pipe.status, 0);
    assert.equal(pipe.stdout.length, file.stdout.length);
    assert.equal(pipe.stdout, file.stdout);
  });

  it("a command that reports problems arrives whole and keeps its exit code", async (t) => {
    const fix = tmpDraft();
    t.after(fix.cleanup);
    const draft = JSON.parse(readFileSync(fix.path, "utf-8"));
    const track = draft.tracks.find((candidate) => candidate.type === "text");
    const [first] = track.segments;
    track.segments = Array.from({ length: 800 }, (_, i) => ({ ...first, id: `overlapping-segment-${i}` }));
    writeFileSync(fix.path, JSON.stringify(draft));
    const file = spawnCli(["lint", fix.path]);
    assert.ok(file.stdout.length > PIPE_BUFFER);
    assert.notEqual(file.status, 0);
    const pipe = await piped(["lint", fix.path]);
    assert.equal(pipe.status, file.status);
    assert.equal(pipe.stdout, file.stdout);
  });

  // Several arguments, since Linux caps one at 128 KB. Windows does not take a command line this long.
  it("a long error message arrives whole", { skip: process.platform === "win32" }, async () => {
    const unknown = ["a", "b", "c"].flatMap((letter) => ["--command", letter.repeat(100_000)]);
    const pipe = await piped(["describe", ...unknown], { stream: "stderr" });
    assert.ok(pipe.stderr.length > 300_000);
    assert.equal(pipe.status, 1);
    assert.equal(typeof JSON.parse(pipe.stderr).error, "string");
  });

  it("a reader that closes early ends the command quietly", async () => {
    const pipe = await piped(["describe"], { close: true });
    assert.equal(pipe.status, 0);
    assert.equal(pipe.stderr, "");
  });
});
