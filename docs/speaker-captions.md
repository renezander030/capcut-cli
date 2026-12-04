# Speaker captions from diarized words

Run WhisperX separately with diarization, then use its JSON with `capcut caption project --words interview.json --speaker-styles speakers.json`. The CLI reads `speaker` on timed entries in `segments[].words[]` or `word_segments[]`, as assigned by [WhisperX assign_word_speakers](https://github.com/m-bain/whisperX/blob/main/whisperx/diarize.py). It does not infer identities or run a diarization model. Tests use synthetic timed words following this public structure, not an app-authored schema.

`speakers.json` is this CLI's own map, for example:

```json
{"SPEAKER_00":{"label":"Host","color":"#FFD700"},"SPEAKER_01":{"label":"Guest","color":"#00CCFF"}}
```

Each speaker change starts a caption cue. Labels prefix ordinary editable caption text; colors use the existing caption style fields. No private CapCut speaker encoding is invented. Style keys absent from all timed speaker IDs are refused before the draft is changed, including IDs seen only on untimed words. Timed speaker IDs absent from the map use their literal ID as the label and the base style. Words without a speaker retain ordinary unprefixed text and are grouped separately. Untimed words retain the existing skip accounting. Overlapping word timings are preserved; the CLI does not resolve overlapping speech.

The option requires at least one timed word with a speaker ID. It refuses `--script`, `--karaoke`, `--word-reveal` and `--translate` to preserve label and timing consistency. Without `--speaker-styles`, caption grouping and display retain their previous behavior. Per-speaker colors override `--color-cycle`; keyword emphasis may override individual words. Labels contribute to final rendered line length, so run `lint` afterwards and adjust grouping if needed.
