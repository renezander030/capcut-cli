#!/usr/bin/env node

import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, platform } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  appVersionEvidence,
  assessAppVersionDrift,
  formatAppVersionDriftWarning,
  takeAppVersionDrift,
  trackAppVersion,
} from "./app-versions.js";
import type { AssEvent, AssStyleDef } from "./ass.js";
import { parseJsonObject, readSubtitleCues, readSubtitleText, stripBom } from "./bom.js";
import {
  buildCommandSpecs,
  type CommandSpec,
  commandDeclaresFlag,
  completionWords,
  GLOBAL_OPTION_SPECS,
  type OptionSpec,
  RELEASE_SCOPED_FLAGS,
  renderCommandIndex,
} from "./command-specs.js";
import type { CompileSpec } from "./compile.js";
import type {
  ImageAnimOptions,
  KeyframeInput,
  MaskOptions,
  TextAnimOptions,
  TextRangeInput,
  TextStyleOptions,
} from "./decorators.js";
import type { DoctorCheck } from "./doctor.js";
import type { Draft, MaterialText, Segment, Timerange, Track } from "./draft.js";
import {
  assertDraftWriteable,
  assertTargetsUnchangedOnDisk,
  commitDraftTargets,
  contentDigest,
  extractCodeUnitStyleRanges,
  extractText,
  findDraft,
  findMaterial,
  findMaterialGlobal,
  findSegment,
  getMaterialTypes,
  getTracksByType,
  isDryRun,
  loadDraft,
  loadedDraftStore,
  readLastWrite,
  recordLastWrite,
  resolveSegmentTextMaterial,
  saveDraft,
  setDryRun,
  setForceWrite,
  setSegmentSpeed,
  setWriteContext,
  updateTextContent,
} from "./draft.js";
import type { Category, Namespace } from "./enums.js";
import type { AddAudioOptions, AddTextOptions, AddVideoOptions, CropRect, CutOptions } from "./factory.js";
import type { NestedTimelinesEvidence } from "./fixture.js";
import type { ImportPlan } from "./interchange.js";
import type { LexiconApplied } from "./lexicon.js";
import type { LintOptions } from "./lint.js";
import type { TextStylePreset } from "./preset.js";
import type { SegmentCue } from "./srt.js";
import {
  ACTIVE_TIMELINE_WINDOWS_ACTION,
  assertActiveTimelineUnchanged,
  defaultDraftsDir,
  diagnoseDraftStore,
  discoverDraftStore,
  draftProjectDir,
  editorProcesses,
  NESTED_TIMELINES_MODERN_ACTION,
  nestedTimelinesAction,
  nestedTimelinesWriteWarning,
  parseCandidate,
  planTimelineSync,
  setActiveTimelineSelection,
  timelineFromText,
} from "./store.js";
import { formatDuration, formatTime, parseTimeInput } from "./time.js";
import type { UserEnumEntry } from "./user-enums.js";
import { assessWriteSafety, detectVersion } from "./version.js";
import type { WikimediaAsset } from "./wikimedia.js";

export const COMMANDS = [
  "info",
  "version",
  "lint",
  "tracks",
  "segments",
  "texts",
  "set-text",
  "shift",
  "shift-all",
  "speed",
  "volume",
  "trim",
  "opacity",
  "export-srt",
  "export-ass",
  "export-timeline",
  "import-timeline",
  "materials",
  "segment",
  "material",
  "add-audio",
  "add-video",
  "add-text",
  "tts",
  "dub",
  "crop",
  "cut",
  "duplicate",
  "remove",
  "keyframe",
  "transition",
  "mask",
  "bg-blur",
  "text-style",
  "restyle",
  "text-anim",
  "image-anim",
  "add-sticker",
  "mix-mode",
  "audio-fade",
  "add-cover",
  "add-filter",
  "bubble-text",
  "add-effect",
  "save-template",
  "apply-template",
  "make-preset",
  "templates",
  "batch",
  "import-srt",
  "import-ass",
  "text-ranges",
  "caption",
  "translate",
  "migrate",
  "add-sfx",
  "chroma",
  "matting",
  "prune",
  "register",
  "rename",
  "relink",
  "replace-media",
  "timeline",
  "projects",
  "diff",
  "concat",
  "config",
  "describe",
  "completions",
  "enums",
  "catalogue",
  "harvest-enums",
  "doctor",
  "diagnose",
  "fixture",
  "sync-timelines",
  "restore",
  "serve",
  "decrypt",
  "export",
  "init",
  "quickstart",
  "compile",
  "render",
  "loudness",
  "detect-scenes",
  "detect-silence",
  "detect-retakes",
] as const;

const HELP = `capcut-cli -- fast edits to CapCut projects

Usage: capcut <command> <project> [options]
       capcut <command> --help    One command's usage, options and exit codes

  <project> = path to draft_content.json, draft_info.json, or their parent directory

Global flags:
  -H, --human     Human-readable table output (default: JSON)
  -v, --version   Print the installed CLI version
  -q, --quiet     No output on success, exit code only (write commands)
  --dry-run       Preview a mutating command: print the result (with
                  "dryRun":true) but leave the draft and its .bak untouched
  --active-timeline  Follow the validated Timelines/project.json pointer explicitly
                    on an unverified build; existing write guards still apply.
  --force-write   Override editor-running, changed-on-disk, and
                  version-boundary safety checks
  --jianying      Use JianYing enum namespace (default: CapCut) for
                  transition, mask, text-anim, image-anim, add-effect, enums

Overview (start here):
  info       <project>                          Project overview + material summary
  tracks     <project>                          List all tracks
  materials  <project>                          List all material types + counts
  materials  <project> --type <type>            List items of one material type
  version    <project>                          Detect CapCut/JianYing version + schema flags + support status
  lint       <project>                          Schema-aware checks (overlaps, line length, missing
             files, main-track gaps, media outside the draft folder).
             --frame-grid checks every segment boundary against draft fps;
             combine with --fix to snap start/end together.
             Options:
               --max-chars <n>     Caption line cap (default 42)
               --max-cue-secs <n>  Caption duration cap (default 7)
               --min-gap-ms <n>    Min gap between captions (default 0)
               --no-check-paths    Skip local-file existence checks
               --max-still-secs <n> Warn (still-too-long) on a still image
                                   that plays longer than n seconds
               --max-shot-secs <n> Warn (shot-too-long) on a video clip
                                   that plays longer than n seconds
               --min-silent-secs <n> Warn (silent-stretch) on every range of
                                   n seconds or more where nothing audible
                                   plays; a clip counts as silent only when
                                   the draft says so (volume 0, muted
                                   track, photo, sound separated)
               --fix               Auto-repair issues stamped fixable:true
                                   (cue-too-long, caption-overlap,
                                   caption-gap-too-small, line-too-long,
                                   main-track-gap, media-outside-draft).
                                   Never shrinks a caption below 100ms,
                                   never splits words, only closes a
                                   main-track gap when no other track has
                                   content at or after it, and stages
                                   external media into assets/ only when
                                   the source file still exists; instances
                                   it cannot repair are reported with
                                   fixable:false.
                                   Combine with --dry-run to preview.
             Exit codes: 0 clean · 1 warnings · 2 errors. Info-level issues
             (e.g. unknown-effect-slug, which store-downloaded effects from
             the CapCut app trigger legitimately) never affect the exit code.

Browse:
  segments   <project> [--track <type>]         List segments with timing
  texts      <project>                          List all text/subtitle content

Detail (drill into one item):
  segment    <project> <id>                     Full detail for one segment + its material
  material   <project> <id>                     Full detail for one material

Create:
  init       <name> [--template <dir>] [--drafts <dir>] [--ratio <r> | --width <px> --height <px>]
             Create a new empty draft from template. Defaults:
               --template   bundled minimal template (no external repo needed)
               --drafts     this OS's CapCut draft store (CAPCUT_DRAFT_DIR overrides;
                            run capcut doctor to see the detected paths)
               --ratio      canvas preset: 16:9 (template default, 1920x1080),
                            9:16 (1080x1920 portrait shorts), 1:1, 4:3, 3:4.
                            --width/--height set an exact canvas (label from the
                            matching preset, else "original"); both or neither.
  quickstart <name> [--video <f>] [--audio <f>] [--srt <f>] [--drafts <dir>] [--ratio <r>]
             One-command first draft: create + add one input + lint + print the
             exact "open in CapCut" step. The fastest path from a file to an
             editable project. Pass at least one of --video / --audio / --srt.
             Durations come from ffprobe when available (5s placeholder if not).
             --ratio / --width / --height set the canvas exactly as in init.
             Exit codes: 0 created & lint-clean · 2 created but lint errors
  compile    <spec.json> [--out <draftdir> | --into <project>] [--drafts <dir>] [--data <rows.jsonl|->]
             Build a whole draft from a declarative JSON spec (the inverse of
             describe). Times are in seconds. Media paths resolve relative to
             the spec file. Validates the full spec before writing anything.
             --data <rows.jsonl|->  Build ONE DRAFT PER JSONL ROW: {{key}}
             placeholders in the spec's string values (and so the draft name)
             are substituted from each row. Mirrors batch's per-line error
             contract: the first bad row aborts with its row number before
             any draft is written; --continue-on-error builds the rows that
             validate and exits 1 if any failed. Prints a summary JSON array
             (row, ok, name, draft_path | error). Each row names its own
             draft, so use --drafts (not --out) with --data.

Preview:
  loudness   <project> [--target <LUFS>] [--per-clip] [--max-gain-db <dB>] [--apply]
             [--tolerance <LU>] [--max-true-peak <dBTP>]
             Measure every audible clip with ffmpeg's EBU R128 meter (over the
             part of its media the timeline plays) and estimate the export's
             integrated loudness. A draft carries no master gain, so a quiet
             recording exports quiet. --target (e.g. -14 long-form, -11 shorts)
             adds the gain that reaches it, one gain for the whole mix (keeps
             the balance) or per clip with --per-clip; --apply writes it as
             segment volume. Boosts are capped at --max-gain-db (default 20).
             Delivery gate: --tolerance (needs --target) and --max-true-peak
             judge the mix after this run's gain with --apply, the mix as it
             stands without; a miss exits 1 with the reason on stderr, and
             the result's "gate" object says which check failed.
  render     <project> [--out <file.mp4>] [options]
             Render a low-res ffmpeg PROXY preview of the timeline so you can
             watch an edit without opening CapCut. Flattens the main video
             track (trim + per-segment speed) and mixes audio segments; it is
             NOT CapCut's final render (no multi-track compositing/effects).
             Options:
               --scale <f>        Proxy scale of canvas dims (default 0.5)
               --fps <n>          Output fps (default draft fps)
               --burn-captions    Draw text-track segments onto the video, each
                                  in its text material's font file when the
                                  draft names an existing .ttf/.otf/.ttc
                                  (else ffmpeg's default face); the result's
                                  caption_fonts counts both
               --soft-captions    Mux the text-track cues as a toggleable
                                  subtitle stream (mov_text) instead of, or
                                  as well as, burning them: the SRT is written
                                  next to the output (<preview>.srt — players
                                  auto-load it) and muxed as stream 0:s:0.
                                  Skipped with a note when the ffmpeg build
                                  has no mov_text encoder.
               --ffmpeg-cmd <p>   ffmpeg binary (default ffmpeg)
               --encoder <name>   Video encoder for -c:v (default libx264)
               --crf <0..51>      Constant quality (default 28)
               --video-bitrate <r> Target bitrate such as 2500k or 4M
               --audio-track <n>  Play this audio stream of each audio source
                                  (0-based; default the first; the result lists
                                  every source's stream count)
               --audio-channel <c> left, right, or mix: one channel of a stereo
                                  source, or both mixed, as mono
               --dry-run          Print the ffmpeg plan; do not execute

Analyze:
  detect-scenes <video> [--threshold <n>] [--min-gap <s>] [--limit <n>]
             Detect scene-change cut points in a raw video file (ffmpeg scene
             filter — deterministic, no draft needed). Prints each cut as
             seconds + hh:mm:ss.mmm + score, plus the resulting segment list
             in seconds AND microseconds (the draft-native unit), ready to
             seed a long-form-to-shorts split: feed the segments into
             "capcut compile" (one clip per segment) or "capcut cut".
             The final segment ends at the VIDEO stream's real duration
             (read via ffprobe), so it never overruns the video when a
             longer audio track pads the container; without ffprobe it
             falls back to the container duration and duration_source
             says so. Detection only — it never touches a draft. Options:
               --threshold <n>    Scene score a cut must exceed, 0..1 (default 0.4)
               --min-gap <s>      Merge cuts closer than <s> seconds, keeping
                                  the strongest (default 2)
               --limit <n>        Keep only the <n> strongest cuts
               --ffmpeg-cmd <p>   ffmpeg binary (default ffmpeg)
               --ffprobe-cmd <p>  ffprobe binary for the video-stream
                                  duration (default ffprobe)
               --json             Force JSON output (the default; overrides -H)
  detect-silence <media> [--threshold-db <dB>] [--min-silence <s>] [--pad <s>] [--limit <n>]
             Detect silence spans in an audio or video file (ffmpeg
             silencedetect — deterministic, no draft needed). Prints each
             silence span AND the complementary keep segments (the speech),
             both in seconds AND microseconds (the draft-native unit), ready
             to seed an auto-cut: feed the keep segments into "capcut
             compile" (one clip per segment) or "capcut cut" to drop the
             dead air. Keep segments span the CONTAINER duration (read via
             ffprobe; without ffprobe the report falls back to ffmpeg's
             stderr header and duration_source says so). A silence that runs
             to the end of the file stays open-ended (end null) when the
             duration is unknown. Detection only — it never touches a
             draft. Options:
               --threshold-db <dB> Noise floor in dBFS; audio at or below
                                  this level counts as silence (default -30)
               --min-silence <s>  Shortest silence to report, in seconds
                                  (default 0.5)
               --pad <s>          Margin in seconds kept around speech: each
                                  silence span is shrunk by this on both ends
                                  so cuts never clip a word mid-syllable
                                  (default 0.1)
               --limit <n>        Keep only the <n> longest silences
               --ffmpeg-cmd <p>   ffmpeg binary (default ffmpeg)
               --ffprobe-cmd <p>  ffprobe binary for the container duration
                                  (default ffprobe)
               --json             Force JSON output (the default; overrides -H)
  detect-retakes <project> [--track-name <s>] [--window <s>] [--similarity <0..1>] [--min-words <n>]
  detect-retakes --srt <file> [same options]
             Find repeated takes — the sentence the speaker fluffed and said
             again — from the draft's caption cues (every text track, or one
             --track-name) or an SRT file, without touching the draft. A pair
             is an earlier cue and a later cue whose normalised words are at
             least --similarity alike (2·LCS/(a+b), default 0.8), both at least
             --min-words long (default 4), the later one starting within
             --window seconds of the earlier one ending (default 60 — the
             guard against matching unrelated sentences half an hour apart).
             The LATER take is the keeper: each earlier cue's span is a cut,
             and the report lists cuts + the complementary keep spans in
             seconds AND microseconds, the detect-silence shape, ready for
             "capcut cut" / "capcut compile". --json forces JSON over -H.

Add:
  add-audio  <project> <file-or-wikimedia-url> <start> <duration> [options]
             Add an audio segment (VO, music, SFX). URLs to wikipedia.org /
             commons.wikimedia.org / upload.wikimedia.org are resolved via
             the Commons imageinfo API, license-checked, then downloaded to
             assets/audio/wikimedia/. Options:
               --volume <n>       Volume 0.0-1.0 (default: 1.0)
               --track-name <s>   Track name (default: "audio")
               --force-license    Bypass refusal on restrictive/unknown license

  add-video  <project> <file-or-wikimedia-url> <start> <duration> [options]
             Add a video or image segment. Accepts Wikimedia URLs (same as
             add-audio). Type auto-detected from extension.
             Options:
               --track-name <s>   Track name (default: "video")
               --width <n>        Source width in px (default: auto-probed via
                                  ffprobe, else 1920)
               --height <n>       Source height in px (default: auto-probed via
                                  ffprobe, else 1080)
               --force-license    Bypass refusal on restrictive/unknown license

  add-text   <project> <start> <duration> <text> [options]
             Add a text segment. Options:
               --font-size <n>    Font size (default: 15)
               --color <hex>      Text color (default: #FFFFFF)
               --align <0|1|2>    Left/center/right (default: 1)
               --x <n> --y <n>    Position (-1 to 1, default: 0,0)
               --track-name <s>   Track name (default: "text")
               --preset <file>    Apply a make-preset style preset; explicit
                                  flags override preset values

  tts        <project> [start] [duration] (--text <s> | --text-file <f>) --tts-cmd <template>
             Synthesize a voiceover with a local TTS tool and add it as an
             audio segment (synthesized into assets/audio/, duration via
             ffprobe unless [duration] is passed). The template runs WITHOUT
             a shell: {out} (required) is replaced with the .wav path the
             tool must write, {text} with the text as ONE argument — no
             {text} means the text is piped to stdin. Examples:
               --tts-cmd 'piper --model en_US-amy-medium --output_file {out}'
               --tts-cmd 'say -o {out} {text}'          (macOS)
               --tts-cmd 'espeak-ng -w {out} {text}'
             Options:
               --lexicon <file>   Pronunciation rules {"rules":[{"text","say",
                                  "case_sensitive"?}]} applied to the spoken
                                  text only (longest match, word boundaries)
               --volume <n>       Volume 0.0-1.0 (default: 1.0)
               --track-name <s>   Track name (default: "audio")

  dub        <project> <subtitles.srt|.vtt> --tts-cmd <template>
             Dub a subtitle track: one clip per cue, synthesized with the
             same --tts-cmd template as tts (once per cue, markup removed),
             placed at the cue's start for the length ffprobe measures. A
             clip that runs into the next cue or into a segment already on
             the track is refused and nothing is written. Options:
               --trim-overlap     Cut such a clip where the next one starts
               --lexicon <file>   Pronunciation rules, as for tts
               --volume <n>       Volume 0.0-1.0 (default: 1.0)
               --track-name <s>   Track name (default: "dub")

Edit:
  set-text   <project> <id> <text>              Change text content
  shift      <project> <id> <offset>            Shift segment timing (e.g. +0.5s, -1s)
  shift-all  <project> <offset> [--track <type>] [--from <time>]
                                               Shift all segments, optionally
                                               only from an exact boundary
  speed      <project> <id> <multiplier>        Set playback speed
  volume     <project> <id> <level>             Set volume (0.0-1.0)
  trim       <project> <id> <start> <duration>  Trim segment (times in seconds)
  opacity    <project> <id> <alpha>             Set opacity (0.0-1.0)
  crop       <project> <segment-id> [options]   Read or set the source-material crop
             No flags: read-only — print the material's crop struct as JSON
             (plus source width/height when stored) and write nothing.
             Options:
               --ratio <r>        free|1:1|16:9|9:16|4:3|3:4 — centered maximal
                                  crop of that aspect against the source
                                  width/height stored in the draft (errors if
                                  the dims are missing/zero: pass --rect)
               --rect <x,y,w,h>   Explicit normalized rect, 0..1 fractions of
                                  the source frame; overrides --ratio
               --reset            Restore the full frame
             When the material carries a crop_ratio field it is stamped
             "free" (CapCut's preset enum values are not published), so the
             app recomputes from the corner points.
  duplicate  <project> <segment-id> [--track <track-name> | --new-track]
             Duplicate a segment at the SAME timeline position/duration onto a
             track that renders ABOVE the source (the PIP local-retouch flow
             from issue #44: copy the clip above itself, then mask the copy).
             Default and --new-track: a fresh same-type track directly above
             the source. --track <track-name>: use that existing same-type
             track; exits 1 when the target range is occupied there. The media
             file on disk stays shared, but the material entry and every
             per-segment companion (speed, canvas, mask, ...) are cloned with
             fresh ids, so edits like crop/mix-mode on the copy never touch
             the source segment.
  remove     <project> <segment-id> [--keep-track] [--keep-materials] [--ripple] [--ripple-captions]
             Delete a segment in place. A track left empty by the removal is
             dropped too (--keep-track keeps it). Materials no surviving
             segment references are swept in the same pass prune runs —
             including materials that were already orphaned (--keep-materials
             skips the sweep). Recomputes the project duration to the max
             remaining segment end across all tracks. --ripple closes the
             removed span across every track and refuses crossing segments.
             Add --ripple-captions to trim/drop static caption timing; media
             crossings remain refused and surviving caption text stays whole.
             Undo with restore.
  export-srt <project> [options]                Export subtitles to SRT/WebVTT
  export-ass <project> [--karaoke] [--out <f.ass>]  Export styled subtitles as ASS
  export-timeline <project> [--out <f.otio>] [--captions markers]  Export the cut as OpenTimelineIO for an NLE
  import-timeline <f.otio> (--out <dir> | --into <project>)  Import an OpenTimelineIO cut
  batch      <project>                          Run multiple edits from stdin (JSONL)
  restore    <project> [--step N | --list]      Undo writes (latest .bak, or N writes back; --list history)

Maintenance & inspection:
  harvest-enums <project> [--apply] [--catalogue <path>]
             Learn store resource ids from an app-authored draft into the
             per-user catalogue (~/.config/capcut-cli/user-enums.json):
             harvested ids stop lint-flagging as unknown, and named effects/
             filters/transitions/masks/sfx become writable slugs. Plan by
             default; --apply writes the catalogue (never the draft).
             --sync (instead of <project>) sweeps every draft the projects
             listing can see ([--drafts <dir>]) into one merged write;
             unreadable drafts are skipped with a note, never fatal.
             --add <kind> <slug> <resource-id> [--effect-id <id>] registers
             one entry by hand when its witness draft is gone. Writable
             kinds only — animations/bubbles/fonts stay id-only because a
             draft cannot disambiguate them; duplicate ids are refused,
             naming the entry that already owns them.
  prune      <project>                          Remove materials no segment references
  register   <project-dir> [--apply] [--materials] [--drafts <dir>]  Repair an EXISTING draft's
             registration metadata so the CapCut app lists it again (init only
             registers drafts it creates): recreates a missing/corrupt
             draft_meta_info.json sidecar and inserts/updates the draft's entry
             in the store's root_meta_info.json. id/name/duration derive from
             draft_content.json, which is never written. Prints the per-target
             plan (needs_repair + detail) by default; --apply writes atomically
             with a .bak per file modified and no-ops (applied: []) when the
             draft is already registered. A draft that does not live inside a
             known store root (parent with root_meta_info.json, a managed
             com.lveditor.draft path, or --drafts <dir>) is reported explicitly
             and nothing is written. Refuses to write while the editor is
             running unless --force-write. Exits 2 on --apply when a target
             stays blocked (unknown store root, unreadable root_meta_info.json).
             --materials additionally registers the timeline's local media in
             the sidecar's draft_materials (the list CapCut 9.1 reads to decide
             what is imported — empty, it shows every clip as "file
             inaccessible" and asks to relink, pyCapCut#13). One entry per
             distinct file, appended to the type-0 group; existing entries are
             preserved, re-runs are no-ops, and the write folds into the same
             sidecar write (one .bak). Entry shape per pyCapCut PR #14 — see
             docs/draft-schema/00-overview.md for what is measured vs inferred.
  rename     <project> <new-name> [--drafts <dir>]  Rename a draft after
             creation: the draft folder on disk, plus draft_name and every
             self-referential path field in draft_meta_info.json and in the
             draft's entry in the store's root_meta_info.json — one
             transaction (a failed step restores the rewritten files and puts
             the folder back), same atomic writes as register with a .bak per
             rewritten file. Refuses when the target folder already exists,
             when a metadata file exists but does not parse (repair with
             register --apply first), and while the editor is running unless
             --force-write. A missing sidecar/index entry is reported and the
             folder is renamed anyway (register --apply recreates them).
             Timeline files are never touched; media references under the old
             folder path are counted (stale_media_refs) with the exact relink
             repair command printed. --dry-run previews.
  relink     <project> --dir <d> | --from <p> --to <q>  Repair broken media paths
  replace-media <project> <segment-id> <new-file> [--retime]
             Swap a segment's source clip (placeholder > final render) while
             keeping its timeline position, timing, effects, and keyframes.
             Refreshes duration/dimensions via ffprobe. --retime fits the
             segment to the new clip; default preserves the original in/out.
  timeline   <project> [--cols N]               Show track/segment layout (JSON, or -H ASCII bars)
  projects   [query] [--drafts <dir>] [--names] List CapCut/JianYing draft folders on disk
  diff       <projectA> <projectB>             Compare two drafts (added/removed/changed)
             --since-write: compare <projectA> with what capcut-cli last wrote
             to it, to see what the app changed after opening or saving it.
  concat     <projectA> <draftB> [--out <p>]   Append draftB onto projectA's timeline (id-safe)
  config                                       Show resolved .capcutrc + effective defaults
  describe [--compact] [--command <name>]        Emit command contracts or a compact discovery index
  diagnose   <project> [--bundle <report.json>] Inspect canonical draft files and divergence
  fixture    <project> --out <dir>              Build a shareable, redacted compatibility bundle
             (timeline JSON only, no media; home paths + emails redacted) to
             attach to a version-support issue like #35. --anonymize also
             replaces media names, folder names, the project name and texts.
  sync-timelines <project-dir> [--apply]        Reconcile timeline mirrors (template-2.tmp,
             draft_info.json) that drifted from draft_content.json, so a CLI
             edit is honored by CapCut >= 8.7 (issue #35). Prints the plan
             (with each file's mtime) by default; --apply rewrites ONLY the
             drifted mirrors — draft_content.json and in-sync mirrors are
             never touched — with a .bak per file written. Refuses to write
             while the editor is running, or when draft_content.json is older
             than a drifted mirror (the app may have saved newer edits there),
             unless --force-write. Accepts the project directory or its
             draft_content.json path. Exits 2 when a mirror exists that the
             CLI cannot reconcile (binary/encrypted template-2.tmp).

Animate:
  keyframe   <project> <id> <property> <time> <value> [--easing <name>]
             Add a keyframe to a segment. Single-shot.
  keyframe   <project> <id> --batch [--easing <name>]
             Read JSONL from stdin; each line = {"property","time","value"}
             plus optional "easing" overriding --easing per line.
             Properties: position_x, position_y, rotation, scale_x, scale_y,
                         uniform_scale, alpha, saturation, contrast, brightness, volume
             Aliases:    scale=uniform_scale, x=position_x, y=position_y,
                         opacity=alpha (the IR names agent pipelines use; stored
                         under the canonical name, also accepted by compile)
             Values: "1.5", "50%" (alpha/volume), "45deg" (rotation),
                     "+0.5"/"-0.3" (saturation/contrast/brightness)
             Easing: linear (default), ease-in, ease-out, ease-in-out — written
                     as CapCut bezier handles (ease-out = the UI's "Cubic Out").
                     hold = a step: CapCut always interpolates, so the value is
                     held by a helper keyframe one frame before the NEXT
                     keyframe on that property (the ramp happens inside one
                     frame). Needs a later keyframe; warns otherwise. Reported
                     as hold_keyframes.
                     Easing needs an adjacent keyframe on the same property: a
                     lone eased keyframe stays linear (warns) and picks up the
                     curve when its pair is added with an easing. A linear
                     insert between eased keyframes resets the neighbours'
                     facing handles, so both new sub-segments render linear.

  transition <project> <id> <slug> [--duration <s>]
             Attach a transition to a video/image segment. Slug examples:
               dissolve, rgb-glitch, radial-blur, horizontal-blur, twinkle-zoom,
               urban-glitch, shake-3, vertical-blur-ii
  mask       <project> <id> <slug> [options]  |  <project> <id> --off
             Attach/remove a mask. Slugs: linear, mirror, circle, rectangle,
             heart, star. Options: --center-x --center-y --size --rotation
             --feather --invert --rect-width --round-corner (rect only).
  bg-blur    <project> <id> <1|2|3|4>  |  <project> <id> --off
             Set background blur level (0.0625 / 0.375 / 0.75 / 1.0).
  text-style <project> <id> [options]
             Rich text styling on an existing text segment. Options:
               --alpha --vertical --fixed-width --fixed-height
               --shadow --shadow-alpha --shadow-angle --shadow-color
               --shadow-distance --shadow-smoothing
               --border-width --border-color --border-alpha
               --bg-color --bg-alpha --bg-style --bg-round-radius
               --bg-width --bg-height --bg-h-offset --bg-v-offset
               --preset <file>  Apply a make-preset style preset; explicit
                                flags override preset values
  restyle    <project> --preset <file> [--track-name <name>] [options]
             Apply one preset atomically to every text segment, or only the
             named caption track. Explicit style flags override the preset.
  text-ranges <project> <id> --styles @path.json  |  --styles '<inline-json>'
             Multi-colour text — write multiple styles to one text segment.
             JSON array of { "start": int, "end": int,
               "font_color":"#RRGGBB", "font_size":18, "font_alpha":1,
               "bold":true, "italic":true, "underline":true }.
             start/end are JS string code-unit indices (char-level for BMP).
             Gaps are auto-filled with the baseline style.
  text-anim  <project> <id> [--intro <slug>] [--outro <slug>]
                          [--intro-duration <s>] [--outro-duration <s>]
             Slugs: fade-in, fade-out, typewriter, pop-up, throw-out,
                    blur-text-in, zoom-in-text.
  image-anim <project> <id> [--intro <slug>] [--outro <slug>] [--combo <slug>]
                          [--intro-duration <s>] [--outro-duration <s>]
                          [--combo-duration <s>]
             Video/image intro/outro/combo animations. Slugs:
               fade-in, flash-in, pulsing-zooms, scroll-up, stripe-merge,
               zoom-out (intros); fade-out, blur-out, smoke (outros).

Tracks (Phase 2):
  bubble-text <project> <text-segment-id> --bubble <slug>
             Apply a speech-bubble shape to an existing text segment. Writes
             a materials.filters[] entry (type:text_shape) referenced from
             the segment, plus stamps bubble_effect_id / bubble_resource_id
             on the text material. Slugs: rectangle, rounded, cloud, oval,
             star, heart, burst (or pass --effect-id / --resource-id
             explicitly from your own CapCut draft).
             Discovery: capcut enums --bubbles
  add-filter <project> <slug-or-name> (<start> <duration> | --full) [options]
             Colour filter on a dedicated filter track. Slugs (capcut):
               vintage, warm, cool, bw, sepia, vivid, contrast, faded,
               dramatic, soft (+ enums --filters --jianying for 468 more).
             Options:
               --track-name <s>      Filter track name (default: "filter")
               --jianying            Use the JianYing namespace
               --resource-id <id>    Raw catalogue resource ID (skips slug
                                     lookup; wins over a matching slug). The
                                     <slug-or-name> positional becomes the
                                     display name. CapCut must have the
                                     resource in its store cache.
               --effect-id <id>      Raw effect ID (defaults to --resource-id;
                                     requires --resource-id)
               --intensity <n>       Filter strength 0-1 (default 1)
               --full                Whole timeline (start 0, duration = draft
                                     duration); wins over <start> <duration>
  add-cover  <project> <image-path> [--time <ms>]
             Set the draft's cover frame (thumbnail) to an image. Writes a
             cover object on the draft root with {path, type, time, time_ms,
             custom_cover_id}. CapCut/JianYing re-renders the thumbnail on
             next open. --time defaults to 0 (start of timeline).
  audio-fade <project> <segment-id> [--in <sec>] [--fade-out <sec>]
             Apply audio fade-in / fade-out on an audio segment. Writes
             a materials.audio_fades[] entry referenced from the segment.
             At least one of --in or --fade-out (>0) is required.
             Note: --out is the global output-path flag; use --fade-out here.
  mix-mode   <project> <segment-id> <mode>
             Set blend mode on a video segment. Modes: normal, multiply,
             screen, overlay, soft-light, hard-light, color-dodge, color-burn,
             darken, lighten, difference, exclusion.
  add-sticker <project> <resource-id> <start> <duration> [options]
             Creates a sticker segment on a sticker track. Options:
               --x <n> --y <n>       Position (-1 to 1)
               --scale <n>           Uniform scale (default 1)
               --rotation <deg>      Clockwise rotation
               --track-name <s>      Sticker track name (default: "sticker")
  add-effect <project> <slug-or-name> (<start> <duration> | --full) [options]
             Scene/character effect on an effect track. Slugs:
               shake, vhs, cinematic, light-leak, film-grain, chromatic,
               vignette.
             Options:
               --params <json-array> Effect parameters (0-100 each)
               --track-name <s>      Effect track name (default: "effect")
               --resource-id <id>    Raw catalogue resource ID (skips slug
                                     lookup; wins over a matching slug; raw
                                     ids are scene effects). The <slug-or-name>
                                     positional becomes the display name.
                                     CapCut must have the resource in its
                                     store cache.
               --effect-id <id>      Raw effect ID (defaults to --resource-id;
                                     requires --resource-id)
               --intensity <n>       Effect strength 0-1 (default 1)
               --full                Whole timeline (start 0, duration = draft
                                     duration); wins over <start> <duration>
               --bind <segment-id>   Experimental: attach the effect to one
                                     segment instead of the whole frame

Templates:
  save-template <project> <id> <name> --out <path>
             Extract any segment as a reusable template (text, sticker, video, audio)
  apply-template <project> <template.json> <start> <duration> [text override]
             Stamp a template into a project at the given time
             Options: --x <n> --y <n> (override position)
  make-preset <project> <text-segment-id> --out <preset.json>
             Extract the text styling of a segment as a reusable preset
             (font, colors, shadow/border/background box, alignment/position,
             bubble, text ranges). Apply with --preset on add-text,
             text-style, or caption; explicit CLI flags override preset
             values (including per-range colours/sizes for the span they
             cover). A preset applies in full: a preset WITHOUT text ranges
             resets the target to one uniform style, clearing any existing
             karaoke/highlight ranges. Honors --dry-run (no file written).
  templates
             Show available templates in the template library.
             Use -H for a table.

Project:
  cut        <project> <start> <end> --out <path>
             Extract a time range into a new project (long-form → short)

Discovery (Phase 3):
  enums      --transitions | --masks | --image-intros | --image-outros |
             --image-combos | --text-intros | --text-outros |
             --text-loop-anims | --scene-effects | --character-effects |
             --audio-effects | --fonts
             List valid enum slugs (CapCut namespace by default).
             Add --jianying to switch namespace. Use -H for a table.

Caption (v0.4 — real subtitle objects, fixes import-srt mimicry):
  caption    <project> --audio <path> [options]
  caption    <project> --from-segment <id> [options]
  caption    <project> --words <file.json|-> [options]
             Auto-caption via whisper; emits real CapCut subtitle-track objects.
             --words takes word timings from any external aligner instead
             (Whisper / whisper.cpp JSON with segments[].words[], WhisperX
             word_segments[], or a plain [{word|text|char, start, end}] array
             in seconds, start_ms/end_ms or start_time/end_time keys — e.g.
             Qwen3-ForcedAligner's per-character Chinese output) and does not
             need Whisper installed. Times are timeline positions, as with
             --audio. Entries without timing are skipped (words_skipped);
             end<start or out-of-order entries are refused. Not combinable
             with --audio/--from-segment/--audio-stream/--whisper-*.
             Options:
               --cloud              Experimental, unofficial: upload the audio to
                                    ByteDance's CapCut servers and transcribe it
                                    there instead of with local Whisper (needs ffprobe)
               --translate <lang>   Experimental, unofficial: send the caption text to
                                    ByteDance's CapCut servers and translate it there,
                                    word timings kept (nothing is sent under --dry-run)
               --whisper-cmd <cmd>  Path to whisper binary (default: "whisper")
               --whisper-model <m>  Model name (default: "base")
               --audio-stream <n>   Zero-based audio stream in the input
               --ffmpeg-cmd <cmd>   ffmpeg used to extract --audio-stream and
                                    to measure caption coverage
               --min-uncaptioned <secs>
                                    Shortest stretch of speech without a cue
                                    the coverage check reports (default 1.5)
               --no-coverage        Skip the coverage check. By default, after
                                    transcribing, ffmpeg measures the speech in
                                    the audio (silencedetect) and the result's
                                    "coverage" block lists the speech no cue
                                    covers; any found prints one
                                    [uncaptioned-speech] warning on stderr.
                                    Without ffmpeg it is skipped, never fatal.
               --no-cache           Transcribe again even when the transcript
                                    cache holds this audio. By default the raw
                                    transcription is cached (keyed by the audio
                                    bytes, engine, whisper command, model,
                                    language and word-timing mode), so a run
                                    that only changes styling, grouping,
                                    --script or --translate does not transcribe
                                    (or, with --cloud, upload) again; the result
                                    says transcript_cache hit|miss|off. Cache
                                    dir: CAPCUT_CLI_CACHE_DIR, else
                                    $XDG_CACHE_HOME/capcut-cli/transcripts, else
                                    ~/.cache/capcut-cli/transcripts
                                    (%LOCALAPPDATA%\\capcut-cli\\cache\\transcripts
                                    on Windows). --dry-run never writes it.
               --language <code>    ISO code or "auto" (default)
               --track-name <s>     Caption track name (default: "captions")
               --style-ref <seg-id> Mirror styling from existing text segment
               --preset <file>      Base style from a make-preset file
                                    (same coverage as --style-ref)
               --highlight-words <w1,w2,...|@file>
                                    Emphasize these words in every cue
                                    (case-insensitive whole-word match;
                                    @file = one word/phrase per line)
               --keyword-color <#RRGGBB>
                                    Emphasis colour (default #FFD700, the
                                    same gold --karaoke uses)
               --keyword-size <n>   Emphasis size as a multiplier on the
                                    cue's base font size (default 1.2)
               --color-cycle <#hex1,#hex2,...>
                                    Rotate the BASE text colour per cue in
                                    list order (independent of emphasis)
               --script <file>      The known transcript: whisper's word timing
                                    is kept, the script's wording (names, terms,
                                    punctuation) replaces what it heard. Each
                                    non-empty script line is one cue (split at
                                    --max-chars, default 42); with --karaoke the
                                    timed script words group as usual. The
                                    result's "script" block reports matched /
                                    substituted / inserted words; below 50%
                                    matched it warns that the script probably
                                    belongs to other audio.
               --min-script-match <0..1>
                                    Refuse before writing when the script's
                                    exact-token match ratio is below this floor
               --word-reveal       Progressive one-word-at-a-time captions
             Precedence: --color-cycle wins over the style-ref/preset base
             colour per cue; keyword emphasis sits on top of base/karaoke
             styling and overrides the matched words' colour/size; with
             --karaoke, karaoke ranges are built first and keyword matches
             override those words.

Translate (v0.4 — multi-language draft clone):
  translate  <project> --to <lang> --out <path> [options]
             Translate every text segment via Anthropic API or CapCut cloud, write a new draft.
             Options:
               --cloud              Experimental, unofficial: send the text to ByteDance's
                                    CapCut servers and translate it there (no API key)
               --from <lang>        Source language (default: "auto")
               --api-key <key>      Override ANTHROPIC_API_KEY env var
               --model <id>         Model (default: claude-haiku-5-5)
               --dry-run            List what would be translated, no API call

Migrate (v0.4 — survive JianYing/CapCut version jumps):
  migrate    <project> --from <ver> --to <ver>
             Apply known schema migrations. Implemented: mask <-> common_masks
             across the JianYing 5.9 / CapCut 9.6 boundary, consolidating the
             CapCut-variant common_mask[] into the target array too.

Sound effects + chroma (v0.5):
  add-sfx    <project> <slug> <start> <duration> [options]
             First-class SFX on a dedicated track. Slugs: capcut enums --audio-effects
             Options: --track-name --volume
  chroma     <project> <id> --color <#RRGGBB> [--intensity N]
  chroma     <project> <id> --off
             Apply chroma key (green-screen) to a video segment.
             --intensity: how aggressively to key out the color (0-1, default 0.5).
  matting    <project> <id> [--off]
             Smart matting ("Remove background" / 智能抠像) on a video or photo
             segment: writes flag 3 (smart portrait matting) on the segment's
             VIDEO MATERIAL — the app computes the cutout itself on next open.
             --off writes the documented flag-0 object. Per material: segments
             sharing the material (reported as shared_segments) change too.

Render queue (v0.4 — experimental):
  export     <drafts-dir> --batch [options]
             EXPERIMENTAL UI-automated render queue. macOS only currently.
             Options: --dry-run, --app capcut|jianying

Encryption (v0.6 — detection scaffold):
  decrypt    <project>
             Detect JianYing 6.0+ encryption and report next steps.
             (Decryption algorithm not bundled; clear error UX + workaround docs.)
  doctor     [--drafts <dir>]
             Check the environment, not a draft: Node version, whisper binary
             (for caption), ANTHROPIC_API_KEY (for translate), and the default
             CapCut/JianYing project directory — plus what that folder holds
             (readable / markerless / encrypted / unreadable projects), so a
             JianYing 6.0+ store is named before a command fails on it.
             --drafts inspects one folder instead. Exit 1 only on hard failures.

Stateless queue runner (v0.5):
  serve      [--queue <path>] [--fail-fast]
             Read {cmd, project, args} JSONL from stdin or --queue, dispatch
             each to the CLI, write JSONL results. No daemon, no port, no state.

Subtitles (Phase 3):
  import-ass <project> <ass-path-or--> [options]
             Parse an ASS / SSA file ([Events] section, Dialogue lines)
             and create one text segment per cue. Inline bold/italic/
             underline/colour/size overrides ({\\b1}, {\\i1}, {\\c&HBBGGRR&},
             {\\fs20}) become per-range styles on the segment (the ranges
             text-ranges writes); the cue's [V4+ Styles] line seeds font
             size, colour, and alignment where no flag overrides them.
             Other override codes ({\\an8}, \\pos, \\k, ...) are stripped
             from the displayed text as before.
             Same flags as import-srt below.
  import-srt <project> <srt-or-vtt-path-or--> [options]
             Parse an SRT or WebVTT file (told apart by the WEBVTT header)
             and create one text segment per cue.
             Options:
               --track-name <s>      Text track (default: "subtitle")
               --time-offset <s>     Shift all cue timings (e.g. +0.5s)
               --style-ref <seg-id>  Copy styling from an existing text segment
               --font-size --color --align --x --y
               --alpha --vertical --shadow --shadow-color --shadow-distance
               --border-width --border-color --border-alpha
               --bg-color --bg-alpha --bg-style --bg-round-radius --bg-h-offset
               --highlight-words <w1,w2,...|@file>
                                     Emphasize these words in every cue
                                     (case-insensitive whole-word match;
                                     @file = one word/phrase per line)
               --keyword-color <#RRGGBB>
                                     Emphasis colour (default #FFD700, the
                                     same gold caption --karaoke uses)
               --keyword-size <n>    Emphasis size as a multiplier on the
                                     cue's base font size (default 1.2)
               --color-cycle <#hex1,#hex2,...>
                                     Rotate the BASE text colour per cue in
                                     list order (independent of emphasis)
             Precedence: --color sets the base colour for all cues unless
             --color-cycle is given (then the cycle wins per cue); keyword
             emphasis sits on top of the base styling and overrides the
             matched words' colour/size.
  export-srt <project> [options]
             Export subtitles to stdout.
             Options:
               --granularity <line|word>  One cue per caption (default: line)
                                          or per word (karaoke).
               --format <srt|vtt>         SRT (default) or WebVTT. WebVTT word
                                          cues use inline <timestamps>; WebVTT
                                          cue text escapes & < > as entities.
             Word timings are real where the draft stores them (caption
             --karaoke word segments); elsewhere they are interpolated within
             each cue, weighted by word character length.
  export-ass <project> [options]
             Export subtitles as styled ASS (stdout, or --out): PlayRes from
             the draft canvas, one [V4+ Styles] line per distinct text
             styling (font size/colour, bold/italic, alignment, border/
             shadow/background where mappable), one Dialogue per segment.
             Multi-range styling (text-ranges, --highlight-words) survives
             as inline override tags ({\\b1}, {\\c&HBBGGRR&}, {\\fs<n>}).
             Options:
               --karaoke      Emit {\\k} word timing per Dialogue. Word
                              timings follow export-srt --granularity word:
                              real where stored, else interpolated. The
                              highlight colour becomes PrimaryColour, the
                              base colour SecondaryColour.
               --out <f.ass>  Write to a file and print a JSON summary.
  export-timeline <project> [--out <file.otio>] [--captions markers]
             Export video/audio tracks as OpenTimelineIO JSON (stdout, or
             --out): clip order, trims, gaps, and speed (LinearTimeWarp) —
             the exit ramp when an app build rejects the draft. DaVinci
             Resolve imports .otio natively. Text tracks are skipped with a
             pointer to export-srt — OTIO has no title schema — unless
             --captions markers: then every caption cue travels as a timeline
             marker on the Stack (name = cue text, marked_range = cue timing,
             metadata.capcut.kind = "caption"), which Resolve/Premiere import
             as timeline markers and import-timeline turns back into the text
             track. Default "skip" keeps today's output byte-identical.
  import-timeline <file.otio> (--out <new-project> | --into <project>)
             The inverse of export-timeline: read OpenTimelineIO JSON (the
             schema set export-timeline emits, and the newer Clip.2) and
             build the cut as a draft.
             Clips become video/audio segments with their source ranges, gaps
             become timeline offsets, LinearTimeWarp becomes segment speed.
             Timeline markers that export-timeline --captions markers wrote
             (metadata.capcut.kind = "caption") become text segments again on
             the recorded track name; other timeline markers are reported.
             Media that exists on disk is staged into assets/ (the add-video
             copy); missing media becomes a placeholder material to swap with
             replace-media. Unsupported OTIO features are reported in the
             JSON result (skipped), never silently dropped.
             --out <new-project>   Build a fresh draft directory at this path
                                   [--template <dir> overrides the template]
             --into <project>      Append onto an existing draft as NEW
                                   tracks (existing segments are never
                                   touched or overlapped)

Navigation: info → tracks/materials → segments → segment <id>
            info → materials --type X → material <id>
Time formats: 1.5s, 500ms, 1:30, +0.5s, -200ms
IDs: first 6+ chars of segment/material ID (prefix match)

Full viral-shorts pipeline (Claude skill + hooks + templates):
  https://renezander.gumroad.com/l/viral-youtube-shorts-blueprint
Guides & docs:  https://renezander.com/guides/capcut-automation
Sponsor:        https://github.com/sponsors/renezander030
Hire me:        https://renezander.com/contact`;

