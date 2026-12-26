import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parseSrt, parseVtt } from "../dist/srt.js";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

// The start of an automatic caption file as YouTube serves it (yt-dlp --write-auto-subs): the first cue opens with
// a line that holds one space, and the 10 ms cues between two phrases end with one.
const VTT = [
  "WEBVTT",
  "Kind: captions",
  "Language: en",
  "",
  "00:00:00.080 --> 00:00:02.270 align:start position:0%",
  " ",
  "here<00:00:00.240><c> you</c><00:00:00.840><c> have</c>",
  "",
  "00:00:02.270 --> 00:00:02.280 align:start position:0%",
  "here you have",
  " ",
  "",
  "00:00:02.280 --> 00:00:04.500 align:start position:0%",
  "here you have",
  "this<00:00:02.600><c> photo</c>",
  "",
].join("\n");

// The same file after ffmpeg (yt-dlp --convert-subs srt): the line with the space is empty.
const SRT = [
  "1",
  "00:00:00,080 --> 00:00:02,270",
  "",
  "here you have",
  "",
  "2",
  "00:00:02,270 --> 00:00:02,280",
  "here you have",
  " ",
  "",
  "3",
  "00:00:02,280 --> 00:00:04,500",
  "here you have",
  "this photo",
  "",
].join("\n");

const expected = [
  [80_000, 2_270_000, "here you have"],
  [2_270_000, 2_280_000, "here you have"],
  [2_280_000, 4_500_000, "here you have\nthis photo"],
];

const shape = (cues) => cues.map((c) => [c.startUs, c.endUs, c.text]);

describe("YouTube automatic captions", () => {
  for (const [name, content] of [
    ["captions.en.vtt", VTT],
    ["captions.en.srt", SRT],
  ]) {
    it(`import-srt imports ${name}`, (t) => {
      const fix = tmpDraft();
      t.after(fix.cleanup);
      const path = join(fix.dir, name);
      writeFileSync(path, content);
      const segments = (draft) =>
        draft.tracks.filter((track) => track.type === "text").flatMap((track) => track.segments);
      const before = new Set(segments(JSON.parse(readFileSync(fix.path, "utf-8"))).map((s) => s.id));
      const r = spawnCli(["import-srt", fix.path, path]);
      assert.equal(r.status, 0, r.stderr);
      const draft = JSON.parse(readFileSync(fix.path, "utf-8"));
      const texts = new Map(draft.materials.texts.map((m) => [m.id, m.content]));
      const textOf = (id) => JSON.parse(texts.get(id)).text;
      assert.deepEqual(
        segments(draft)
          .filter((s) => !before.has(s.id))
          .map(({ target_timerange: at, material_id }) => [at.start, at.start + at.duration, textOf(material_id)])
          .sort((x, y) => x[0] - y[0]),
        expected,
      );
    });
  }

  it("keeps a cue without text empty and the next cue whole", () => {
    assert.deepEqual(shape(parseSrt("1\n00:00:01,000 --> 00:00:02,000\n\n \n2\n00:00:02,000 --> 00:00:03,000\nhi\n")), [
      [1_000_000, 2_000_000, ""],
      [2_000_000, 3_000_000, "hi"],
    ]);
    assert.deepEqual(shape(parseSrt("1\n00:00:01,000 --> 00:00:02,000\n\n")), [[1_000_000, 2_000_000, ""]]);
    assert.deepEqual(shape(parseVtt("WEBVTT\n\n00:01.000 --> 00:02.000\n \nid\n00:02.000 --> 00:03.000\nhi\n")), [
      [1_000_000, 2_000_000, ""],
      [2_000_000, 3_000_000, "hi"],
    ]);
    assert.deepEqual(shape(parseVtt("WEBVTT\n\n00:01.000 --> 00:02.000\n \n\nNOTE a comment\nmore\n")), [
      [1_000_000, 2_000_000, ""],
    ]);
  });

  it("still names a timing line it cannot read after a cue without text", () => {
    assert.throws(
      () => parseSrt("1\n00:00:01,000 --> 00:00:02,000\n\n2\n00:00:2 --> 00:00:03,000\nhi\n"),
      /Invalid SRT timestamp near line 5/,
    );
    assert.throws(() => parseVtt("WEBVTT\n\n00:01.000 --> 00:02.000\n \n00:2 --> 00:03.000\nhi\n"), /WebVTT.*line 5/);
  });
});
