import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseAss } from "../dist/ass.js";

const cues = (text) => parseAss(`[Events]\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,${text}\n`);

describe("ASS drawing mode", () => {
  it("omits drawing-only events", () => {
    assert.deepEqual(cues("{\\an7\\p1}m 0 0 l 1920 0 1920 120{\\p0}"), []);
  });
  it("keeps dialogue around drawings with correct style offsets", () => {
    const [cue] = cues("A{\\p2}m 0 0 l 2 2{\\p0\\b1}😀B{\\b0}");
    assert.equal(cue.text, "A😀B");
    assert.deepEqual(cue.spans, [{ start: 1, end: 4, bold: true }]);
  });
  it("resets drawing mode with an ASS style reset", () => {
    assert.equal(cues("{\\p1}m 0 0{\\r}Visible")[0].text, "Visible");
  });
  it("does not mistake positioning tags for drawing mode", () => {
    assert.equal(cues("{\\pos(10,20)\\pbo3}Visible")[0].text, "Visible");
  });
});