// --- Flag parsing ---

interface Flags {
  human: boolean;
  quiet: boolean;
  batch: boolean;
  like?: string;
  fromStore?: boolean;
  fromTime?: string;
  renderStart?: string;
  renderEnd?: string;
  ripple?: boolean;
  rippleCaptions?: boolean;
  track?: string;
  out?: string;
  fontSize?: number;
  color?: string;
  align?: number;
  x?: number;
  y?: number;
  trackName?: string;
  width?: number;
  height?: number;
  volume?: number;
  template?: string;
  drafts?: string;
  // sync-timelines
  nested?: boolean;
  // register
  materials?: boolean;
  // export-timeline
  captions?: string;
  // caption --script
  script?: string;
  wordReveal?: boolean;
  minScriptMatch?: number;
  // caption coverage check + transcript cache
  noCoverage?: boolean;
  minUncaptioned?: number;
  noCache?: boolean;
  // detect-retakes
  window?: number;
  similarity?: number;
  minWords?: number;
  // render
  softCaptions?: boolean;
  // lint
  pip?: boolean;
  frameGrid?: boolean;
  // catalogue
  kind?: string;
  // import-srt / import-ass
  cloneStyle?: boolean;
  // relink
  stage?: boolean;
  // keyframe
  easing?: string;
  // Phase 1 decorators
  duration?: string;
  off?: boolean;
  centerX?: number;
  centerY?: number;
  size?: number;
  rotation?: number;
  feather?: number;
  invert?: boolean;
  rectWidth?: number;
  roundCorner?: number;
  maskField?: "masks" | "common_mask" | "common_masks";
  catalogue?: string;
  // text-style
  alpha?: number;
  vertical?: boolean;
  fixedWidth?: number;
  fixedHeight?: number;
  shadow?: boolean;
  shadowNo?: boolean;
  shadowAlpha?: number;
  shadowAngle?: number;
  shadowColor?: string;
  shadowDistance?: number;
  shadowSmoothing?: number;
  borderWidth?: number;
  borderColor?: string;
  borderAlpha?: number;
  bgColor?: string;
  bgAlpha?: number;
  bgStyle?: number;
  bgRoundRadius?: number;
  bgWidth?: number;
  bgHeight?: number;
  bgHOffset?: number;
  bgVOffset?: number;
  // audio-fade
  fadeIn?: string;
  fadeOut?: string;
  // add-cover
  time?: string;
  // bubble-text
  bubble?: string;
  effectId?: string;
  bubbles?: boolean;
  // text-anim / image-anim
  intro?: string;
  outro?: string;
  combo?: string;
  introDuration?: string;
  outroDuration?: string;
  comboDuration?: string;
  // sticker
  scale?: number;
  resourceId?: string;
  // effect
  params?: string;
  bind?: string;
  // add-filter / add-effect whole-timeline range
  full?: boolean;
  // enums
  enumCategory?: Category;
  jianying?: boolean;
  // import-srt
  encoding?: string;
  styleRef?: string;
  timeOffset?: string;
  // text-ranges
  styles?: string;
  // make-preset / --preset
  preset?: string;
  // wikimedia
  forceLicense?: boolean;
  // lint
  maxChars?: number;
  maxCueSecs?: number;
  minGapMs?: number;
  noCheckPaths?: boolean;
  fix?: boolean;
  maxStillSecs?: number;
  maxShotSecs?: number;
  minSilentSecs?: number;
  // caption
  audio?: string;
  /** caption --words: word timings from an external aligner (path or "-"). */
  words?: string;
  audioStream?: number;
  fromSegment?: string;
  cloud?: boolean;
  translate?: string;
  whisperCmd?: string;
  whisperEngine?: "auto" | "openai" | "whisper-cpp" | "faster-whisper";
  whisperModel?: string;
  language?: string;
  karaoke?: boolean;
  maxWords?: number;
  maxGapMs?: number;
  // caption / import-srt keyword emphasis + colour cycling
  highlightWords?: string;
  keywordColor?: string;
  keywordSize?: number;
  colorCycle?: string;
  speakerStyles?: string;
  noProbe?: boolean;
  trimOverlap?: boolean;
  ffprobeCmd?: string;
  // tts
  text?: string;
  textFile?: string;
  ttsCmd?: string;
  lexicon?: string;
  normalizeNumbers?: string;
  // export-srt
  granularity?: "line" | "word";
  format?: "srt" | "vtt";
  // quickstart
  video?: string;
  srt?: string;
  // replace-media
  retime?: boolean;
  // translate
  to?: string;
  from?: string;
  apiKey?: string;
  model?: string;
  dryRun?: boolean;
  // migrate
  // (uses --from / --to from translate)
  // chroma
  intensity?: number;
  // export
  app?: string;
  // serve
  queue?: string;
  failFast?: boolean;
  workers?: number;
  retries?: number;
  timeoutMs?: number;
  backoffMs?: number;
  maxBufferMb?: number;
  version?: boolean;
  describeCompact?: boolean;
  describeCommands?: string[];
  // relink / projects / timeline / restore
  dir?: string;
  recursive?: boolean;
  step?: number;
  list?: boolean;
  cols?: number;
  names?: boolean;
  fps?: number;
  ffmpegCmd?: string;
  encoder?: string;
  crf?: number;
  videoBitrate?: string;
  audioTrack?: number;
  audioChannel?: string;
  burnCaptions?: boolean;
  allVideoTracks?: boolean;
  // loudness: delivery target, per-clip normalization, boost cap, delivery gate
  target?: number;
  perClip?: boolean;
  maxGainDb?: number;
  normalizePeak?: number;
  tolerance?: number;
  maxTruePeak?: number;
  // render: refuse an unfaithful proxy / fail on output duration drift
  strict?: boolean;
  verify?: boolean;
  progress?: boolean;
  maxCps?: number;
  safeArea?: number;
  safePlatform?: string;
  forceWrite?: boolean;
  activeTimeline?: boolean;
  bundle?: string;
  continueOnError?: boolean;
  check?: boolean;
  // fixture --anonymize
  anonymize?: boolean;
  // diff --since-write
  sinceWrite?: boolean;
  plan?: boolean;
  apply?: boolean;
  // batch --plan <file> / --apply-plan <file>
  planFile?: string;
  applyPlan?: string;
  // Batch previews: when set, out() collects the result here instead of printing.
  collect?: unknown[];
  // harvest-enums library sweep / manual entry
  sync?: boolean;
  add?: boolean;
  // compile --data
  data?: string;
  // import-timeline
  into?: string;
  // detect-scenes
  threshold?: number;
  minGap?: number;
  limit?: number;
  json?: boolean;
  // detect-silence
  thresholdDb?: number;
  minSilence?: number;
  pad?: number;
  // crop
  ratio?: string;
  rect?: string;
  reset?: boolean;
  // duplicate
  newTrack?: boolean;
  // remove
  keepTrack?: boolean;
  keepMaterials?: boolean;
}

// Map CLI enum flags -> enums.json category key. Order matters for HELP text.
const ENUM_FLAG_MAP: Array<{ flag: string; category: Category }> = [
  { flag: "--transitions", category: "transitions" },
  { flag: "--masks", category: "masks" },
  { flag: "--image-intros", category: "image_intros" },
  { flag: "--image-outros", category: "image_outros" },
  { flag: "--image-combos", category: "image_combos" },
  { flag: "--text-intros", category: "text_intros" },
  { flag: "--text-outros", category: "text_outros" },
  { flag: "--text-loop-anims", category: "text_loop_anims" },
  { flag: "--scene-effects", category: "scene_effects" },
  { flag: "--character-effects", category: "character_effects" },
  { flag: "--audio-effects", category: "audio_effects" },
  { flag: "--fonts", category: "fonts" },
  { flag: "--filters", category: "filters" },
];

function bashCompletion(): string {
  const words = completionWords(commandSpecs()).join(" ");

  return `# bash completion for capcut

_capcut()
{
    local cur
    cur="\${COMP_WORDS[COMP_CWORD]}"

    COMPREPLY=( $(compgen -W "${words}" -- "$cur") )
}

complete -F _capcut capcut
`;
}

function zshCompletion(): string {
  const words = completionWords(commandSpecs())
    .map((w) => `"${w}"`)
    .join("\n    ");

  return `#compdef capcut

_capcut() {
  local -a commands

  commands=(
    ${words}
  )

  _describe 'command' commands
}

compdef _capcut capcut
`;
}

function fishCompletion(): string {
  return completionWords(commandSpecs())
    .map((word) => `complete -c capcut -f -a "${word}"`)
    .join("\n");
}

// Flags that only set one field, by value kind: a boolean switch, or a flag
// that consumes the next token as text or a number. Flags with validation,
// several values or command-scoped meaning stay in parseFlags's chain.
type FlagKey<T> = {
  [K in keyof Flags]-?: [NonNullable<Flags[K]>] extends [T] ? ([T] extends [NonNullable<Flags[K]>] ? K : never) : never;
}[keyof Flags];
const BOOLEAN_FLAGS = new Map<string, FlagKey<boolean>>([
  ["--off", "off"],
  ["--materials", "materials"],
  ["--from-store", "fromStore"],
  ["--ripple", "ripple"],
  ["--ripple-captions", "rippleCaptions"],
  ["--word-reveal", "wordReveal"],
  ["--soft-captions", "softCaptions"],
  ["--per-clip", "perClip"],
  ["--strict", "strict"],
  ["--verify", "verify"],
  ["--invert", "invert"],
  ["--vertical", "vertical"],
  ["--shadow", "shadow"],
  ["--full", "full"],
  ["--bubbles", "bubbles"],
  ["--jianying", "jianying"],
  ["--force-license", "forceLicense"],
  ["--progress", "progress"],
  ["--no-check-paths", "noCheckPaths"],
  ["--fix", "fix"],
  ["--karaoke", "karaoke"],
  ["--no-probe", "noProbe"],
  ["--trim-overlap", "trimOverlap"],
  ["--no-coverage", "noCoverage"],
  ["--no-cache", "noCache"],
  ["--retime", "retime"],
  ["--dry-run", "dryRun"],
  ["--fail-fast", "failFast"],
  ["--recursive", "recursive"],
  ["--list", "list"],
  ["--names", "names"],
  ["--burn-captions", "burnCaptions"],
  ["--all-video-tracks", "allVideoTracks"],
  ["--force-write", "forceWrite"],
  ["--continue-on-error", "continueOnError"],
  ["--check", "check"],
  ["--anonymize", "anonymize"],
  ["--since-write", "sinceWrite"],
  ["--apply", "apply"],
  ["--nested", "nested"],
  ["--pip", "pip"],
  ["--frame-grid", "frameGrid"],
  ["--clone-style", "cloneStyle"],
  ["--stage", "stage"],
  ["--sync", "sync"],
  ["--add", "add"],
  ["--json", "json"],
  ["--reset", "reset"],
  ["--new-track", "newTrack"],
  ["--keep-track", "keepTrack"],
  ["--keep-materials", "keepMaterials"],
  ["--cloud", "cloud"],
]);
const STRING_FLAGS = new Map<string, FlagKey<string>>([
  ["--start", "renderStart"],
  ["--end", "renderEnd"],
  ["--out", "out"],
  ["--translate", "translate"],
  ["--color", "color"],
  ["--track-name", "trackName"],
  ["--template", "template"],
  ["--drafts", "drafts"],
  ["--duration", "duration"],
  ["--like", "like"],
  ["--captions", "captions"],
  ["--script", "script"],
  ["--catalogue", "catalogue"],
  ["--shadow-color", "shadowColor"],
  ["--border-color", "borderColor"],
  ["--bg-color", "bgColor"],
  ["--intro", "intro"],
  ["--outro", "outro"],
  ["--intro-duration", "introDuration"],
  ["--outro-duration", "outroDuration"],
  ["--combo", "combo"],
  ["--combo-duration", "comboDuration"],
  ["--resource-id", "resourceId"],
  ["--params", "params"],
  ["--bind", "bind"],
  ["--style-ref", "styleRef"],
  ["--time-offset", "timeOffset"],
  ["--fade-out", "fadeOut"],
  ["--time", "time"],
  ["--bubble", "bubble"],
  ["--effect-id", "effectId"],
  ["--styles", "styles"],
  ["--preset", "preset"],
  ["--audio", "audio"],
  ["--from-segment", "fromSegment"],
  ["--words", "words"],
  ["--whisper-cmd", "whisperCmd"],
  ["--whisper-model", "whisperModel"],
  ["--language", "language"],
  ["--highlight-words", "highlightWords"],
  ["--keyword-color", "keywordColor"],
  ["--color-cycle", "colorCycle"],
  ["--speaker-styles", "speakerStyles"],
  ["--safe-platform", "safePlatform"],
  ["--text", "text"],
  ["--text-file", "textFile"],
  ["--tts-cmd", "ttsCmd"],
  ["--lexicon", "lexicon"],
  ["--normalize-numbers", "normalizeNumbers"],
  ["--ffprobe-cmd", "ffprobeCmd"],
  ["--video", "video"],
  ["--srt", "srt"],
  ["--encoding", "encoding"],
  ["--to", "to"],
  ["--api-key", "apiKey"],
  ["--model", "model"],
  ["--app", "app"],
  ["--queue", "queue"],
  ["--dir", "dir"],
  ["--ffmpeg-cmd", "ffmpegCmd"],
  ["--encoder", "encoder"],
  ["--video-bitrate", "videoBitrate"],
  ["--audio-channel", "audioChannel"],
  ["--bundle", "bundle"],
  ["--data", "data"],
  ["--into", "into"],
  ["--kind", "kind"],
  ["--ratio", "ratio"],
  ["--rect", "rect"],
]);
const FLOAT_FLAGS = new Map<string, FlagKey<number>>([
  ["--normalize-peak", "normalizePeak"],
  ["--font-size", "fontSize"],
  ["--x", "x"],
  ["--y", "y"],
  ["--width", "width"],
  ["--height", "height"],
  ["--volume", "volume"],
  ["--target", "target"],
  ["--max-gain-db", "maxGainDb"],
  ["--tolerance", "tolerance"],
  ["--max-true-peak", "maxTruePeak"],
  ["--min-script-match", "minScriptMatch"],
  ["--min-uncaptioned", "minUncaptioned"],
  ["--window", "window"],
  ["--similarity", "similarity"],
  ["--center-x", "centerX"],
  ["--center-y", "centerY"],
  ["--size", "size"],
  ["--rotation", "rotation"],
  ["--feather", "feather"],
  ["--rect-width", "rectWidth"],
  ["--round-corner", "roundCorner"],
  ["--alpha", "alpha"],
  ["--fixed-width", "fixedWidth"],
  ["--fixed-height", "fixedHeight"],
  ["--shadow-alpha", "shadowAlpha"],
  ["--shadow-angle", "shadowAngle"],
  ["--shadow-distance", "shadowDistance"],
  ["--shadow-smoothing", "shadowSmoothing"],
  ["--border-width", "borderWidth"],
  ["--border-alpha", "borderAlpha"],
  ["--bg-alpha", "bgAlpha"],
  ["--bg-round-radius", "bgRoundRadius"],
  ["--bg-width", "bgWidth"],
  ["--bg-height", "bgHeight"],
  ["--bg-h-offset", "bgHOffset"],
  ["--bg-v-offset", "bgVOffset"],
  ["--scale", "scale"],
  ["--max-cue-secs", "maxCueSecs"],
  ["--max-still-secs", "maxStillSecs"],
  ["--max-shot-secs", "maxShotSecs"],
  ["--min-silent-secs", "minSilentSecs"],
  ["--min-gap-ms", "minGapMs"],
  ["--max-cps", "maxCps"],
  ["--safe-area", "safeArea"],
  ["--max-gap-ms", "maxGapMs"],
  ["--keyword-size", "keywordSize"],
  ["--intensity", "intensity"],
  ["--fps", "fps"],
  ["--crf", "crf"],
  ["--audio-track", "audioTrack"],
  ["--threshold", "threshold"],
  ["--min-gap", "minGap"],
  ["--threshold-db", "thresholdDb"],
  ["--min-silence", "minSilence"],
  ["--pad", "pad"],
]);
const INTEGER_FLAGS = new Map<string, FlagKey<number>>([
  ["--align", "align"],
  ["--min-words", "minWords"],
  ["--bg-style", "bgStyle"],
  ["--max-chars", "maxChars"],
  ["--max-words", "maxWords"],
  ["--step", "step"],
  ["--cols", "cols"],
  ["--limit", "limit"],
]);
const NUMBER_FLAGS = new Map<string, FlagKey<number>>([
  ["--audio-stream", "audioStream"],
  ["--workers", "workers"],
  ["--retries", "retries"],
  ["--timeout", "timeoutMs"],
  ["--backoff-ms", "backoffMs"],
  ["--max-buffer-mb", "maxBufferMb"],
]);

/**
 * Apply args[i] when it is a table flag (and, for a value flag, a value token
 * follows). Returns false otherwise, leaving args[i] to parseFlags's chain —
 * a value flag at the end of the line falls through exactly as before.
 */
function applyTableFlag(flags: Flags, args: string[], i: number): boolean {
  const a = args[i];
  const flag = BOOLEAN_FLAGS.get(a);
  if (flag) {
    flags[flag] = true;
    return true;
  }
  if (i + 1 >= args.length) return false;
  const value = args[i + 1];
  const text = STRING_FLAGS.get(a);
  if (text) flags[text] = value;
  else {
    const float = FLOAT_FLAGS.get(a);
    const integer = INTEGER_FLAGS.get(a);
    const number = NUMBER_FLAGS.get(a);
    if (float) flags[float] = parseFloat(value);
    else if (integer) flags[integer] = parseInt(value, 10);
    else if (number) flags[number] = Number(value);
    else return false;
  }
  return true;
}

function parseFlags(args: string[]): { positional: string[]; flags: Flags } {
  const positional: string[] = [];
  const flags: Flags = { human: false, quiet: false, batch: false };
  // The subcommand is the first non-flag token (matches how dispatch reads
  // positional[0]). Used to scope flags added in this release to the commands
  // that declare them.
  const command = args.find((a) => a.length > 0 && !a.startsWith("-"));
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    // A flag added in this release that the current command does not declare is
    // left in the positional stream verbatim, so a value-consuming flag can
    // never strip tokens from another command's free-text arguments.
    if (RELEASE_SCOPED_FLAGS.has(a) && !commandDeclaresFlag(command, a)) {
      positional.push(a);
      continue;
    }
    if (applyTableFlag(flags, args, i)) {
      if (!BOOLEAN_FLAGS.has(a)) i++;
      continue;
    }
    if (a === "-H" || a === "--human") flags.human = true;
    else if (a === "-v" || a === "--version") flags.version = true;
    else if (a === "-q" || a === "--quiet") flags.quiet = true;
    else if (a === "--compact") flags.describeCompact = true;
    else if (a === "--active-timeline") flags.activeTimeline = true;
    else if (a === "--command") {
      const name = args[++i];
      if (!name || name.startsWith("-")) die("--command requires a command name (for example: --command compile)");
      flags.describeCommands ??= [];
      flags.describeCommands.push(name);
    } else if (a === "--batch") flags.batch = true;
    else if (a === "--easing" && i + 1 < args.length) {
      flags.easing = args[++i];
    } else if ((a === "--track" || a === "--type") && i + 1 < args.length) {
      flags.track = args[++i];
    } else if (a === "--from" && command === "shift-all" && i + 1 < args.length) {
      flags.fromTime = args[++i];
    } else if (a === "--mask-field" && i + 1 < args.length) {
      const field = args[++i];
      if (!["masks", "common_mask", "common_masks"].includes(field)) {
        throw new Error("--mask-field must be masks|common_mask|common_masks");
      }
      flags.maskField = field as Flags["maskField"];
    } else if (a === "--no-shadow") {
      flags.shadow = false;
    } else if (a === "--font" && i + 1 < args.length) {
      // Accepted and ignored: no command ever read it. The value token stays
      // consumed so the positional stream still parses exactly as it did.
      i++;
    } else if ((a === "--in" || a === "--fade-in") && i + 1 < args.length) {
      flags.fadeIn = args[++i];
    } else if (a === "--whisper-engine" && i + 1 < args.length) {
      const engine = args[++i];
      if (!["auto", "openai", "whisper-cpp", "faster-whisper"].includes(engine)) {
        throw new Error("--whisper-engine must be auto|openai|whisper-cpp|faster-whisper");
      }
      flags.whisperEngine = engine as Flags["whisperEngine"];
    } else if (a === "--granularity" && i + 1 < args.length) {
      const granularity = args[++i];
      if (!["line", "word"].includes(granularity)) {
        throw new Error("--granularity must be line|word");
      }
      flags.granularity = granularity as Flags["granularity"];
    } else if (a === "--format" && i + 1 < args.length) {
      const format = args[++i];
      if (!["srt", "vtt"].includes(format)) {
        throw new Error("--format must be srt|vtt");
      }
      flags.format = format as Flags["format"];
    } else if (a === "--from" && i + 1 < args.length) {
      flags.from = args[++i];
    } else if (a === "--plan" && command === "batch") {
      const file = args[++i];
      if (!file || file.startsWith("-")) die("--plan requires a plan file path (batch --plan <plan.json>)");
      flags.planFile = file;
    } else if (a === "--apply-plan") {
      const file = args[++i];
      if (!file || file.startsWith("-")) die("--apply-plan requires a plan file path");
      flags.applyPlan = file;
    } else if (a === "--plan") {
      flags.plan = true;
    } else {
      const hit = ENUM_FLAG_MAP.find((f) => f.flag === a);
      if (hit) {
        flags.enumCategory = hit.category;
      } else positional.push(a);
    }
  }
  return { positional, flags };
}

// --- Output ---

function out(data: unknown, flags: Flags): void {
  if (flags.collect) {
    flags.collect.push(data);
    return;
  }
  if (flags.quiet) return;
  // In --dry-run, stamp an object result with dryRun:true so callers can tell a
  // preview from a committed write. Arrays (read commands) are left untouched.
  let payload = data;
  if (data !== null && typeof data === "object" && !Array.isArray(data)) {
    // App auto-upgrade tripwire: a mutating write that found this store's app
    // version drifted from the last-seen record stamps the drift into the
    // JSON result (warn only — the write already happened or was refused by
    // the version guard on its own terms).
    const drift = takeAppVersionDrift();
    if (drift) payload = { ...(payload as Record<string, unknown>), app_version_drift: drift };
    if (isDryRun()) payload = { ...(payload as Record<string, unknown>), dryRun: true };
  }
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

class CliError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "CliError";
  }
}

function die(msg: string): never {
  throw new CliError(msg);
}

/** Ends the command with an exit code; caught where main() is called. */
class CliExit extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
    this.name = "CliExit";
  }
}

/** Use instead of process.exit(), which drops output that a pipe has not taken yet (#205). */
function exit(code: number): never {
  throw new CliExit(code);
}

/** Resolves once everything written to `stream` is out, or its reader is gone. */
function flushed(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((resolve) => {
    stream.once("error", () => resolve());
    stream.write("", () => resolve());
  });
}

/**
 * Draft store for the commands that create a draft. Exits with guidance rather
 * than guessing a path, since a draft outside the editor's store opens as
 * "this draft comes from an unconventional path" (issue #52).
 */
function requireDraftsDir(): string {
  return (
    defaultDraftsDir() ??
    die(
      `No default CapCut draft directory on ${platform()}. Pass --drafts <dir>, or set CAPCUT_DRAFT_DIR to the folder that contains com.lveditor.draft.`,
    )
  );
}

function requireArgs(args: string[], min: number, usage: string): void {
  if (args.length < min) die(`Missing arguments. Usage: ${usage}`);
}

/**
 * Template resolution shared by init / quickstart / compile / import-timeline:
 * `--template <dir>` > `--template bundled` > ../CapCutAPI/template > the
 * bundled _init template — plus the store-seeding mode initDraft applies on
 * top (#67, #111): omitted = `auto` (seed from the drafts folder's newest
 * project when it outgrows the template), `--template auto` = always seed,
 * `bundled` / a directory = never. Stays in this module because it resolves
 * against `import.meta.url`.
 */
function resolveTemplate(flags: Flags): { templateDir: string; seed: "auto" | "always" | "off" } {
  const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const externalTemplate = path.resolve(cliDir, "..", "CapCutAPI", "template");
  const bundledTemplate = path.join(cliDir, "templates", "_init");
  const fallback = !existsSync(externalTemplate) && existsSync(bundledTemplate) ? bundledTemplate : externalTemplate;
  if (flags.template === undefined) return { templateDir: fallback, seed: "auto" };
  if (flags.template === "auto") return { templateDir: fallback, seed: "always" };
  if (flags.template === "bundled") return { templateDir: bundledTemplate, seed: "off" };
  return { templateDir: flags.template, seed: "off" };
}

/** One stderr line naming where a new draft's skeleton came from. */
function describeTemplate(template: import("./factory.js").TemplateReport): string | null {
  if (template.source !== "store") return null;
  return `Skeleton seeded from the store's CapCut ${template.app_version} project: ${template.path} (schema markers kept, content emptied).`;
}

// --- Commands ---

function cmdInfo(draft: Draft, flags: Flags): void {
  const totalSegments = draft.tracks.reduce((n, t) => n + t.segments.length, 0);
  const matTypes = getMaterialTypes(draft);
  const matWithItems = matTypes.filter((m) => m.count > 0);
  const data = {
    id: draft.id,
    name: draft.name || draft.id,
    duration_us: draft.duration,
    fps: draft.fps,
    width: draft.canvas_config.width,
    height: draft.canvas_config.height,
    ratio: draft.canvas_config.ratio,
    tracks: draft.tracks.length,
    segments: totalSegments,
    platform: draft.platform
      ? `${draft.platform.app_source === "cc" ? "CapCut" : "JianYing"} ${draft.platform.app_version}`
      : null,
    material_types: matTypes.length,
    materials_with_items: matWithItems.length,
    material_summary: matWithItems.map((m) => ({ type: m.type, count: m.count })),
  };
  if (flags.human) {
    const d = data;
    console.log(`Project:    ${d.name}`);
    console.log(`Duration:   ${formatDuration(d.duration_us)}`);
    console.log(`Resolution: ${d.width}x${d.height} (${d.ratio})`);
    console.log(`FPS:        ${d.fps}`);
    console.log(`Tracks:     ${d.tracks}`);
    console.log(`Segments:   ${d.segments}`);
    if (d.platform) console.log(`Platform:   ${d.platform}`);
    console.log(`Materials:  ${d.materials_with_items} types with data (${d.material_types} total)`);
    for (const m of d.material_summary) {
      console.log(`  ${m.type.padEnd(28)} ${m.count}`);
    }
  } else {
    out(data, flags);
  }
}

function cmdTracks(draft: Draft, flags: Flags): void {
  const data = draft.tracks.map((t, i) => {
    const end = t.segments.reduce((max, s) => {
      const e = s.target_timerange.start + s.target_timerange.duration;
      return Math.max(e, max);
    }, 0);
    return {
      index: i,
      id: t.id,
      type: t.type,
      name: t.name,
      segments: t.segments.length,
      duration_us: end,
      muted: !!(t.attribute & 1),
      hidden: !!(t.attribute & 2),
      locked: !!(t.attribute & 4),
    };
  });
  if (flags.human) {
    console.log(`#   Type     Name           Segs    Duration`);
    for (const t of data) {
      const fl: string[] = [];
      if (t.muted) fl.push("muted");
      if (t.hidden) fl.push("hidden");
      if (t.locked) fl.push("locked");
      console.log(
        `${String(t.index).padStart(2)}  ${t.type.padEnd(8)} ${t.name.padEnd(14)} ${String(t.segments).padStart(4)} segs  ${formatDuration(t.duration_us).padStart(10)}${fl.length ? `  [${fl.join(",")}]` : ""}`,
      );
    }
  } else {
    out(data, flags);
  }
}

function segmentData(draft: Draft, track: Track, seg: Segment) {
  // Read the timing fields defensively. A segment the app itself wrote can
  // carry a `target_timerange` without `start` (its 0 default is omitted) and
  // no `speed`; both were typed as required, so an honest cast documents that
  // the on-disk shape is looser than the type. Without this the tables below
  // printed `NaN:00NaN` and `undefinedx` for a segment the app opens fine.
  const t = seg.target_timerange as Partial<Timerange> | undefined;
  const startUs = t?.start ?? 0;
  const durationUs = t?.duration ?? 0;
  const speed = typeof seg.speed === "number" ? seg.speed : 1;
  let label = "";
  if (track.type === "text") {
    const mat = findMaterial(draft.materials.texts, seg.material_id);
    if (mat) label = extractText(mat.content);
  } else if (track.type === "video") {
    const mat = findMaterial(draft.materials.videos, seg.material_id);
    if (mat) label = mat.material_name;
  } else if (track.type === "audio") {
    const mat = findMaterial(draft.materials.audios, seg.material_id);
    if (mat) label = mat.name || "";
  }
  return {
    id: seg.id,
    type: track.type,
    start_us: startUs,
    duration_us: durationUs,
    speed,
    volume: seg.volume,
    opacity: seg.clip?.alpha ?? 1,
    label,
  };
}

