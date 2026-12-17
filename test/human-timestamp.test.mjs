import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatTime } from "../dist/time.js";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

describe("human timestamps (#199)", () => {
  for (const command of ["texts", "segments"]) {
    it(`${command} -H carries rounded start and end times across minutes and hours`, (t) => {
      const fix = tmpDraft();
      t.after(fix.cleanup);
      const add = spawnCli(["add-text", fix.path, "59.999", "3540", "Rollover"]);
      assert.equal(add.status, 0, add.stderr);

      const human = spawnCli([command, fix.path, "-H"]);
      assert.equal(human.status, 0, human.stderr);
      assert.match(human.stdout, /\s1:00-\s*1:00:00\s+.*Rollover/);

      const result = spawnCli([command, fix.path]);
      assert.equal(result.status, 0, result.stderr);
      const row = result.json.find((s) => s.id === add.json.segment_id);
      assert.equal(row.start_us, 59_999_000);
      assert.equal(row.duration_us, 3_540_000_000);
    });
  }

  for (const [us, expected] of [
    [-500_000, "-0:00.50"],
    [-4_999, "0:00"],
    [0, "0:00"],
    [5_000, "0:00.01"],
    [1_999_999, "0:02"],
    [5_000_000, "0:05"],
    [59_994_999, "0:59.99"],
    [59_995_000, "1:00"],
    [63_456_789, "1:03.46"],
    [3_599_994_999, "59:59.99"],
    [3_599_995_000, "1:00:00"],
    [3_723_400_000, "1:02:03.40"],
  ]) {
    it(`formats ${us} µs as ${expected}`, () => {
      assert.equal(formatTime(us), expected);
    });
  }
});
