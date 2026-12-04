import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { readTranscriptCache, writeTranscriptCache } from "../dist/transcript-cache.js";

describe("transcript cache timing integrity", () => {
  for (const [label, cue, words] of [
    ["negative cue", { startUs: -1, endUs: 10 }, []],
    ["reversed cue", { startUs: 10, endUs: 1 }, []],
    ["empty cue", { startUs: 10, endUs: 10 }, []],
    ["negative word", { startUs: 0, endUs: 10 }, [{ word: "x", startUs: -1, endUs: 1 }]],
    ["reversed word", { startUs: 0, endUs: 10 }, [{ word: "x", startUs: 8, endUs: 1 }]],
  ]) {
    it(`treats a cached ${label} as a miss`, () => {
      const dir = mkdtempSync(join(tmpdir(), "capcut-cache-timing-"));
      const previous = process.env.CAPCUT_CLI_CACHE_DIR;
      process.env.CAPCUT_CLI_CACHE_DIR = dir;
      try {
        const key = {
          version: 1,
          audio_sha256: "synthetic",
          engine: "whisper",
          whisper_cmd: null,
          model: null,
          language: null,
          word_timing: "lines",
          cloud: false,
        };
        writeTranscriptCache(key, { engine: "whisper", cues: [{ text: "x", ...cue }], words });
        assert.equal(readTranscriptCache(key), undefined);
        const valid = { engine: "whisper", cues: [{ text: "x", startUs: 0, endUs: 10 }], words: [] };
        writeTranscriptCache(key, valid);
        assert.deepEqual(readTranscriptCache(key), valid);
      } finally {
        if (previous === undefined) delete process.env.CAPCUT_CLI_CACHE_DIR;
        else process.env.CAPCUT_CLI_CACHE_DIR = previous;
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});