function cmdSegments(draft: Draft, flags: Flags): void {
  const tracks = flags.track ? getTracksByType(draft, flags.track) : draft.tracks;
  if (tracks.length === 0) die(`No tracks of type "${flags.track}"`);
  const data = tracks.flatMap((track) => track.segments.map((seg) => segmentData(draft, track, seg)));
  if (flags.human) {
    console.log(`ID        Type   Start   -End         Dur   Spd  Label`);
    for (const s of data) {
      const end = s.start_us + s.duration_us;
      console.log(
        `${s.id.slice(0, 8)}  ${s.type.padEnd(6)} ${formatTime(s.start_us).padStart(8)}-${formatTime(end).padStart(8)}  ${formatDuration(s.duration_us).padStart(8)}  ${s.speed !== 1 ? `${s.speed}x` : "   "}  ${s.label.slice(0, 40)}`,
      );
    }
  } else {
    out(data, flags);
  }
}

function cmdTexts(draft: Draft, flags: Flags): void {
  const textTracks = getTracksByType(draft, "text");
  const data = textTracks.flatMap((track) =>
    track.segments.map((seg) => {
      const resolved = resolveSegmentTextMaterial(draft, seg);
      const mat = resolved?.material ?? null;
      const t = seg.target_timerange;
      return {
        id: seg.id,
        start_us: t.start,
        duration_us: t.duration,
        text: mat ? extractText(mat.content) : "",
        ...(resolved?.viaTemplate ? { text_material_id: mat?.id ?? null, template_material_id: seg.material_id } : {}),
      };
    }),
  );
  if (flags.human) {
    if (data.length === 0) {
      console.log("No text segments found.");
      return;
    }
    console.log(`ID        Start   -End       Text`);
    for (const s of data) {
      console.log(
        `${s.id.slice(0, 8)}  ${formatTime(s.start_us).padStart(8)}-${formatTime(s.start_us + s.duration_us).padStart(8)}  ${s.text}`,
      );
    }
  } else {
    out(data, flags);
  }
}

function cmdSetText(draft: Draft, filePath: string, segId: string, newText: string, flags: Flags, save = true): void {
  const result = findSegment(draft, segId);
  if (!result) die(`Segment not found: ${segId}`);
  const resolved = resolveSegmentTextMaterial(draft, result.segment);
  const mat = resolved?.material;
  if (!mat) die(`Text material not found for segment ${segId} (including nested caption-template text)`);
  const oldText = extractText(mat.content);
  mat.content = updateTextContent(mat.content, newText);
  if (typeof mat.base_content === "string") mat.base_content = updateTextContent(mat.base_content, newText);
  if (typeof mat.recognize_text === "string") mat.recognize_text = newText;
  if (save) saveDraft(filePath, draft);
  out(
    {
      ok: true,
      id: result.segment.id,
      old: oldText,
      new: newText,
      ...(resolved?.viaTemplate ? { text_material_id: mat.id, template_material_id: result.segment.material_id } : {}),
    },
    flags,
  );
}

function cmdShift(draft: Draft, filePath: string, segId: string, offsetStr: string, flags: Flags, save = true): void {
  const result = findSegment(draft, segId);
  if (!result) die(`Segment not found: ${segId}`);
  const offset = parseTimeInput(offsetStr);
  const seg = result.segment;
  const oldStart = seg.target_timerange.start;
  seg.target_timerange.start = Math.max(0, oldStart + offset);
  if (save) saveDraft(filePath, draft);
  out({ ok: true, id: seg.id, old_start_us: oldStart, new_start_us: seg.target_timerange.start }, flags);
}

function cmdShiftAll(draft: Draft, filePath: string, offsetStr: string, flags: Flags, save = true): void {
  const offset = parseTimeInput(offsetStr);
  const boundary = flags.fromTime === undefined ? null : parseTimeInput(flags.fromTime);
  const tracks = flags.track ? getTracksByType(draft, flags.track) : draft.tracks;
  if (boundary !== null) {
    const blocker = tracks
      .flatMap((track) => track.segments)
      .find(
        (seg) =>
          seg.target_timerange.start < boundary &&
          seg.target_timerange.start + seg.target_timerange.duration > boundary,
      );
    if (blocker) {
      die(`--from ${flags.fromTime} crosses segment ${blocker.id}; trim or split it first. Nothing was changed.`);
    }
    for (const track of tracks) {
      const beforeBoundary = track.segments.filter((seg) => seg.target_timerange.start < boundary);
      const moved = track.segments
        .filter((seg) => seg.target_timerange.start >= boundary)
        .sort((a, b) => a.target_timerange.start - b.target_timerange.start);
      const preceding = beforeBoundary.reduce<Segment | null>((latest, seg) => {
        const end = seg.target_timerange.start + seg.target_timerange.duration;
        const latestEnd = latest ? latest.target_timerange.start + latest.target_timerange.duration : -1;
        return end > latestEnd ? seg : latest;
      }, null);
      if (preceding && moved.length > 0) {
        const precedingEnd = preceding.target_timerange.start + preceding.target_timerange.duration;
        const firstStart = Math.max(0, moved[0].target_timerange.start + offset);
        if (firstStart < precedingEnd) {
          die(
            `--from shift would overlap segments ${preceding.id} and ${moved[0].id} on track "${track.name}". ` +
              "Use a smaller negative offset or move the boundary; nothing was changed.",
          );
        }
      }
      for (let index = 1; index < moved.length; index++) {
        const previous = moved[index - 1];
        const current = moved[index];
        const oldPreviousEnd = previous.target_timerange.start + previous.target_timerange.duration;
        const oldOverlap = oldPreviousEnd > current.target_timerange.start;
        const newPreviousEnd =
          Math.max(0, previous.target_timerange.start + offset) + previous.target_timerange.duration;
        const newCurrentStart = Math.max(0, current.target_timerange.start + offset);
        if (!oldOverlap && newPreviousEnd > newCurrentStart) {
          die(
            `--from shift would overlap segments ${previous.id} and ${current.id} on track "${track.name}". ` +
              "Use a smaller negative offset; nothing was changed.",
          );
        }
      }
    }
  }
  let count = 0;
  for (const track of tracks) {
    for (const seg of track.segments) {
      if (boundary !== null && seg.target_timerange.start < boundary) continue;
      seg.target_timerange.start = Math.max(0, seg.target_timerange.start + offset);
      count++;
    }
  }
  if (save) saveDraft(filePath, draft);
  out({ ok: true, shifted: count, offset_us: offset, ...(boundary === null ? {} : { from_us: boundary }) }, flags);
}

function cmdSpeed(draft: Draft, filePath: string, segId: string, multiplier: string, flags: Flags, save = true): void {
  const result = findSegment(draft, segId);
  if (!result) die(`Segment not found: ${segId}`);
  const speed = parseFloat(multiplier);
  if (Number.isNaN(speed) || speed <= 0) die("Speed must be a positive number");
  const seg = result.segment;
  const oldSpeed = seg.speed;
  setSegmentSpeed(draft, seg, speed);
  seg.source_timerange.duration = Math.round(seg.target_timerange.duration * speed);
  if (save) saveDraft(filePath, draft);
  out({ ok: true, id: seg.id, old_speed: oldSpeed, new_speed: speed }, flags);
}

// `loudness` measures the draft's audible clips (EBU R128) and, with
// --target, the gain that brings the export there; --apply writes it as
// segment volume through the normal journaled save. --tolerance and
// --max-true-peak make it a delivery gate: the result carries `gate`, and a
// miss exits 1 with one line on stderr (with --apply the gain is still
// written, as lint --fix writes its repairs before reporting what remains).
async function cmdLoudness(draft: Draft, filePath: string, flags: Flags): Promise<void> {
  const { applyLoudness, judgeLoudness, measureLoudness } = await import("./loudness.js");
  if (flags.apply && flags.target === undefined) die("--apply needs --target <LUFS>: say what loudness to reach.");
  let report: ReturnType<typeof measureLoudness>;
  try {
    report = measureLoudness(draft, {
      ffmpegCmd: flags.ffmpegCmd,
      target: flags.target,
      perClip: flags.perClip,
      maxGainDb: flags.maxGainDb,
      draftDir: draftProjectDir(filePath),
      tolerance: flags.tolerance,
      maxTruePeak: flags.maxTruePeak,
    });
  } catch (e) {
    die((e as Error).message);
  }
  let changed = 0;
  if (flags.apply) {
    changed = applyLoudness(draft, report);
    if (changed > 0) saveDraft(filePath, draft);
  }
  const judged = judgeLoudness(report, {
    tolerance: flags.tolerance,
    maxTruePeak: flags.maxTruePeak,
    afterGain: Boolean(flags.apply),
  });
  const failure = judged?.failure ?? null;
  out(
    {
      ok: failure === null,
      ...report,
      ...(judged ? { gate: judged.gate } : {}),
      applied: Boolean(flags.apply) && !isDryRun(),
      changed,
    },
    flags,
  );
  if (failure !== null) {
    process.stderr.write(`loudness gate failed: ${failure}\n`);
    process.exitCode = 1;
  }
}

function cmdVolume(draft: Draft, filePath: string, segId: string, levelStr: string, flags: Flags, save = true): void {
  const result = findSegment(draft, segId);
  if (!result) die(`Segment not found: ${segId}`);
  const level = parseFloat(levelStr);
  if (Number.isNaN(level) || level < 0) die("Volume must be >= 0");
  const old = result.segment.volume;
  result.segment.volume = level;
  if (save) saveDraft(filePath, draft);
  out({ ok: true, id: result.segment.id, old_volume: old, new_volume: level }, flags);
}

function cmdTrim(
  draft: Draft,
  filePath: string,
  segId: string,
  startStr: string,
  durationStr: string,
  flags: Flags,
  save = true,
): void {
  const result = findSegment(draft, segId);
  if (!result) die(`Segment not found: ${segId}`);
  const start = parseTimeInput(startStr);
  const duration = parseTimeInput(durationStr);
  const seg = result.segment;
  seg.source_timerange.start = start;
  seg.source_timerange.duration = duration;
  seg.target_timerange.duration = Math.round(duration / seg.speed);
  if (save) saveDraft(filePath, draft);
  out(
    {
      ok: true,
      id: seg.id,
      source_start_us: start,
      source_duration_us: duration,
      target_duration_us: seg.target_timerange.duration,
    },
    flags,
  );
}

function cmdOpacity(draft: Draft, filePath: string, segId: string, alphaStr: string, flags: Flags, save = true): void {
  const result = findSegment(draft, segId);
  if (!result) die(`Segment not found: ${segId}`);
  const alpha = parseFloat(alphaStr);
  if (Number.isNaN(alpha) || alpha < 0 || alpha > 1) die("Opacity must be 0.0-1.0");
  if (!result.segment.clip) die(`Segment ${segId} has no clip (audio segment?)`);
  const old = result.segment.clip.alpha;
  result.segment.clip.alpha = alpha;
  if (save) saveDraft(filePath, draft);
  out({ ok: true, id: result.segment.id, old_opacity: old, new_opacity: alpha }, flags);
}

// `harvest-enums` reads effect/filter/transition/mask/sfx/font resource ids
// out of a draft (typically app-authored, using store resources the bundled
// table cannot know) into the per-user catalogue: every harvested id joins
// lint's known-id set, and named entries from cleanly-mapped kinds become
// writable slugs (GuanYixuan/pyCapCut#12). Plan by default; --apply writes
// the catalogue file — the draft itself is never written.
async function cmdHarvestEnums(draft: Draft, flags: Flags): Promise<void> {
  const { knownEffectIds } = await import("./lint.js");
  const { harvestDraft, loadUserEnums, mergeUserEnums, userEnumsPath } = await import("./user-enums.js");
  const cataloguePath = userEnumsPath(flags.catalogue);
  const { error } = loadUserEnums(cataloguePath);
  const { found, known, candidates } = harvestDraft(draft, knownEffectIds());
  const writable = candidates.filter((candidate) => candidate.slug !== "").length;
  const base = {
    catalogue: cataloguePath,
    catalogue_error: error,
    found,
    known,
    new: candidates,
    writable_slugs: writable,
    id_only: candidates.length - writable,
  };
  if (!flags.apply) {
    out({ ok: error === null, applied: false, ...base }, flags);
    if (!flags.quiet) {
      process.stderr.write(
        candidates.length === 0
          ? "No new resource ids — every id in this draft is already known.\n"
          : `Would add ${candidates.length} entries (${writable} writable slugs). Re-run with --apply to write.\n`,
      );
      if (error) process.stderr.write(`WARNING: ${error}\n`);
    }
    return;
  }
  if (error) {
    die(
      `Refusing to rewrite a catalogue that did not parse (${error}). ` +
        `Fix or remove ${cataloguePath}, then re-run.`,
    );
  }
  if (isDryRun()) {
    out({ ok: true, applied: false, would_add: candidates.length, ...base }, flags);
    if (!flags.quiet) process.stderr.write("Dry run — nothing was written.\n");
    return;
  }
  const { added, duplicates, total } = mergeUserEnums(cataloguePath, candidates);
  out({ ok: true, applied: true, added, duplicates, total, ...base }, flags);
  if (!flags.quiet) process.stderr.write(`Catalogue updated: ${cataloguePath} (+${added}, ${total} total)\n`);
}

// `harvest-enums --sync` runs the same harvest over every draft the library
// discovery (`projects`) can see, into ONE merged catalogue write. A draft
// that cannot be read is skipped with a one-line note, never fatal: one
// broken project must not abort learning from the rest.
async function cmdHarvestEnumsSync(flags: Flags): Promise<void> {
  const { draftDirs } = await import("./doctor.js");
  const { knownEffectIds } = await import("./lint.js");
  const { allUserEnumIds, harvestDraft, loadUserEnums, mergeUserEnums, userEnumsPath } = await import(
    "./user-enums.js"
  );
  const cataloguePath = userEnumsPath(flags.catalogue);
  const { error } = loadUserEnums(cataloguePath);
  // knownEffectIds() folds in the default catalogue only; add the ids from an
  // overridden --catalogue so re-syncing into it stays idempotent.
  const knownIds = new Set(knownEffectIds());
  for (const id of allUserEnumIds(cataloguePath)) knownIds.add(id);

  const roots = flags.drafts ? [{ label: "custom", path: flags.drafts }] : draftDirs();
  const skipped: Array<{ draft: string; reason: string }> = [];
  const candidates: UserEnumEntry[] = [];
  let scanned = 0;
  let found = 0;
  let known = 0;
  for (const root of roots) {
    if (!existsSync(root.path)) continue;
    for (const entry of readdirSync(root.path).sort()) {
      const folder = path.join(root.path, entry);
      let isDir = false;
      try {
        isDir = statSync(folder).isDirectory();
      } catch {
        isDir = false;
      }
      if (!isDir) continue;
      const draftFile = ["draft_content.json", "draft_info.json"]
        .map((f) => path.join(folder, f))
        .find((p) => existsSync(p));
      if (!draftFile) continue;
      try {
        const { draft } = loadDraft(draftFile);
        const result = harvestDraft(draft, knownIds);
        found += result.found;
        known += result.known;
        // Feed accepted ids back into the known set: the same store resource
        // in a later draft counts as already known, not a second candidate.
        for (const candidate of result.candidates) {
          candidates.push(candidate);
          if (candidate.effect_id) knownIds.add(candidate.effect_id);
          if (candidate.resource_id) knownIds.add(candidate.resource_id);
        }
        scanned++;
      } catch (e) {
        const reason = (e instanceof Error ? e.message : String(e)).split("\n")[0];
        skipped.push({ draft: entry, reason });
        if (!flags.quiet) process.stderr.write(`skipped ${entry}: ${reason}\n`);
      }
    }
  }

  const newByKind: Record<string, number> = {};
  for (const candidate of candidates) newByKind[candidate.kind] = (newByKind[candidate.kind] ?? 0) + 1;
  const writable = candidates.filter((candidate) => candidate.slug !== "").length;
  const base = {
    catalogue: cataloguePath,
    catalogue_error: error,
    drafts_scanned: scanned,
    drafts_skipped: skipped,
    found,
    known,
    new: candidates,
    new_by_kind: newByKind,
    writable_slugs: writable,
    id_only: candidates.length - writable,
  };
  const sweep = `${scanned} drafts${skipped.length > 0 ? ` (${skipped.length} skipped)` : ""}`;
  if (scanned === 0 && skipped.length === 0 && !flags.quiet) {
    process.stderr.write(`No drafts found under ${roots.map((root) => root.path).join(", ")}.\n`);
  }
  if (!flags.apply) {
    out({ ok: error === null, applied: false, ...base }, flags);
    if (!flags.quiet) {
      process.stderr.write(
        candidates.length === 0
          ? `No new resource ids across ${sweep} — every id is already known.\n`
          : `Would add ${candidates.length} entries (${writable} writable slugs) from ${sweep}. Re-run with --apply to write.\n`,
      );
      if (error) process.stderr.write(`WARNING: ${error}\n`);
    }
    return;
  }
  if (error) {
    die(
      `Refusing to rewrite a catalogue that did not parse (${error}). ` +
        `Fix or remove ${cataloguePath}, then re-run.`,
    );
  }
  if (isDryRun()) {
    out({ ok: true, applied: false, would_add: candidates.length, ...base }, flags);
    if (!flags.quiet) process.stderr.write("Dry run — nothing was written.\n");
    return;
  }
  const { added, duplicates, total } = mergeUserEnums(cataloguePath, candidates);
  out({ ok: true, applied: true, added, duplicates, total, ...base }, flags);
  if (!flags.quiet) {
    process.stderr.write(`Catalogue updated from ${sweep}: ${cataloguePath} (+${added}, ${total} total)\n`);
  }
}

const HARVEST_ADD_USAGE =
  "capcut harvest-enums --add <kind> <slug> <resource-id> [--effect-id <id>] [--apply] [--catalogue <path>]";

// `harvest-enums --add` registers one entry whose witness draft is gone — the
// same validation and catalogue write as a harvest, minus the draft.
async function cmdHarvestEnumsAdd(positional: string[], flags: Flags): Promise<void> {
  const { loadUserEnums, mergeUserEnums, planManualEntry, userEnumsPath } = await import("./user-enums.js");
  if (positional.length !== 4) die(`Usage: ${HARVEST_ADD_USAGE}`);
  const [, kind, slug, resourceId] = positional;
  const cataloguePath = userEnumsPath(flags.catalogue);
  const { error } = loadUserEnums(cataloguePath);
  // Unlike a plan-mode harvest (which only warns), --add cannot even check
  // for duplicates against a catalogue that did not parse.
  if (error) {
    die(`Refusing to extend a catalogue that did not parse (${error}). Fix or remove ${cataloguePath}, then re-run.`);
  }
  const plan = planManualEntry({ kind, slug, resourceId, effectId: flags.effectId }, cataloguePath);
  if (plan.error !== null) die(plan.error);
  const base = { catalogue: cataloguePath, entry: plan.entry };
  if (!flags.apply) {
    out({ ok: true, applied: false, ...base }, flags);
    if (!flags.quiet) process.stderr.write(`Would add ${kind}/${slug}. Re-run with --apply to write.\n`);
    return;
  }
  if (isDryRun()) {
    out({ ok: true, applied: false, ...base }, flags);
    if (!flags.quiet) process.stderr.write("Dry run — nothing was written.\n");
    return;
  }
  const { added, total } = mergeUserEnums(cataloguePath, [plan.entry]);
  out({ ok: true, applied: true, added, total, ...base }, flags);
  if (!flags.quiet) process.stderr.write(`Catalogue updated: ${cataloguePath} (+${added}, ${total} total)\n`);
}

// Read-only NLE handoff: the draft's video/audio cut as OpenTimelineIO JSON.
// Raw document on stdout (pipe-able, like export-srt); --out writes the file
// and prints a JSON summary instead. Skips are reported on stderr, never
// silent (text tracks point at export-srt).
async function cmdExportTimeline(draft: Draft, flags: Flags): Promise<void> {
  const { draftToOtio } = await import("./interchange.js");
  const captions = flags.captions ?? "skip";
  if (captions !== "skip" && captions !== "markers") {
    die(`--captions must be skip|markers (got ${captions}). markers = caption cues as OTIO timeline markers.`);
  }
  const { doc, stats } = draftToOtio(draft, { captions });
  const serialized = `${JSON.stringify(doc, null, 2)}\n`;
  if (flags.out) {
    if (!isDryRun()) writeFileSync(flags.out, serialized, "utf-8");
    out(
      {
        ok: true,
        out: flags.out,
        tracks: stats.tracks,
        clips: stats.clips,
        gaps: stats.gaps,
        // Present only when asked for, so the default JSON stays byte-identical.
        ...(captions === "markers" ? { captions: stats.captions } : {}),
        skipped: stats.skipped,
      },
      flags,
    );
  } else {
    process.stdout.write(serialized);
  }
  if (!flags.quiet) {
    for (const skip of stats.skipped) {
      process.stderr.write(`skipped track "${skip.track}" (${skip.type}): ${skip.reason}\n`);
    }
  }
}

const IMPORT_TIMELINE_USAGE = "capcut import-timeline <file.otio> (--out <new-project> | --into <project>)";

interface ImportApplyResult {
  tracks: number;
  clips: number;
  /** Caption cues rebuilt as text segments from the document's caption markers. */
  captions: number;
  placeholders: Array<{ track: string; clip: string; path: string | null }>;
}

// Apply a parsed OTIO plan onto a draft through the same factory functions the
// add-* commands use. Imported clips always land on FRESH tracks: appending
// into an existing track by name could overlap the segments already there, so
// a name collision de-collides with a numeric suffix instead.
async function applyImportPlan(
  draft: Draft,
  filePath: string,
  plan: ImportPlan,
  onAssetCopied: (path: string) => void,
): Promise<ImportApplyResult> {
  const { addAudio, addText, addVideo } = await import("./factory.js");
  const result: ImportApplyResult = { tracks: 0, clips: 0, captions: 0, placeholders: [] };
  const claimed = new Set(draft.tracks.map((t) => `${t.type}\u0000${t.name}`));
  const claimTrack = (kind: string, base: string): string => {
    let name = base;
    for (let n = 2; claimed.has(`${kind}\u0000${name}`); n++) name = `${base} (${n})`;
    claimed.add(`${kind}\u0000${name}`);
    return name;
  };
  for (const track of plan.tracks) {
    if (track.clips.length === 0) continue;
    const name = claimTrack(track.kind, track.name || track.kind);

    for (const clip of track.clips) {
      // Media on disk is staged into assets/ (the add-video/add-audio copy);
      // a MissingReference or a target_url that is not on disk becomes a
      // placeholder material for replace-media/relink to repair later.
      const onDisk = clip.mediaPath !== null && existsSync(clip.mediaPath);
      const placeholder = onDisk ? undefined : { path: clip.mediaPath ?? "", name: clip.name };
      const common = {
        onAssetCopied,
        path: clip.mediaPath ?? "",
        start: clip.targetStartUs,
        duration: clip.targetDurationUs,
        trackName: name,
        placeholder,
      };
      const created =
        track.kind === "video"
          ? addVideo(draft, filePath, common)
          : addAudio(draft, filePath, { ...common, volume: clip.volume ?? undefined });
      const segment = findSegment(draft, created.segmentId)?.segment;
      if (!segment) die(`import-timeline: created segment disappeared: ${created.segmentId}`);
      segment.source_timerange = { start: clip.sourceStartUs, duration: clip.sourceDurationUs };
      setSegmentSpeed(draft, segment, clip.speed);
      if (clip.volume !== null) segment.volume = clip.volume;
      // ExternalReference.available_range is the media's intrinsic length —
      // stamp it so a re-export reproduces the same available_range.
      if (clip.mediaDurationUs > 0) {
        const found = findMaterialGlobal(draft, created.materialId);
        if (found) found.material.duration = clip.mediaDurationUs;
      }
      if (placeholder) result.placeholders.push({ track: name, clip: clip.name, path: clip.mediaPath });
      result.clips++;
    }
    result.tracks++;
  }

  // Caption markers → text segments, grouped back onto the track names the
  // export recorded (one fresh text track per name, same de-collision rule).
  const byTrack = new Map<string, typeof plan.captions>();
  for (const cue of plan.captions) {
    const list = byTrack.get(cue.track) ?? [];
    list.push(cue);
    byTrack.set(cue.track, list);
  }
  for (const [base, cues] of byTrack) {
    const name = claimTrack("text", base);
    for (const cue of cues) {
      addText(draft, filePath, { text: cue.text, start: cue.startUs, duration: cue.durationUs, trackName: name });
      result.captions++;
    }
    result.tracks++;
  }
  return result;
}

async function cmdImportTimeline(positional: string[], flags: Flags): Promise<void> {
  const { initDraft } = await import("./factory.js");
  const { otioToImportPlan } = await import("./interchange.js");
  const otioPath = positional[1];
  if (!otioPath) die(`Missing OTIO file. Usage: ${IMPORT_TIMELINE_USAGE}`);
  if (!existsSync(otioPath)) die(`OTIO file not found: ${otioPath}`);
  if (flags.out && flags.into) die(`--out and --into are mutually exclusive. Usage: ${IMPORT_TIMELINE_USAGE}`);
  if (!flags.out && !flags.into) {
    die(
      `Pass --out <new-project> to build a fresh draft or --into <project> to append. Usage: ${IMPORT_TIMELINE_USAGE}`,
    );
  }

  let doc: unknown;
  try {
    doc = JSON.parse(stripBom(readFileSync(otioPath, "utf-8")));
  } catch (e) {
    die(`import-timeline: ${otioPath} is not valid JSON: ${(e as Error).message}`);
  }
  let plan: ImportPlan;
  try {
    plan = otioToImportPlan(doc, { mediaDir: path.dirname(path.resolve(otioPath)) });
  } catch (e) {
    die((e as Error).message);
  }

  let draft: Draft;
  let filePath: string;
  let draftPath: string;
  let template: ReturnType<typeof initDraft>["template"] | null = null;
  if (flags.out) {
    // Fresh draft from the template (or the store's newest project) — the same resolution init/compile use.
    const outDir = path.resolve(flags.out);
    const resolved = resolveTemplate(flags);
    const created = initDraft({
      name: path.basename(outDir),
      templateDir: resolved.templateDir,
      draftsDir: path.dirname(outDir),
      seed: resolved.seed,
    });
    template = created.template;
    ({ draft, filePath } = isDryRun() ? created : loadDraft(created.filePath));
    draftPath = created.draftPath;
    // Display name from the timeline, fps from the document's rate, so a
    // re-export converts at the same frame rate.
    if (plan.name) draft.name = plan.name;
    draft.fps = plan.rate;
  } else {
    ({ draft, filePath } = loadDraft(flags.into as string));
    draftPath = draftProjectDir(filePath);
  }

  // Refuse before addVideo/addAudio stage media or update the sidecar. Save
  // repeats the checks, so this does not relax the commit-time write guard.
  // A fresh dry-run has no on-disk target; init already checked its donor.
  if (!isDryRun() || flags.into) assertDraftWriteable(filePath, draft, { warnings: false });
  const copied: Array<{ path: string; dev: number; ino: number }> = [];
  // addVideo/addAudio register each medium in the sidecar as they stage it
  // (keeping a .bak), so a failed import has to take those entries back too.
  const sidecar = path.join(draftPath, "draft_meta_info.json");
  const sidecarFiles = [sidecar, `${sidecar}.bak`].map((file) => ({
    file,
    before: existsSync(file) ? readFileSync(file) : null,
  }));
  let applied: ImportApplyResult;
  try {
    applied = await applyImportPlan(draft, filePath, plan, (path) => {
      const { dev, ino } = lstatSync(path);
      copied.push({ path, dev, ino });
    });
    saveDraft(filePath, draft);
  } catch (error) {
    for (const { file, before } of sidecarFiles) {
      if (!existsSync(file)) continue;
      if (before === null) rmSync(file);
      else if (!readFileSync(file).equals(before)) writeFileSync(file, before);
    }
    // Deduplicated/pre-existing assets never enter this list. Preserve a file
    // replaced by another writer while the import was in progress too.
    for (const file of copied) {
      if (!existsSync(file.path)) continue;
      const current = lstatSync(file.path);
      if (current.isFile() && current.dev === file.dev && current.ino === file.ino) rmSync(file.path);
    }
    throw error;
  }

  out(
    {
      ok: true,
      mode: flags.out ? "out" : "into",
      draft_path: draftPath,
      file_path: filePath,
      tracks: applied.tracks,
      clips: applied.clips,
      gaps: plan.gaps,
      // Present only when the document carried caption markers, so documents
      // without them keep the previous JSON shape byte-for-byte.
      ...(plan.captions.length > 0 ? { captions: applied.captions } : {}),
      placeholders: applied.placeholders,
      duration_us: draft.duration,
      skipped: plan.skipped,
      // Present only for --out (a draft was created), so --into keeps its shape.
      ...(template ? { template } : {}),
    },
    flags,
  );
  if (!flags.quiet) {
    const seeded = template ? describeTemplate(template) : null;
    if (seeded) process.stderr.write(`${seeded}\n`);
    for (const skip of plan.skipped) {
      process.stderr.write(`skipped in "${skip.track}" (${skip.type}): ${skip.reason}\n`);
    }
    for (const ph of applied.placeholders) {
      process.stderr.write(
        `placeholder: "${ph.clip}" on track "${ph.track}" (${ph.path ?? "no media reference"}) — swap in the file with \`capcut replace-media\`\n`,
      );
    }
  }
}

// The one walk both subtitle exporters share: per text track, one cue per
// segment with the material's text and repaired code-unit style ranges, plus
// the material itself for exporters that carry styling (export-ass).
function textTrackCues(draft: Draft): Array<Array<SegmentCue & { material: MaterialText }>> {
  return getTracksByType(draft, "text").map((track) =>
    track.segments.flatMap((seg) => {
      const mat = resolveSegmentTextMaterial(draft, seg)?.material;
      if (!mat) return [];
      const t = seg.target_timerange;
      return [
        {
          startUs: t.start,
          endUs: t.start + t.duration,
          text: extractText(mat.content),
          styleRanges: extractCodeUnitStyleRanges(mat.content),
          material: mat,
        },
      ];
    }),
  );
}

async function cmdExportSrt(draft: Draft, flags: Flags): Promise<void> {
  const { collapseKaraokeRuns, cueWords, renderSrt, renderVtt } = await import("./srt.js");
  const granularity = flags.granularity ?? "line";
  const format = flags.format ?? "srt";
  const cues: SegmentCue[] = [];
  for (const entries of textTrackCues(draft)) {
    // Word granularity: karaoke runs (one word-timed segment per word) carry
    // real word timings; other cues fall back to length-weighted interpolation.
    if (granularity === "word") cues.push(...collapseKaraokeRuns(entries));
    else cues.push(...entries);
  }
  cues.sort((a, b) => a.startUs - b.startUs);
  if (format === "vtt") {
    process.stdout.write(renderVtt(cues, granularity === "word"));
  } else if (granularity === "word") {
    const words = cues.flatMap((c) => cueWords(c).map((w) => ({ startUs: w.startUs, endUs: w.endUs, text: w.word })));
    process.stdout.write(renderSrt(words));
  } else {
    process.stdout.write(renderSrt(cues));
  }
}

// Styled ASS export: [Script Info] PlayRes from the draft canvas, one [V4+
// Styles] line per distinct material styling, one Dialogue per text segment
// with the material's non-default style ranges as inline overrides. With
// --karaoke, cues collapse the way `export-srt --granularity word` does and
// each Dialogue carries {\k} word timing instead of range overrides — the
// highlight becomes the style's Primary/Secondary colour pair.
async function cmdExportAss(draft: Draft, flags: Flags): Promise<void> {
  const { assStyleFromMaterial, renderAss } = await import("./ass.js");
  const { collapseKaraokeRuns, cueWords } = await import("./srt.js");

  const parts = new Map<string, ReturnType<typeof assStyleFromMaterial>>();
  const partsOf = (mat: MaterialText) => {
    let p = parts.get(mat.id);
    if (!p) {
      p = assStyleFromMaterial(mat);
      parts.set(mat.id, p);
    }
    return p;
  };
  const styles: AssStyleDef[] = [];
  const styleNames = new Map<string, string>();
  const styleNameFor = (def: Omit<AssStyleDef, "name">): string => {
    const signature = JSON.stringify(def);
    let name = styleNames.get(signature);
    if (!name) {
      name = styles.length === 0 ? "Default" : `Default${styles.length + 1}`;
      styleNames.set(signature, name);
      styles.push({ ...def, name });
    }
    return name;
  };

  const events: AssEvent[] = [];
  for (const entries of textTrackCues(draft)) {
    if (flags.karaoke) {
      // The track's highlight colour: the first span colour that differs from
      // its material's base — the paint caption --karaoke moves word to word.
      let highlight: string | undefined;
      for (const e of entries) {
        highlight ??= partsOf(e.material).spans.find((s) => s.color !== undefined)?.color;
      }
      for (const cue of collapseKaraokeRuns(entries)) {
        const rep = entries.find((e) => e.startUs === cue.startUs && e.text === cue.text) ?? entries[0];
        const base = partsOf(rep.material).style;
        const def = highlight ? { ...base, color: highlight, secondaryColor: base.color } : base;
        events.push({
          startUs: cue.startUs,
          endUs: cue.endUs,
          text: cue.text,
          style: styleNameFor(def),
          words: cueWords(cue),
        });
      }
    } else {
      for (const e of entries) {
        const p = partsOf(e.material);
        events.push({
          startUs: e.startUs,
          endUs: e.endUs,
          text: e.text,
          style: styleNameFor(p.style),
          spans: p.spans.length > 0 ? p.spans : undefined,
        });
      }
    }
  }
  events.sort((a, b) => a.startUs - b.startUs);

  const rendered = renderAss({
    title: draft.name || undefined,
    playResX: draft.canvas_config?.width || 1920,
    playResY: draft.canvas_config?.height || 1080,
    styles,
    events,
  });
  if (flags.out) {
    if (!isDryRun()) writeFileSync(flags.out, rendered, "utf-8");
    out(
      { ok: true, out: flags.out, events: events.length, styles: styles.length || 1, karaoke: Boolean(flags.karaoke) },
      flags,
    );
  } else {
    process.stdout.write(rendered);
  }
}

// --- Discovery & drill-down ---

function cmdMaterials(draft: Draft, flags: Flags): void {
  const matTypes = getMaterialTypes(draft);
  if (flags.track) {
    // --type filter: list items of that material type
    const key = flags.track; // reuse --track flag as --type
    const arr = draft.materials[key];
    if (!arr || !Array.isArray(arr)) die(`Unknown material type: ${key}`);
    const items = arr.map((m: Record<string, unknown>) => {
      const summary: Record<string, unknown> = { id: m.id };
      if (m.name !== undefined) summary.name = m.name;
      if (m.material_name !== undefined) summary.name = m.material_name;
      if (m.path !== undefined) summary.path = m.path;
      if (m.duration !== undefined) summary.duration_us = m.duration;
      if (m.type !== undefined) summary.type = m.type;
      summary.fields = Object.keys(m).length;
      return summary;
    });
    if (flags.human) {
      if (items.length === 0) {
        console.log(`No ${key} materials.`);
        return;
      }
      console.log(`ID        Name/Path                                    Fields`);
      for (const item of items) {
        const label = (item.name || item.path || "") as string;
        console.log(
          `${(item.id as string).slice(0, 8)}  ${label.slice(0, 44).padEnd(44)} ${String(item.fields).padStart(3)}`,
        );
      }
    } else {
      out(items, flags);
    }
    return;
  }
  if (flags.human) {
    console.log(`Type                          Count`);
    for (const m of matTypes) {
      console.log(`${m.type.padEnd(28)} ${String(m.count).padStart(5)}`);
    }
  } else {
    out(matTypes, flags);
  }
}

function cmdSegmentDetail(draft: Draft, segId: string, flags: Flags): void {
  const result = findSegment(draft, segId);
  if (!result) die(`Segment not found: ${segId}`);
  const seg = result.segment;
  // Resolve the primary material
  const mat = findMaterialGlobal(draft, seg.material_id);
  const detail = {
    ...seg,
    _track_type: result.track.type,
    _track_name: result.track.name,
    _track_id: result.track.id,
    _material: mat ? { _type: mat.type, ...mat.material } : null,
  };
  if (flags.human) {
    console.log(JSON.stringify(detail, null, 2));
  } else {
    out(detail, flags);
  }
}

function cmdMaterialDetail(draft: Draft, matId: string, flags: Flags): void {
  const result = findMaterialGlobal(draft, matId);
  if (!result) die(`Material not found: ${matId}`);
  const detail = { _type: result.type, ...result.material };
  if (flags.human) {
    console.log(JSON.stringify(detail, null, 2));
  } else {
    out(detail, flags);
  }
}

// --- Add commands ---

// Licence provenance echoed after a Wikimedia fetch. add-video appends the
// media triple; the key ORDER is the emitted JSON's order, so the shared keys
// stay first exactly as both callers wrote them.
function wikimediaPayload(asset: WikimediaAsset, withMedia = false): Record<string, unknown> {
  const block: Record<string, unknown> = {
    file_title: asset.fileTitle,
    license: asset.license.raw,
    license_class: asset.license.class,
    artist: asset.license.artist,
    credit: asset.license.credit,
    description_url: asset.descriptionUrl,
  };
  if (withMedia) {
    block.width = asset.width;
    block.height = asset.height;
    block.mime = asset.mime;
  }
  return block;
}

