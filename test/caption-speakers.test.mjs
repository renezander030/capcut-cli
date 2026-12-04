import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { captionDraft, parseSpeakerStyles, parseWordTimings } from "../dist/caption.js";
import { spawnCli } from "./helpers/spawn-cli.mjs";
import { tmpDraft } from "./helpers/tmp-draft.mjs";

// Synthetic WhisperX segments[].words[] shape, as documented by assign_word_speakers.
const raw = JSON.stringify({
  segments: [
    {
      start: 0,
      end: 2,
      words: [
        { word: "Hello", start: 0, end: 0.3, score: 0.9, speaker: "SPEAKER_00" },
        { word: "there", start: 0.3, end: 0.6, score: 0.9, speaker: "SPEAKER_00" },
        { word: "Hi", start: 0.6, end: 1.0, score: 0.9, speaker: "SPEAKER_01" },
        { word: "Yes", start: 1, end: 1.3, score: 0.9, speaker: "SPEAKER_00" },
        { word: "noise", start: 1.3, end: 1.5, score: 0.8 },
        { word: "unaligned", speaker: "SPEAKER_01" },
      ],
    },
  ],
});
const styles = { SPEAKER_00: { label: "Host", color: "#FFD700" }, SPEAKER_01: { label: "Guest", color: "#00CCFF" } };
function fixture() {
  const draft = JSON.parse(readFileSync(new URL("./draft_content.json", import.meta.url), "utf8"));
  draft.tracks = [];
  draft.materials.texts = [];
  return draft;
}
function texts(draft) {
  return draft.tracks
    .find((t) => t.name === "captions")
    .segments.map((s) => {
      const material = draft.materials.texts.find((m) => m.id === s.material_id);
      return { ...JSON.parse(material.content), timing: s.target_timerange };
    });
}
test("WhisperX word metadata survives both supported layouts and untimed entries count", () => {
  const parsed = parseWordTimings(raw);
  assert.equal(parsed.words[0].speaker, "SPEAKER_00");
  assert.equal(parsed.skipped, 1);
  const flattened = parseWordTimings(JSON.stringify({ word_segments: JSON.parse(raw).segments[0].words }));
  assert.deepEqual(flattened.words, parsed.words);
});
test("diarized captions split at changes, repeat stable colors, retain timing and unknown words", async () => {
  const draft = fixture();
  const result = await captionDraft(draft, { wordsJson: raw, speakerStyles: styles });
  const output = texts(draft);
  assert.equal(result.cues, 4);
  assert.equal(output[0].styles[0].font_color, "#FFD700");
  assert.equal(output[1].styles[0].font_color, "#00CCFF");
  assert.deepEqual(
    output.map((m) => m.text),
    ["Host: Hello there", "Guest: Hi", "Host: Yes", "noise"],
  );
  assert.deepEqual(
    output.map((m) => m.timing.start),
    [0, 600000, 1000000, 1300000],
  );
  assert.deepEqual(output[0].styles[0].font_color, output[2].styles[0].font_color);
  assert.notDeepEqual(output[0].styles[0].font_color, output[1].styles[0].font_color);
});
test("without opting in, speaker-tagged input retains ordinary grouping and text", async () => {
  const draft = fixture();
  await captionDraft(draft, { wordsJson: raw });
  assert.deepEqual(
    texts(draft).map((m) => m.text),
    ["Hello there Hi Yes noise"],
  );
});
test("unmapped speaker uses its ID and base styling, including prototype-like IDs", async () => {
  const draft = fixture();
  await captionDraft(draft, {
    wordsJson: JSON.stringify([{ word: "Hi", start: 0, end: 1, speaker: "toString" }]),
    speakerStyles: {},
  });
  assert.equal(texts(draft)[0].text, "toString: Hi");
});
test("invalid styles and unsupported combinations fail before mutating the draft", async () => {
  for (const invalid of [
    "[]",
    "null",
    '{"a":{"color":"red"}}',
    '{"a":{"label":""}}',
    '{"a":{"size":12}}',
    '{"a":null}',
  ]) {
    assert.throws(() => parseSpeakerStyles(invalid));
  }
  for (const options of [
    {},
    { wordsJson: raw, karaoke: true },
    { wordsJson: raw, wordReveal: true },
    { wordsJson: raw, scriptText: "Hello" },
    { wordsJson: raw, translate: "de" },
    { wordsJson: '[{"word":"Hi","start":0,"end":1}]' },
  ]) {
    const draft = fixture();
    const before = JSON.stringify(draft);
    await assert.rejects(() => captionDraft(draft, { ...options, speakerStyles: styles }));
    assert.equal(JSON.stringify(draft), before);
  }
  assert.throws(() => parseWordTimings('[{"word":"Hi","start":0,"end":1,"speaker":42}]'), /invalid speaker/);
});
test("real CLI writes labeled, colored captions using external JSON without Whisper", (t) => {
  const tmp = tmpDraft();
  t.after(tmp.cleanup);
  const words = `${tmp.dir}/words.json`;
  const map = `${tmp.dir}/speakers.json`;
  writeFileSync(words, raw);
  writeFileSync(map, JSON.stringify(styles));
  const result = spawnCli(["caption", tmp.path, "--words", words, "--speaker-styles", map]);
  assert.equal(result.status, 0, result.stderr);
  const saved = JSON.parse(readFileSync(tmp.path, "utf8"));
  assert.deepEqual(
    texts(saved).map((m) => m.text),
    ["Host: Hello there", "Guest: Hi", "Host: Yes", "noise"],
  );
});

test("split Thai tokens retain their speaker on every generated caption", async () => {
  const draft = fixture();
  const wordsJson = JSON.stringify([
    { word: "สวัสดีครับวันนี้เรามาทดสอบระบบคำบรรยาย", start: 0, end: 4, speaker: "SPEAKER_00" },
  ]);
  await captionDraft(draft, { wordsJson, speakerStyles: { SPEAKER_00: styles.SPEAKER_00 }, maxChars: 10 });
  const output = texts(draft);
  assert.ok(output.length > 1);
  assert.ok(output.every((cue) => cue.text.startsWith("Host: ")));
});

test("style keys absent from timed speaker IDs refuse before changing the draft", async () => {
  for (const options of [
    { wordsJson: raw, speakerStyles: { ...styles, SPEEKER_00: { label: "Typo" } } },
    {
      wordsJson: JSON.stringify([
        { word: "Hi", start: 0, end: 1, speaker: "SPEAKER_00" },
        { word: "untimed", speaker: "SPEAKER_01" },
      ]),
      speakerStyles: { SPEAKER_01: { label: "Untimed" } },
    },
  ]) {
    const draft = fixture();
    const before = JSON.stringify(draft);
    await assert.rejects(
      () => captionDraft(draft, options),
      /--speaker-styles contains IDs absent from timed words: "SPE[AE]KER_0[01]"/,
    );
    assert.equal(JSON.stringify(draft), before);
  }
});

test("CLI refuses a misspelled speaker-style key and preserves the draft file exactly", (t) => {
  const tmp = tmpDraft();
  t.after(tmp.cleanup);
  const words = `${tmp.dir}/words.json`;
  const map = `${tmp.dir}/speakers.json`;
  writeFileSync(words, raw);
  writeFileSync(map, JSON.stringify({ SPEEKER_00: { label: "Host" } }));
  const before = readFileSync(tmp.path);
  const result = spawnCli(["caption", tmp.path, "--words", words, "--speaker-styles", map]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr + result.stdout, /absent from timed words.*SPEEKER_00/);
  assert.deepEqual(readFileSync(tmp.path), before);
});
