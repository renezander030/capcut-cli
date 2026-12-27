import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

const SEC = 1_000_000;

// The canonical fixture without its full-length audio, and with the second
// subtitle starting on the 5s cut: 5s is then a boundary no segment crosses.
// Video: 0s+5s, 5s+5s. Text: 0.7s+2.5s, 5s+2.5s, 7.7s+2s.
function setup() {
  const fix = tmpDraft();
  after(fix.cleanup);
  const draft = read(fix.path);
  draft.tracks = draft.tracks.filter((track) => track.type !== "audio");
  draft.tracks.find((track) => track.type === "text").segments[1].target_timerange = {
    start: 5 * SEC,
    duration: 2.5 * SEC,
  };
  writeFileSync(fix.path, JSON.stringify(draft));
  return fix;
}

const read = (path) => JSON.parse(readFileSync(path, "utf-8"));

const starts = (path) =>
  Object.fromEntries(
    read(path).tracks.map((track) => [track.type, track.segments.map((s) => s.target_timerange.start / SEC)]),
  );

const jsonl = (...ops) => ops.map((op) => JSON.stringify(op)).join("\n");
const shiftAll = (fields) => ({ cmd: "shift-all", ...fields });

function standalone(path, { offset, track, from }) {
  const args = ["shift-all", path, offset];
  if (track !== undefined) args.push("--track", track);
  if (from !== undefined) args.push("--from", from);
  return spawnCli(args);
}

describe("batch shift-all from", () => {
  for (const { name, ops, expected } of [
    {
      name: "moves only segments at or after the boundary, on every track",
      ops: [{ offset: "+2s", from: "5s" }],
      expected: { video: [0, 7], text: [0.7, 7, 9.7] },
    },
    {
      name: "combines with track",
      ops: [{ offset: "+2s", from: "5s", track: "text" }],
      expected: { video: [0, 5], text: [0.7, 7, 9.7] },
    },
    {
      name: "accepts a negative offset that closes a gap, op after op",
      ops: [
        { offset: "+2s", from: "5s" },
        { offset: "-1500ms", from: "0:07" },
      ],
      expected: { video: [0, 5.5], text: [0.7, 5.5, 8.2] },
    },
    {
      name: "still shifts everything when from is omitted",
      ops: [{ offset: "+2s" }, { offset: "+1s", track: "text" }],
      expected: { video: [2, 7], text: [3.7, 8, 10.7] },
    },
  ]) {
    it(`${name}, as the standalone command does`, () => {
      const batch = setup();
      const single = setup();
      const result = spawnCli(["batch", batch.path], { input: jsonl(...ops.map(shiftAll)) });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.json.succeeded, ops.length);
      for (const op of ops) assert.equal(standalone(single.path, op).status, 0);
      assert.deepEqual(starts(batch.path), expected);
      assert.deepEqual(read(batch.path), read(single.path));
    });
  }

  for (const { name, op, error } of [
    { name: "a boundary that crosses a segment", op: { offset: "+2s", from: "6s" }, error: /crosses segment/ },
    { name: "a shift that would overlap", op: { offset: "-1s", from: "5s" }, error: /would overlap segments/ },
    { name: "an unreadable time", op: { offset: "+2s", from: "soon" }, error: /Invalid time: soon/ },
    { name: "an empty time", op: { offset: "+2s", from: "" }, error: /Invalid time: / },
  ]) {
    it(`refuses ${name}, as the standalone command does, and rolls back`, () => {
      const fix = setup();
      const before = readFileSync(fix.path, "utf-8");
      const single = standalone(fix.path, op);
      assert.equal(single.status, 1);
      assert.match(single.stderr, error);

      const input = jsonl(shiftAll({ offset: "+3s", from: "7.7s", track: "text" }), shiftAll(op));
      const result = spawnCli(["batch", fix.path], { input });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /batch aborted at line 2; no changes written/);
      assert.match(result.stderr, error);
      assert.equal(readFileSync(fix.path, "utf-8"), before);
      assert.equal(existsSync(`${fix.path}.bak`), false);
    });
  }

  it("refuses a from that is not a time string instead of shifting everything", () => {
    const fix = setup();
    const before = readFileSync(fix.path, "utf-8");
    for (const from of [null, 5]) {
      const result = spawnCli(["batch", fix.path], { input: jsonl(shiftAll({ offset: "+2s", from })) });
      assert.equal(result.status, 1, `from: ${from}`);
      assert.match(result.stderr, /Invalid time: /);
      assert.equal(readFileSync(fix.path, "utf-8"), before);
    }
  });

  it("--continue-on-error commits the valid shift and skips the refused one", () => {
    const fix = setup();
    const input = jsonl(shiftAll({ offset: "+2s", from: "6s" }), shiftAll({ offset: "+2s", from: "5s" }));
    const result = spawnCli(["batch", fix.path, "--continue-on-error"], { input });
    assert.equal(result.status, 1);
    assert.equal(result.json.succeeded, 1);
    assert.equal(result.json.errors[0].line, 1);
    assert.match(result.json.errors[0].error, /crosses segment/);
    assert.deepEqual(starts(fix.path), { video: [0, 7], text: [0.7, 7, 9.7] });
  });

  it("--plan previews the boundary and --apply-plan applies it", () => {
    const fix = setup();
    const planPath = join(fix.dir, "plan.json");
    const before = readFileSync(fix.path, "utf-8");
    const refused = spawnCli(["batch", fix.path, "--plan", planPath], {
      input: jsonl(shiftAll({ offset: "+2s", from: "6s" })),
    });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /no plan written: .*crosses segment/);
    assert.equal(existsSync(planPath), false);

    const op = shiftAll({ offset: "+2s", from: "5s" });
    const planned = spawnCli(["batch", fix.path, "--plan", planPath], { input: jsonl(op) });
    assert.equal(planned.status, 0, planned.stderr);
    assert.equal(readFileSync(fix.path, "utf-8"), before);
    const plan = read(planPath);
    assert.deepEqual(plan.operations, [op]);
    assert.deepEqual(plan.preview[0].result, { ok: true, shifted: 3, offset_us: 2 * SEC, from_us: 5 * SEC });

    const applied = spawnCli(["batch", fix.path, "--apply-plan", planPath]);
    assert.equal(applied.status, 0, applied.stderr);
    assert.deepEqual(starts(fix.path), { video: [0, 7], text: [0.7, 7, 9.7] });
  });
});