async function cmdAddAudio(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addAudio, resolveAssetPath } = await import("./factory.js");
  const { probeMedia } = await import("./probe.js");
  const audioPath = positional[2];
  const startStr = positional[3];
  const durationStr = positional[4];
  if (!audioPath || !startStr) die("Usage: capcut add-audio <project> <file-or-wikimedia-url> <start> [duration]");
  // Wikimedia URLs go through the license-gated fetcher; locals pass through.
  const { localPath, asset, warning } = await resolveAssetPath(audioPath, filePath, "audio", flags.forceLicense);
  const absPath = path.resolve(localPath);
  const start = parseTimeInput(startStr);
  const media = flags.noProbe ? null : probeMedia(absPath, flags.ffprobeCmd);
  const duration = durationStr ? parseTimeInput(durationStr) : media?.durationUs;
  if (!duration || duration <= 0) {
    die("Audio duration was omitted and ffprobe could not determine it. Pass duration explicitly or install ffprobe.");
  }
  if (durationStr && media?.durationUs && duration > media.durationUs + 10_000) {
    die(`Requested duration ${duration}us exceeds source duration ${media.durationUs}us.`);
  }
  const opts: AddAudioOptions = {
    path: absPath,
    start,
    duration,
    volume: flags.volume,
    trackName: flags.trackName,
  };
  const result = addAudio(draft, filePath, opts);
  saveDraft(filePath, draft);
  const payload: Record<string, unknown> = {
    ok: true,
    segment_id: result.segmentId,
    material_id: result.materialId,
    track_id: result.trackId,
    path: absPath,
    start_us: start,
    duration_us: duration,
    duration_source: durationStr ? "argument" : "ffprobe",
    media_probe: media,
    registration: result.registered ? "draft_materials" : "none",
  };
  if (asset) payload.wikimedia = wikimediaPayload(asset);
  if (warning) payload.warning = warning;
  out(payload, flags);
}

async function cmdTts(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { normalizeSpeech } = await import("./number-speech.js");
  const { buildTtsArgv, collisionSafeOutPath, synthesizeSpeech } = await import("./tts.js");
  const { addAudio } = await import("./factory.js");
  const { probeMedia } = await import("./probe.js");
  if (flags.text !== undefined && flags.textFile !== undefined) {
    die("--text and --text-file are mutually exclusive. Pass one text source.");
  }
  let text = flags.text;
  if (flags.textFile !== undefined) {
    if (!existsSync(flags.textFile)) die(`Text file not found: ${flags.textFile}`);
    text = stripBom(readFileSync(flags.textFile, "utf-8"));
  }
  if (text === undefined) {
    die(
      "Missing --text <string> or --text-file <path>. " +
        "Usage: capcut tts <project> [start] [duration] (--text <string> | --text-file <path>) --tts-cmd <template>",
    );
  }
  text = text.trim();
  if (text.length === 0) die("The voiceover text is empty. Pass non-empty --text or --text-file content.");
  if (!flags.ttsCmd) {
    die(
      "Missing --tts-cmd <template>. tts runs a local TTS tool you provide (without a shell): {out} is replaced " +
        "with the .wav path the tool must write; {text} with the text as a single argument, or the text is piped " +
        "to stdin when the template has no {text}. Known-working examples:\n" +
        "  --tts-cmd 'piper --model en_US-amy-medium --output_file {out}'   (reads text on stdin)\n" +
        "  --tts-cmd 'say -o {out} {text}'                                  (macOS)\n" +
        "  --tts-cmd 'espeak-ng -w {out} {text}'\n" +
        "The tool must write a wav (or other CapCut-supported) audio file at {out}.",
    );
  }
  // The lexicon rewrites only what the engine hears; refusals land here,
  // before any engine runs.
  let lexicon: { rules: number; applied: LexiconApplied[]; spoken_text: string } | undefined;
  if (flags.lexicon !== undefined) {
    const { applyLexicon, LexiconError, parseLexicon } = await import("./lexicon.js");
    if (!existsSync(flags.lexicon)) die(`refused [lexicon-invalid]: lexicon file not found: ${flags.lexicon}`);
    let doc: unknown;
    try {
      doc = JSON.parse(stripBom(readFileSync(flags.lexicon, "utf-8")));
    } catch (e) {
      die(`refused [lexicon-invalid]: ${flags.lexicon} is not valid JSON (${(e as Error).message}).`);
    }
    try {
      const rules = parseLexicon(doc);
      const r = applyLexicon(text, rules);
      lexicon = { rules: rules.length, applied: r.applied, spoken_text: r.spoken_text };
    } catch (e) {
      if (e instanceof LexiconError) die(`refused [${e.gate}]: ${flags.lexicon}: ${e.message}`);
      throw e;
    }
    if (lexicon.spoken_text.trim().length === 0) {
      die("refused [lexicon-invalid]: the lexicon rewrote the voiceover text to nothing; there is nothing to speak.");
    }
  }
  const spokenText = normalizeSpeech(lexicon?.spoken_text ?? text, flags.normalizeNumbers);
  const start = positional[2] ? parseTimeInput(positional[2]) : 0;
  const durationStr = positional[3];
  // Synthesize straight into the dir addAudio copies into (like the Wikimedia
  // fetch path) so its copyAssetDeduped becomes a no-op on the same file.
  const assetsDir = path.resolve(draftProjectDir(filePath), "assets", "audio");
  const outPath = collisionSafeOutPath(assetsDir);
  const noDuration =
    "The synthesized audio's duration could not be probed. Pass duration explicitly or install ffprobe.";
  if (isDryRun()) {
    // The engine is not run, so what only its audio can tell (size, probe, an omitted duration) is null.
    const { delivery } = buildTtsArgv(flags.ttsCmd, spokenText, outPath);
    const planned = durationStr ? parseTimeInput(durationStr) : null;
    if (planned === null ? flags.noProbe : planned <= 0) die(noDuration);
    saveDraft(filePath, draft); // writes nothing: previews the version warning
    out(
      {
        ok: true,
        executed: false,
        path: outPath,
        bytes: null,
        text_chars: text.length,
        text_delivery: delivery,
        spoken_text: spokenText,
        start_us: start,
        duration_us: planned,
        duration_source: planned === null ? null : "argument",
        media_probe: null,
        ...(lexicon ? { lexicon } : {}),
      },
      flags,
    );
    return;
  }
  const synthesis = synthesizeSpeech(spokenText, flags.ttsCmd, outPath);
  const media = flags.noProbe ? null : probeMedia(outPath, flags.ffprobeCmd);
  const duration = durationStr ? parseTimeInput(durationStr) : media?.durationUs;
  if (!duration || duration <= 0) {
    die(noDuration);
  }
  if (durationStr && media?.durationUs && duration > media.durationUs + 10_000) {
    die(`Requested duration ${duration}us exceeds synthesized duration ${media.durationUs}us.`);
  }
  const result = addAudio(draft, filePath, {
    path: outPath,
    start,
    duration,
    volume: flags.volume,
    trackName: flags.trackName,
  });
  saveDraft(filePath, draft);
  out(
    {
      ok: true,
      segment_id: result.segmentId,
      material_id: result.materialId,
      track_id: result.trackId,
      path: outPath,
      bytes: synthesis.bytes,
      text_chars: text.length,
      text_delivery: synthesis.delivery,
      start_us: start,
      duration_us: duration,
      duration_source: durationStr ? "argument" : "ffprobe",
      media_probe: media,
      // Offsets are UTF-16 code unit indices into the trimmed source text;
      // text_chars above stays the original (displayed) text's length.
      ...(lexicon ? { lexicon } : {}),
    },
    flags,
  );
}

async function cmdDub(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { normalizeSpeech } = await import("./number-speech.js");
  const { collisionSafeOutPath, synthesizeSpeech, ttsTextWouldBeOption } = await import("./tts.js");
  const { cueSpeechText, planDubClips } = await import("./dub.js");
  const { addAudio } = await import("./factory.js");
  const { probeMedia } = await import("./probe.js");
  const source = positional[2];
  if (!existsSync(source)) die(`Subtitle file not found: ${source}`);
  if (!flags.ttsCmd) {
    die(
      "Missing --tts-cmd <template>. dub runs a local TTS tool you provide once per cue (without a shell): {out} is " +
        "the .wav path the tool must write; {text} the cue's text as one argument, or the text is piped to stdin.",
    );
  }
  if (flags.noProbe) die("dub measures every clip with ffprobe to place it; --no-probe is not available here.");
  const peakModule = flags.normalizePeak !== undefined ? await import("./loudness.js") : undefined;
  const peakOptions =
    peakModule && flags.normalizePeak !== undefined
      ? peakModule.peakNormalizationOptions(flags.normalizePeak, flags.maxGainDb)
      : undefined;
  if (peakOptions && flags.volume !== undefined && flags.volume !== 1) {
    die("--normalize-peak sets each clip's volume; use it without a separate --volume adjustment.");
  }
  let cues: Array<{ index: number; startUs: number; endUs: number; text: string }>;
  try {
    cues = readSubtitleCues(source, flags.encoding);
  } catch (e) {
    die(`${source}: ${(e as Error).message}`);
  }
  if (cues.length === 0) die(`${source} has no cues to dub.`);
  let rules: unknown[] | undefined;
  const lexiconMod = flags.lexicon !== undefined ? await import("./lexicon.js") : undefined;
  if (lexiconMod && flags.lexicon !== undefined) {
    if (!existsSync(flags.lexicon)) die(`refused [lexicon-invalid]: lexicon file not found: ${flags.lexicon}`);
    try {
      rules = lexiconMod.parseLexicon(JSON.parse(stripBom(readFileSync(flags.lexicon, "utf-8"))));
    } catch (e) {
      die(`refused [lexicon-invalid]: ${flags.lexicon}: ${(e as Error).message}`);
    }
  }
  const trackName = flags.trackName ?? "dub";
  const assetsDir = path.resolve(draftProjectDir(filePath), "assets", "audio");
  const made: string[] = [];
  const spoken: Array<{ cue: number; startUs: number; speechUs: number; path: string; text: string }> = [];
  const skipped: number[] = [];
  // What each cue says, decided before any TTS run: a cue whose text would reach the tool as an option is refused
  // here, so subtitles (untrusted text) never change how the tool runs, and nothing is written.
  const todo: Array<{ cue: (typeof cues)[number]; text: string }> = [];
  for (const cue of cues) {
    let text = cueSpeechText(cue.text, false);
    if (lexiconMod && rules) text = lexiconMod.applyLexicon(text, rules as never).spoken_text.trim();
    text = normalizeSpeech(text, flags.normalizeNumbers);
    if (!text) {
      skipped.push(cue.index);
      continue;
    }
    if (ttsTextWouldBeOption(flags.ttsCmd, text)) {
      die(
        `refused [dub-text-option]: cue ${cue.index}'s text starts with "-", and --tts-cmd passes {text} as its own ` +
          "argument, so the TTS tool would read it as an option. Use a --tts-cmd without {text} (the text then goes to " +
          "the tool's stdin) or change the cue. Nothing was written.",
      );
    }
    todo.push({ cue, text });
  }
  if (isDryRun()) {
    out(
      {
        ok: true,
        source,
        track_name: trackName,
        cues: cues.length,
        planned_cues: todo.map(({ cue, text }) => ({ cue: cue.index, start_us: cue.startUs, text })),
        skipped_cues: skipped,
        executed: false,
        ...(peakOptions
          ? {
              normalization: {
                target_peak_dbfs: peakOptions.targetPeakDbfs,
                max_gain_db: peakOptions.maxGainDb,
                measured: false,
              },
            }
          : {}),
      },
      flags,
    );
    return;
  }
  try {
    for (const { cue, text } of todo) {
      const outPath = collisionSafeOutPath(assetsDir, `dub-${String(cue.index).padStart(3, "0")}`);
      made.push(outPath);
      synthesizeSpeech(text, flags.ttsCmd, outPath);
      const media = probeMedia(outPath, flags.ffprobeCmd);
      if (!media?.durationUs || media.durationUs <= 0) {
        throw new Error(
          `the clip for cue ${cue.index} has no duration ffprobe can read (${outPath}); install ffprobe.`,
        );
      }
      spoken.push({ cue: cue.index, startUs: cue.startUs, speechUs: media.durationUs, path: outPath, text });
    }
  } catch (e) {
    for (const file of made) rmSync(file, { force: true });
    die(`dub: ${(e as Error).message} Nothing was written.`);
  }
  if (spoken.length === 0) die(`${source}: no cue has text to speak.`);
  const track = draft.tracks.find((t) => t.type === "audio" && t.name === trackName);
  const occupied = (track?.segments ?? []).map((s) => ({
    startUs: s.target_timerange.start,
    endUs: s.target_timerange.start + s.target_timerange.duration,
  }));
  const plan = planDubClips(spoken, occupied, flags.trimOverlap === true);
  if (plan.refusals.length) {
    for (const file of made) rmSync(file, { force: true });
    die(
      `refused [dub-overlap]: ${plan.refusals.join("; ")}. Shorten those cues' text or pass --trim-overlap. Nothing was written.`,
    );
  }
  const levels = new Map<string, import("./loudness.js").PeakNormalization>();
  try {
    if (peakModule && peakOptions) {
      for (const clip of plan.clips) {
        levels.set(
          clip.path,
          peakModule.normalizeClipPeak(clip.path, clip.durationUs, { ...peakOptions, ffmpegCmd: flags.ffmpegCmd }),
        );
      }
    }
  } catch (e) {
    for (const file of made) rmSync(file, { force: true });
    die(`dub: ${(e as Error).message} Nothing was written.`);
  }
  // Placing the clips or saving the draft can still refuse (the write guard, for one): the clips go with it.
  let clips: Array<Record<string, unknown>>;
  try {
    clips = plan.clips.map((clip) => {
      const result = addAudio(draft, filePath, {
        path: clip.path,
        start: clip.startUs,
        duration: clip.durationUs,
        volume: levels.get(clip.path)?.volume ?? flags.volume,
        trackName,
      });
      return {
        cue: clip.cue,
        segment_id: result.segmentId,
        path: clip.path,
        start_us: clip.startUs,
        duration_us: clip.durationUs,
        speech_us: clip.speechUs,
        trimmed: clip.trimmed,
        ...(levels.has(clip.path) ? { normalization: levels.get(clip.path) } : {}),
        text: clip.text,
      };
    });
    saveDraft(filePath, draft);
  } catch (e) {
    for (const file of made) rmSync(file, { force: true });
    throw e;
  }
  out({ ok: true, source, track_name: trackName, cues: cues.length, clips, skipped_cues: skipped }, flags);
}

async function cmdAddVideo(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addVideo, resolveAssetPath } = await import("./factory.js");
  const { probeMedia } = await import("./probe.js");
  const videoPath = positional[2];
  const startStr = positional[3];
  const durationStr = positional[4];
  if (!videoPath || !startStr) die("Usage: capcut add-video <project> <file-or-wikimedia-url> <start> [duration]");
  const { localPath, asset, warning } = await resolveAssetPath(videoPath, filePath, "video", flags.forceLicense);
  const absPath = path.resolve(localPath);
  const start = parseTimeInput(startStr);
  const extension = path.extname(absPath).slice(1).toLowerCase();
  const isPhoto = ["jpg", "jpeg", "png", "webp", "bmp", "tiff"].includes(extension);
  const media = flags.noProbe ? null : probeMedia(absPath, flags.ffprobeCmd);
  // ffprobe often reports a single image as a very short video stream. A
  // photo's timeline duration is user-authored, so never infer or cap it from
  // that synthetic stream duration.
  const duration = durationStr ? parseTimeInput(durationStr) : isPhoto ? undefined : media?.durationUs;
  if (!duration || duration <= 0) {
    die("Video duration was omitted and ffprobe could not determine it. Photos still require an explicit duration.");
  }
  if (!isPhoto && durationStr && media?.durationUs && duration > media.durationUs + 10_000) {
    die(`Requested duration ${duration}us exceeds source duration ${media.durationUs}us.`);
  }

  // Resolve the source dimensions. Explicit --width/--height always win; otherwise
  // probe the file with ffprobe (best-effort) so portrait sources are not forced
  // into the 1920x1080 landscape default. If neither is available, addVideo falls
  // back to 1920x1080 and we surface a warning so the user can override.
  let width = flags.width;
  let height = flags.height;
  let dimensionSource = width && height ? "flags" : "default";
  let dimensionWarning: string | undefined;
  if (!(width && height)) {
    if (media?.width && media.height) {
      width = media.width;
      height = media.height;
      dimensionSource = "ffprobe";
    } else {
      dimensionWarning =
        "Could not detect dimensions (ffprobe unavailable or failed); defaulted to 1920x1080. Pass --width/--height to override.";
    }
  }

  const opts: AddVideoOptions = {
    path: absPath,
    start,
    duration,
    trackName: flags.trackName,
    width,
    height,
  };
  const result = addVideo(draft, filePath, opts);
  saveDraft(filePath, draft);
  const payload: Record<string, unknown> = {
    ok: true,
    segment_id: result.segmentId,
    material_id: result.materialId,
    track_id: result.trackId,
    path: absPath,
    start_us: start,
    duration_us: duration,
    duration_source: durationStr ? "argument" : "ffprobe",
    width: width ?? 1920,
    height: height ?? 1080,
    dimension_source: dimensionSource,
    media_probe: media,
    registration: result.registered ? "draft_materials" : "none",
  };
  if (asset) payload.wikimedia = wikimediaPayload(asset, true);
  const warnings = [warning, dimensionWarning].filter(Boolean);
  if (warnings.length) payload.warning = warnings.join(" ");
  out(payload, flags);
}

// The text-styling flags, lifted verbatim into the options object setTextStyle
// takes. add-text also counts the defined values here to decide whether any
// styling was asked for, so the key set is load-bearing.
function textStyleOptsFromFlags(flags: Flags): TextStyleOptions {
  return {
    alpha: flags.alpha,
    vertical: flags.vertical,
    fixedWidth: flags.fixedWidth,
    fixedHeight: flags.fixedHeight,
    shadow: flags.shadow,
    shadowAlpha: flags.shadowAlpha,
    shadowAngle: flags.shadowAngle,
    shadowColor: flags.shadowColor,
    shadowDistance: flags.shadowDistance,
    shadowSmoothing: flags.shadowSmoothing,
    borderWidth: flags.borderWidth,
    borderColor: flags.borderColor,
    borderAlpha: flags.borderAlpha,
    bgColor: flags.bgColor,
    bgAlpha: flags.bgAlpha,
    bgStyle: flags.bgStyle,
    bgRoundRadius: flags.bgRoundRadius,
    bgWidth: flags.bgWidth,
    bgHeight: flags.bgHeight,
    bgHOffset: flags.bgHOffset,
    bgVOffset: flags.bgVOffset,
  };
}

// Explicit CLI flags beat preset values: stamp the flag values over a clone of
// the preset before applying, so the apply step is the single writer.
function presetWithFlagOverrides(preset: TextStylePreset, flags: Flags): TextStylePreset {
  const p = structuredClone(preset);
  if (flags.fontSize !== undefined) p.style.font_size = flags.fontSize;
  if (flags.color !== undefined) p.style.text_color = flags.color;
  if (flags.align !== undefined) p.style.alignment = flags.align;
  if (p.transform) {
    if (flags.x !== undefined) p.transform.x = flags.x;
    if (flags.y !== undefined) p.transform.y = flags.y;
  }
  // --color / --font-size cover the whole cue, so they must also win over any
  // preset text_ranges (karaoke/highlight blocks). Otherwise applyTextPreset's
  // setTextRanges pass runs LAST and re-stamps the preset's per-range colours
  // and sizes over the flag values just mirrored into styles[0] — silently
  // defeating the documented "explicit flags override preset values" contract.
  if (p.text_ranges && p.text_ranges.length > 0) {
    for (const r of p.text_ranges) {
      if (flags.color !== undefined) r.font_color = flags.color;
      if (flags.fontSize !== undefined) r.font_size = flags.fontSize;
    }
  }
  return p;
}

async function cmdAddText(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addText } = await import("./factory.js");
  const { applyTextPreset, loadPresetFile } = await import("./preset.js");
  const startStr = positional[2];
  const durationStr = positional[3];
  const text = positional.slice(4).join(" ");
  if (!text) die("Missing text. Usage: capcut add-text <project> <start> <duration> <text>");
  const preset = flags.preset ? loadPresetFile(flags.preset) : null;
  const start = parseTimeInput(startStr);
  const duration = parseTimeInput(durationStr);
  const opts: AddTextOptions = {
    text,
    start,
    duration,
    fontSize: flags.fontSize,
    color: flags.color,
    alignment: flags.align,
    x: flags.x,
    y: flags.y,
    trackName: flags.trackName,
  };
  const result = addText(draft, filePath, opts);
  if (preset) applyTextPreset(draft, result.segmentId, presetWithFlagOverrides(preset, flags));
  saveDraft(filePath, draft);
  out(
    {
      ok: true,
      segment_id: result.segmentId,
      material_id: result.materialId,
      track_id: result.trackId,
      text,
      start_us: start,
      duration_us: duration,
      ...(flags.preset ? { preset: flags.preset } : {}),
    },
    flags,
  );
}

async function cmdKeyframe(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addKeyframes, keyframeProperties, keyframePropertyAliases, parseKeyframeValue } = await import(
    "./decorators.js"
  );
  const segId = positional[2];
  if (!segId) die("Usage: capcut keyframe <project> <id> <property> <time> <value>  (or --batch with JSONL on stdin)");
  const propertyHelp = (): string =>
    `Properties: ${keyframeProperties().join(", ")}\nAliases: ${Object.entries(keyframePropertyAliases())
      .map(([alias, canonical]) => `${alias}=${canonical}`)
      .join(", ")}`;

  const inputs: KeyframeInput[] = [];

  if (flags.batch) {
    const raw = stripBom(readFileSync(0, "utf-8")).trim();
    if (!raw) die("No input on stdin for --batch");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const op = JSON.parse(trimmed) as {
        property?: string;
        time?: string | number;
        value?: string | number;
        easing?: string;
      };
      if (!op.property || op.time === undefined || op.value === undefined) {
        die(`batch keyframe requires {property, time, value} per line; got: ${trimmed}`);
      }
      const timeUs = typeof op.time === "number" ? op.time : parseTimeInput(op.time);
      const value = parseKeyframeValue(op.property, String(op.value));
      inputs.push({ property: op.property, timeUs, value, easing: op.easing });
    }
  } else {
    const property = positional[3];
    const timeStr = positional[4];
    const valueStr = positional[5];
    if (!property || !timeStr || valueStr === undefined) {
      die(`Usage: capcut keyframe <project> <id> <property> <time> <value>\n${propertyHelp()}`);
    }
    const timeUs = parseTimeInput(timeStr);
    const value = parseKeyframeValue(property, valueStr);
    inputs.push({ property, timeUs, value });
  }

  const result = addKeyframes(draft, segId, inputs, flags.easing);
  saveDraft(filePath, draft);
  for (const warning of result.warnings) process.stderr.write(`Warning: ${warning}\n`);
  out(
    {
      ok: true,
      id: result.segmentId,
      added: result.added,
      lists: result.lists,
      // Only when a hold was emulated, so existing output stays byte-identical.
      ...(result.holdKeyframes > 0 ? { hold_keyframes: result.holdKeyframes } : {}),
      ...(result.warnings.length ? { warnings: result.warnings } : {}),
    },
    flags,
  );
}

async function cmdTransition(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addTransition } = await import("./decorators.js");
  const segId = positional[2];
  const slug = positional[3];
  const ns: Namespace = flags.jianying ? "jianying" : "capcut";
  if (!segId || !slug)
    die(
      `Usage: capcut transition <project> <id> <slug> [--duration <s>] [--jianying]\nSlugs: capcut enums --transitions${ns === "jianying" ? " --jianying" : ""}`,
    );
  const durUs = flags.duration ? parseTimeInput(flags.duration) : undefined;
  const result = addTransition(draft, segId, slug, durUs, ns);
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdMask(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addMask, maskSlugs } = await import("./decorators.js");
  const { MASK_FIELDS } = await import("./mask-fields.js");
  const segId = positional[2];
  const slug = positional[3];
  const ns: Namespace = flags.jianying ? "jianying" : "capcut";
  if (!segId) die(`Usage: capcut mask <project> <id> <slug> [flags]  |  --off\nSlugs: ${maskSlugs(ns).join(", ")}`);
  if (flags.off) {
    const found = findSegment(draft, segId);
    if (!found) die(`Segment not found: ${segId}`);
    const seg = found.segment;
    // Strip refs across every mask array variant, not only the CLI's write
    // target — the mask may have been written by the app or an older CLI.
    const masksArr = MASK_FIELDS.flatMap((field) => (draft.materials[field] || []) as Array<Record<string, unknown>>);
    const before = (seg.extra_material_refs || []).length;
    seg.extra_material_refs = (seg.extra_material_refs || []).filter(
      (r) => !masksArr.some((m) => (m as { id?: string }).id === r),
    );
    saveDraft(filePath, draft);
    out({ ok: true, id: seg.id, removed: before - (seg.extra_material_refs || []).length }, flags);
    return;
  }
  if (!slug) die(`Usage: capcut mask <project> <id> <slug> [flags]\nSlugs: ${maskSlugs(ns).join(", ")}`);
  const opts: MaskOptions = {
    centerX: flags.centerX,
    centerY: flags.centerY,
    size: flags.size,
    rotation: flags.rotation,
    feather: flags.feather,
    invert: flags.invert,
    rectWidth: flags.rectWidth,
    roundCorner: flags.roundCorner,
    field: flags.maskField,
  };
  const result = addMask(draft, segId, slug, opts, ns);
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdBgBlur(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { setBgBlur } = await import("./decorators.js");
  const segId = positional[2];
  const arg = positional[3];
  if (!segId) die(`Usage: capcut bg-blur <project> <id> <1|2|3|4>  |  --off`);
  let level: 1 | 2 | 3 | 4 | "off";
  if (flags.off) level = "off";
  else {
    const n = parseInt(arg ?? "", 10);
    if (![1, 2, 3, 4].includes(n)) die(`bg-blur level must be 1, 2, 3, or 4 (or --off)`);
    level = n as 1 | 2 | 3 | 4;
  }
  const result = setBgBlur(draft, segId, level);
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdTextStyle(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { requireTextMaterial, setTextStyle } = await import("./decorators.js");
  const { applyTextPreset, loadPresetFile } = await import("./preset.js");
  const segId = positional[2];
  if (!segId) die(`Usage: capcut text-style <project> <id> [flags]`);
  const opts = textStyleOptsFromFlags(flags);
  const applied: string[] = [];
  let materialId = "";
  if (flags.preset) {
    const presetResult = applyTextPreset(draft, segId, presetWithFlagOverrides(loadPresetFile(flags.preset), flags));
    materialId = presetResult.materialId;
    applied.push(...presetResult.applied);
  }
  // Explicit flags run after the preset so they override its values.
  const result = setTextStyle(draft, segId, {
    ...opts,
    fontSize: flags.fontSize,
    color: flags.color,
    alignment: flags.align,
  });
  materialId = result.materialId;
  applied.push(...result.applied);
  const { seg } = requireTextMaterial(draft, segId);
  if ((flags.x !== undefined || flags.y !== undefined) && seg.clip) {
    seg.clip.transform = {
      x: flags.x ?? seg.clip.transform.x,
      y: flags.y ?? seg.clip.transform.y,
    };
    applied.push("transform");
  }
  if (applied.length === 0) die(`No styling flags provided. See 'capcut --help'.`);
  saveDraft(filePath, draft);
  out({ ok: true, id: segId, material_id: materialId, applied }, flags);
}

async function cmdRestyle(draft: Draft, filePath: string, flags: Flags): Promise<void> {
  const { setTextStyle } = await import("./decorators.js");
  const { applyTextPreset, loadPresetFile } = await import("./preset.js");
  if (!flags.preset) die("restyle requires --preset <preset.json>.");
  const tracks = draft.tracks.filter(
    (track) => track.type === "text" && (flags.trackName === undefined || track.name === flags.trackName),
  );
  if (tracks.length === 0) {
    die(flags.trackName ? `No text track named: ${flags.trackName}` : "Draft has no text tracks.");
  }
  const preset = presetWithFlagOverrides(loadPresetFile(flags.preset), flags);
  const styleOpts = textStyleOptsFromFlags(flags);
  const segments = tracks.flatMap((track) => track.segments);
  const applied = new Set<string>();
  for (const segment of segments) {
    for (const field of applyTextPreset(draft, segment.id, preset).applied) applied.add(field);
    for (const field of setTextStyle(draft, segment.id, styleOpts).applied) applied.add(field);
    if ((flags.x !== undefined || flags.y !== undefined) && segment.clip) {
      segment.clip.transform = {
        x: flags.x ?? segment.clip.transform.x,
        y: flags.y ?? segment.clip.transform.y,
      };
      applied.add("transform");
    }
  }
  saveDraft(filePath, draft);
  out(
    {
      ok: true,
      preset: flags.preset,
      track_name: flags.trackName ?? null,
      tracks: tracks.length,
      segments: segments.length,
      applied: [...applied],
    },
    flags,
  );
}

async function cmdTextAnim(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addTextAnim, textAnimSlugs } = await import("./decorators.js");
  const segId = positional[2];
  const ns: Namespace = flags.jianying ? "jianying" : "capcut";
  if (!segId)
    die(
      `Usage: capcut text-anim <project> <id> [--intro <slug>] [--outro <slug>] [--jianying]\nFeatured slugs: ${textAnimSlugs().join(", ")}`,
    );
  const opts: TextAnimOptions = {
    intro: flags.intro,
    outro: flags.outro,
    introDurationUs: flags.introDuration ? parseTimeInput(flags.introDuration) : undefined,
    outroDurationUs: flags.outroDuration ? parseTimeInput(flags.outroDuration) : undefined,
  };
  const result = addTextAnim(draft, segId, opts, ns);
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdAddSticker(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addSticker } = await import("./factory.js");
  const resId = positional[2];
  const startStr = positional[3];
  const durStr = positional[4];
  if (!resId || !startStr || !durStr)
    die(`Usage: capcut add-sticker <project> <resource-id> <start> <duration> [flags]`);
  const start = parseTimeInput(startStr);
  const duration = parseTimeInput(durStr);
  const result = addSticker(draft, {
    resourceId: resId,
    start,
    duration,
    x: flags.x,
    y: flags.y,
    scale: flags.scale,
    rotation: flags.rotation,
    trackName: flags.trackName,
  });
  saveDraft(filePath, draft);
  out({ ok: true, ...result, start_us: start, duration_us: duration }, flags);
}

// Shared by add-filter / add-effect: --full applies over the whole timeline.
// --full wins over explicit <start> <duration> when both are given (crop
// precedent: --rect beats --ratio when both are given).
function fullTimelineRange(draft: Draft): { start: number; duration: number } {
  if (typeof draft.duration !== "number" || draft.duration <= 0) {
    die(`--full: draft has no duration (add media first)`);
  }
  return { start: 0, duration: draft.duration };
}

// Shared by add-filter / add-effect: --intensity must be a real number in
// [0, 1] — a NaN (e.g. `--intensity abc`) must die, not get written into JSON.
function validateIntensityFlag(intensity: number | undefined): void {
  if (intensity !== undefined && (Number.isNaN(intensity) || intensity < 0 || intensity > 1)) {
    die(`--intensity must be a number in range [0, 1]`);
  }
}

async function cmdAddEffect(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addEffect, effectSlugs } = await import("./factory.js");
  const slug = positional[2];
  const startStr = positional[3];
  const durStr = positional[4];
  const ns: Namespace = flags.jianying ? "jianying" : "capcut";
  if (!slug || (!flags.full && (!startStr || !durStr)))
    die(
      `Usage: capcut add-effect <project> <slug-or-name> (<start> <duration> | --full) [--params <json-array>] [--jianying]\nFeatured slugs: ${effectSlugs().join(", ")}`,
    );
  if (flags.effectId && !flags.resourceId) die(`--effect-id requires --resource-id`);
  validateIntensityFlag(flags.intensity);
  const { start, duration } = flags.full
    ? fullTimelineRange(draft)
    : { start: parseTimeInput(startStr), duration: parseTimeInput(durStr) };
  let params: number[] | undefined;
  if (flags.params) {
    const parsed = JSON.parse(flags.params);
    if (!Array.isArray(parsed)) die(`--params must be a JSON array of numbers`);
    params = parsed.map((v) => Number(v));
  }
  const result = addEffect(draft, {
    slug,
    start,
    duration,
    params,
    trackName: flags.trackName,
    namespace: ns,
    resourceId: flags.resourceId,
    effectId: flags.effectId,
    intensity: flags.intensity,
    bindSegmentId: flags.bind,
  });
  saveDraft(filePath, draft);
  out({ ok: true, ...result, start_us: start, duration_us: duration }, flags);
}

async function cmdImageAnim(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addImageAnim, imageAnimSlugs } = await import("./decorators.js");
  const segId = positional[2];
  const ns: Namespace = flags.jianying ? "jianying" : "capcut";
  if (!segId)
    die(
      `Usage: capcut image-anim <project> <id> [--intro <slug>] [--outro <slug>] [--combo <slug>] [--jianying]\nFeatured slugs: ${imageAnimSlugs().join(", ")}`,
    );
  const opts: ImageAnimOptions = {
    intro: flags.intro,
    outro: flags.outro,
    combo: flags.combo,
    introDurationUs: flags.introDuration ? parseTimeInput(flags.introDuration) : undefined,
    outroDurationUs: flags.outroDuration ? parseTimeInput(flags.outroDuration) : undefined,
    comboDurationUs: flags.comboDuration ? parseTimeInput(flags.comboDuration) : undefined,
  };
  const result = addImageAnim(draft, segId, opts, ns);
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdBubbleText(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { bubbleSlugs, setBubble } = await import("./decorators.js");
  const segId = positional[2];
  if (!segId)
    die(
      `Usage: capcut bubble-text <project> <text-segment-id> --bubble <slug>  [or  --effect-id <id> --resource-id <id>]\nSlugs: ${bubbleSlugs().join(", ")}`,
    );
  if (!flags.bubble && (!flags.effectId || !flags.resourceId)) {
    die(`bubble-text requires either --bubble <slug> or both --effect-id and --resource-id`);
  }
  const result = setBubble(draft, segId, {
    slug: flags.bubble,
    effectId: flags.effectId,
    resourceId: flags.resourceId,
  });
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdAddFilter(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addFilter, filterSlugs } = await import("./factory.js");
  const slug = positional[2];
  const startStr = positional[3];
  const durStr = positional[4];
  const ns: Namespace = flags.jianying ? "jianying" : "capcut";
  if (!slug || (!flags.full && (!startStr || !durStr)))
    die(
      `Usage: capcut add-filter <project> <slug-or-name> (<start> <duration> | --full) [--track-name <name>] [--jianying]\nFeatured slugs: ${filterSlugs(ns).join(", ")}`,
    );
  if (flags.effectId && !flags.resourceId) die(`--effect-id requires --resource-id`);
  validateIntensityFlag(flags.intensity);
  const { start, duration } = flags.full
    ? fullTimelineRange(draft)
    : { start: parseTimeInput(startStr), duration: parseTimeInput(durStr) };
  const result = addFilter(draft, {
    slug,
    start,
    duration,
    intensity: flags.intensity,
    trackName: flags.trackName,
    namespace: ns,
    resourceId: flags.resourceId,
    effectId: flags.effectId,
  });
  saveDraft(filePath, draft);
  out({ ok: true, ...result, start_us: start, duration_us: duration }, flags);
}

async function cmdAddCover(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { setCover } = await import("./factory.js");
  const imagePath = positional[2];
  if (!imagePath) die(`Usage: capcut add-cover <project> <image-path> [--time <ms>]`);
  const timeMs = flags.time ? parseInt(flags.time, 10) : 0;
  if (!Number.isFinite(timeMs) || timeMs < 0) die(`--time must be a non-negative integer (milliseconds)`);
  const result = setCover(draft, imagePath, timeMs);
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdAudioFade(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { setAudioFade } = await import("./factory.js");
  const segId = positional[2];
  if (!segId) die(`Usage: capcut audio-fade <project> <segment-id> [--in <sec>] [--fade-out <sec>]`);
  // --out collides with the global output-path flag; users should pass --fade-out
  // for fade-out duration. --in is unambiguous.
  const fadeInUs = flags.fadeIn ? Math.round(parseFloat(flags.fadeIn) * 1_000_000) : 0;
  const fadeOutUs = flags.fadeOut ? Math.round(parseFloat(flags.fadeOut) * 1_000_000) : 0;
  if (fadeInUs <= 0 && fadeOutUs <= 0) {
    die(`audio-fade requires at least one of --in <sec> or --fade-out <sec>`);
  }
  const result = setAudioFade(draft, segId, { fadeInUs, fadeOutUs });
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdMixMode(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { mixModeSlugs, setMixMode } = await import("./factory.js");
  const segId = positional[2];
  const mode = positional[3];
  if (!segId || !mode) die(`Usage: capcut mix-mode <project> <segment-id> <mode>\nModes: ${mixModeSlugs().join(", ")}`);
  const result = setMixMode(draft, segId, mode);
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdCrop(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { cropRectForRatio, getCrop, setCrop } = await import("./factory.js");
  const segId = positional[2];
  if (!segId) die(`Usage: capcut crop <project> <segment-id> [--ratio <r> | --rect <x,y,w,h> | --reset]`);
  // No write flag: read-only — print the material's crop, write nothing.
  if (flags.rect === undefined && flags.ratio === undefined && !flags.reset) {
    out(getCrop(draft, segId), flags);
    return;
  }
  let rect: CropRect;
  if (flags.rect !== undefined) {
    // --rect beats --ratio when both are given.
    const parts = flags.rect.split(",").map((p) => parseFloat(p.trim()));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
      die(`--rect expects four comma-separated numbers: x,y,w,h (got "${flags.rect}")`);
    }
    rect = { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
  } else if (flags.ratio !== undefined) {
    const info = getCrop(draft, segId);
    rect = cropRectForRatio(info.width ?? 0, info.height ?? 0, flags.ratio);
  } else {
    // --reset: full frame.
    rect = { x: 0, y: 0, w: 1, h: 1 };
  }
  const result = setCrop(draft, segId, rect);
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

async function cmdCut(draft: Draft, _filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { cutProject } = await import("./factory.js");
  if (!flags.out) die("Missing --out <path>. Usage: capcut cut <project> <start> <end> --out <path>");
  const start = parseTimeInput(positional[2]);
  const end = parseTimeInput(positional[3]);
  if (end <= start) die("End time must be after start time");
  const opts: CutOptions = { start, end };
  const result = cutProject(draft, opts);
  // Write to new file (not in-place)
  const indent = 0;
  if (!isDryRun()) writeFileSync(flags.out, JSON.stringify(draft, null, indent), "utf-8");
  out({ ok: true, kept: result.kept, removed: result.removed, duration_us: end - start, out: flags.out }, flags);
}

async function cmdDuplicate(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { duplicateSegment } = await import("./factory.js");
  const segId = positional[2];
  if (!segId) die("Usage: capcut duplicate <project> <segment-id> [--track <track-name>] [--new-track]");
  if (flags.track !== undefined && flags.newTrack) {
    die(
      "--track and --new-track are mutually exclusive: --track reuses an existing track, --new-track creates one (the default).",
    );
  }
  const result = duplicateSegment(draft, segId, { trackName: flags.track });
  saveDraft(filePath, draft);
  out(
    {
      ok: true,
      new_segment_id: result.segmentId,
      source_segment_id: result.sourceSegmentId,
      material_id: result.materialId,
      track_id: result.trackId,
      track_name: result.trackName,
      new_track: result.createdTrack,
      cloned_materials: result.clonedMaterials,
    },
    flags,
  );
}

async function cmdRemove(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { removeSegment } = await import("./factory.js");
  const result = removeSegment(draft, positional[2], {
    keepTrack: flags.keepTrack,
    keepMaterials: flags.keepMaterials,
    ripple: flags.ripple,
    rippleCaptions: flags.rippleCaptions,
  });
  saveDraft(filePath, draft);
  out(
    {
      ok: true,
      removed_segment_id: result.segmentId,
      track_id: result.trackId,
      track_name: result.trackName,
      track_type: result.trackType,
      track_removed: result.trackRemoved,
      materials_removed: result.materialsRemoved,
      materials_by_type: result.materialsByType,
      duration_before_us: result.durationBefore,
      duration_after_us: result.durationAfter,
      ripple_shifted: flags.ripple ? result.rippleShifted : undefined,
      ripple_captions: result.captionAdjustments,
    },
    flags,
  );
}

// --- Templates ---

async function cmdSaveTemplate(draft: Draft, positional: string[], flags: Flags): Promise<void> {
  const { saveTemplate } = await import("./factory.js");
  const segId = positional[2];
  const name = positional[3];
  if (!flags.out) die("Missing --out <path>. Usage: capcut save-template <project> <id> <name> --out <path>");
  const template = saveTemplate(draft, segId, name, flags.out);
  out(
    {
      ok: true,
      name: template.name,
      type: template.type,
      material_type: template.material.type,
      extra_materials: template.extra_materials.length,
      out: flags.out,
    },
    flags,
  );
}

async function cmdApplyTemplate(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { applyTemplate } = await import("./factory.js");
  const templatePath = positional[2];
  const startStr = positional[3];
  const durationStr = positional[4];
  const start = parseTimeInput(startStr);
  const duration = parseTimeInput(durationStr);
  const textOverride = positional.length > 5 ? positional.slice(5).join(" ") : undefined;
  const result = applyTemplate(draft, templatePath, start, duration, {
    x: flags.x,
    y: flags.y,
    text: textOverride,
  });
  saveDraft(filePath, draft);
  out(
    {
      ok: true,
      segment_id: result.segmentId,
      material_id: result.materialId,
      track_id: result.trackId,
      start_us: start,
      duration_us: duration,
    },
    flags,
  );
}

// Read-only sibling of save-template: extracts a text segment's styling as a
// portable preset JSON for --preset on add-text / text-style / caption.
async function cmdMakePreset(draft: Draft, positional: string[], flags: Flags): Promise<void> {
  const { extractTextPreset } = await import("./preset.js");
  const segId = positional[2];
  if (!flags.out)
    die("Missing --out <path>. Usage: capcut make-preset <project> <text-segment-id> --out <preset.json>");
  const { preset, segmentId, materialId, captured } = extractTextPreset(draft, segId);
  // Honor --dry-run: preview the extraction without touching the preset file
  // (which may be an existing preset the user only meant to inspect).
  const written = !isDryRun();
  if (written) writeFileSync(flags.out, JSON.stringify(preset, null, 2), "utf-8");
  out({ ok: true, segment_id: segmentId, material_id: materialId, captured, out: flags.out, written }, flags);
}

// --- Phase 4: multi-style text ranges ---

async function cmdTextRanges(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { setTextRanges } = await import("./decorators.js");
  const segId = positional[2];
  if (!segId) die(`Usage: capcut text-ranges <project> <id> --styles @path.json  (or --styles '<inline-json>')`);
  if (!flags.styles) die(`Missing --styles. Accepts @path.json or inline JSON array.`);
  let raw = flags.styles;
  if (raw.startsWith("@")) {
    raw = stripBom(readFileSync(raw.slice(1), "utf-8"));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    die(`--styles is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!Array.isArray(parsed)) die(`--styles must be a JSON array of {start,end,...} ranges`);
  const ranges = parsed as TextRangeInput[];
  const result = setTextRanges(draft, segId, ranges);
  saveDraft(filePath, draft);
  out({ ok: true, ...result }, flags);
}

// --- Phase 3: enums + import-srt ---

async function cmdEnums(flags: Flags): Promise<void> {
  const { bubbleCatalogue } = await import("./decorators.js");
  const { filterCatalogue } = await import("./factory.js");
  const { listEnum } = await import("./enums.js");
  // bubbles ships as a starter catalogue in src/decorators.ts (no enums.json entry).
  if (flags.bubbles) {
    const entries = bubbleCatalogue();
    if (flags.human) {
      console.log(`Slug                              Name                             Member`);
      for (const e of entries) {
        console.log(`${(e.slug || "(non-ascii)").padEnd(33)} ${e.name.slice(0, 32).padEnd(32)} ${e.member}`);
      }
      process.stderr.write(`\n${entries.length} bubbles (capcut)\n`);
    } else {
      out(entries, flags);
    }
    return;
  }
  if (!flags.enumCategory) {
    const flagList = `${ENUM_FLAG_MAP.map((f) => f.flag).join(" | ")} | --bubbles`;
    die(`Usage: capcut enums <flag> [--jianying] [-H]\nFlags: ${flagList}`);
  }
  const ns: Namespace = flags.jianying ? "jianying" : "capcut";
  let entries = listEnum(flags.enumCategory, ns);
  // Capcut namespace lacks filters in the generated enums.json; merge the
  // starter catalogue from src/factory.ts so `enums --filters` is useful.
  if (flags.enumCategory === "filters" && ns === "capcut") {
    entries = [...filterCatalogue(), ...entries];
  }
  if (flags.human) {
    if (entries.length === 0) {
      console.log(`No ${flags.enumCategory} in ${ns} namespace.`);
      return;
    }
    console.log(`Slug                              Name                             Member`);
    for (const e of entries) {
      const display = (e.name ?? e.title ?? "") as string;
      console.log(`${(e.slug || "(non-ascii)").padEnd(33)} ${display.slice(0, 32).padEnd(32)} ${e.member}`);
    }
    process.stderr.write(`\n${entries.length} ${flags.enumCategory} (${ns})\n`);
  } else {
    out(entries, flags);
  }
}

async function cmdCatalogue(query: string | undefined, flags: Flags): Promise<void> {
  const { SEARCHABLE_CATEGORIES, searchCatalogue } = await import("./catalogue.js");
  if (!query) die("Usage: capcut catalogue <query> [--kind <category>] [--limit <n>] [--jianying]");
  if (flags.kind && !SEARCHABLE_CATEGORIES.includes(flags.kind)) {
    die(`Unknown --kind "${flags.kind}". Categories: ${SEARCHABLE_CATEGORIES.join(", ")}`);
  }
  const matches = searchCatalogue(query, {
    namespace: flags.jianying ? "jianying" : "capcut",
    kind: flags.kind,
    limit: flags.limit ?? 20,
  });
  if (flags.human) {
    if (matches.length === 0) {
      console.log(`No catalogue entries match "${query}".`);
      return;
    }
    console.log(
      "Category            Slug                              Name                    Resource ID           Source",
    );
    for (const m of matches) {
      console.log(
        `${m.category.padEnd(19)} ${(m.slug || "(non-ascii)").padEnd(33)} ${(m.name ?? m.member).slice(0, 22).padEnd(23)} ${(m.resource_id ?? "").padEnd(21)} ${m.source}`,
      );
    }
    process.stderr.write(`\n${matches.length} match(es)\n`);
  } else {
    out(matches, flags);
  }
}

// --- v0.14: keyword emphasis + colour cycling (caption, import-srt) ---

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** --highlight-words value: comma-separated words, or @file with one word/phrase per line. */
function parseHighlightWords(raw: string): string[] {
  const fromFile = raw.startsWith("@");
  const text = fromFile ? stripBom(readFileSync(raw.slice(1), "utf-8")) : raw;
  return (fromFile ? text.split(/\r?\n/) : text.split(","))
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

interface KeywordEmphasisFlags {
  words?: string[];
  color: string;
  size: number;
  cycle?: string[];
}

/** Validate the four emphasis flags once, before any cue is written. */
async function keywordEmphasisFromFlags(flags: Flags): Promise<KeywordEmphasisFlags> {
  const { DEFAULT_KEYWORD_SIZE, KARAOKE_HIGHLIGHT_COLOR } = await import("./decorators.js");
  if (!flags.highlightWords) {
    if (flags.keywordColor !== undefined) die("--keyword-color requires --highlight-words.");
    if (flags.keywordSize !== undefined) die("--keyword-size requires --highlight-words.");
  }
  const words = flags.highlightWords ? parseHighlightWords(flags.highlightWords) : undefined;
  if (words && words.length === 0) die("--highlight-words is empty. Pass w1,w2,... or @file with one word per line.");
  const color = flags.keywordColor ?? KARAOKE_HIGHLIGHT_COLOR;
  if (!HEX_COLOR_RE.test(color)) die(`--keyword-color must be #RRGGBB (got '${color}').`);
  const size = flags.keywordSize ?? DEFAULT_KEYWORD_SIZE;
  if (!Number.isFinite(size) || size <= 0 || size > 10) {
    die(`--keyword-size must be a multiplier > 0 and <= 10 (got '${flags.keywordSize}').`);
  }
  let cycle: string[] | undefined;
  if (flags.colorCycle !== undefined) {
    cycle = flags.colorCycle
      .split(",")
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    if (cycle.length === 0) die("--color-cycle is empty. Pass a comma-separated #RRGGBB list.");
    for (const c of cycle) {
      if (!HEX_COLOR_RE.test(c)) die(`--color-cycle entries must be #RRGGBB (got '${c}').`);
    }
  }
  return { words, color, size, cycle };
}

/** The cue's effective base font size: content styles[0].size after style-ref/flags applied. */
function textBaseFontSize(draft: Draft, materialId: string): number {
  const mat = (draft.materials.texts as unknown as Array<Record<string, unknown>>).find((t) => t.id === materialId);
  try {
    const content = JSON.parse(String(mat?.content)) as { styles?: Array<{ size?: number }> };
    const size = content.styles?.[0]?.size;
    if (typeof size === "number" && Number.isFinite(size)) return size;
  } catch {
    /* fall through */
  }
  const fallback = mat?.font_size;
  return typeof fallback === "number" && Number.isFinite(fallback) ? fallback : 15;
}

interface ImportCue {
  index: number;
  startUs: number;
  endUs: number;
  text: string;
  unsupportedStyles?: number;
  // Subtitle inline markup mapped onto per-range styles, and
  // the Dialogue's Style line seeding segment defaults the flags don't set.
  spans?: TextRangeInput[];
  styleSeed?: { fontSize?: number; color?: string; alignment?: number };
}

async function importCuesToDraft(
  draft: Draft,
  filePath: string,
  cues: ImportCue[],
  flags: Flags,
  label: string,
): Promise<void> {
  const { buildEmphasisRanges, setTextRanges, setTextStyle } = await import("./decorators.js");
  const { overlaySubtitleStyles } = await import("./subtitle-markup.js");
  const { addText, copyTextStyle } = await import("./factory.js");
  const offsetUs = flags.timeOffset ? parseTimeInput(flags.timeOffset) : 0;

  // --clone-style (fork parity): keep the draft's existing caption look
  // without hunting for a segment id first. Resolves to the newest text
  // segment on the target track (falling back to any text track) and then
  // rides the --style-ref machinery unchanged; an explicit --style-ref wins.
  if (flags.cloneStyle && !flags.styleRef) {
    const textSegments = (trackFilter?: string): Segment[] =>
      draft.tracks
        .filter((t) => t.type === "text" && (trackFilter === undefined || t.name === trackFilter))
        .flatMap((t) => t.segments);
    const targetTrack = flags.trackName ?? "subtitle";
    const preferred = textSegments(targetTrack);
    const pool = preferred.length > 0 ? preferred : textSegments();
    if (pool.length === 0) {
      die(
        "--clone-style needs an existing text segment to copy from, and this draft has none. " +
          "Style one caption first (add-text / text-style), or pass --style-ref <id>.",
      );
    }
    const source = pool.reduce((a, b) =>
      (b.target_timerange?.start ?? 0) >= (a.target_timerange?.start ?? 0) ? b : a,
    );
    flags.styleRef = source.id;
  }

  // Resolve the style-ref segment once, before writing anything, so a bad ref
  // fails fast instead of halfway through a 200-cue import.
  if (flags.styleRef) {
    const ref = findSegment(draft, flags.styleRef);
    if (!ref) die(`Style-ref segment not found: ${flags.styleRef}`);
  }

  const styleOpts = textStyleOptsFromFlags(flags);
  const hasStyleFlags = Object.values(styleOpts).some((v) => v !== undefined);
  const emphasis = await keywordEmphasisFromFlags(flags);

  const created: Array<{ id: string; start_us: number; duration_us: number; text: string }> = [];
  let keywordMatches = 0;
  for (let cueIndex = 0; cueIndex < cues.length; cueIndex++) {
    const cue = cues[cueIndex];
    const start = cue.startUs + offsetUs;
    const duration = cue.endUs - cue.startUs;
    if (start < 0) die(`Cue ${cue.index} has negative start after --time-offset (${start}us)`);
    const opts: AddTextOptions = {
      text: cue.text,
      start,
      duration,
      // Explicit flags beat the cue's [V4+ Styles] seed (import-ass).
      fontSize: flags.fontSize ?? cue.styleSeed?.fontSize,
      // --color-cycle rotates the base colour per cue and wins over --color.
      color: emphasis.cycle ? emphasis.cycle[cueIndex % emphasis.cycle.length] : (flags.color ?? cue.styleSeed?.color),
      alignment: flags.align ?? cue.styleSeed?.alignment,
      x: flags.x,
      y: flags.y,
      trackName: flags.trackName ?? "subtitle",
    };
    const res = addText(draft, filePath, opts);
    // --color-cycle wins over the style-ref base colour per cue: keep the
    // fill colour addText just wrote instead of the ref's.
    if (flags.styleRef)
      copyTextStyle(draft, flags.styleRef, res.materialId, { keepFillColor: Boolean(emphasis.cycle) });
    if (hasStyleFlags) setTextStyle(draft, res.segmentId, styleOpts);
    // Compose inline subtitle styles with keyword overrides before the single
    // setTextRanges call, which replaces the whole styles array.
    let inlineRanges = cue.spans ?? [];
    if (emphasis.words) {
      // Emphasis ranges sit on top of the base styling written above; unmatched
      // text inherits the cue's styles[0] via setTextRanges' gap fill.
      const { ranges, matches } = buildEmphasisRanges(cue.text, {
        words: emphasis.words,
        color: emphasis.color,
        sizeMultiplier: emphasis.size,
        baseSize: textBaseFontSize(draft, res.materialId),
      });
      inlineRanges = overlaySubtitleStyles(inlineRanges, ranges);
      keywordMatches += matches;
    }
    if (inlineRanges.length > 0) setTextRanges(draft, res.segmentId, inlineRanges);
    created.push({ id: res.segmentId, start_us: start, duration_us: duration, text: cue.text });
  }

  saveDraft(filePath, draft);
  out(
    {
      ok: true,
      format: label,
      unsupported_styles: cues.some((cue) => cue.unsupportedStyles)
        ? cues.reduce((sum, cue) => sum + (cue.unsupportedStyles ?? 0), 0)
        : undefined,
      cues: created.length,
      track_name: flags.trackName ?? "subtitle",
      style_ref: flags.styleRef ?? null,
      time_offset_us: offsetUs,
      first: created[0],
      last: created[created.length - 1],
      // undefined when the flags are off, so the JSON stays byte-identical.
      keyword_matches: emphasis.words ? keywordMatches : undefined,
      color_cycle: emphasis.cycle ? emphasis.cycle.length : undefined,
    },
    flags,
  );
}

async function cmdImportSrt(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const srtArg = positional[2];
  if (!srtArg) die(`Usage: capcut import-srt <project> <srt-or-vtt-path-or-->`);
  const cues = readSubtitleCues(srtArg === "-" ? 0 : srtArg, flags.encoding);
  if (cues.length === 0) die(`Subtitle file produced 0 cues`);
  await importCuesToDraft(draft, filePath, cues, flags, "srt");
}

async function cmdImportAss(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { parseAss } = await import("./ass.js");
  const assArg = positional[2];
  if (!assArg) die(`Usage: capcut import-ass <project> <ass-path-or-->`);
  const assContent = readSubtitleText(assArg === "-" ? 0 : assArg, flags.encoding);
  const cues = parseAss(assContent).map((cue) => ({
    ...cue,
    spans: cue.spans?.map((s) => {
      const range: TextRangeInput = { start: s.start, end: s.end };
      if (s.bold !== undefined) range.bold = s.bold;
      if (s.italic !== undefined) range.italic = s.italic;
      if (s.underline !== undefined) range.underline = s.underline;
      if (s.color !== undefined) range.font_color = s.color;
      if (s.size !== undefined) range.font_size = s.size;
      return range;
    }),
  }));
  if (cues.length === 0) die(`ASS produced 0 cues`);
  await importCuesToDraft(draft, filePath, cues, flags, "ass");
}

// --- Version & lint ---

function cmdVersion(draft: Draft, filePath: string, flags: Flags): void {
  // App auto-upgrade tripwire, read-only: compare this store's evidence
  // against the last-seen record without updating it — only mutating writes
  // record a sighting, so the drift stays visible here until the next write.
  const store = discoverDraftStore(filePath);
  const v = detectVersion(draft, store.evidence);
  const { drift, error } = assessAppVersionDrift(store.projectDir, appVersionEvidence(draft, store.evidence));
  if (error && !flags.quiet) process.stderr.write(`WARNING: ${error}\n`);
  // CapCut 7.x nested Timelines/ layout (issue #50): `version` answers "will a
  // write be honored?", and on this layout a root-mirror write may be
  // discarded by the app — name the layout alongside the write-guard notes.
  // On >= 8.7 storage the layout value stays content-/info-primary by design,
  // so the same question needs the claim-free note instead of silence.
  if (store.activeTimeline)
    v.support.notes.push(
      store.activeTimeline.explicit
        ? "Active timeline selected by explicit --active-timeline opt-in; desktop acceptance is unverified on this build."
        : ACTIVE_TIMELINE_WINDOWS_ACTION,
    );
  else if (store.layout === "timelines-nested") v.support.notes.push(nestedTimelinesAction(store.version));
  else if (store.nestedTimelines.length > 0) v.support.notes.push(NESTED_TIMELINES_MODERN_ACTION);
  if (flags.human) {
    console.log(`App:          ${v.app}${v.app_source !== "unknown" ? ` (${v.app_source})` : ""}`);
    const madeIn = v.app_version && v.app_version !== v.effective_app_version ? ` (made in ${v.app_version})` : "";
    console.log(`Version:      ${v.effective_app_version ?? "(unknown)"}${madeIn}`);
    console.log(`OS:           ${v.os ?? "(unknown)"}`);
    console.log(`Support:      ${v.support.status}`);
    console.log(`Evidence:     ${v.support.evidence}`);
    console.log(`Write guard:  ${v.support.write_guard}${v.support.beyond_known_range ? " (beyond known range)" : ""}`);
    console.log(`Mask field:   ${v.schema.mask_field}`);
    console.log(`Text-ranges:  ${v.schema.has_text_ranges ? "yes" : "no"}`);
    console.log(`Audio fades:  ${v.schema.has_audio_fades ? "yes" : "no"}`);
    console.log(`Schema int:   ${v.schema.schema_int ?? "(absent)"}`);
    if (drift) {
      console.log(`App drift:    ${drift.changes.join(", ")} (recorded ${drift.from.seen_at})`);
    }
    const notes = drift ? [...v.support.notes, formatAppVersionDriftWarning(drift)] : v.support.notes;
    if (notes.length > 0) {
      console.log("");
      for (const n of notes) console.log(`  - ${n}`);
    }
  } else {
    out({ ...v, app_version_drift: drift }, flags);
  }
}

async function cmdLint(draft: Draft, filePath: string, flags: Flags): Promise<{ exitCode: number }> {
  const {
    DEFAULT_LINT_OPTIONS,
    buildPipReport,
    fixDraft,
    lintDraft,
    lintExitCode,
    pipLintIssues,
    scriptLimitsExcept,
    summarize,
  } = await import("./lint.js");
  // Opt-in thresholds in seconds; a value that is not a positive number would
  // otherwise switch the check off without a word.
  const thresholdUs = (seconds: number | undefined, flag: string): number | undefined => {
    if (seconds === undefined) return undefined;
    if (!Number.isFinite(seconds) || seconds <= 0) die(`${flag} must be a number of seconds > 0`);
    return Math.round(seconds * 1_000_000);
  };
  const opts: LintOptions = {
    maxCharsPerLine: flags.maxChars ?? DEFAULT_LINT_OPTIONS.maxCharsPerLine,
    maxCueDurationUs:
      flags.maxCueSecs !== undefined ? flags.maxCueSecs * 1_000_000 : DEFAULT_LINT_OPTIONS.maxCueDurationUs,
    minGapBetweenCaptionsUs:
      flags.minGapMs !== undefined ? flags.minGapMs * 1000 : DEFAULT_LINT_OPTIONS.minGapBetweenCaptionsUs,
    maxCharsPerSecond: flags.maxCps ?? DEFAULT_LINT_OPTIONS.maxCharsPerSecond,
    safeAreaFraction: flags.safeArea ?? DEFAULT_LINT_OPTIONS.safeAreaFraction,
    safePlatform: flags.safePlatform,
    // An explicit --max-chars / --max-cps applies to every script; otherwise
    // CJK captions follow their own defaults (CJK_SCRIPT_LIMITS).
    scriptLimits: scriptLimitsExcept(DEFAULT_LINT_OPTIONS.scriptLimits ?? null, {
      maxCharsPerLine: flags.maxChars !== undefined,
      maxCharsPerSecond: flags.maxCps !== undefined,
    }),
    checkLocalPaths: flags.noCheckPaths ? false : DEFAULT_LINT_OPTIONS.checkLocalPaths,
    probeMedia: flags.noProbe ? false : DEFAULT_LINT_OPTIONS.probeMedia,
    ffprobeCmd: flags.ffprobeCmd,
    draftDir: draftProjectDir(filePath),
    dryRun: isDryRun(),
    frameGrid: flags.frameGrid,
    maxStillUs: thresholdUs(flags.maxStillSecs, "--max-still-secs"),
    maxShotUs: thresholdUs(flags.maxShotSecs, "--max-shot-secs"),
    minSilentUs: thresholdUs(flags.minSilentSecs, "--min-silent-secs"),
  };
  // template-stale (#67, #111) needs the store's newest app version, which
  // costs one timeline read per sibling project — so it is looked up only for
  // drafts that carry the bundled-template signature (an app_version but none
  // of the markers the app writes) AND live in a drafts folder (a
  // root_meta_info.json index next to the project, or the managed
  // com.lveditor.draft path); a draft in a scratch directory has no store
  // whose projects could refuse it, and scanning its parent would read
  // unrelated folders.
  {
    const d = draft as unknown as Record<string, unknown>;
    const markerless =
      typeof draft.platform?.app_version === "string" &&
      d.version === undefined &&
      (d.new_version === undefined || d.new_version === "") &&
      d.last_modified_platform === undefined;
    if (markerless) {
      const { isManagedDraftPath } = await import("./store.js");
      const storeDir = path.dirname(draftProjectDir(filePath));
      const inStore =
        existsSync(path.join(storeDir, "root_meta_info.json")) || isManagedDraftPath(path.resolve(filePath));
      if (inStore) {
        const { scanStore } = await import("./factory.js");
        // The linted draft is no evidence about its own store: excluded, so a
        // bundled-template draft alone in a JianYing store is not its own
        // "readable 6.5.0 project".
        const scan = scanStore(storeDir, { exclude: draftProjectDir(filePath) });
        opts.storeAppVersion = scan.newestVersion;
        opts.storeEncryptedProjects = scan.store.encrypted;
      }
    }
  }

  // The --pip report (issue #78): counts for the PIP + local-mask workflow's
  // silent failure modes, printed alongside the ordinary issues in both output
  // modes. The loud side (mask-orphaned warnings) joins the issue list so the
  // exit code fails CI when the mask never got attached.
  const printPipHuman = (report: ReturnType<typeof buildPipReport> | null): void => {
    if (!report) return;
    console.log(
      `pip: ${report.overlays} overlay(s) · ${report.overlay_keyframes} overlay keyframe(s) · ` +
        `${report.masks_attached} mask(s) attached · ${report.masks_orphaned} orphaned`,
    );
    for (const missing of report.missing_media) console.log(`pip: missing media ${missing}`);
  };

  if (flags.fix) {
    const { fixed, remaining } = fixDraft(draft, opts);
    // Only write if we actually repaired something. --dry-run (global) is
    // honored by saveDraft, which leaves the file and its .bak untouched.
    if (fixed.length > 0) saveDraft(filePath, draft);
    const pipReport = flags.pip ? buildPipReport(draft, remaining) : null;
    if (flags.pip) remaining.push(...pipLintIssues(draft));
    const summary = summarize(remaining);
    const exitCode = lintExitCode(summary);
    if (flags.human) {
      if (fixed.length === 0 && remaining.length === 0) {
        console.log("OK — no issues found");
      } else {
        for (const i of fixed) {
          const loc = i.location?.segment_id ? ` [${i.location.segment_id.slice(0, 8)}]` : "";
          console.log(`FIXED   ${i.code.padEnd(22)}${loc}  ${i.message}`);
        }
        for (const i of remaining) {
          const loc = i.location?.segment_id ? ` [${i.location.segment_id.slice(0, 8)}]` : "";
          console.log(`${i.severity.toUpperCase().padEnd(7)} ${i.code.padEnd(22)}${loc}  ${i.message}`);
          if (i.suggested_command) console.log(`        try: ${i.suggested_command}`);
        }
        console.log("");
        console.log(
          `${fixed.length} fixed · ${summary.errors} errors · ${summary.warnings} warnings · ${summary.info} info`,
        );
      }
      printPipHuman(pipReport);
    } else {
      out(
        {
          ok: summary.errors === 0,
          fixed,
          summary,
          issues: remaining,
          ...(pipReport ? { pip_report: pipReport } : {}),
        },
        flags,
      );
    }
    return { exitCode };
  }

  const issues = lintDraft(draft, opts);
  const pipReport = flags.pip ? buildPipReport(draft, issues) : null;
  if (flags.pip) issues.push(...pipLintIssues(draft));
  const summary = summarize(issues);
  const exitCode = lintExitCode(summary);
  if (flags.human) {
    if (issues.length === 0) {
      console.log("OK — no issues found");
    } else {
      for (const i of issues) {
        const loc = i.location?.segment_id ? ` [${i.location.segment_id.slice(0, 8)}]` : "";
        console.log(`${i.severity.toUpperCase().padEnd(7)} ${i.code.padEnd(22)}${loc}  ${i.message}`);
        if (i.suggested_command) console.log(`        try: ${i.suggested_command}`);
      }
      console.log("");
      console.log(`${summary.errors} errors · ${summary.warnings} warnings · ${summary.info} info`);
    }
    printPipHuman(pipReport);
  } else {
    out({ ok: summary.errors === 0, summary, issues, ...(pipReport ? { pip_report: pipReport } : {}) }, flags);
  }
  return { exitCode };
}

// --- Caption / translate / migrate / sfx / chroma / export / decrypt / serve ---

async function cmdCaption(draft: Draft, filePath: string, flags: Flags): Promise<void> {
  const { loadPresetFile } = await import("./preset.js");
  const { captionDraft, parseSpeakerStyles, transcriptionSourceConflict } = await import("./caption.js");
  if (flags.words === undefined && !flags.audio && !flags.fromSegment) {
    die("Missing --audio <path>, --from-segment <id> or --words <file.json>. One is required.");
  }
  const conflict = transcriptionSourceConflict({ ...flags, words: flags.words !== undefined });
  if (conflict) die(conflict);
  if (flags.karaoke && flags.wordReveal) die("--karaoke and --word-reveal are mutually exclusive.");
  if (
    flags.minScriptMatch !== undefined &&
    (!Number.isFinite(flags.minScriptMatch) || flags.minScriptMatch < 0 || flags.minScriptMatch > 1)
  ) {
    die("--min-script-match must be a number in range 0..1.");
  }
  if (flags.minScriptMatch !== undefined && flags.script === undefined) {
    die("--min-script-match requires --script <file>.");
  }
  if (flags.audioStream !== undefined && (!Number.isInteger(flags.audioStream) || flags.audioStream < 0)) {
    die("--audio-stream must be a zero-based non-negative integer.");
  }
  if (flags.minUncaptioned !== undefined && (!Number.isFinite(flags.minUncaptioned) || flags.minUncaptioned < 0)) {
    die("--min-uncaptioned must be a number of seconds, 0 or more.");
  }
  const emphasis = await keywordEmphasisFromFlags(flags);
  let scriptText: string | undefined;
  if (flags.script !== undefined) {
    if (!existsSync(flags.script)) die(`--script file not found: ${flags.script}`);
    scriptText = stripBom(readFileSync(flags.script, "utf-8"));
  }
  let wordsJson: string | undefined;
  if (flags.words !== undefined) {
    if (flags.words !== "-" && !existsSync(flags.words)) die(`--words file not found: ${flags.words}`);
    wordsJson = stripBom(readFileSync(flags.words === "-" ? 0 : flags.words, "utf-8"));
    if (!wordsJson.trim())
      die(flags.words === "-" ? "No input on stdin for --words" : `--words file is empty: ${flags.words}`);
  }
  const captionOptions = {
    speakerStyles:
      flags.speakerStyles === undefined ? undefined : parseSpeakerStyles(readFileSync(flags.speakerStyles, "utf-8")),
    wordsJson,
    wordsSource: flags.words === "-" ? "stdin" : flags.words,
    audio: flags.audio,
    cloud: flags.cloud,
    translate: flags.translate,
    audioStream: flags.audioStream,
    ffmpegCmd: flags.ffmpegCmd,
    fromSegment: flags.fromSegment,
    scriptText,
    whisperCmd: flags.whisperCmd,
    whisperEngine: flags.whisperEngine,
    whisperModel: flags.whisperModel,
    language: flags.language,
    trackName: flags.trackName,
    styleRef: flags.styleRef,
    preset: flags.preset ? loadPresetFile(flags.preset) : undefined,
    karaoke: flags.karaoke,
    wordReveal: flags.wordReveal,
    minScriptMatch: flags.minScriptMatch,
    maxWords: flags.maxWords,
    maxChars: flags.maxChars,
    maxGapMs: flags.maxGapMs,
    highlightWords: emphasis.words,
    keywordColor: emphasis.color,
    keywordSize: emphasis.size,
    colorCycle: emphasis.cycle,
    coverage: flags.noCoverage ? false : undefined,
    minUncaptioned: flags.minUncaptioned,
    cache: flags.noCache ? false : undefined,
  };
  if (flags.cloud && isDryRun()) {
    // A dry run sends nothing anywhere: report what --cloud would upload.
    const { cloudLanguageWarning, planCloudUpload } = await import("./caption.js");
    const { normalizeLanguageCode } = await import("./capcut-cloud-translate.js");
    let plan: ReturnType<typeof planCloudUpload>;
    try {
      plan = planCloudUpload(draft, captionOptions);
    } catch (e) {
      die((e as Error).message);
    }
    const languageWarning = cloudLanguageWarning(captionOptions);
    if (languageWarning && !flags.quiet) process.stderr.write(languageWarning);
    out(
      {
        ok: true,
        dry_run: true,
        engine: "capcut-cloud",
        uploaded: false,
        would_upload: { ...plan, to: "CapCut Cloud ASR (ByteDance servers)" },
        ...(flags.translate !== undefined
          ? {
              translation: {
                language: normalizeLanguageCode(flags.translate),
                to: "CapCut Cloud translation (ByteDance servers)",
                sent: false,
              },
            }
          : {}),
        cues: 0,
      },
      flags,
    );
    return;
  }
  const result = await captionDraft(draft, captionOptions);
  saveDraft(filePath, draft);
  // A script that barely matches the recognised words is almost certainly the
  // wrong script for this audio: the timing would be nonsense. Warn, never
  // refuse — a heavy accent or a noisy room legitimately lowers the ratio.
  if (result.script && result.script.match_ratio < 0.5 && !flags.quiet) {
    process.stderr.write(
      `Warning: only ${Math.round(result.script.match_ratio * 100)}% of the script's words matched ${flags.words !== undefined ? "the --words timings" : "what whisper heard"} ` +
        `(${result.script.matched}/${result.script.script_words}). Check that --script belongs to this audio.\n`,
    );
  }
  // Speech the cues leave uncaptioned: a transcription that stopped early or
  // dropped quiet speech. Warn, never fail — the captions that exist are fine.
  const coverage = result.coverage;
  if (coverage && "uncaptioned" in coverage && coverage.uncaptioned.length > 0 && !flags.quiet) {
    const { uncaptionedWarning } = await import("./caption-coverage.js");
    process.stderr.write(uncaptionedWarning(coverage));
  }
  out(result, flags);
}

async function cmdTranslate(draft: Draft, _filePath: string, flags: Flags): Promise<void> {
  const { translateDraft } = await import("./translate.js");
  if (!flags.to) die("Missing --to <lang>. Usage: capcut translate <project> --to <lang> --out <path>");
  if (!flags.out)
    die("Missing --out <path>. The translated draft is written to a NEW file; the original is left untouched.");
  const result = await translateDraft(draft, {
    to: flags.to,
    from: flags.from,
    apiKey: flags.apiKey,
    model: flags.model,
    dryRun: flags.dryRun,
    outPath: flags.out,
    cloud: flags.cloud,
  });
  out(result, flags);
}

async function cmdMigrate(draft: Draft, filePath: string, flags: Flags): Promise<void> {
  const { migrateDraft, restampDraft } = await import("./migrate.js");
  // Donor restamp (#67, #111): a draft the pre-0.23 bundled template stamped
  // is refused by CapCut 8.4+ / 8.7 Windows / 9.3 "from an unusual path";
  // copying the schema markers from a project the installed app wrote is the
  // repair that does not recreate the draft. --from-store picks that project
  // the way init's seeding does.
  if (flags.like !== undefined || flags.fromStore) {
    if (flags.like !== undefined && flags.fromStore) die("--like and --from-store are mutually exclusive.");
    const projectDir = draftProjectDir(filePath);
    let donorPath: string;
    if (flags.like !== undefined) {
      donorPath = path.resolve(flags.like);
    } else {
      const { findStoreSeed } = await import("./factory.js");
      // The draft being repaired is never its own donor (once restamped it
      // carries the markers and would otherwise win the next scan).
      const seed = findStoreSeed(path.dirname(projectDir), { exclude: projectDir });
      if (!seed) {
        die(`No other readable project in ${path.dirname(projectDir)} to restamp from. Pass --like <project>.`);
      }
      if (!seed.appAuthored) {
        die(
          `No app-authored project in ${path.dirname(projectDir)} to restamp from (the newest readable one, ` +
            `${seed.projectDir}, carries no version/new_version markers itself). Create an empty project in CapCut ` +
            "first, or pass --like <project>.",
        );
      }
      donorPath = seed.projectDir;
    }
    if (path.resolve(donorPath) === projectDir)
      die("The donor must be a different project than the draft being restamped.");
    const donor = loadDraft(donorPath).draft;
    const result = restampDraft(draft, donor, donorPath);
    saveDraft(filePath, draft);
    out({ ...result, from: null, to: null, applied: [], skipped: [], warnings: [] }, flags);
    if (!flags.quiet) {
      const changed = [...result.added, ...result.restamped];
      process.stderr.write(
        changed.length > 0
          ? `Restamped ${changed.join(", ")} from ${donorPath} (CapCut ${result.donor_app_version ?? "?"}).\n`
          : `Nothing to restamp — every marker already matches ${donorPath}.\n`,
      );
    }
    return;
  }
  if (!flags.from || !flags.to) {
    die("Usage: capcut migrate <project> (--from <ver> --to <ver> | --like <project> | --from-store)");
  }
  const result = migrateDraft(draft, flags.from, flags.to);
  saveDraft(filePath, draft);
  out(result, flags);
}

async function cmdAddSfx(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { addSfx } = await import("./sfx.js");
  const slug = positional[2];
  const startStr = positional[3];
  const durStr = positional[4];
  const start = parseTimeInput(startStr);
  const duration = parseTimeInput(durStr);
  const ns = flags.jianying ? "jianying" : "capcut";
  const result = addSfx(draft, {
    slug,
    start,
    duration,
    trackName: flags.trackName,
    namespace: ns,
    volume: flags.volume,
  });
  saveDraft(filePath, draft);
  out({ ok: true, ...result, start_us: start, duration_us: duration }, flags);
}

async function cmdChroma(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { removeChroma, setChroma } = await import("./chroma.js");
  const segId = positional[2];
  if (!segId) die("Usage: capcut chroma <project> <id> --color <#RRGGBB> [--intensity N] [--shadow N]  |  --off");
  if (flags.off) {
    const result = removeChroma(draft, segId);
    saveDraft(filePath, draft);
    out(result, flags);
    return;
  }
  if (!flags.color) die("Missing --color <#RRGGBB>. Pick the green-screen color to key out.");
  const result = setChroma(draft, segId, {
    color: flags.color,
    intensity: flags.intensity,
  });
  saveDraft(filePath, draft);
  out(result, flags);
}

async function cmdMatting(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { clearMatting, setMatting } = await import("./matting.js");
  const segId = positional[2];
  if (!segId) die("Usage: capcut matting <project> <id> [--off]");
  const result = flags.off ? clearMatting(draft, segId) : setMatting(draft, segId);
  saveDraft(filePath, draft);
  if (result.shared_segments.length > 0 && !flags.quiet) {
    process.stderr.write(
      `Note: material ${result.materialId} is shared by ${result.shared_segments.length} other segment(s); matting is per material, so they change too.\n`,
    );
  }
  out(result, flags);
}

async function cmdExport(positional: string[], flags: Flags): Promise<void> {
  const { exportBatch } = await import("./export-batch.js");
  const draftsDir = positional[1];
  if (!draftsDir) die("Usage: capcut export <drafts-dir> --batch [--dry-run] [--app capcut|jianying]");
  if (!flags.batch) die("`capcut export` currently only supports --batch mode. Pass --batch to confirm.");
  const result = exportBatch({
    draftsDir,
    dryRun: flags.dryRun,
    app: flags.app === "jianying" ? "jianying" : "capcut",
  });
  out(result, flags);
  if (!result.ok) exit(1);
}

async function cmdDecrypt(positional: string[], flags: Flags): Promise<void> {
  const { detectEncryption } = await import("./decrypt.js");
  const projectArg = positional[1];
  if (!projectArg) die("Usage: capcut decrypt <draft_content.json path>");
  // We can't use loadDraft here — the file may be unparseable. Detect raw.
  const report = detectEncryption(projectArg);
  if (flags.human) {
    console.log(`File:      ${report.filePath}`);
    console.log(`Size:      ${report.size} bytes`);
    console.log(`Encrypted: ${report.encrypted ? "YES" : "no"}`);
    console.log(`Reason:    ${report.reason}`);
    if (report.fix) {
      console.log("");
      console.log("Next steps:");
      for (const line of report.fix.split("\n")) console.log(`  ${line}`);
    }
  } else {
    out(report, flags);
  }
  if (report.encrypted) exit(2);
}

async function cmdServe(flags: Flags): Promise<void> {
  const { serveQueue } = await import("./serve.js");
  // Resolve our own dist path so the spawned child uses the same install.
  const selfPath = fileURLToPath(import.meta.url);
  const result = await serveQueue({
    queuePath: flags.queue,
    cliPath: selfPath,
    failFast: flags.failFast,
    workers: flags.workers,
    retries: flags.retries,
    timeoutMs: flags.timeoutMs,
    backoffMs: flags.backoffMs,
    maxBufferBytes: flags.maxBufferMb === undefined ? undefined : flags.maxBufferMb * 1024 * 1024,
  });
  // Write a final summary line at end (JSON only, stderr to avoid mixing with per-job results)
  process.stderr.write(`${JSON.stringify({ summary: result })}\n`);
}

// --- Batch ---

interface BatchOp {
  cmd: string;
  id?: string;
  text?: string;
  offset?: string;
  speed?: number;
  volume?: number;
  opacity?: number;
  start?: string;
  duration?: string;
  track?: string;
  from?: string;
}

function execBatchOp(draft: Draft, filePath: string, op: BatchOp, flags: Flags): void {
  const silent = { ...flags, quiet: true, collect: flags.collect };
  switch (op.cmd) {
    case "set-text":
      if (!op.id || op.text === undefined) die(`batch set-text requires id and text`);
      cmdSetText(draft, filePath, op.id, op.text, silent, false);
      break;
    case "shift":
      if (!op.id || !op.offset) die(`batch shift requires id and offset`);
      cmdShift(draft, filePath, op.id, op.offset, silent, false);
      break;
    case "shift-all":
      if (!op.offset) die(`batch shift-all requires offset`);
      cmdShiftAll(draft, filePath, op.offset, { ...silent, track: op.track, fromTime: op.from }, false);
      break;
    case "speed":
      if (!op.id || op.speed === undefined) die(`batch speed requires id and speed`);
      cmdSpeed(draft, filePath, op.id, String(op.speed), silent, false);
      break;
    case "volume":
      if (!op.id || op.volume === undefined) die(`batch volume requires id and volume`);
      cmdVolume(draft, filePath, op.id, String(op.volume), silent, false);
      break;
    case "opacity":
      if (!op.id || op.opacity === undefined) die(`batch opacity requires id and opacity`);
      cmdOpacity(draft, filePath, op.id, String(op.opacity), silent, false);
      break;
    case "trim":
      if (!op.id || !op.start || !op.duration) die(`batch trim requires id, start, duration`);
      cmdTrim(draft, filePath, op.id, op.start, op.duration, silent, false);
      break;
    default:
      die(`Unknown batch command: ${op.cmd}`);
  }
}

type BatchLine = { line: number; input: string; op: BatchOp | null; parseError?: string };

function parseBatchLines(input: string): BatchLine[] {
  const parsed: BatchLine[] = [];
  const lines = input.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const trimmed = lines[index].trim();
    if (!trimmed) continue;
    try {
      const op = JSON.parse(trimmed) as BatchOp;
      if (!op || typeof op !== "object" || typeof op.cmd !== "string") {
        throw new Error("batch line must be an object with a string cmd field");
      }
      parsed.push({ line: index + 1, input: trimmed, op });
    } catch (e) {
      parsed.push({
        line: index + 1,
        input: trimmed,
        op: null,
        parseError: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return parsed;
}

// Run parsed operations against a clone of `draft`. `previews`, when given,
// receives each operation's own result object (what the command would have
// printed) for the reviewed-plan file.
function runBatchOps(
  draft: Draft,
  filePath: string,
  ops: BatchLine[],
  flags: Flags,
  previews?: Array<Record<string, unknown>>,
): { working: Draft; succeeded: number; errors: Array<{ line: number; input: string; error: string }> } {
  let working = structuredClone(draft);
  const errors: Array<{ line: number; input: string; error: string }> = [];
  let succeeded = 0;
  for (const { line, input, op, parseError } of ops) {
    const collect: unknown[] = [];
    try {
      if (op === null) throw new Error(parseError ?? "batch line must be an object with a string cmd field");
      // Each operation runs against its own clone. A failing operation can
      // never leave a partial mutation behind, even in --continue-on-error.
      const candidate = structuredClone(working);
      execBatchOp(candidate, filePath, op, previews ? { ...flags, collect } : flags);
      working = candidate;
      succeeded++;
      previews?.push({ line, cmd: op.cmd, ok: true, result: collect[collect.length - 1] ?? null });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push({ line, input, error: msg });
      previews?.push({ line, cmd: op?.cmd ?? null, ok: false, error: msg });
      if (!flags.continueOnError) break;
    }
  }
  return { working, succeeded, errors };
}

// Reviewed batch plans. `batch --plan <file>` validates the operations the way
// a real run would (in memory, under dry-run) and records them with two
// hashes: the timeline document as loaded, and a canonical serialization of
// the operations. `batch --apply-plan <file>` re-checks both before applying,
// so what runs is exactly what was reviewed, against exactly the draft it was
// reviewed on.
const BATCH_PLAN_FORMAT = "capcut-cli.batch-plan";
const BATCH_PLAN_VERSION = 1;

// JSON with object keys sorted at every level: equal operations hash equal
// however the plan file was re-indented or its keys reordered.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256Hex(content: string): string {
  return createHash("sha256").update(content, "utf-8").digest("hex");
}

// Hash of the canonical timeline document's bytes as loaded (BOM-stripped,
// as the changed-on-disk guard compares them).
function loadedDraftSha256(filePath: string): string {
  const raw = loadedDraftStore(filePath).canonical.raw;
  return sha256Hex(raw ?? stripBom(readFileSync(filePath, "utf-8")));
}

function cmdBatch(draft: Draft, filePath: string, flags: Flags): void {
  if (flags.planFile !== undefined && flags.applyPlan !== undefined)
    die("--plan and --apply-plan are mutually exclusive: write a plan, review it, then apply it.");
  // --apply-plan takes its operations from the reviewed plan only; stdin is never read.
  if (flags.applyPlan !== undefined) {
    cmdBatchApplyPlan(draft, filePath, flags.applyPlan, flags);
    return;
  }

  const input = stripBom(readFileSync(0, "utf-8")).trim();
  if (!input) die("No input on stdin");
  const ops = parseBatchLines(input);
  if (flags.planFile !== undefined) writeBatchPlan(draft, filePath, ops, flags.planFile, flags);
  else commitBatch(draft, filePath, ops, flags);
}

function writeBatchPlan(draft: Draft, filePath: string, ops: BatchLine[], planFile: string, flags: Flags): void {
  const previews: Array<Record<string, unknown>> = [];
  const wasDryRun = isDryRun();
  setDryRun(true);
  let run: ReturnType<typeof runBatchOps>;
  try {
    run = runBatchOps(draft, filePath, ops, flags, previews);
  } finally {
    setDryRun(wasDryRun);
  }
  if (run.errors.length > 0 && !flags.continueOnError) {
    throw new Error(
      `batch plan rejected at line ${run.errors[0].line}; no plan written: ${run.errors[0].error}. ` +
        "Pass --continue-on-error to plan only the operations that validate.",
    );
  }
  // Only operations that validated go into the plan, so applying it is the
  // transactional run the preview showed.
  const failed = new Set(run.errors.map((error) => error.line));
  const operations = ops.filter((item) => !failed.has(item.line)).map((item) => item.op as BatchOp);
  const plan = {
    format: BATCH_PLAN_FORMAT,
    version: BATCH_PLAN_VERSION,
    project: filePath,
    draft_sha256: loadedDraftSha256(filePath),
    operations,
    operations_sha256: sha256Hex(canonicalJson(operations)),
    preview: previews,
  };
  writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, "utf-8");
  if (run.errors.length > 0) process.exitCode = 1;
  out(
    {
      ok: run.errors.length === 0,
      plan: planFile,
      project: filePath,
      operations: operations.length,
      failed: run.errors.length,
      errors: run.errors,
      draft_sha256: plan.draft_sha256,
      operations_sha256: plan.operations_sha256,
    },
    flags,
  );
}

function commitBatch(
  draft: Draft,
  filePath: string,
  ops: BatchLine[],
  flags: Flags,
  extra: Record<string, unknown> = {},
): void {
  const { working, succeeded, errors } = runBatchOps(draft, filePath, ops, flags);

  if (errors.length > 0 && !flags.continueOnError) {
    throw new Error(
      `batch aborted at line ${errors[0].line}; no changes written: ${errors[0].error}. ` +
        "Pass --continue-on-error to commit only successful operations.",
    );
  }

  if (succeeded > 0) {
    Object.assign(draft, working);
    saveDraft(filePath, draft);
  }
  if (errors.length > 0) process.exitCode = 1;
  out(
    {
      ok: errors.length === 0,
      transactional: !flags.continueOnError,
      succeeded,
      failed: errors.length,
      errors,
      ...extra,
    },
    flags,
  );
}

function cmdBatchApplyPlan(draft: Draft, filePath: string, planPath: string, flags: Flags): void {
  let plan: Record<string, unknown>;
  try {
    plan = JSON.parse(stripBom(readFileSync(planPath, "utf-8"))) as Record<string, unknown>;
  } catch (e) {
    die(`Cannot read plan ${planPath}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!plan || typeof plan !== "object" || plan.format !== BATCH_PLAN_FORMAT)
    die(`${planPath} is not a batch plan (expected format "${BATCH_PLAN_FORMAT}").`);
  if (plan.version !== BATCH_PLAN_VERSION)
    die(
      `Unsupported batch plan version ${String(plan.version)} in ${planPath} (this CLI reads ${BATCH_PLAN_VERSION}).`,
    );
  if (
    !Array.isArray(plan.operations) ||
    typeof plan.operations_sha256 !== "string" ||
    typeof plan.draft_sha256 !== "string"
  )
    die(`Batch plan ${planPath} is missing operations, operations_sha256 or draft_sha256.`);
  if (typeof plan.project === "string" && path.resolve(plan.project) !== path.resolve(filePath)) {
    throw new Error(
      `refused [plan-project-mismatch]: plan ${planPath} was made for ${plan.project}, not ${filePath}. ` +
        "Apply it to the project it was planned on.",
    );
  }
  const draftSha = loadedDraftSha256(filePath);
  if (draftSha !== plan.draft_sha256) {
    throw new Error(
      `refused [plan-draft-changed]: ${filePath} changed since the plan was made ` +
        `(${draftSha} != ${plan.draft_sha256}). Re-run batch --plan against the current draft and review it again.`,
    );
  }
  const operationsSha = sha256Hex(canonicalJson(plan.operations));
  if (operationsSha !== plan.operations_sha256) {
    throw new Error(
      `refused [plan-tampered]: the operations in ${planPath} no longer match its operations_sha256 ` +
        `(${operationsSha} != ${plan.operations_sha256}). Re-run batch --plan and review the new plan.`,
    );
  }
  const ops: BatchLine[] = (plan.operations as unknown[]).map((op, index) => {
    const valid = op !== null && typeof op === "object" && typeof (op as BatchOp).cmd === "string";
    return {
      line: index + 1,
      input: JSON.stringify(op),
      op: valid ? (op as BatchOp) : null,
    };
  });
  commitBatch(draft, filePath, ops, flags, { plan: planPath, operations_sha256: operationsSha });
}

async function cmdDoctor(flags: Flags): Promise<boolean> {
  const { runDoctor } = await import("./doctor.js");
  const report = runDoctor({ drafts: flags.drafts });
  if (flags.human) {
    const glyph: Record<DoctorCheck["status"], string> = { ok: "✓", warn: "!", missing: "✗" };
    console.log(`Platform:  ${report.platform}`);
    console.log(`Node:      ${report.node}`);
    console.log("");
    for (const c of report.checks) {
      console.log(`[${glyph[c.status]}] ${c.name.padEnd(18)} ${c.detail}`);
      if (c.status !== "ok" && c.fix) console.log(`      → ${c.fix}`);
    }
    console.log("");
    console.log(report.ok ? "Ready." : "Missing a hard requirement — see ✗ above.");
  } else {
    out(report, flags);
  }
  return report.ok;
}

async function cmdDiagnose(projectPath: string | undefined, flags: Flags): Promise<void> {
  if (!projectPath) die("Usage: capcut diagnose <project> [--bundle <report.json>]");
  const base = diagnoseDraftStore(projectPath);
  // Nested-Timelines evidence (issue #50) is attached only when the structure
  // exists, so a normal draft's report stays byte-identical. The builder lives
  // in fixture.ts (lazy-loaded, like the fixture command itself) because the
  // captured Timelines/project.json goes through the bundle redactors.
  let report: ReturnType<typeof diagnoseDraftStore> & { nested_evidence?: NestedTimelinesEvidence } = base;
  if (base.layout === "timelines-nested" || base.nested_timelines.length > 0) {
    const { buildNestedTimelinesEvidence } = await import("./fixture.js");
    const evidence = buildNestedTimelinesEvidence(projectPath);
    if (evidence) report = { ...base, nested_evidence: evidence };
  }
  if (flags.bundle) {
    writeFileSync(flags.bundle, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
  }
  if (flags.human) {
    console.log(`Canonical: ${report.canonical}`);
    console.log(`Layout:    ${report.layout}`);
    console.log(`Version:   ${report.version ?? "unknown"}`);
    console.log(`Diverged:  ${report.diverged ? "YES" : "no"}`);
    console.log(`Editor:    ${report.editor_running.join(", ") || "not detected"}`);
    console.log("");
    for (const candidate of report.candidates) {
      const state = !candidate.exists ? "missing" : candidate.parseable_timeline ? "timeline" : "unreadable";
      console.log(`${candidate.file.padEnd(24)} ${state.padEnd(10)} ${String(candidate.size).padStart(9)} bytes`);
    }
    if (report.nested_evidence) {
      console.log("");
      console.log("Nested Timelines/ evidence (issue #50) — full redacted detail in the JSON report:");
      for (const cmp of report.nested_evidence.root_vs_nested) {
        const order =
          cmp.mtime_newer === "root" || cmp.mtime_newer === "nested"
            ? `${cmp.mtime_newer} file is mtime-newer`
            : `mtime order: ${cmp.mtime_newer}`;
        console.log(
          cmp.identical
            ? `${cmp.nested_file} matches the root ${cmp.root_file}`
            : `${cmp.nested_file} DIVERGES from the root ${cmp.root_file} (${order})`,
        );
      }
    }
    if (flags.bundle) console.log(`\nBundle: ${flags.bundle}`);
  } else {
    out({ ...report, bundle: flags.bundle ?? null }, flags);
  }
}

// `register` is the meta-repair sidecar for EXISTING drafts: `init` registers
// a draft only at creation time (factory.ts registerDraftInIndex), so an
// existing folder missing draft_meta_info.json or its entry in the store's
// root_meta_info.json is invisible to the CapCut app with no repair path.
// draft_content.json is the read-only id/name/duration source and is NEVER
// written. Plan-only by default; --apply writes atomically with a .bak per
// file modified and is idempotent (re-run -> applied: [], exit 0). Returns the
// exit code: 0 ok (the plan form always exits 0), 1 via die(), 2 when --apply
// leaves a target blocked (draft outside any known store root, unreadable
// root_meta_info.json).
async function cmdRegister(projectPath: string | undefined, flags: Flags): Promise<number> {
  const { applyDraftRegistration, planDraftRegistration } = await import("./factory.js");
  if (!projectPath) die("Usage: capcut register <project-dir> [--apply] [--materials] [--drafts <dir>]");
  const planWithMaterials = async (): Promise<Awaited<ReturnType<typeof planDraftRegistration>>> => {
    const planned = planDraftRegistration(projectPath, { draftsDir: flags.drafts });
    if (flags.materials) await addMaterialsToRegistrationPlan(planned);
    return planned;
  };
  const result = await planWithMaterials();
  const { plan } = result;

  const warnBlocked = (): void => {
    if (flags.quiet) return;
    for (const target of plan.targets) {
      if (target.action === "blocked") process.stderr.write(`WARNING ${target.file}: ${target.detail}\n`);
    }
  };

  const materials = (plan as RegistrationPlanWithMaterials).materials;
  const describeMaterials = (): void => {
    if (flags.quiet || !materials) return;
    if (materials.action === "update") {
      process.stderr.write(`plan: update draft_meta_info.json draft_materials (${materials.detail})\n`);
    } else if (materials.action === "blocked") {
      process.stderr.write(`WARNING draft_materials: ${materials.detail}\n`);
    }
  };

  if (!flags.apply) {
    const message = plan.needs_repair
      ? `Would write ${plan.repairs.join(", ")}. Re-run with --apply to write.`
      : plan.blocked.length > 0
        ? `Registration cannot be verified or repaired: ${plan.blocked.join(", ")} — see targets.`
        : materials
          ? `Draft is registered and its ${materials.referenced} referenced media file(s) are in draft_materials.`
          : `Draft is registered: draft_meta_info.json and the store's root_meta_info.json entry agree with ${plan.identity_source}.`;
    out({ ok: plan.blocked.length === 0, applied: false, message, ...plan }, flags);
    if (!flags.quiet) {
      for (const target of plan.targets) {
        if (target.action === "create" || target.action === "update") {
          process.stderr.write(`plan: ${target.action} ${target.file} (${target.detail})\n`);
        }
      }
      describeMaterials();
      warnBlocked();
      process.stderr.write(plan.needs_repair ? "Plan only — re-run with --apply to write.\n" : `${message}\n`);
    }
    return 0;
  }

  if (plan.repairs.length === 0) {
    const ok = plan.blocked.length === 0;
    const message = ok
      ? "Draft is already registered — nothing to write."
      : `Nothing writable: ${plan.blocked.join(", ")} cannot be repaired by the CLI — see targets.`;
    out({ ok, applied: [], backups: [], message, ...plan }, flags);
    if (!flags.quiet) process.stderr.write(`${message}\n`);
    warnBlocked();
    return ok ? 0 : 2;
  }

  if (!flags.forceWrite) {
    const running = editorProcesses();
    if (running.length > 0) {
      die(
        `${running.join(" / ")} is running. Close the editor before repairing this draft's registration, ` +
          "or pass --force-write if you accept that the app may overwrite the change.",
      );
    }
  }

  if (isDryRun()) {
    const message = `Dry run — plan only. Would write ${plan.repairs.join(", ")}; nothing was written.`;
    out({ ok: true, applied: [], backups: [], would_apply: plan.repairs, message, ...plan }, flags);
    if (!flags.quiet) process.stderr.write(`${message}\n`);
    warnBlocked();
    return 0;
  }

  const { applied, backups } = applyDraftRegistration(result, { forceWrite: flags.forceWrite === true });

  const verify = await planWithMaterials();
  if (verify.plan.needs_repair) {
    die(
      `register wrote ${applied.join(", ")} but the draft still needs repair (${verify.plan.repairs.join(", ")}). ` +
        "Restore from the .bak files and report this.",
    );
  }
  const ok = plan.blocked.length === 0;
  out({ ok, applied, backups, ...verify.plan }, flags);
  if (!flags.quiet) {
    process.stderr.write(`Registered from ${plan.identity_source}: wrote ${applied.join(", ")}\n`);
    if (materials?.action === "update") {
      process.stderr.write(
        `Registered ${materials.to_register.length} media file(s) in draft_materials — reopen the draft in CapCut to clear the relink prompt.\n`,
      );
    }
    if (materials && materials.unlinked_materials > 0) {
      process.stderr.write(
        `${materials.unlinked_materials} timeline material(s) still carry no local_material_id link to their entry ` +
          "(JianYing 5.9+ / CapCut 9.3 resolve local media by it) — run `capcut lint <project> --fix` to write it.\n",
      );
    }
  }
  warnBlocked();
  return ok ? 0 : 2;
}

// `register --materials`: fold the draft_materials registration (pyCapCut#13,
// the CapCut 9.1 "file inaccessible" prompt) into register's plan. The
// registration lives in the same sidecar register already repairs, so when the
// plan is about to create/rewrite draft_meta_info.json the media entries are
// merged into THAT write (one file, one .bak, one concurrency check); otherwise
// the on-disk sidecar is the base. The timeline is read from the plan's
// identity file — never through loadDraft, for the same reason register itself
// avoids it (the sidecar files discovery looks at may be exactly what is missing).
async function addMaterialsToRegistrationPlan(
  result: Awaited<ReturnType<typeof import("./factory.js").planDraftRegistration>>,
): Promise<void> {
  const { planDraftMaterials } = await import("./materials-register.js");
  const { plan } = result;
  const sidecarPath = path.resolve(plan.project_dir, "draft_meta_info.json");
  const draft = JSON.parse(stripBom(readFileSync(plan.content_path, "utf-8"))) as Draft;
  const sidecarWrite = result.writes.find((w) => w.file === "draft_meta_info.json");
  const onDiskRaw = existsSync(sidecarPath) ? stripBom(readFileSync(sidecarPath, "utf-8")) : null;
  const baseRaw = sidecarWrite ? sidecarWrite.content : onDiskRaw;
  const base = baseRaw === null ? null : parseJsonObject(baseRaw);
  const { target, fixed } = planDraftMaterials(draft, base, { sidecarPath, projectDir: plan.project_dir });
  if (fixed) {
    const content = JSON.stringify(fixed, null, 0);
    if (sidecarWrite) sidecarWrite.content = content;
    else result.writes.push({ file: "draft_meta_info.json", path: sidecarPath, content, previous: onDiskRaw });
    if (!plan.repairs.includes("draft_meta_info.json")) plan.repairs.push("draft_meta_info.json");
    plan.needs_repair = true;
  }
  if (target.action === "blocked" && !plan.blocked.includes("draft_meta_info.json")) {
    plan.blocked.push("draft_meta_info.json");
  }
  (plan as RegistrationPlanWithMaterials).materials = target;
}

type RegistrationPlanWithMaterials = Awaited<
  ReturnType<typeof import("./factory.js").planDraftRegistration>
>["plan"] & {
  materials?: import("./materials-register.js").MaterialsRegistrationTarget;
};

// `rename` gives a draft a new display name + folder name after creation —
// no tool in the ecosystem has this (VectCutAPI#45): users recreate whole
// drafts to fix a name. register's thin sibling: same store discovery, same
// temp+fsync+rename writes with a .bak per rewritten file, but here the
// folder rename and both metadata rewrites are one transaction — a failed
// step restores the rewritten files and puts the folder back. Timeline files
// (draft_content.json / draft_info.json) are never touched; absolute media
// references under the old folder path are counted and reported for relink.
async function cmdRename(positional: string[], flags: Flags): Promise<number> {
  const { applyDraftRename, planDraftRename } = await import("./factory.js");
  const projectPath = positional[1];
  const newName = positional[2];
  if (!projectPath || newName === undefined) die("Usage: capcut rename <project> <new-name> [--drafts <dir>]");
  const result = planDraftRename(projectPath, newName, { draftsDir: flags.drafts });
  const { plan } = result;

  if (!flags.forceWrite) {
    const running = editorProcesses();
    if (running.length > 0) {
      die(
        `${running.join(" / ")} is running. Close the editor before renaming this draft, ` +
          "or pass --force-write if you accept that the app may overwrite the change.",
      );
    }
  }

  const report = {
    old_name: plan.old_name,
    new_name: plan.new_name,
    old_path: plan.old_path,
    new_path: plan.new_path,
    updated: plan.updates,
    targets: plan.targets,
    stale_media_refs: plan.stale_media_refs,
  };

  if (isDryRun()) {
    const message = `Dry run — would rename ${plan.old_path} -> ${plan.new_path} and rewrite ${plan.updates.length} file(s); nothing was written.`;
    out({ ok: true, renamed: false, ...report, backups: [], message }, flags);
    if (!flags.quiet) process.stderr.write(`${message}\n`);
    return 0;
  }

  const { backups } = applyDraftRename(result, { forceWrite: flags.forceWrite === true });

  out({ ok: true, renamed: true, ...report, backups }, flags);
  if (!flags.quiet) {
    process.stderr.write(`Renamed "${plan.old_name}" -> "${plan.new_name}": ${plan.new_path}\n`);
    for (const target of plan.targets) {
      if (target.action === "none") process.stderr.write(`note: ${target.file}: ${target.detail}\n`);
    }
    if (plan.stale_media_refs > 0) {
      process.stderr.write(
        `WARNING: ${plan.stale_media_refs} media reference(s) inside the timeline still point at the old folder path. ` +
          `Repair them: capcut relink "${plan.new_path}" --from "${plan.old_path}" --to "${plan.new_path}"\n`,
      );
    }
  }
  return 0;
}

// `sync-timelines` repairs a draft whose mirror files (template-2.tmp /
// draft_info.json — including the pre-open mirror's stale GUID) drifted from
// draft_content.json, the CapCut >= 8.7 "CLI edit silently ignored" failure
// (issue #35 / #39). draft_content.json is canonical (draft_info.json on the
// draft_info-primary Mac layout — the plan's canonical_note carries the
// fixture CTA there) and treated as a read-only source: --apply rewrites EXACTLY the drifted mirrors inside their
// own envelopes (atomic temp+rename, one .bak per file written) and never
// touches draft_content.json or in-sync mirrors. Because CapCut >= 8.7 writes
// the mirrors on save, a canonical file OLDER than a drifted mirror may mean
// the mirror holds newer app edits — --apply refuses that direction unless
// --force-write. Plan-only by default; --apply writes. Returns the exit code:
// 0 ok, 1 via die(), 2 when a mirror exists that the CLI cannot reconcile.
function cmdSyncTimelines(projectPath: string | undefined, flags: Flags): number {
  if (!projectPath) die("Usage: capcut sync-timelines <project-dir> [--nested] [--apply] [--force-write]");
  const { store, plan, canonicalDraft, canonicalCandidate, driftedCandidates, nestedDriftedCandidates } =
    planTimelineSync(projectPath, { nested: flags.nested === true });

  const warnUnreconcilable = (): void => {
    if (flags.quiet) return;
    for (const u of plan.unreconcilable) {
      process.stderr.write(`WARNING ${u.file}: ${u.reason}. ${u.workaround}\n`);
    }
  };
  const staleCanonicalWarning = (): string => {
    const canonicalTarget = plan.targets.find((target) => target.state === "canonical");
    const newer = plan.targets
      .filter((target) => plan.newer_mirrors.includes(target.file))
      .map((target) => `${target.file} (${target.mtime})`)
      .join(", ");
    return (
      `${plan.canonical} (${canonicalTarget?.mtime}) is OLDER than the drifted mirror(s) ${newer}. ` +
      "CapCut >= 8.7 writes these mirrors on save, so they may hold newer app edits that this repair would roll back."
    );
  };
  const noteCanonical = (): void => {
    if (!flags.quiet && plan.canonical_note) process.stderr.write(`NOTE: ${plan.canonical_note}\n`);
  };
  // Never let the nested layout pass silently (issue #50): when Timelines/<id>/
  // documents exist and this run did not include them, say so and point at the
  // opt-in instead of reporting "in sync" about files the plan never looked at.
  const noteNestedSkipped = (): void => {
    if (!flags.quiet && !plan.nested_included && plan.nested_available > 0) {
      process.stderr.write(
        `NOTE: ${plan.nested_available} nested Timelines/ document(s) present but not included in this repair — ` +
          "pass --nested to reconcile them too (issue #50).\n",
      );
    }
  };

  if (plan.in_sync) {
    const ok = plan.unreconcilable.length === 0;
    const message = ok
      ? "All readable timeline targets already agree — nothing to write."
      : `Readable timeline targets agree, but ${plan.unreconcilable.map((u) => u.file).join(", ")} cannot be reconciled by the CLI — see unreconcilable.`;
    out({ ok, applied: false, message, ...plan, in_sync: ok }, flags);
    if (!flags.quiet) process.stderr.write(`${message}\n`);
    noteCanonical();
    noteNestedSkipped();
    warnUnreconcilable();
    return ok ? 0 : 2;
  }

  if (!flags.apply) {
    const message = `Would rewrite ${plan.drifted.join(", ")} from ${plan.canonical}. Re-run with --apply to write.`;
    out({ ok: true, applied: false, message, ...plan }, flags);
    if (!flags.quiet) {
      const canonicalTarget = plan.targets.find((target) => target.state === "canonical");
      process.stderr.write(`plan: canonical ${plan.canonical} (mtime ${canonicalTarget?.mtime})\n`);
      noteCanonical();
      noteNestedSkipped();
      for (const target of plan.targets) {
        if (target.state !== "drifted") continue;
        // Nested documents keep their own GUID on rewrite (issue #50's verified
        // workaround); only root mirrors get reconciled to the canonical id.
        const guidNote = target.nested
          ? target.guid_drifted
            ? ` [keeps its own GUID ${target.guid}]`
            : ""
          : target.guid_drifted
            ? ` [stale GUID ${target.guid} -> canonical]`
            : "";
        process.stderr.write(
          `plan: rewrite ${target.file} (envelope: ${target.envelope}, mtime ${target.mtime})${guidNote}\n`,
        );
      }
      if (plan.canonical_stale) {
        process.stderr.write(`WARNING: ${staleCanonicalWarning()} --apply will refuse without --force-write.\n`);
      }
      warnUnreconcilable();
      process.stderr.write("Plan only — re-run with --apply to write.\n");
    }
    return 0;
  }

  if (!flags.forceWrite) {
    const running = editorProcesses();
    if (running.length > 0) {
      die(
        `refused [editor-open]: ${running.join(" / ")} is running. Close the editor before repairing this draft, ` +
          "or pass --force-write if you accept that the app may overwrite the change.",
      );
    }
    if (plan.canonical_stale) {
      die(
        `refused [mirror-newer]: ${staleCanonicalWarning()} Back up the project, review the plan (capcut sync-timelines ${projectPath}), ` +
          `and pass --force-write only if ${plan.canonical} is really the timeline you want to keep.`,
      );
    }
  }

  // Write-time version boundary: --apply writes mirrors directly (it bypasses
  // saveDraft), so it re-runs the same guard. store.evidence covers every
  // readable candidate, including a mirror written by a newer app build.
  // Evaluated BEFORE the dry-run return so the preview still carries the
  // WARNING — dry-run writes nothing, so it never blocks (saveDraft's own
  // dry-run path behaves the same; see docs/version-support.md).
  const safety = assessWriteSafety(canonicalDraft, store.evidence);

  // CapCut 7.x nested Timelines/ layout (issue #50): --apply rewrites root
  // mirrors outside saveDraft, so it repeats saveDraft's warn-only layout
  // guard — the app may regenerate those mirrors from the nested document and
  // discard this repair. Warn on the dry-run preview too, like the version
  // boundary above.
  const warnNestedTimelines = (): void => {
    if (plan.layout === "timelines-nested")
      process.stderr.write(`WARNING: ${nestedTimelinesWriteWarning(store.version)}\n`);
  };

  if (isDryRun()) {
    const message = `Dry run — plan only. Would rewrite ${plan.drifted.join(", ")} from ${plan.canonical}; nothing was written.`;
    out(
      {
        ok: true,
        applied: false,
        message,
        project_dir: plan.project_dir,
        canonical: plan.canonical,
        layout: plan.layout,
        canonical_note: plan.canonical_note,
        would_reconcile: plan.drifted,
        reconciled: [],
        backups: [],
        unreconcilable: plan.unreconcilable,
        in_sync: false,
      },
      flags,
    );
    if (safety.action !== "ok") process.stderr.write(`WARNING: ${safety.reasons.join(" ")}\n`);
    warnNestedTimelines();
    if (!flags.quiet) process.stderr.write(`${message}\n`);
    warnUnreconcilable();
    return 0;
  }

  if (safety.action === "refuse" && !flags.forceWrite) die(safety.reasons.join("\n"));
  if (safety.action === "warn" || (safety.action === "refuse" && flags.forceWrite)) {
    process.stderr.write(`WARNING: ${safety.reasons.join(" ")}\n`);
  }
  warnNestedTimelines();

  // Optimistic concurrency: neither the canonical source nor a mirror we are
  // about to rewrite may have changed on disk between the plan read and now.
  const nestedCandidates = nestedDriftedCandidates.map((entry) => entry.candidate);
  assertActiveTimelineUnchanged(store);
  if (!flags.forceWrite) assertTargetsUnchangedOnDisk([canonicalCandidate, ...driftedCandidates, ...nestedCandidates]);
  commitDraftTargets(driftedCandidates, canonicalDraft);
  // Nested documents keep their own GUID (issue #50's verified 9.2.8 workaround
  // writes the timeline id into the nested document): commit per GUID group so
  // each rewrite carries the id the app expects to find there.
  const nestedGroups = new Map<string | null, typeof nestedCandidates>();
  for (const entry of nestedDriftedCandidates) {
    const group = nestedGroups.get(entry.keepGuid) ?? [];
    group.push(entry.candidate);
    nestedGroups.set(entry.keepGuid, group);
  }
  for (const [guid, group] of nestedGroups) {
    commitDraftTargets(
      group,
      guid === null || guid === canonicalDraft.id ? canonicalDraft : { ...canonicalDraft, id: guid },
    );
  }

  // App auto-upgrade tripwire: --apply writes outside saveDraft, so it runs
  // the same warn-only last-seen comparison (the JSON result below picks the
  // drift up through out()).
  {
    const track = trackAppVersion(plan.project_dir, appVersionEvidence(canonicalDraft, store.evidence));
    if (track.error) process.stderr.write(`WARNING: ${track.error}\n`);
    if (track.drift) process.stderr.write(`WARNING: ${formatAppVersionDriftWarning(track.drift)}\n`);
  }

  const verify = planTimelineSync(projectPath, { nested: flags.nested === true });
  if (!verify.plan.in_sync) {
    die(
      `sync-timelines wrote the targets but they still diverge (${verify.plan.drifted.join(", ")}). ` +
        "Restore from the .bak files and report this.",
    );
  }
  const ok = plan.unreconcilable.length === 0;
  out(
    {
      ok,
      applied: true,
      project_dir: plan.project_dir,
      canonical: plan.canonical,
      layout: plan.layout,
      canonical_note: plan.canonical_note,
      reconciled: plan.drifted,
      backups: plan.drifted.map((file) => `${file}.bak`),
      unreconcilable: plan.unreconcilable,
      in_sync: ok,
    },
    flags,
  );
  if (!flags.quiet) process.stderr.write(`Reconciled from ${plan.canonical}: ${plan.drifted.join(", ")}\n`);
  noteNestedSkipped();
  warnUnreconcilable();
  return ok ? 0 : 2;
}

function cmdTemplates(flags: Flags): void {
  const cliDir = path.dirname(fileURLToPath(import.meta.url));
  const templatesPath = path.join(cliDir, "..", "templates");

  if (!existsSync(templatesPath)) {
    die(`Templates directory not found: ${templatesPath}`);
  }

  const descriptions: Record<string, string> = {
    "caption-pop": "word-highlight pop captions",
    "lower-third": "name/title lower third",
    "hook-question": "opening hook question card",
    "gold-title": "gold title card",
    "end-card": "end / outro card",
    "subscribe-cta": "subscribe call-to-action",
  };

  const entries = readdirSync(templatesPath)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const slug = path.basename(f, ".json");
      return {
        slug,
        description: descriptions[slug] ?? slug.replace(/-/g, " "),
      };
    });

  if (flags.human) {
    if (entries.length === 0) {
      console.log("No bundled templates found.");
      return;
    }
    console.log(`${"Slug".padEnd(33)} Description`);
    for (const e of entries) {
      console.log(`${e.slug.padEnd(33)} ${e.description}`);
    }
    process.stderr.write(`\n${entries.length} templates\n`);
  } else {
    out(entries, flags);
  }
}

function getCliVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

  return pkg.version;
}

// `restore` undoes writes. Plain form restores the most recent `.bak`. With
// --list it shows the rolling snapshot history; with --step N it rolls back N
// writes (step 1 == the .bak). Honors --dry-run (reports without copying).
// Every restore first checks the file against the journal's before_sha256 and
// refuses one that changed since the CLI wrote it (issue #151: the app
// rewrites `.bak` when it saves); --force-write restores it anyway.
async function cmdRestore(projectPath: string | undefined, flags: Flags): Promise<void> {
  if (!projectPath) die("Missing project path. Usage: capcut restore <project> [--step N | --list]");
  const { pickRestoreSource, readRecoveryHistory } = await import("./history-integrity.js");
  const filePath = findDraft(projectPath);
  const hasSynchronizedSiblings = discoverDraftStore(filePath).targets.length > 1;
  const history = readRecoveryHistory(filePath);
  const snaps = history.snapshots;

  if (flags.list) {
    // Each step names the write it undoes when the journal has its index;
    // snapshots from before the journal (or with a torn line) list with nulls.
    const snapshots = snaps.map((s) => ({
      step: s.step,
      path: s.path,
      command: s.entry?.command ?? null,
      argv: s.entry?.argv ?? null,
      time: s.entry?.time ?? null,
      integrity: s.integrity,
    }));
    out({ ok: true, count: snaps.length, snapshots }, flags);
    return;
  }

  const restoreSource = (source: string): void => {
    if (!hasSynchronizedSiblings) {
      copyFileSync(source, filePath);
      // A restore is the CLI's own write; `diff --since-write` compares with it
      // (a multi-file restore records through saveDraft).
      recordLastWrite(filePath, readFileSync(filePath, "utf-8"));
      return;
    }
    const restored = loadDraft(filePath);
    const backup = parseCandidate(source);
    if (!backup.draft) die(`Backup does not contain a readable timeline: ${source}`);
    // Load all current targets before committing the backup. This also avoids
    // creating disagreement between active documents during pointer validation.
    saveDraft(restored.filePath, backup.draft, { backup: false, skipVersionGuard: true });
  };

  let pick: ReturnType<typeof pickRestoreSource>;
  try {
    pick = pickRestoreSource(history, filePath, projectPath, { step: flags.step, forceWrite: flags.forceWrite });
  } catch (e) {
    die((e as Error).message);
  }
  if (!isDryRun()) restoreSource(pick.path);
  const { path: from, integrity, step } = pick;
  out(
    step !== undefined
      ? { ok: true, restored: filePath, from, step, integrity }
      : { ok: true, restored: filePath, from, integrity },
    flags,
  );
}

// `prune` and `remove` share the same material sweep.
async function cmdPrune(draft: Draft, filePath: string, flags: Flags): Promise<void> {
  const { pruneOrphanMaterials } = await import("./factory.js");
  const { removed, byType } = pruneOrphanMaterials(draft);
  if (removed > 0) saveDraft(filePath, draft);
  out({ ok: true, removed, by_type: byType }, flags);
}

// `relink` repairs broken media paths. Two modes (combinable):
//   --dir <d>          for each material whose path is missing, look for a file
//                      with the same basename in <d> and repoint to it.
//   --from <p> --to <q> prefix-replace on every material path.
async function saveChangedMedia(draft: Draft, filePath: string, ids: string[]): Promise<void> {
  const { planChangedMediaRegistration } = await import("./materials-register.js");
  const sidecar = planChangedMediaRegistration(draft, draftProjectDir(filePath), ids);
  saveDraft(filePath, draft, { additionalFiles: sidecar ? [sidecar] : [] });
}

async function cmdRelink(draft: Draft, filePath: string, flags: Flags): Promise<void> {
  const { relinkMedia } = await import("./relink.js");
  const result = relinkMedia(draft, filePath, {
    dir: flags.dir,
    from: flags.from,
    to: flags.to,
    recursive: flags.recursive,
    stage: flags.stage,
    dryRun: isDryRun(),
  });
  if (result.relinked > 0)
    await saveChangedMedia(
      draft,
      filePath,
      result.changes.map((change) => change.id),
    );
  out(result, flags);
}

// `replace-media` swaps a segment's source file in place (placeholder > final),
// preserving its timeline position, timing, effects, and keyframes.
async function cmdReplaceMedia(draft: Draft, filePath: string, positional: string[], flags: Flags): Promise<void> {
  const { replaceMedia } = await import("./replace.js");
  const result = replaceMedia(draft, filePath, {
    segmentId: positional[2],
    newPath: positional[3],
    ffprobeCmd: flags.ffprobeCmd,
    retime: flags.retime,
    dryRun: isDryRun(),
  });
  await saveChangedMedia(draft, filePath, [result.material_id]); // no-ops under --dry-run
  out(result, flags);
  if (!flags.quiet && result.warning) process.stderr.write(`Warning: ${result.warning}\n`);
}

// `timeline` shows the track/segment layout. JSON default returns structured
// lanes (with computed columns); -H renders ASCII bars scaled to --cols (def 60).
function cmdTimeline(draft: Draft, flags: Flags): void {
  const cols = flags.cols && flags.cols > 0 ? flags.cols : 60;
  let span = 0;
  for (const t of draft.tracks)
    for (const s of t.segments) span = Math.max(span, s.target_timerange.start + s.target_timerange.duration);
  span = Math.max(span, draft.duration, 1);
  const scale = (us: number) => Math.round((us / span) * cols);
  const tracks = draft.tracks.map((t) => ({
    type: t.type,
    name: t.name,
    segments: t.segments.map((s) => {
      const startCol = scale(s.target_timerange.start);
      const endCol = Math.max(startCol + 1, scale(s.target_timerange.start + s.target_timerange.duration));
      return {
        id: s.id,
        start_us: s.target_timerange.start,
        duration_us: s.target_timerange.duration,
        col_start: startCol,
        col_end: endCol,
      };
    }),
  }));

  if (!flags.human) {
    out({ ok: true, span_us: span, cols, tracks }, flags);
    return;
  }
  const lines: string[] = [];
  const label = (t: { type: string; name: string }) => `${t.type}${t.name ? `/${t.name}` : ""}`.padEnd(14).slice(0, 14);
  for (const t of tracks) {
    const row = Array.from({ length: cols }, () => " ");
    for (const s of t.segments) {
      for (let c = s.col_start; c < s.col_end && c < cols; c++) row[c] = "█";
    }
    lines.push(`${label(t)} |${row.join("")}|`);
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

// `projects` lists draft folders on disk. Scans --drafts <dir> (or the per-OS
// CapCut/JianYing default dirs) for sub-folders containing a draft file. An
// optional query substring filters by folder name. --names also reads each
// draft's `name` field (one parse per project).
async function cmdProjects(positional: string[], flags: Flags): Promise<void> {
  const { draftDirs } = await import("./doctor.js");
  const query = positional[1]?.toLowerCase();
  const roots = flags.drafts ? [{ label: "custom", path: flags.drafts }] : draftDirs();
  const projects: Array<{ name?: string; folder: string; path: string; mtime: string; root: string }> = [];
  for (const root of roots) {
    if (!existsSync(root.path)) continue;
    for (const entry of readdirSync(root.path)) {
      const folder = path.join(root.path, entry);
      let isDir = false;
      try {
        isDir = statSync(folder).isDirectory();
      } catch {
        isDir = false;
      }
      if (!isDir) continue;
      const draftFile = ["draft_content.json", "draft_info.json"]
        .map((f) => path.join(folder, f))
        .find((p) => existsSync(p));
      if (!draftFile) continue;
      if (query && !entry.toLowerCase().includes(query)) continue;
      const rec: { name?: string; folder: string; path: string; mtime: string; root: string } = {
        folder: entry,
        path: draftFile,
        mtime: statSync(draftFile).mtime.toISOString(),
        root: root.label,
      };
      if (flags.names) {
        try {
          const d = JSON.parse(stripBom(readFileSync(draftFile, "utf-8"))) as { name?: string };
          rec.name = d.name || undefined;
        } catch {
          /* unreadable draft — leave name undefined */
        }
      }
      projects.push(rec);
    }
  }
  projects.sort((a, b) => b.mtime.localeCompare(a.mtime));
  if (flags.human) {
    if (!projects.length) {
      process.stdout.write("No projects found.\n");
      return;
    }
    const lines = projects.map((p) => `${p.mtime.slice(0, 10)}  ${p.folder}${p.name ? `  (${p.name})` : ""}`);
    process.stdout.write(`${lines.join("\n")}\n`);
    return;
  }
  out({ ok: true, count: projects.length, projects }, flags);
}

// One-line summary per command, keyed by the COMMANDS entries. `describe`
// serializes these into a machine-readable tool spec. The test asserts every
// COMMANDS name has an entry here, so a new command can't ship undescribed.
const SUMMARIES: Record<string, string> = {
  quickstart: "One-command first draft: create + add one input + lint + print the open-in-CapCut step.",
  fixture:
    "Build a shareable, redacted compatibility bundle (timeline JSON only) for a version-support issue, including the mask-keyframe evidence report (#44).",
  "replace-media": "Swap a segment's source file (placeholder > final) keeping its timing, effects, and keyframes.",
  info: "Project overview + material summary.",
  version: "Detect CapCut/JianYing version, schema flags, and support status.",
  lint: "Schema-aware checks (overlaps, line length, missing files, main-track gaps, external media); exit 0/1/2 for CI.",
  tracks: "List all tracks.",
  segments: "List segments with timing; filter by --track <type>.",
  texts: "List all text/subtitle content.",
  "set-text": "Change a text segment's content.",
  shift: "Shift one segment's timing by an offset (e.g. +0.5s).",
  "shift-all": "Shift segments by an offset, optionally filtering by track and start time.",
  speed: "Set a segment's playback speed.",
  volume: "Set a segment's volume (0.0-1.0).",
  trim: "Trim a segment to a start/duration window.",
  opacity: "Set a segment's opacity (0.0-1.0).",
  "export-srt": "Export subtitles to SRT or WebVTT on stdout, per line or per word.",
  "export-ass": "Export styled ASS subtitles on stdout or --out, with per-range overrides and --karaoke word timing.",
  "export-timeline":
    "Export video/audio tracks as OpenTimelineIO JSON for NLE handoff (DaVinci Resolve imports .otio natively).",
  "import-timeline":
    "Import OpenTimelineIO JSON, flattening nested Timeline/Stack/Track sequences, as a new draft (--out) or append it onto an existing one (--into); unsupported OTIO features are reported, never silent.",
  "harvest-enums":
    "Learn store resource ids into the per-user catalogue: from one draft, the whole library (--sync), or by hand (--add).",
  materials: "List material types and counts; filter with --type.",
  segment: "Full detail for one segment and its material.",
  material: "Full detail for one material.",
  "add-audio": "Add a local or Wikimedia audio file on an audio track.",
  tts: "Synthesize a voiceover from text via a local TTS command (--tts-cmd) and add it as an audio segment.",
  dub: "Dub a subtitle track: one clip per SRT or WebVTT cue via a local TTS command (--tts-cmd), each at its cue start.",
  "add-video": "Add a local or Wikimedia video/image on a video track.",
  "add-text": "Add a text segment with font/color/position options.",
  crop: "Read or set a video/photo segment's source-material crop (--ratio preset, --rect x,y,w,h, or --reset).",
  cut: "Extract a time range into a new standalone draft.",
  duplicate: "Duplicate a segment at its same timeline position onto a track above the source.",
  remove: "Remove a segment, its emptied track, and the materials that orphans.",
  keyframe: "Add a keyframe (position/scale/rotation/alpha/volume); single or --batch.",
  transition: "Add a transition between segments.",
  mask: "Apply a mask (linear/circle/heart/...) with geometry flags, or --off.",
  "bg-blur": "Set background blur level 1-4, or --off.",
  "text-style": "Style text (alpha/shadow/border/background box).",
  restyle: "Apply one text-style preset atomically to a whole caption track or every text segment.",
  "text-anim": "Add intro/outro/combo text animation.",
  "image-anim": "Add intro/outro/combo animation to an image/video segment.",
  "add-sticker": "Add a sticker on its own track with transform.",
  "mix-mode": "Set a video segment's blend mode.",
  "audio-fade": "Add fade-in/fade-out to an audio segment (--in / --fade-out).",
  "add-cover": "Set the project cover/thumbnail from a local image.",
  "add-filter": "Add a colour filter on its own track.",
  "bubble-text": "Apply a speech-bubble shape to a text segment.",
  "add-effect": "Add a scene effect on its own track.",
  "save-template": "Extract a segment as a reusable template JSON.",
  "apply-template": "Stamp a template into a project with new timing/text.",
  "make-preset": "Extract a text segment's styling as a reusable preset JSON (apply via --preset).",
  templates: "List bundled reusable templates.",
  batch: "Run multiple edits from stdin (JSONL), one file write.",
  "import-srt": "Import an SRT file/stdin as one text segment per cue.",
  "import-ass": "Import an ASS/SSA subtitle file as text segments, keeping inline overrides as per-range styles.",
  "text-ranges": "Apply byte-accurate multi-style ranges to a text segment.",
  caption: "Transcribe audio via whisper into real caption-track segments.",
  translate: "Clone a draft into another language via the Anthropic API or CapCut cloud.",
  migrate: "Apply known schema migrations across version boundaries.",
  "add-sfx": "Add a sound effect on a dedicated track.",
  chroma: "Green-screen / chroma key a video segment, or --off.",
  matting:
    "Smart matting (background removal) on a video/photo segment's material — flag 3 on; --off writes the documented flag-0 object.",
  enums: "List enum slugs (transitions, masks, effects, ...) by category.",
  catalogue: "Find a resource id by name across every category, harvested entries included.",
  doctor: "Environment preflight (Node, whisper, API key, project dir).",
  diagnose: "Inspect canonical draft files, divergence, and editor-write safety.",
  "sync-timelines":
    "Reconcile drifted timeline mirrors (template-2.tmp, draft_info.json) from a read-only draft_content.json (plan with mtimes by default; --apply rewrites only the drifted mirrors).",
  prune: "Remove materials no segment references.",
  register:
    "Repair an existing draft's registration metadata (draft_meta_info.json + root_meta_info.json entry) from a read-only draft_content.json so the CapCut app lists it (plan by default; --apply writes with .bak); --materials also registers the timeline's media in draft_materials (the CapCut 9.1 relink-prompt fix).",
  rename:
    "Rename a draft after creation: the folder on disk plus draft_name and every self-referential path in draft_meta_info.json and the store's root_meta_info.json entry, transactionally (refuses when the target folder exists).",
  relink: "Repair broken media paths (--dir or --from/--to).",
  timeline: "Show the track/segment layout (JSON, or -H ASCII bars).",
  projects: "List CapCut/JianYing draft folders on disk.",
  diff: "Compare two drafts (segments/materials/tracks added/removed/changed), or with --since-write a draft with what capcut-cli last wrote to it.",
  concat: "Append one draft onto another's timeline (id-safe), write to --out or in place.",
  config: "Show the resolved config (.capcutrc + effective defaults).",
  describe: "Emit command contracts as JSON, optionally filtered by name or reduced to a compact discovery index.",
  completions: "Generate shell completions (bash|zsh|fish).",
  restore: "Undo writes from .bak / snapshot history (--step N, --list).",
  serve: "Run a stateless JSONL job queue from stdin/--queue.",
  decrypt: "Detect JianYing 6.0+ encryption and explain the workaround.",
  export: "EXPERIMENTAL UI-automated render queue (macOS).",
  init: "Create a new empty draft from a template.",
  compile: "Build a draft from a declarative JSON spec (the inverse of describe).",
  render: "Render a low-res ffmpeg proxy preview (trim+speed+audio, --burn-captions); not CapCut's final render.",
  loudness:
    "Measure each audible clip's loudness (EBU R128) and, with --target, set the gain that brings the export there.",
  "detect-scenes":
    "Detect scene-change cut points in a video (ffmpeg scene filter); prints cuts + segments to seed compile/cut.",
  "detect-silence":
    "Detect silence spans in a media file (ffmpeg silencedetect); prints silences + keep segments to seed compile/cut.",
  "detect-retakes":
    "Find repeated takes in the draft's captions (or an SRT): windowed word-sequence similarity, later take kept; prints cuts + keep segments to seed compile/cut.",
};

// `describe` emits a machine-readable tool spec for LLM/agent callers, so they
// don't have to scrape --help. Names come from COMMANDS (source of truth);
// summaries from SUMMARIES (test-enforced complete).
function cmdDescribe(flags: Flags): void {
  let commands = commandSpecs();
  if (flags.describeCommands) {
    const selected = new Set(flags.describeCommands);
    const known = new Set(commands.map((command) => command.name));
    const unknown = [...selected].filter((name) => !known.has(name));
    if (unknown.length) die(`Unknown command(s): ${unknown.join(", ")}. Use capcut describe --compact to list names.`);
    commands = commands.filter((command) => selected.has(command.name));
  }
  out(
    {
      name: "capcut-cli",
      version: getCliVersion(),
      schema_version: 2,
      description: "Edit CapCut/JianYing draft_content.json directly. JSON in, JSON out.",
      global_flags: GLOBAL_OPTION_SPECS,
      ...(flags.describeCompact ? { detail: "compact" } : {}),
      commands: flags.describeCompact
        ? commands.map(({ name, summary, usage, mutates }) => ({ name, summary, usage, mutates }))
        : commands,
    },
    flags,
  );
}

function commandSpecs() {
  return buildCommandSpecs(COMMANDS, SUMMARIES);
}

// One command's help, rendered from the same registry as `describe` and the
// generated command reference, so the three cannot disagree.
function renderCommandHelp(spec: CommandSpec): string {
  const lines = [`Usage: ${spec.usage}`, "", spec.summary];
  const optionLabel = (option: OptionSpec): string => {
    const value =
      option.type === "boolean" ? "" : option.values ? ` <${option.values.join("|")}>` : ` <${option.type}>`;
    return `${option.flags.join(", ")}${value}`;
  };
  if (spec.options.length > 0) {
    const width = Math.min(34, Math.max(...spec.options.map((option) => optionLabel(option).length)));
    lines.push("", "Options:");
    for (const option of spec.options) {
      const label = optionLabel(option);
      const pad = label.length > width ? `\n  ${" ".repeat(width + 2)}` : " ".repeat(width - label.length + 2);
      lines.push(`  ${label}${pad}${option.description ?? ""}`);
    }
  }
  lines.push(
    "",
    `Global options: ${GLOBAL_OPTION_SPECS.flatMap((option) => option.flags).join(" ")}`,
    `Output: ${spec.output.description}`,
  );
  if (spec.mutates) lines.push("Writes the draft: a .bak and a history snapshot are kept (capcut restore undoes it).");
  if (spec.prerequisites.length > 0) lines.push(`Needs: ${spec.prerequisites.join(", ")}`);
  lines.push(
    `Exit codes: ${Object.entries(spec.exit_codes)
      .map(([code, meaning]) => `${code} ${meaning}`)
      .join("; ")}`,
    `Machine-readable contract: capcut describe --command ${spec.name}`,
  );
  return lines.join("\n");
}

// `capcut help [<command>]` and `capcut <command> --help|-h`. The command is
// the first argument that is not a flag; an unknown one gets the full help.
function helpRequest(raw: string[]): { command: string | null } | null {
  const first = raw.findIndex((arg) => !arg.startsWith("-"));
  const wantsHelp = raw.includes("--help") || raw.includes("-h");
  if (first >= 0 && raw[first] === "help") {
    const named = raw.slice(first + 1).find((arg) => !arg.startsWith("-"));
    return { command: named ?? null };
  }
  if (!wantsHelp) return null;
  return { command: first >= 0 ? raw[first] : null };
}

// --- Config (.capcutrc) ---

interface CapcutConfig {
  drafts?: string;
  jianying?: boolean;
  cols?: number;
}

// Load .capcutrc from cwd, then home. cwd wins. Returns {} if none/invalid.
function loadConfig(): { path: string | null; config: CapcutConfig } {
  for (const p of [path.join(process.cwd(), ".capcutrc"), path.join(homedir(), ".capcutrc")]) {
    if (!existsSync(p)) continue;
    try {
      const cfg = JSON.parse(stripBom(readFileSync(p, "utf-8"))) as CapcutConfig;
      return { path: p, config: cfg };
    } catch {
      // Malformed config is ignored rather than crashing every command.
      return { path: p, config: {} };
    }
  }
  return { path: null, config: {} };
}

// Apply config as defaults: a CLI flag always wins over the file.
function applyConfig(flags: Flags, config: CapcutConfig): void {
  if (flags.drafts === undefined && typeof config.drafts === "string") flags.drafts = config.drafts;
  if (flags.jianying === undefined && config.jianying === true) flags.jianying = true;
  if (flags.cols === undefined && typeof config.cols === "number") flags.cols = config.cols;
}

function cmdConfig(flags: Flags): void {
  const { path: cfgPath, config } = loadConfig();
  out(
    {
      ok: true,
      path: cfgPath,
      config,
      effective: { drafts: flags.drafts, jianying: !!flags.jianying, cols: flags.cols },
    },
    flags,
  );
}

// --- diff / concat ---

// Read a draft from disk without touching loadDraft's module state (so two can
// be loaded at once for diff/concat).
function readDraft(input: string): { draft: Draft; filePath: string } {
  const filePath = findDraft(input);
  return { draft: JSON.parse(stripBom(readFileSync(filePath, "utf-8"))) as Draft, filePath };
}

function indexSegments(draft: Draft): Map<string, { seg: Segment; track: string }> {
  const m = new Map<string, { seg: Segment; track: string }>();
  for (const t of draft.tracks) for (const s of t.segments) m.set(s.id, { seg: s, track: t.type });
  return m;
}

function indexMaterials(draft: Draft): Map<string, string> {
  const m = new Map<string, string>();
  for (const [type, arr] of Object.entries(draft.materials)) {
    if (!Array.isArray(arr)) continue;
    for (const mat of arr) {
      const id = (mat as { id?: unknown }).id;
      if (typeof id === "string") m.set(id, type);
    }
  }
  return m;
}

// id -> serialized material, so diff can detect in-place content changes
// (a text edit mutates the material under the same id).
function indexMaterialContent(draft: Draft): Map<string, string> {
  const m = new Map<string, string>();
  for (const arr of Object.values(draft.materials)) {
    if (!Array.isArray(arr)) continue;
    for (const mat of arr) {
      const id = (mat as { id?: unknown }).id;
      if (typeof id === "string") m.set(id, JSON.stringify(mat));
    }
  }
  return m;
}

// What changed from draft `a` to draft `b`: segments added/removed/changed and
// materials added/removed/changed, the shape `diff` prints.
function diffDrafts(a: Draft, b: Draft) {
  const aSeg = indexSegments(a);
  const bSeg = indexSegments(b);
  const segAdded: string[] = [];
  const segRemoved: string[] = [];
  const segChanged: Array<{ id: string; fields: string[] }> = [];
  for (const [id, { seg }] of bSeg) {
    if (!aSeg.has(id)) {
      segAdded.push(id);
      continue;
    }
    const prev = aSeg.get(id)?.seg as Segment;
    const fields: string[] = [];
    if (prev.target_timerange.start !== seg.target_timerange.start) fields.push("start");
    if (prev.target_timerange.duration !== seg.target_timerange.duration) fields.push("duration");
    if (prev.material_id !== seg.material_id) fields.push("material_id");
    if (JSON.stringify(prev.content ?? null) !== JSON.stringify(seg.content ?? null)) fields.push("content");
    if (prev.speed !== seg.speed) fields.push("speed");
    if (prev.volume !== seg.volume) fields.push("volume");
    if (fields.length) segChanged.push({ id, fields });
  }
  for (const id of aSeg.keys()) if (!bSeg.has(id)) segRemoved.push(id);

  const aMat = indexMaterialContent(a);
  const bMat = indexMaterialContent(b);
  const matAdded = [...bMat.keys()].filter((id) => !aMat.has(id));
  const matRemoved = [...aMat.keys()].filter((id) => !bMat.has(id));
  // Same id in both but different serialized content — e.g. a text edit mutates
  // the text material (not the segment), so this is where set-text shows up.
  const matChanged = [...bMat.keys()].filter((id) => aMat.has(id) && aMat.get(id) !== bMat.get(id));

  const changed =
    segAdded.length + segRemoved.length + segChanged.length + matAdded.length + matRemoved.length + matChanged.length >
    0;
  return {
    changed,
    tracks: { a: a.tracks.length, b: b.tracks.length },
    segments: { added: segAdded, removed: segRemoved, changed: segChanged },
    materials: { added: matAdded, removed: matRemoved, changed: matChanged },
  };
}

// `diff` reports what changed between two drafts: segments added/removed/changed
// and materials added/removed. Read-only.
function cmdDiff(positional: string[], flags: Flags): void {
  if (flags.sinceWrite) {
    cmdDiffSinceWrite(positional, flags);
    return;
  }
  const aPath = positional[1];
  const bPath = positional[2];
  if (!aPath || !bPath) die("Usage: capcut diff <projectA> <projectB>  |  capcut diff <project> --since-write");
  const a = readDraft(aPath).draft;
  const b = readDraft(bPath).draft;
  out({ ok: true, ...diffDrafts(a, b) }, flags);
}

// `diff <project> --since-write`: the draft on disk against what capcut-cli
// itself last wrote to it (the record every write keeps in the history
// directory), so the changes the app made when it opened or saved a
// tool-written draft show up as `a` = written, `b` = now. Read-only.
function cmdDiffSinceWrite(positional: string[], flags: Flags): void {
  const project = positional[1];
  if (!project || positional[2]) die("Usage: capcut diff <project> --since-write");
  const filePath = findDraft(project);
  const record = readLastWrite(filePath);
  if (!record) {
    die(
      `No record of a capcut-cli write to ${filePath}. --since-write compares the draft with what this CLI last ` +
        "wrote to it, which every edit command records from this version on; this draft has not been written since.",
    );
  }
  const raw = readFileSync(filePath, "utf-8");
  const written = timelineFromText(record.content);
  const current = timelineFromText(stripBom(raw));
  if (!written) die(`The recorded write to ${filePath} does not contain a readable timeline.`);
  if (!current) die(`${filePath} does not contain a readable timeline.`);

  const currentSha = contentDigest(raw);
  const changed = currentSha !== record.sha256;
  // The segment/material diff leaves out the rest of the document, which is
  // where an app re-save usually shows: list the top-level fields that differ
  // and whether the tracks were reordered.
  const keys = [...new Set([...Object.keys(written), ...Object.keys(current)])].sort();
  const topLevelChanged = keys.filter((key) => JSON.stringify(written[key]) !== JSON.stringify(current[key]));
  const writtenIds = written.tracks.map((track) => track.id);
  const currentIds = current.tracks.map((track) => track.id);
  const shared = (ids: string[], other: string[]) => ids.filter((id) => other.includes(id));
  const trackOrderChanged =
    JSON.stringify(shared(writtenIds, currentIds)) !== JSON.stringify(shared(currentIds, writtenIds));

  out(
    {
      ok: true,
      ...diffDrafts(written, current),
      since_write: {
        file: path.basename(filePath),
        written_at: record.written_at,
        written_by: record.command,
        written_sha256: record.sha256,
        current_sha256: currentSha,
        changed,
        top_level_changed: topLevelChanged,
        track_order_changed: trackOrderChanged,
      },
    },
    flags,
  );
  if (!flags.quiet) {
    process.stderr.write(
      changed
        ? `${path.basename(filePath)} changed since capcut-cli wrote it at ${record.written_at}.\n`
        : `No changes: ${path.basename(filePath)} is exactly what capcut-cli wrote at ${record.written_at}.\n`,
    );
  }
}

// `concat` appends draftB onto draftA's timeline. B's segments are time-shifted
// by A's duration; any B material/segment id that collides with A is reassigned
// a fresh uuid (and references rewritten) so the merged draft stays valid.
async function cmdConcat(positional: string[], flags: Flags): Promise<void> {
  const { uuid } = await import("./factory.js");
  const aInput = positional[1];
  const bInput = positional[2];
  if (!aInput || !bInput) die("Usage: capcut concat <projectA> <draftB> [--out <path>]");
  const { draft: a, filePath: aFile } = loadDraft(aInput);
  const b = JSON.parse(stripBom(readFileSync(findDraft(bInput), "utf-8"))) as Draft;

  const offset = a.duration || 0;
  const aSegIds = new Set<string>();
  for (const t of a.tracks) for (const s of t.segments) aSegIds.add(s.id);
  const aMatIds = new Set(indexMaterials(a).keys());

  // 1. Reassign colliding material ids in B, build old->new map.
  const matRemap = new Map<string, string>();
  for (const [, arr] of Object.entries(b.materials)) {
    if (!Array.isArray(arr)) continue;
    for (const mat of arr) {
      const m = mat as { id?: string };
      if (typeof m.id === "string" && aMatIds.has(m.id)) {
        const fresh = uuid();
        matRemap.set(m.id, fresh);
        m.id = fresh;
      }
    }
  }
  // 2. Fix B segments: remap material refs, reassign colliding segment ids, time-shift.
  for (const t of b.tracks) {
    for (const s of t.segments) {
      if (matRemap.has(s.material_id)) s.material_id = matRemap.get(s.material_id) as string;
      s.extra_material_refs = (s.extra_material_refs ?? []).map((r) => matRemap.get(r) ?? r);
      if (aSegIds.has(s.id)) s.id = uuid();
      s.target_timerange = { ...s.target_timerange, start: s.target_timerange.start + offset };
    }
  }
  // CapCut 8.9+ caption templates reference their texts from the material itself.
  const templates = b.materials.text_templates;
  if (Array.isArray(templates)) {
    for (const template of templates) {
      if (!Array.isArray(template?.text_info_resources)) continue;
      for (const resource of template.text_info_resources) {
        const fresh = matRemap.get(resource?.text_material_id);
        if (fresh) resource.text_material_id = fresh;
      }
    }
  }
  // 3. Merge B materials into A.
  for (const [type, arr] of Object.entries(b.materials)) {
    if (!Array.isArray(arr)) continue;
    const dest = (a.materials as Record<string, unknown[]>)[type];
    if (Array.isArray(dest)) dest.push(...arr);
    else (a.materials as Record<string, unknown[]>)[type] = [...arr];
  }
  // 4. Merge B tracks into A: same type+name extends; otherwise appended. Names repeat (CapCut leaves them empty), so
  // each A track takes one B track, in layer order: two B tracks on one would overlap.
  const unmatched = [...a.tracks];
  for (const bt of b.tracks) {
    const index = unmatched.findIndex((at) => at.type === bt.type && at.name === bt.name);
    const target = index === -1 ? bt : unmatched.splice(index, 1)[0];
    const targetId = target === bt && a.tracks.some((at) => at.id === bt.id) ? uuid() : target.id;
    // Segments the CLI wrote name their track in raw_segment_id.
    for (const s of bt.segments) if (s.raw_segment_id && s.raw_segment_id === bt.id) s.raw_segment_id = targetId;
    if (target === bt) {
      bt.id = targetId;
      a.tracks.push(bt);
    } else {
      target.segments.push(...bt.segments);
    }
  }
  a.duration = offset + (b.duration || 0);

  if (flags.out) {
    if (!isDryRun()) writeFileSync(flags.out, JSON.stringify(a, null, 2), "utf-8");
    out({ ok: true, out: flags.out, duration_us: a.duration, remapped_ids: matRemap.size }, flags);
  } else {
    saveDraft(aFile, a);
    out({ ok: true, project: aFile, duration_us: a.duration, remapped_ids: matRemap.size }, flags);
  }
}

// `compile` reads a declarative JSON spec and builds a whole draft via the same
// factory functions the imperative add-* commands use. Resolves the bundled
// _init template the same way `init` does.
async function cmdCompile(positional: string[], flags: Flags): Promise<void> {
  const { compileDraft, compileIntoDraft, parseSpec, planCompile, planCompileInto } = await import("./compile.js");
  const specPath = positional[1];
  if (!specPath)
    die(
      "Usage: capcut compile <spec.json> [--out <draftdir> | --into <project>] [--drafts <dir>] [--data <rows.jsonl|->]",
    );
  if (!existsSync(specPath)) die(`Spec file not found: ${specPath}`);
  if (flags.into && [flags.out, flags.drafts, flags.template, flags.data].some((value) => value !== undefined))
    die("compile: --into is incompatible with --out, --drafts, --template and --data.");

  // --data: mass production. One spec + N JSONL rows = N drafts. Branches
  // before anything else so the single-draft path below stays untouched.
  if (flags.data !== undefined) {
    await cmdCompileData(specPath, flags);
    return;
  }

  let spec: CompileSpec;
  try {
    spec = parseSpec(stripBom(readFileSync(specPath, "utf-8")));
  } catch (e) {
    die((e as Error).message);
  }

  if (flags.into) {
    const options = {
      intoDir: flags.into,
      specDir: path.dirname(path.resolve(specPath)),
      activeTimeline: flags.activeTimeline === true,
    };
    if (flags.check || flags.plan || isDryRun())
      out({ ...planCompileInto(spec, options), checked: true, write: false }, flags);
    else {
      const result = compileIntoDraft(spec, options);
      out(result, flags);
      if (!flags.quiet) process.stderr.write(`Compiled into existing project: ${result.draft_path}\n`);
    }
    return;
  }

  if (flags.check || flags.plan) {
    const plan = planCompile(spec, path.dirname(path.resolve(specPath)));
    out({ ...plan, checked: true, write: false }, flags);
    return;
  }

  const { templateDir, seed } = resolveTemplate(flags);

  // Target draft directory: --out wins; else <drafts>/<spec.name>; else cwd/<spec.name>.
  const name = spec.name ?? "compiled-draft";
  // --out wins, so only demand a draft store when the draft has nowhere else to go.
  const outDir = flags.out ? path.resolve(flags.out) : path.resolve(flags.drafts ?? requireDraftsDir(), name);

  const result = compileDraft(spec, {
    templateDir,
    outDir,
    specDir: path.dirname(path.resolve(specPath)),
    seed,
  });
  out(result, flags);
  if (!flags.quiet) {
    const seeded = describeTemplate(result.template);
    if (seeded) process.stderr.write(`${seeded}\n`);
    process.stderr.write(isDryRun() ? "Dry run — nothing was written.\n" : `Compiled: ${result.draft_path}\n`);
  }
}

// `compile --data`: one spec + N JSONL rows = N built-and-registered drafts,
// each through the exact single-draft compile path (same validation, same
// factory functions, same store registration). Row errors mirror `batch`'s
// per-line contract: by default the first bad row aborts with its row number
// — every row is validated up front (JSON shape, spec validation, media
// pre-flight, name/directory collisions), so nothing is written on abort,
// matching batch's "no changes written" promise as far as filesystem writes
// allow. With --continue-on-error the rows that validate are built, failures
// are reported per row, and the exit code is 1 when any row failed.
async function cmdCompileData(specPath: string, flags: Flags): Promise<void> {
  const compile = await import("./compile.js");
  const { compileDraft, planCompile, substitutePlaceholders } = compile;
  // An assertion signature is only callable through an explicitly typed binding.
  const validateSpec: (spec: unknown) => asserts spec is CompileSpec = compile.validateSpec;
  if (flags.check || flags.plan) die("--data cannot be combined with --check/--plan; validate the spec alone first");
  if (flags.out) {
    die("--out names a single draft directory; with --data each row names its own draft — use --drafts <dir>");
  }

  let template: unknown;
  try {
    template = JSON.parse(stripBom(readFileSync(specPath, "utf-8")));
  } catch (e) {
    die(`compile: spec is not valid JSON: ${(e as Error).message}`);
  }

  if (flags.data !== "-" && !existsSync(flags.data as string)) die(`Rows file not found: ${flags.data}`);
  const input = stripBom(readFileSync(flags.data === "-" ? 0 : (flags.data as string), "utf-8")).trim();
  if (!input) die(flags.data === "-" ? "No input on stdin for --data" : `No rows in ${flags.data}`);

  const { templateDir, seed } = resolveTemplate(flags);
  const draftsRoot = path.resolve(flags.drafts ?? requireDraftsDir());
  const specDir = path.dirname(path.resolve(specPath));

  // Validation phase — nothing is written here. Row numbers are 1-based file
  // line numbers (blank lines skipped but counted), matching batch's `line`.
  interface RowPlan {
    row: number;
    spec?: CompileSpec;
    outDir?: string;
    error?: string;
  }
  const lines = input.split("\n");
  const plans: RowPlan[] = [];
  const claimedNames = new Set<string>();
  for (let index = 0; index < lines.length; index++) {
    const trimmed = lines[index].trim();
    if (!trimmed) continue;
    const row = index + 1;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("row must be a JSON object");
      }
      const spec = substitutePlaceholders(template, parsed as Record<string, unknown>);
      validateSpec(spec);
      planCompile(spec, specDir);
      const name = spec.name ?? "compiled-draft";
      const outDir = path.resolve(draftsRoot, name);
      if (claimedNames.has(name)) {
        throw new Error(`duplicate draft name '${name}' — template the spec's "name" so every row is unique`);
      }
      if (existsSync(outDir)) throw new Error(`draft directory already exists: ${outDir}`);
      claimedNames.add(name);
      plans.push({ row, spec, outDir });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!flags.continueOnError) {
        die(
          `compile --data aborted at row ${row}; no drafts written: ${msg}. ` +
            "Pass --continue-on-error to build only the rows that validate.",
        );
      }
      plans.push({ row, error: msg });
    }
  }
  if (plans.length === 0) die("compile --data: no rows to build");

  // Build phase — each valid row runs the same compileDraft the single path uses.
  const results: Array<Record<string, unknown>> = [];
  let failed = 0;
  for (const plan of plans) {
    if (plan.error !== undefined) {
      failed++;
      results.push({ row: plan.row, ok: false, error: plan.error });
      continue;
    }
    try {
      const result = compileDraft(plan.spec as CompileSpec, {
        templateDir,
        outDir: plan.outDir as string,
        specDir,
        seed,
      });
      results.push({ row: plan.row, ok: true, name: result.name, draft_path: result.draft_path });
      if (!flags.quiet && !isDryRun()) process.stderr.write(`Compiled: ${result.draft_path}\n`);
    } catch (e) {
      // Post-pre-flight build failures are the race class (media vanished
      // mid-run). Earlier rows are already on disk — a filesystem build has
      // no in-memory clone to roll back — so report what was built, honestly.
      const msg = e instanceof Error ? e.message : String(e);
      failed++;
      results.push({ row: plan.row, ok: false, error: msg });
      if (!flags.continueOnError) {
        out(results, flags);
        die(`compile --data aborted at row ${plan.row}: ${msg}. Rows before it are already built (see summary).`);
      }
    }
  }

  out(results, flags);
  if (isDryRun() && !flags.quiet) process.stderr.write("Dry run — nothing was written.\n");
  if (failed > 0) exit(1);
}

// `render` produces a low-res ffmpeg proxy preview of the timeline. Read-only:
// it never mutates the draft. With --dry-run it returns the ffmpeg plan without
// executing, so the filter graph is inspectable (and the path is ffmpeg-free).
async function cmdRender(draft: Draft, filePath: string, flags: Flags): Promise<void> {
  const { assertFaithful, buildRenderPlan, collectVideoProbes, expectedDurationUs, renderDraft, renderOutcome } =
    await import("./render.js");
  let renderInput = draft;
  let sourceRange: { start_us: number; end_us: number; duration_us: number } | undefined;
  if (flags.renderStart !== undefined || flags.renderEnd !== undefined) {
    const duration = expectedDurationUs(draft);
    const start = flags.renderStart === undefined ? 0 : parseTimeInput(flags.renderStart);
    const end = flags.renderEnd === undefined ? duration : parseTimeInput(flags.renderEnd);
    if (
      !Number.isSafeInteger(duration) ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end <= start ||
      end > duration
    ) {
      die(`Render range needs 0 <= start < end <= timeline duration (${duration}us). Nothing was rendered.`);
    }
    const { cutProject } = await import("./factory.js");
    renderInput = structuredClone(draft);
    cutProject(renderInput, { start, end });
    sourceRange = { start_us: start, end_us: end, duration_us: end - start };
  }
  if (flags.crf !== undefined && flags.videoBitrate !== undefined) {
    die("--crf and --video-bitrate are mutually exclusive.");
  }
  if (flags.crf !== undefined && (!Number.isInteger(flags.crf) || flags.crf < 0 || flags.crf > 51)) {
    die("--crf must be an integer in range 0..51.");
  }
  if (flags.videoBitrate !== undefined && !/^(?:0\.\d*[1-9]\d*|[1-9]\d*(?:\.\d+)?)[kKmM]?$/.test(flags.videoBitrate)) {
    die("--video-bitrate must be a positive ffmpeg rate such as 2500k or 4M.");
  }
  if (flags.audioTrack !== undefined && (!Number.isInteger(flags.audioTrack) || flags.audioTrack < 0)) {
    die("--audio-track must be a stream number from 0.");
  }
  if (flags.audioChannel !== undefined && !["left", "right", "mix"].includes(flags.audioChannel)) {
    die("--audio-channel must be left, right, or mix.");
  }
  const opts = {
    out: flags.out,
    scale: flags.scale,
    fps: flags.fps,
    ffmpegCmd: flags.ffmpegCmd,
    encoder: flags.encoder,
    crf: flags.crf,
    videoBitrate: flags.videoBitrate,
    audioTrack: flags.audioTrack,
    audioChannel: flags.audioChannel as "left" | "right" | "mix" | undefined,
    burnCaptions: flags.burnCaptions,
    softCaptions: flags.softCaptions,
    allVideoTracks: flags.allVideoTracks,
    dryRun: isDryRun(),
    progress: flags.progress,
    strict: flags.strict,
    ffprobeCmd: flags.ffprobeCmd,
  };
  if (opts.dryRun) {
    // Build-only: surface the plan; no ffmpeg needed.
    const plan = buildRenderPlan(renderInput, {
      ...opts,
      out: opts.out ?? path.join(draftProjectDir(filePath), "preview.mp4"),
      videoProbe: flags.ffprobeCmd ? collectVideoProbes(renderInput, flags.ffprobeCmd) : undefined,
    });
    if (opts.strict) assertFaithful(plan.fidelity);
    out({ ok: true, executed: false, ...plan, ...(sourceRange ? { source_range: sourceRange } : {}) }, flags);
    reportRenderOutcome(renderOutcome(plan), flags);
    return;
  }
  const result = renderDraft(renderInput, filePath, opts);
  // renderOutcome holds the exit rules; a render that exits non-zero reports ok false. The file stays on disk either
  // way and the result says why.
  const outcome = renderOutcome(result, { verify: flags.verify, audioTrack: flags.audioTrack });
  const report = sourceRange ? { ...result, source_range: sourceRange } : result;
  out(outcome.error ? { ...report, ok: false } : report, flags);
  if (!flags.quiet) process.stderr.write(`Rendered: ${result.output}\n`);
  reportRenderOutcome(outcome, flags);
}

function reportRenderOutcome(outcome: { notes: string[]; error?: string }, flags: Flags): void {
  if (!flags.quiet) for (const note of outcome.notes) process.stderr.write(`${note}\n`);
  if (outcome.error) die(outcome.error);
}

async function cmdDetectScenes(positional: string[], flags: Flags): Promise<void> {
  const { detectScenes, timecode } = await import("./scenes.js");
  const videoPath = positional[1];
  if (!videoPath) {
    die("Missing video. Usage: capcut detect-scenes <video> [--threshold <0..1>] [--min-gap <seconds>] [--limit <n>]");
  }
  const threshold = flags.threshold ?? 0.4;
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) die("--threshold must be in (0, 1]");
  const minGap = flags.minGap ?? 2;
  if (!Number.isFinite(minGap) || minGap < 0) die("--min-gap must be >= 0 seconds");
  if (flags.limit !== undefined && (!Number.isFinite(flags.limit) || flags.limit < 1)) {
    die("--limit must be a positive integer");
  }
  const report = detectScenes(videoPath, {
    threshold,
    minGap,
    limit: flags.limit,
    ffmpegCmd: flags.ffmpegCmd,
    ffprobeCmd: flags.ffprobeCmd,
  });
  // --json forces machine output even when a config/alias turned on --human.
  if (flags.human && !flags.json) {
    console.log(`Video:     ${report.video}`);
    const durationNote =
      report.duration_source === "video-stream"
        ? " (video stream)"
        : report.duration_source === "container"
          ? " (container header — ffprobe unavailable; may include audio past the video track)"
          : "";
    console.log(
      `Duration:  ${report.duration === null ? "unknown" : formatDuration(report.duration_us ?? 0)}${durationNote}`,
    );
    console.log(
      `Threshold: ${report.threshold}  (min gap ${report.min_gap}s${report.limit ? `, limit ${report.limit}` : ""})`,
    );
    console.log(`Cuts:      ${report.cuts.length}`);
    for (const [i, c] of report.cuts.entries()) {
      console.log(`  ${String(i + 1).padStart(3)}  ${c.timecode}  score ${c.score.toFixed(3)}`);
    }
    console.log(`Segments:  ${report.segments.length}`);
    for (const [i, s] of report.segments.entries()) {
      const end = s.end === null ? "end" : timecode(s.end);
      const dur = s.duration_us === null ? "?" : formatDuration(s.duration_us);
      console.log(`  ${String(i + 1).padStart(3)}  ${timecode(s.start)} - ${end}  ${dur}`);
    }
    console.log(
      "Next: pipe the segments into `capcut compile` (one clip per segment) or `capcut cut` to split the video.",
    );
    return;
  }
  out(report, flags);
}

async function cmdDetectSilence(positional: string[], flags: Flags): Promise<void> {
  const { detectSilence } = await import("./silence.js");
  const { timecode } = await import("./scenes.js");
  const mediaPath = positional[1];
  if (!mediaPath) {
    die(
      "Missing media. Usage: capcut detect-silence <media> [--threshold-db <dBFS>] [--min-silence <seconds>] [--pad <seconds>] [--limit <n>]",
    );
  }
  const thresholdDb = flags.thresholdDb ?? -30;
  if (!Number.isFinite(thresholdDb) || thresholdDb > 0) die("--threshold-db must be <= 0 (a dBFS noise floor)");
  const minSilence = flags.minSilence ?? 0.5;
  if (!Number.isFinite(minSilence) || minSilence <= 0) die("--min-silence must be > 0 seconds");
  const pad = flags.pad ?? 0.1;
  if (!Number.isFinite(pad) || pad < 0) die("--pad must be >= 0 seconds");
  if (flags.limit !== undefined && (!Number.isFinite(flags.limit) || flags.limit < 1)) {
    die("--limit must be a positive integer");
  }
  const report = detectSilence(mediaPath, {
    thresholdDb,
    minSilence,
    pad,
    limit: flags.limit,
    ffmpegCmd: flags.ffmpegCmd,
    ffprobeCmd: flags.ffprobeCmd,
  });
  // --json forces machine output even when a config/alias turned on --human.
  if (flags.human && !flags.json) {
    console.log(`Media:     ${report.media}`);
    const durationNote =
      report.duration_source === "ffmpeg-header" ? " (ffmpeg header — ffprobe unavailable; centisecond precision)" : "";
    console.log(
      `Duration:  ${report.duration === null ? "unknown" : formatDuration(report.duration_us ?? 0)}${durationNote}`,
    );
    console.log(
      `Threshold: ${report.threshold_db} dBFS  (min silence ${report.min_silence}s, pad ${report.pad}s${
        report.limit ? `, limit ${report.limit}` : ""
      })`,
    );
    console.log(`Silences:  ${report.silences.length}`);
    for (const [i, s] of report.silences.entries()) {
      const end = s.end === null ? "end" : timecode(s.end);
      const dur = s.duration_us === null ? "?" : formatDuration(s.duration_us);
      console.log(`  ${String(i + 1).padStart(3)}  ${timecode(s.start)} - ${end}  ${dur}`);
    }
    console.log(`Keeps:     ${report.keeps.length}`);
    for (const [i, s] of report.keeps.entries()) {
      const end = s.end === null ? "end" : timecode(s.end);
      const dur = s.duration_us === null ? "?" : formatDuration(s.duration_us);
      console.log(`  ${String(i + 1).padStart(3)}  ${timecode(s.start)} - ${end}  ${dur}`);
    }
    console.log(
      "Next: pipe the keep segments into `capcut compile` (one clip per segment) or `capcut cut` to drop the silences.",
    );
    return;
  }
  out(report, flags);
}

const DETECT_RETAKES_USAGE =
  "capcut detect-retakes <project> [--track-name <s>] [--window <s>] [--similarity <0..1>] [--min-words <n>]  |  detect-retakes --srt <file>";

// Retake detection reads caption cues — from the draft's text tracks (the
// project form, dispatched through loadDraft like every read command) or from
// an SRT file (no project) — and never writes. The three guards are explicit
// flags; see src/retakes.ts for why each exists.
async function cmdDetectRetakes(draft: Draft | null, flags: Flags): Promise<void> {
  const { buildRetakeReport } = await import("./retakes.js");
  const { timecode } = await import("./scenes.js");
  const window = flags.window ?? 60;
  if (!Number.isFinite(window) || window <= 0) die("--window must be > 0 seconds");
  const similarity = flags.similarity ?? 0.8;
  if (!Number.isFinite(similarity) || similarity <= 0 || similarity > 1) die("--similarity must be in (0, 1]");
  const minWords = flags.minWords ?? 4;
  if (!Number.isInteger(minWords) || minWords < 1) die("--min-words must be a positive integer");

  let cues: Array<{ text: string; startUs: number; endUs: number }>;
  let source: string;
  let durationUs: number | null = null;
  if (draft === null) {
    const srtPath = flags.srt as string;
    if (!existsSync(srtPath)) die(`--srt file not found: ${srtPath}`);
    cues = readSubtitleCues(srtPath, flags.encoding).map((c) => ({
      text: c.text,
      startUs: c.startUs,
      endUs: c.endUs,
    }));
    source = srtPath;
  } else {
    const tracks = getTracksByType(draft, "text").filter(
      (t) => flags.trackName === undefined || t.name === flags.trackName,
    );
    if (tracks.length === 0) {
      die(
        flags.trackName === undefined
          ? "The draft has no text track to read cues from — run `capcut caption` first, or pass --srt <file>."
          : `No text track named "${flags.trackName}" — see \`capcut tracks\`.`,
      );
    }
    cues = tracks.flatMap((track) =>
      track.segments.flatMap((seg) => {
        const mat = findMaterial(draft.materials.texts, seg.material_id);
        if (!mat) return [];
        const text = extractText(mat.content);
        if (!text) return [];
        return [
          {
            text,
            startUs: seg.target_timerange.start,
            endUs: seg.target_timerange.start + seg.target_timerange.duration,
          },
        ];
      }),
    );
    source = tracks.map((t) => t.name).join(", ");
    durationUs = typeof draft.duration === "number" && draft.duration > 0 ? draft.duration : null;
  }
  const report = buildRetakeReport(cues, durationUs, { window, similarity, minWords }, source);
  if (flags.human && !flags.json) {
    console.log(`Source:     ${report.source}`);
    console.log(`Cues:       ${report.cues}`);
    console.log(
      `Guards:     window ${report.window}s · similarity ≥ ${report.similarity} · min words ${report.min_words}`,
    );
    console.log(`Retakes:    ${report.retakes.length}`);
    for (const [i, pair] of report.retakes.entries()) {
      console.log(
        `  ${String(i + 1).padStart(3)}  ${timecode(pair.earlier.start)} - ${timecode(pair.earlier.end)}  →  ` +
          `${timecode(pair.later.start)} - ${timecode(pair.later.end)}  sim ${pair.similarity.toFixed(3)}`,
      );
      console.log(`       cut:  ${pair.earlier.text}`);
      console.log(`       keep: ${pair.later.text}`);
    }
    console.log(`Cuts:       ${report.cuts.length}`);
    for (const [i, s] of report.cuts.entries()) {
      const end = s.end === null ? "end" : timecode(s.end);
      console.log(`  ${String(i + 1).padStart(3)}  ${timecode(s.start)} - ${end}`);
    }
    console.log(`Keeps:      ${report.keeps.length}`);
    for (const [i, s] of report.keeps.entries()) {
      const end = s.end === null ? "end" : timecode(s.end);
      console.log(`  ${String(i + 1).padStart(3)}  ${timecode(s.start)} - ${end}`);
    }
    console.log(
      "Next: pipe the keep segments into `capcut compile` (one clip per segment) or `capcut cut` to drop the earlier takes.",
    );
    return;
  }
  out(report, flags);
}

// --- Main ---

async function main(): Promise<void> {
  const raw = process.argv.slice(2);
  const help = raw.length === 0 ? { command: null } : helpRequest(raw);
  if (help) {
    const spec = help.command ? commandSpecs().find((candidate) => candidate.name === help.command) : undefined;
    if (spec) console.log(renderCommandHelp(spec));
    else console.log(`${HELP}\n\nGenerated command index:\n${renderCommandIndex(commandSpecs())}`);
    exit(0);
  }

  const { positional, flags } = parseFlags(raw);

  // .capcutrc defaults fill in unset flags (CLI flags always win).
  applyConfig(flags, loadConfig().config);

  // Global --dry-run: gate every saveDraft write (see src/draft.ts).
  setDryRun(flags.dryRun === true);
  setForceWrite(flags.forceWrite === true);
  // Write journal: every history snapshot records the command that made it.
  if (positional[0] !== undefined) {
    const at = raw.indexOf(positional[0]);
    setWriteContext(positional[0], at >= 0 ? raw.slice(at + 1) : []);
  }
  if (flags.activeTimeline && ["compile", "import-timeline"].includes(positional[0]) && !flags.into)
    die("--active-timeline requires --into for this command.");
  setActiveTimelineSelection(flags.activeTimeline === true);

  if (flags.version) {
    console.log(getCliVersion());
    exit(0);
  }
  const cmd = positional[0];

  if (cmd === "completions") {
    const shell = positional[1];

    switch (shell) {
      case "bash":
        process.stdout.write(bashCompletion());
        break;
      case "zsh":
        process.stdout.write(zshCompletion());
        break;
      case "fish":
        process.stdout.write(fishCompletion());
        break;
      default:
        die("Usage: capcut completions <bash|zsh|fish>");
    }

    exit(0);
  }

  const projectPath = positional[1];

  // `enums` is a pure lookup — no project needed.
  if (cmd === "enums") {
    await cmdEnums(flags);
    exit(0);
  }

  // `catalogue` is the cross-category search over the same tables — no project needed.
  if (cmd === "catalogue") {
    await cmdCatalogue(positional[1], flags);
    exit(0);
  }

  // `doctor` inspects the environment, not a draft — no project needed.
  if (cmd === "doctor") {
    exit((await cmdDoctor(flags)) ? 0 : 1);
  }

  // `diagnose` must inspect unreadable/divergent sibling files before loadDraft.
  if (cmd === "diagnose") {
    await cmdDiagnose(projectPath, flags);
    exit(0);
  }

  // `fixture` reads raw (possibly modern-storage) files and writes a redacted bundle — no loadDraft.
  if (cmd === "fixture") {
    const { sanitizeDraftBundle, verifyBundleRedaction } = await import("./fixture.js");
    const printCheck = (check: ReturnType<typeof verifyBundleRedaction>): void => {
      if (flags.quiet) return;
      for (const finding of check.findings) {
        process.stderr.write(`LEAK ${finding.kind} ${finding.file}:${finding.line}\n`);
      }
      process.stderr.write(
        check.ok
          ? `Redaction check passed (${check.files_scanned} files scanned).\n`
          : `Redaction check FAILED: ${check.findings.length} finding(s) to review before sharing.\n`,
      );
    };
    // Verify-only mode: the positional is a finished bundle, not a project —
    // re-check it any time without rebuilding (issue #50's hesitant-reporter
    // case: confidence, on demand, before attaching).
    if (flags.check && !flags.out && projectPath && existsSync(path.join(projectPath, "SANITIZE_REPORT.json"))) {
      const check = verifyBundleRedaction(projectPath);
      out(check, flags);
      printCheck(check);
      exit(check.ok ? 0 : 1);
    }
    if (!projectPath) {
      die(
        "Usage: capcut fixture <project> --out <dir> [--anonymize] [--check]  |  capcut fixture <bundle-dir> --check",
      );
    }
    if (!flags.out) die("Missing --out <dir>. Usage: capcut fixture <project> --out <dir> [--anonymize] [--check]");
    const report = sanitizeDraftBundle(projectPath, flags.out, { anonymize: flags.anonymize === true });
    // Scan the real output path from the flag: report.out_dir is itself
    // redacted (a home-dir project reports /home/USER/…), so it is display
    // data, not a filesystem path.
    const check = report.redaction_check;
    out(report, flags);
    if (!flags.quiet) {
      const total = Object.values(report.redaction_kinds).reduce((a, b) => a + b, 0);
      process.stderr.write(`Sanitized bundle: ${report.out_dir} (${report.files.length} files, ${total} redactions)\n`);
      if (report.anonymization) {
        const a = report.anonymization;
        process.stderr.write(
          `Anonymized: media files ${a.media_files}, folder names ${a.folders}, texts ${a.text_fields} ` +
            `(${a.characters} characters).\n`,
        );
      }
      process.stderr.write(
        check.ok
          ? "Review the files, then attach the folder to the relevant issue.\n"
          : "Review the redaction findings before sharing this bundle.\n",
      );
    }
    printCheck(check);
    exit(check.ok ? 0 : 1);
  }

  // `register` reads draft_content.json directly — no loadDraft: the draft may
  // be missing exactly the sidecar files sibling discovery would look at.
  if (cmd === "register") {
    exit(await cmdRegister(projectPath, flags));
  }

  // `rename` moves the draft folder and rewrites its registration metadata —
  // no loadDraft: the timeline files are exactly what rename must never touch.
  if (cmd === "rename") {
    exit(await cmdRename(positional, flags));
  }

  // `sync-timelines` must see drifted/unreadable siblings itself — loadDraft would
  // pick template-2.tmp as canonical on modern storage, the opposite of the repair.
  if (cmd === "sync-timelines") {
    exit(cmdSyncTimelines(projectPath, flags));
  }

  // `restore` copies a backup/snapshot back over the draft — no loadDraft/parse needed.
  if (cmd === "restore") {
    await cmdRestore(projectPath, flags);
    exit(0);
  }

  // `describe` emits the tool spec — no project needed.
  if (cmd === "describe") {
    cmdDescribe(flags);
    exit(0);
  }

  // `projects` scans the disk for draft folders — no single project needed.
  if (cmd === "projects") {
    await cmdProjects(positional, flags);
    exit(0);
  }

  // `harvest-enums --sync` sweeps every draft in the library and `--add`
  // registers an entry whose witness draft is gone — no single project to load.
  if (cmd === "harvest-enums" && (flags.sync || flags.add)) {
    if (flags.sync && flags.add) die("--sync and --add are mutually exclusive.");
    if (flags.sync) {
      if (projectPath) die("--sync scans the whole library; drop the <project> argument (or drop --sync).");
      await cmdHarvestEnumsSync(flags);
    } else {
      await cmdHarvestEnumsAdd(positional, flags);
    }
    exit(0);
  }

  // `diff` reads two drafts; `concat` reads two and writes one — handled directly.
  if (cmd === "diff") {
    cmdDiff(positional, flags);
    exit(0);
  }
  if (cmd === "concat") {
    await cmdConcat(positional, flags);
    exit(0);
  }

  // `config` just reports the resolved .capcutrc — no project needed.
  if (cmd === "config") {
    cmdConfig(flags);
    exit(0);
  }

  // `serve` reads jobs from stdin/queue file — no project needed.
  if (cmd === "serve") {
    await cmdServe(flags);
    exit(0);
  }

  // `decrypt` operates on a raw file (which may be unparseable) — skip loadDraft.
  if (cmd === "decrypt") {
    await cmdDecrypt(positional, flags);
    exit(0);
  }

  // `export` iterates a directory of drafts — projectPath is the directory itself, not a single draft.
  if (cmd === "export") {
    await cmdExport(positional, flags);
    exit(0);
  }

  // `templates` list all available templates
  if (cmd === "templates") {
    cmdTemplates(flags);
    exit(0);
  }

  // init doesn't need an existing project
  if (cmd === "init") {
    const name = projectPath; // positional[1] is the name for init
    if (!name) die("Missing name. Usage: capcut init <name> [--template <dir>] [--drafts <dir>]");
    const { templateDir, seed } = resolveTemplate(flags);
    const draftsDir = flags.drafts ?? requireDraftsDir();
    const { initDraft, resolveCanvas } = await import("./factory.js");
    const canvas = resolveCanvas({ width: flags.width, height: flags.height, ratio: flags.ratio });
    const result = initDraft({ name, templateDir, draftsDir, canvas: canvas ?? undefined, seed });
    out(
      {
        ok: true,
        name,
        draft_path: result.draftPath,
        file_path: result.filePath,
        registered: result.registered,
        canvas: result.canvas,
        template: result.template,
      },
      flags,
    );
    if (!flags.quiet) {
      process.stderr.write(isDryRun() ? "Dry run — nothing was written.\n" : `Created: ${result.draftPath}\n`);
      const seeded = describeTemplate(result.template);
      if (seeded) process.stderr.write(`${seeded}\n`);
      if (result.canvas) {
        process.stderr.write(`Canvas: ${result.canvas.width}x${result.canvas.height} (${result.canvas.ratio})\n`);
      }
      if (result.registered && !isDryRun()) {
        process.stderr.write(`Registered in CapCut's project list — restart CapCut to see it.\n`);
      } else if (!result.registered) {
        process.stderr.write(`Note: could not update root_meta_info.json, so CapCut may not list this draft.\n`);
      }
    }
    exit(0);
  }

  // `quickstart` creates a draft (like init) and adds one input — projectPath is the name.
  if (cmd === "quickstart") {
    const name = projectPath; // positional[1] is the name
    if (!name) {
      die("Missing name. Usage: capcut quickstart <name> [--video <f>] [--audio <f>] [--srt <f>] [--drafts <dir>]");
    }
    const { templateDir, seed } = resolveTemplate(flags);
    const draftsDir = flags.drafts ?? requireDraftsDir();
    const { runQuickstart } = await import("./quickstart.js");
    const { resolveCanvas } = await import("./factory.js");
    const canvas = resolveCanvas({ width: flags.width, height: flags.height, ratio: flags.ratio });
    const result = runQuickstart({
      name,
      templateDir,
      draftsDir,
      video: flags.video,
      audio: flags.audio,
      srt: flags.srt,
      encoding: flags.encoding,
      ffprobeCmd: flags.ffprobeCmd,
      canvas: canvas ?? undefined,
      seed,
    });
    out(result, flags);
    if (!flags.quiet) {
      for (const step of result.steps) {
        process.stderr.write(`${step.ok ? "✓" : "✗"} ${step.step}: ${step.detail}\n`);
      }
      process.stderr.write("\nNext:\n");
      for (const line of result.open_hint) process.stderr.write(`  ${line}\n`);
    }
    exit(result.ok ? 0 : 2);
  }

  // `compile` builds a brand-new draft from a declarative spec — no existing project.
  if (cmd === "compile") {
    await cmdCompile(positional, flags);
    exit(0);
  }

  // `import-timeline` reads an .otio file (not a draft) and builds a new draft
  // (--out) or appends onto an existing one (--into) — handled directly.
  if (cmd === "import-timeline") {
    await cmdImportTimeline(positional, flags);
    exit(0);
  }

  // `detect-scenes` analyzes a raw video file for cut points — no draft needed.
  if (cmd === "detect-scenes") {
    await cmdDetectScenes(positional, flags);
    exit(0);
  }

  // `detect-silence` analyzes a raw media file for silence spans — no draft needed.
  if (cmd === "detect-silence") {
    await cmdDetectSilence(positional, flags);
    exit(0);
  }

  // `detect-retakes --srt <file>` reads cues from a subtitle file — no draft
  // needed; the project form falls through to the read-command switch below.
  if (cmd === "detect-retakes" && flags.srt !== undefined) {
    if (projectPath) die(`--srt reads cues from the file; drop the <project> argument. Usage: ${DETECT_RETAKES_USAGE}`);
    await cmdDetectRetakes(null, flags);
    exit(0);
  }

  if (!projectPath) die("Missing project path. Run 'capcut --help' for usage.");

  const { draft, filePath } = loadDraft(projectPath);

  switch (cmd) {
    case "info":
      cmdInfo(draft, flags);
      break;
    case "prune":
      await cmdPrune(draft, filePath, flags);
      break;
    case "relink":
      await cmdRelink(draft, filePath, flags);
      break;
    case "replace-media":
      requireArgs(positional, 4, "capcut replace-media <project> <segment-id> <new-file> [--retime]");
      await cmdReplaceMedia(draft, filePath, positional, flags);
      break;
    case "timeline":
      cmdTimeline(draft, flags);
      break;
    case "render":
      await cmdRender(draft, filePath, flags);
      break;
    case "loudness":
      await cmdLoudness(draft, filePath, flags);
      break;
    case "detect-retakes":
      await cmdDetectRetakes(draft, flags);
      break;
    case "version":
      cmdVersion(draft, filePath, flags);
      break;
    case "lint": {
      const { exitCode } = await cmdLint(draft, filePath, flags);
      exit(exitCode);
      break;
    }
    case "tracks":
      cmdTracks(draft, flags);
      break;
    case "segments":
      cmdSegments(draft, flags);
      break;
    case "texts":
      cmdTexts(draft, flags);
      break;
    case "set-text":
      requireArgs(positional, 4, "capcut set-text <project> <id> <text>");
      cmdSetText(draft, filePath, positional[2], positional.slice(3).join(" "), flags);
      break;
    case "shift":
      requireArgs(positional, 4, "capcut shift <project> <id> <offset>");
      cmdShift(draft, filePath, positional[2], positional[3], flags);
      break;
    case "shift-all":
      requireArgs(positional, 3, "capcut shift-all <project> <offset> [--track <type>]");
      cmdShiftAll(draft, filePath, positional[2], flags);
      break;
    case "speed":
      requireArgs(positional, 4, "capcut speed <project> <id> <multiplier>");
      cmdSpeed(draft, filePath, positional[2], positional[3], flags);
      break;
    case "volume":
      requireArgs(positional, 4, "capcut volume <project> <id> <level>");
      cmdVolume(draft, filePath, positional[2], positional[3], flags);
      break;
    case "trim":
      requireArgs(positional, 5, "capcut trim <project> <id> <start> <duration>");
      cmdTrim(draft, filePath, positional[2], positional[3], positional[4], flags);
      break;
    case "opacity":
      requireArgs(positional, 4, "capcut opacity <project> <id> <alpha>");
      cmdOpacity(draft, filePath, positional[2], positional[3], flags);
      break;
    case "export-srt":
      await cmdExportSrt(draft, flags);
      break;
    case "export-ass":
      await cmdExportAss(draft, flags);
      break;
    case "export-timeline":
      await cmdExportTimeline(draft, flags);
      break;
    case "harvest-enums":
      await cmdHarvestEnums(draft, flags);
      break;
    case "materials":
      cmdMaterials(draft, flags);
      break;
    case "segment":
      requireArgs(positional, 3, "capcut segment <project> <id>");
      cmdSegmentDetail(draft, positional[2], flags);
      break;
    case "material":
      requireArgs(positional, 3, "capcut material <project> <id>");
      cmdMaterialDetail(draft, positional[2], flags);
      break;
    case "add-audio":
      requireArgs(positional, 4, "capcut add-audio <project> <file-or-wikimedia-url> <start> [duration]");
      await cmdAddAudio(draft, filePath, positional, flags);
      break;
    case "add-video":
      requireArgs(positional, 4, "capcut add-video <project> <file-or-wikimedia-url> <start> [duration]");
      await cmdAddVideo(draft, filePath, positional, flags);
      break;
    case "add-text":
      requireArgs(positional, 5, "capcut add-text <project> <start> <duration> <text>");
      await cmdAddText(draft, filePath, positional, flags);
      break;
    case "tts":
      await cmdTts(draft, filePath, positional, flags);
      break;
    case "dub":
      requireArgs(positional, 3, "capcut dub <project> <subtitles.srt|.vtt> --tts-cmd <template>");
      await cmdDub(draft, filePath, positional, flags);
      break;
    case "crop":
      requireArgs(positional, 3, "capcut crop <project> <segment-id> [--ratio <r> | --rect <x,y,w,h> | --reset]");
      await cmdCrop(draft, filePath, positional, flags);
      break;
    case "cut":
      requireArgs(positional, 4, "capcut cut <project> <start> <end> --out <path>");
      await cmdCut(draft, filePath, positional, flags);
      break;
    case "duplicate":
      requireArgs(positional, 3, "capcut duplicate <project> <segment-id> [--track <track-name>] [--new-track]");
      await cmdDuplicate(draft, filePath, positional, flags);
      break;
    case "remove":
      requireArgs(
        positional,
        3,
        "capcut remove <project> <segment-id> [--keep-track] [--keep-materials] [--ripple] [--ripple-captions]",
      );
      await cmdRemove(draft, filePath, positional, flags);
      break;
    case "keyframe":
      requireArgs(positional, 3, "capcut keyframe <project> <id> <property> <time> <value>");
      await cmdKeyframe(draft, filePath, positional, flags);
      break;
    case "transition":
      requireArgs(positional, 4, "capcut transition <project> <id> <slug> [--duration <s>]");
      await cmdTransition(draft, filePath, positional, flags);
      break;
    case "mask":
      requireArgs(positional, 3, "capcut mask <project> <id> <slug> [flags]  |  --off");
      await cmdMask(draft, filePath, positional, flags);
      break;
    case "bg-blur":
      requireArgs(positional, 3, "capcut bg-blur <project> <id> <1|2|3|4>  |  --off");
      await cmdBgBlur(draft, filePath, positional, flags);
      break;
    case "text-style":
      requireArgs(positional, 3, "capcut text-style <project> <id> [flags]");
      await cmdTextStyle(draft, filePath, positional, flags);
      break;
    case "restyle":
      await cmdRestyle(draft, filePath, flags);
      break;
    case "text-anim":
      requireArgs(positional, 3, "capcut text-anim <project> <id> [--intro <slug>] [--outro <slug>]");
      await cmdTextAnim(draft, filePath, positional, flags);
      break;
    case "image-anim":
      requireArgs(positional, 3, "capcut image-anim <project> <id> [--intro <slug>] [--outro <slug>] [--combo <slug>]");
      await cmdImageAnim(draft, filePath, positional, flags);
      break;
    case "add-sticker":
      requireArgs(positional, 5, "capcut add-sticker <project> <resource-id> <start> <duration>");
      await cmdAddSticker(draft, filePath, positional, flags);
      break;
    case "mix-mode":
      requireArgs(positional, 4, "capcut mix-mode <project> <segment-id> <mode>");
      await cmdMixMode(draft, filePath, positional, flags);
      break;
    case "audio-fade":
      requireArgs(positional, 3, "capcut audio-fade <project> <segment-id> [--in <sec>] [--fade-out <sec>]");
      await cmdAudioFade(draft, filePath, positional, flags);
      break;
    case "add-cover":
      requireArgs(positional, 3, "capcut add-cover <project> <image-path> [--time <ms>]");
      await cmdAddCover(draft, filePath, positional, flags);
      break;
    case "add-filter":
      requireArgs(
        positional,
        flags.full ? 3 : 5,
        "capcut add-filter <project> <slug-or-name> (<start> <duration> | --full)",
      );
      await cmdAddFilter(draft, filePath, positional, flags);
      break;
    case "bubble-text":
      requireArgs(positional, 3, "capcut bubble-text <project> <text-segment-id> --bubble <slug>");
      await cmdBubbleText(draft, filePath, positional, flags);
      break;
    case "add-effect":
      requireArgs(
        positional,
        flags.full ? 3 : 5,
        "capcut add-effect <project> <slug-or-name> (<start> <duration> | --full)",
      );
      await cmdAddEffect(draft, filePath, positional, flags);
      break;
    case "save-template":
      requireArgs(positional, 4, "capcut save-template <project> <id> <name> --out <path>");
      await cmdSaveTemplate(draft, positional, flags);
      break;
    case "apply-template":
      requireArgs(positional, 5, "capcut apply-template <project> <template.json> <start> <duration>");
      await cmdApplyTemplate(draft, filePath, positional, flags);
      break;
    case "make-preset":
      requireArgs(positional, 3, "capcut make-preset <project> <text-segment-id> --out <preset.json>");
      await cmdMakePreset(draft, positional, flags);
      break;
    case "batch":
      cmdBatch(draft, filePath, flags);
      break;
    case "import-srt":
      requireArgs(positional, 3, "capcut import-srt <project> <srt-path-or-->");
      await cmdImportSrt(draft, filePath, positional, flags);
      break;
    case "import-ass":
      requireArgs(positional, 3, "capcut import-ass <project> <ass-path-or-->");
      await cmdImportAss(draft, filePath, positional, flags);
      break;
    case "text-ranges":
      requireArgs(positional, 3, "capcut text-ranges <project> <id> --styles @path.json");
      await cmdTextRanges(draft, filePath, positional, flags);
      break;
    case "caption":
      await cmdCaption(draft, filePath, flags);
      break;
    case "translate":
      await cmdTranslate(draft, filePath, flags);
      break;
    case "migrate":
      await cmdMigrate(draft, filePath, flags);
      break;
    case "add-sfx":
      requireArgs(positional, 5, "capcut add-sfx <project> <slug> <start> <duration>");
      await cmdAddSfx(draft, filePath, positional, flags);
      break;
    case "chroma":
      requireArgs(positional, 3, "capcut chroma <project> <id> --color <#RRGGBB>  |  --off");
      await cmdChroma(draft, filePath, positional, flags);
      break;
    case "matting":
      requireArgs(positional, 3, "capcut matting <project> <id> [--off]");
      await cmdMatting(draft, filePath, positional, flags);
      break;
    default:
      die(`Unknown command: ${cmd}. Run 'capcut --help' for usage.`);
  }
}

main().catch(async (e) => {
  if (!(e instanceof CliExit)) {
    const msg = e instanceof Error ? e.message : String(e);
    process.stderr.write(`${JSON.stringify({ error: msg })}\n`);
  }
  await Promise.all([flushed(process.stdout), flushed(process.stderr)]);
  process.exit(e instanceof CliExit ? e.code : 1);
});
