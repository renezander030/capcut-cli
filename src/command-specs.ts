export type ArgumentType = "string" | "number" | "boolean" | "path" | "time" | "id" | "json" | "enum";

export interface ArgumentSpec {
  name: string;
  type: ArgumentType;
  required: boolean;
  description?: string;
}

export interface OptionSpec extends ArgumentSpec {
  flags: string[];
  default?: string | number | boolean | null;
  values?: string[];
}

export interface CommandSpec {
  name: string;
  summary: string;
  usage: string;
  positionals: ArgumentSpec[];
  options: OptionSpec[];
  mutates: boolean;
  prerequisites: string[];
  output: { type: "object" | "array" | "jsonl" | "text" | "file"; description: string };
  exit_codes: Record<string, string>;
}

export const GLOBAL_OPTION_SPECS: OptionSpec[] = [
  {
    name: "human",
    flags: ["-H", "--human"],
    type: "boolean",
    required: false,
    default: false,
    description: "Human-readable output instead of JSON.",
  },
  {
    name: "quiet",
    flags: ["-q", "--quiet"],
    type: "boolean",
    required: false,
    default: false,
    description: "Suppress stdout on success.",
  },
  {
    name: "version",
    flags: ["-v", "--version"],
    type: "boolean",
    required: false,
    default: false,
    description: "Print the installed CLI version.",
  },
  {
    name: "dry_run",
    flags: ["--dry-run"],
    type: "boolean",
    required: false,
    default: false,
    description: "Preview a mutating command without writing.",
  },
  {
    name: "jianying",
    flags: ["--jianying"],
    type: "boolean",
    required: false,
    default: false,
    description: "Use the JianYing enum namespace.",
  },
  {
    name: "force_write",
    flags: ["--force-write"],
    type: "boolean",
    required: false,
    default: false,
    description: "Override editor-running, changed-on-disk, and version-boundary safety checks.",
  },
];

const option = (
  name: string,
  flags: string[],
  type: ArgumentType,
  description: string,
  extra: Partial<OptionSpec> = {},
): OptionSpec => ({ name, flags, type, required: false, description, ...extra });

const TRACK = option("track", ["--track", "--type"], "string", "Track or material type filter.");
const TRACK_NAME = option("track_name", ["--track-name"], "string", "Target track name.");
const OUT = option("out", ["--out"], "path", "Output path.");
const FFPROBE = option("ffprobe_cmd", ["--ffprobe-cmd"], "path", "ffprobe binary.");
const SUBTITLE_ENCODING = option(
  "encoding",
  ["--encoding"],
  "string",
  "Subtitle text encoding (for example windows-1252 or shift_jis). UTF BOMs are detected automatically; without a BOM or this option, strict UTF-8 is required.",
);
const TEMPLATE = option(
  "template",
  ["--template"],
  "string",
  "Skeleton for the new draft. `auto` (the default when omitted): when the drafts folder holds projects from a newer CapCut major than the bundled template declares, seed the draft from the store's newest app-authored project — its version markers and settings, none of its content — because CapCut 8.4+/8.7 Windows/9.3 refuse the bundled 6.5.0 template's drafts as 'from an unusual path' (#67, #111); otherwise the bundled template. `bundled`: always the bundled template. A directory: copy that template (its Timelines/ mirrors, .bak files and undo history are never carried over).",
);
const STYLE_REF = option("style_ref", ["--style-ref"], "id", "Copy styling from this text segment.");
const CLONE_STYLE = option(
  "clone_style",
  ["--clone-style"],
  "boolean",
  "Copy styling from the draft's newest existing caption (target track first, any text track as fallback) — " +
    "--style-ref without having to look the segment id up. An explicit --style-ref wins.",
);
const PRESET = option(
  "preset",
  ["--preset"],
  "path",
  "Apply a make-preset style preset; explicit flags override preset values.",
);
const TEXT_STYLE: OptionSpec[] = [
  option("font_size", ["--font-size"], "number", "Font size."),
  option("color", ["--color"], "string", "Text colour as #RRGGBB."),
  option("align", ["--align"], "enum", "Text alignment.", { values: ["0", "1", "2"] }),
  option("x", ["--x"], "number", "Horizontal position."),
  option("y", ["--y"], "number", "Vertical position."),
  option("alpha", ["--alpha"], "number", "Text alpha."),
  option("vertical", ["--vertical"], "boolean", "Use vertical text."),
  option("fixed_width", ["--fixed-width"], "number", "Fixed text-box width."),
  option("fixed_height", ["--fixed-height"], "number", "Fixed text-box height."),
  option("shadow", ["--shadow", "--no-shadow"], "boolean", "Enable or disable shadow."),
  option("shadow_alpha", ["--shadow-alpha"], "number", "Shadow alpha."),
  option("shadow_angle", ["--shadow-angle"], "number", "Shadow angle."),
  option("shadow_color", ["--shadow-color"], "string", "Shadow colour."),
  option("shadow_distance", ["--shadow-distance"], "number", "Shadow distance."),
  option("shadow_smoothing", ["--shadow-smoothing"], "number", "Shadow smoothing."),
  option("border_width", ["--border-width"], "number", "Border width."),
  option("border_color", ["--border-color"], "string", "Border colour."),
  option("border_alpha", ["--border-alpha"], "number", "Border alpha."),
  option("bg_color", ["--bg-color"], "string", "Background colour."),
  option("bg_alpha", ["--bg-alpha"], "number", "Background alpha."),
  option("bg_style", ["--bg-style"], "number", "Background style identifier."),
  option("bg_round_radius", ["--bg-round-radius"], "number", "Background corner radius."),
  option("bg_width", ["--bg-width"], "number", "Background width."),
  option("bg_height", ["--bg-height"], "number", "Background height."),
  option("bg_h_offset", ["--bg-h-offset"], "number", "Background horizontal offset."),
  option("bg_v_offset", ["--bg-v-offset"], "number", "Background vertical offset."),
];

// Canvas at creation (init / quickstart): a preset picks CapCut's native size
// for that aspect; explicit width+height set an exact canvas (both or neither).
const CANVAS: OptionSpec[] = [
  option(
    "ratio",
    ["--ratio"],
    "enum",
    "Canvas aspect preset at the size CapCut uses for it (16:9 = 1920x1080, the template default; 9:16 = 1080x1920 portrait). Explicit --width/--height win over the preset's size but keep its label.",
    { values: ["16:9", "9:16", "1:1", "4:3", "3:4"] },
  ),
  option("width", ["--width"], "number", "Exact canvas width in pixels (requires --height)."),
  option("height", ["--height"], "number", "Exact canvas height in pixels (requires --width)."),
];

const KEYWORD_EMPHASIS: OptionSpec[] = [
  option(
    "color_cycle",
    ["--color-cycle"],
    "string",
    "Rotate the base text colour per cue: comma-separated #RRGGBB list, in order. Wins over --color per cue; independent of keyword emphasis.",
  ),
  option(
    "highlight_words",
    ["--highlight-words"],
    "string",
    "Emphasize case-insensitive whole-word matches per cue: comma-separated words, or @file with one word/phrase per line.",
  ),
  option("keyword_color", ["--keyword-color"], "string", "Emphasis colour for --highlight-words matches.", {
    default: "#FFD700",
  }),
  option(
    "keyword_size",
    ["--keyword-size"],
    "number",
    "Emphasis size for --highlight-words matches, as a multiplier on the cue's base font size.",
    { default: 1.2 },
  ),
];

const usages = {
  info: "capcut info <project>",
  version: "capcut version <project>",
  lint: "capcut lint <project> [options]",
  tracks: "capcut tracks <project>",
  segments: "capcut segments <project> [--track <type>]",
  texts: "capcut texts <project>",
  "set-text": "capcut set-text <project> <id> <text>",
  shift: "capcut shift <project> <id> <offset>",
  "shift-all": "capcut shift-all <project> <offset> [--track <type>] [--from <time>]",
  speed: "capcut speed <project> <id> <multiplier>",
  volume: "capcut volume <project> <id> <level>",
  trim: "capcut trim <project> <id> <start> <duration>",
  opacity: "capcut opacity <project> <id> <alpha>",
  "export-srt": "capcut export-srt <project> [options]",
  "export-ass": "capcut export-ass <project> [--karaoke] [--out <file.ass>]",
  "export-timeline": "capcut export-timeline <project> [--out <file.otio>] [--captions skip|markers]",
  "import-timeline": "capcut import-timeline <file.otio> (--out <new-project> | --into <project>)",
  materials: "capcut materials <project> [--type <type>]",
  segment: "capcut segment <project> <id>",
  material: "capcut material <project> <id>",
  "add-audio": "capcut add-audio <project> <file-or-url> <start> [duration] [options]",
  tts: "capcut tts <project> [start] [duration] (--text <string> | --text-file <path>) --tts-cmd <template> [--lexicon <file>] [options]",
  dub: "capcut dub <project> <subtitles.srt|.vtt> --tts-cmd <template> [--lexicon <file>] [--trim-overlap] [options]",
  "add-video": "capcut add-video <project> <file-or-url> <start> [duration] [options]",
  "add-text": "capcut add-text <project> <start> <duration> <text> [options]",
  crop: "capcut crop <project> <segment-id> [--ratio <r> | --rect <x,y,w,h> | --reset]",
  cut: "capcut cut <project> <start> <end> --out <path>",
  duplicate: "capcut duplicate <project> <segment-id> [--track <track-name>] [--new-track]",
  remove: "capcut remove <project> <segment-id> [--keep-track] [--keep-materials] [--ripple] [--ripple-captions]",
  keyframe: "capcut keyframe <project> <id> <property> <time> <value> [--easing <name>] | --batch",
  transition: "capcut transition <project> <id> <slug> [--duration <time>]",
  mask: "capcut mask <project> <id> <slug> [options] | --off",
  "bg-blur": "capcut bg-blur <project> <id> <level> | --off",
  "text-style": "capcut text-style <project> <id> [options]",
  restyle: "capcut restyle <project> --preset <preset.json> [--track-name <name>] [options]",
  "text-anim": "capcut text-anim <project> <id> [options]",
  "image-anim": "capcut image-anim <project> <id> [options]",
  "add-sticker": "capcut add-sticker <project> <resource-id> <start> <duration> [options]",
  "mix-mode": "capcut mix-mode <project> <id> <mode>",
  "audio-fade": "capcut audio-fade <project> <id> [--in <seconds>] [--fade-out <seconds>]",
  "add-cover": "capcut add-cover <project> <image> [--time <milliseconds>]",
  "add-filter": "capcut add-filter <project> <slug-or-name> (<start> <duration> | --full) [options]",
  "bubble-text": "capcut bubble-text <project> <id> --bubble <slug>",
  "add-effect": "capcut add-effect <project> <slug-or-name> (<start> <duration> | --full) [options]",
  "save-template": "capcut save-template <project> <id> <name> --out <path>",
  "apply-template": "capcut apply-template <project> <template> <start> <duration> [text] [options]",
  "make-preset": "capcut make-preset <project> <text-segment-id> --out <preset.json>",
  batch:
    "capcut batch <project> [--continue-on-error] [--plan <plan.json>] < operations.jsonl | capcut batch <project> --apply-plan <plan.json>",
  "import-srt": "capcut import-srt <project> <srt-or-vtt-or-> [options]",
  "import-ass": "capcut import-ass <project> <ass-or-> [options]",
  "text-ranges": "capcut text-ranges <project> <id> --styles <json-or-@file>",
  caption: "capcut caption <project> (--audio <path> | --from-segment <id> | --words <file.json|->) [options]",
  translate: "capcut translate <project> --to <language> --out <path> [options]",
  migrate: "capcut migrate <project> (--from <version> --to <version> | --like <project> | --from-store)",
  "add-sfx": "capcut add-sfx <project> <slug> <start> <duration> [options]",
  chroma: "capcut chroma <project> <id> (--color <hex> | --off) [options]",
  matting: "capcut matting <project> <id> [--off]",
  prune: "capcut prune <project>",
  register: "capcut register <project-dir> [--apply] [--materials] [--drafts <dir>]",
  rename: "capcut rename <project> <new-name> [--drafts <dir>]",
  relink: "capcut relink <project> (--dir <path> [--recursive] | --from <prefix> --to <prefix>) [--stage]",
  timeline: "capcut timeline <project> [--cols <number>]",
  projects: "capcut projects [query] [--drafts <path>] [--names]",
  diff: "capcut diff <project-a> (<project-b> | --since-write)",
  concat: "capcut concat <project-a> <project-b> [--out <path>]",
  config: "capcut config",
  describe: "capcut describe [--compact] [--command <name>]",
  completions: "capcut completions <bash|zsh|fish>",
  enums: "capcut enums <category-flag> [--jianying]",
  catalogue: "capcut catalogue <query> [--kind <category>] [--limit <n>] [--jianying]",
  "harvest-enums":
    "capcut harvest-enums [<project> | --sync | --add <kind> <slug> <resource-id>] [--apply] [--catalogue <path>]",
  doctor: "capcut doctor [--drafts <dir>]",
  diagnose: "capcut diagnose <project> [--bundle <report.json>]",
  fixture: "capcut fixture <project> --out <dir> [--anonymize] [--check]",
  "sync-timelines": "capcut sync-timelines <project-dir> [--nested] [--apply]",
  restore: "capcut restore <project> [--step <number> | --list]",
  serve: "capcut serve [--queue <path>] [options]",
  decrypt: "capcut decrypt <project-or-file>",
  export: "capcut export <drafts-dir> --batch [options]",
  "replace-media": "capcut replace-media <project> <segment-id> <new-file> [--retime]",
  init: "capcut init <name> [--template auto|bundled|<dir>] [--drafts <dir>] [--ratio <r> | --width <px> --height <px>]",
  quickstart:
    "capcut quickstart <name> [--video <f>] [--audio <f>] [--srt <f>] [--drafts <dir>] [--template auto|bundled|<dir>] [--ratio <r> | --width <px> --height <px>]",
  compile:
    "capcut compile <spec.json> [--out <draftdir> | --into <project>] [--template auto|bundled|<dir>] [--data <rows.jsonl|->] [--check | --plan]",
  render: "capcut render <project> [--out <preview.mp4>] [options]",
  "detect-scenes": "capcut detect-scenes <video> [options]",
  "detect-silence": "capcut detect-silence <media> [options]",
  loudness:
    "capcut loudness <project> [--target <lufs>] [--per-clip] [--max-gain-db <db>] [--apply] [--tolerance <lu>] [--max-true-peak <dbtp>]",
  "detect-retakes":
    "capcut detect-retakes <project> [--track-name <s>] [--window <s>] [--similarity <n>] [--min-words <n>] | --srt <file>",
} as const satisfies Record<string, string>;

export type CommandName = keyof typeof usages;

export function commandNames(): CommandName[] {
  return Object.keys(usages) as CommandName[];
}

const optionsByCommand: Record<string, OptionSpec[]> = {
  describe: [
    option(
      "compact",
      ["--compact"],
      "boolean",
      "Emit a discovery index with names, summaries, usage, and write status.",
    ),
    option("command", ["--command"], "enum", "Describe only this command; repeat to select several.", {
      values: commandNames(),
    }),
  ],
  lint: [
    option(
      "max_chars",
      ["--max-chars"],
      "number",
      "Maximum caption characters per line. Unset, CJK captions use their own defaults: 16 (zh), 13 (ja), 16 (ko).",
      { default: 42 },
    ),
    option("max_cue_secs", ["--max-cue-secs"], "number", "Maximum caption duration in seconds.", { default: 7 }),
    option("min_gap_ms", ["--min-gap-ms"], "number", "Minimum caption gap in milliseconds.", { default: 0 }),
    option(
      "max_cps",
      ["--max-cps"],
      "number",
      "Maximum caption reading speed in characters per second (0 disables). Unset, CJK captions use 9 (zh), 4 (ja), 12 (ko).",
      { default: 20 },
    ),
    option("safe_area", ["--safe-area"], "number", "Vertical safe-area fraction for captions (0 disables).", {
      default: 0.85,
    }),
    option(
      "safe_platform",
      ["--safe-platform"],
      "string",
      "Check text and image positions for the selected 9:16 ad format. Inspect the exported video for clipping and motion.",
      { values: ["instagram-reels-ads", "facebook-reels-ads", "instagram-stories-ads"] },
    ),
    option("no_check_paths", ["--no-check-paths"], "boolean", "Skip local media path checks."),
    option("fix", ["--fix"], "boolean", "Mechanically repair fixable issues and write the draft."),
    option(
      "frame_grid",
      ["--frame-grid"],
      "boolean",
      "Check target ranges against draft.fps; --fix snaps boundaries and derives duration.",
    ),
    option("no_probe", ["--no-probe"], "boolean", "Skip ffprobe media checks (VFR / unreadable media)."),
    option(
      "max_still_secs",
      ["--max-still-secs"],
      "number",
      "Report still-too-long (warning) for each still image that plays longer than this many seconds. Off unless given.",
    ),
    option(
      "max_shot_secs",
      ["--max-shot-secs"],
      "number",
      "Report shot-too-long (warning) for each video clip that plays longer than this many seconds. Off unless given.",
    ),
    option(
      "min_silent_secs",
      ["--min-silent-secs"],
      "number",
      "Report silent-stretch (warning) for every range of this many seconds or more where nothing audible plays. " +
        "A clip counts as silent only when the draft says so (volume 0, muted track, photo, sound separated). Off unless given.",
    ),
    option(
      "pip",
      ["--pip"],
      "boolean",
      "Validate the PIP + local-mask workflow (issue #78): report overlay / overlay-keyframe / mask-attachment " +
        "counts and missing media by path, and fail the exit code on an orphaned (never-attached) mask.",
    ),
    FFPROBE,
  ],
  segments: [TRACK],
  "shift-all": [
    TRACK,
    option(
      "from_time",
      ["--from"],
      "time",
      "Shift only segments starting at or after this boundary; refuses a segment crossing it.",
    ),
  ],
  materials: [TRACK],
  "add-audio": [
    option("volume", ["--volume"], "number", "Audio volume.", { default: 1 }),
    TRACK_NAME,
    option("force_license", ["--force-license"], "boolean", "Allow restrictive or unknown Wikimedia licenses."),
    option("no_probe", ["--no-probe"], "boolean", "Disable automatic media probing."),
    FFPROBE,
  ],
  tts: [
    option(
      "normalize_numbers",
      ["--normalize-numbers"],
      "string",
      "Opt-in English numbers or Mandarin cardinal numbers below 100 million, decimals and percentages; displayed text stays unchanged.",
      { values: ["en", "zh"] },
    ),
    option("text", ["--text"], "string", "Voiceover text to synthesize."),
    option("text_file", ["--text-file"], "path", "Read the voiceover text from this file."),
    option(
      "tts_cmd",
      ["--tts-cmd"],
      "string",
      "TTS command template, run without a shell: {out} (required) is replaced with the .wav path the tool must " +
        "write, {text} with the text as one argument; without {text} the text is piped to stdin.",
    ),
    option(
      "lexicon",
      ["--lexicon"],
      "path",
      'Pronunciation lexicon JSON ({"rules": [{"text", "say", "case_sensitive"?}]} or a bare array) applied to the ' +
        "spoken text only: longest match first, at word boundaries (CJK rules match anywhere). Equal-length rules " +
        "that say different things refuse [lexicon-ambiguous]; lexicon.applied offsets are UTF-16 code unit " +
        "indices into the trimmed text.",
    ),
    option("volume", ["--volume"], "number", "Audio volume.", { default: 1 }),
    TRACK_NAME,
    option("no_probe", ["--no-probe"], "boolean", "Disable automatic media probing."),
    FFPROBE,
  ],
  dub: [
    option(
      "normalize_numbers",
      ["--normalize-numbers"],
      "string",
      "Opt-in English or Mandarin spoken numbers after pronunciation rules; subtitle text stays unchanged.",
      { values: ["en", "zh"] },
    ),
    option(
      "normalize_peak",
      ["--normalize-peak"],
      "number",
      "Normalize each synthesized clip to a true-peak dBFS target (-60 to 0); measures its played prefix with FFmpeg before saving. Use without a separate volume adjustment.",
    ),
    option(
      "max_gain_db",
      ["--max-gain-db"],
      "number",
      "Largest normalization boost in dB; clamped clips report the estimated level actually reached.",
      { default: 20 },
    ),
    option("ffmpeg_cmd", ["--ffmpeg-cmd"], "string", "FFmpeg executable for peak normalization.", {
      default: "ffmpeg",
    }),
    option(
      "tts_cmd",
      ["--tts-cmd"],
      "string",
      "TTS command template, run once per cue without a shell: {out} (required) is replaced with the .wav path the " +
        "tool must write, {text} with the cue's text as one argument; without {text} the text is piped to stdin.",
    ),
    option(
      "lexicon",
      ["--lexicon"],
      "path",
      "Pronunciation lexicon JSON applied to each cue's spoken text, as in tts.",
    ),
    option(
      "trim_overlap",
      ["--trim-overlap"],
      "boolean",
      "Cut a clip whose speech runs into the next cue or into a segment already on the track at that point; " +
        "without it such a run is refused and nothing is written.",
    ),
    option("volume", ["--volume"], "number", "Audio volume.", { default: 1 }),
    option("track_name", ["--track-name"], "string", "Audio track for the clips.", { default: "dub" }),
    SUBTITLE_ENCODING,
    FFPROBE,
  ],
  "add-video": [
    TRACK_NAME,
    option("width", ["--width"], "number", "Source width."),
    option("height", ["--height"], "number", "Source height."),
    option("force_license", ["--force-license"], "boolean", "Allow restrictive or unknown Wikimedia licenses."),
    option("no_probe", ["--no-probe"], "boolean", "Disable automatic media probing."),
    FFPROBE,
  ],
  "add-text": [TRACK_NAME, ...TEXT_STYLE.slice(0, 5), PRESET],
  crop: [
    option(
      "ratio",
      ["--ratio"],
      "enum",
      "Centered maximal crop of this aspect against the source material's stored width/height.",
      { values: ["free", "1:1", "16:9", "9:16", "4:3", "3:4"] },
    ),
    option("rect", ["--rect"], "string", "Explicit normalized crop rect x,y,w,h (0..1); overrides --ratio."),
    option("reset", ["--reset"], "boolean", "Restore the full frame."),
  ],
  cut: [OUT],
  duplicate: [
    option(
      "track",
      ["--track"],
      "string",
      "Place the copy onto this existing same-type track; errors when the target range is occupied there.",
    ),
    option(
      "new_track",
      ["--new-track"],
      "boolean",
      "Create a fresh same-type track directly above the source (the default).",
    ),
  ],
  remove: [
    option(
      "ripple_captions",
      ["--ripple-captions"],
      "boolean",
      "With --ripple, trim/drop intersecting static caption timing; crossing media remains refused and retained text is unchanged.",
    ),
    option("keep_track", ["--keep-track"], "boolean", "Keep the segment's track even when it becomes empty."),
    option("keep_materials", ["--keep-materials"], "boolean", "Skip the orphan-material sweep (run prune later)."),
    option(
      "ripple",
      ["--ripple"],
      "boolean",
      "Close the removed time span across every track; refuses crossing segments unless caption adjustment is selected.",
    ),
  ],
  keyframe: [
    option("batch", ["--batch"], "boolean", "Read JSONL keyframes from stdin."),
    option(
      "easing",
      ["--easing"],
      "enum",
      "Interpolation easing to adjacent keyframes. Needs an adjacent keyframe on the same property; a lone eased keyframe stays linear (warns). hold = step: the value is held by a helper keyframe one frame before the next keyframe on that property (needs a later keyframe; warns otherwise).",
      {
        values: ["linear", "ease-in", "ease-out", "ease-in-out", "hold"],
        default: "linear",
      },
    ),
  ],
  transition: [option("duration", ["--duration"], "time", "Transition duration.")],
  mask: [
    option("off", ["--off"], "boolean", "Remove masks."),
    option("center_x", ["--center-x"], "number", "Mask centre X."),
    option("center_y", ["--center-y"], "number", "Mask centre Y."),
    option("size", ["--size"], "number", "Mask size."),
    option("rotation", ["--rotation"], "number", "Mask rotation."),
    option("feather", ["--feather"], "number", "Mask feather."),
    option("invert", ["--invert"], "boolean", "Invert mask."),
    option("rect_width", ["--rect-width"], "number", "Rectangle width."),
    option("round_corner", ["--round-corner"], "number", "Rectangle corner radius."),
    option(
      "mask_field",
      ["--mask-field"],
      "enum",
      "Materials array to write the mask into (default: auto — an already-populated variant, else version evidence).",
      { values: ["masks", "common_mask", "common_masks"] },
    ),
  ],
  "bg-blur": [option("off", ["--off"], "boolean", "Remove background blur.")],
  "text-style": [...TEXT_STYLE, PRESET],
  restyle: [TRACK_NAME, ...TEXT_STYLE, PRESET],
  "text-anim": [
    option("intro", ["--intro"], "enum", "Intro animation."),
    option("outro", ["--outro"], "enum", "Outro animation."),
    option("combo", ["--combo"], "enum", "Loop/combo animation."),
    option("intro_duration", ["--intro-duration"], "time", "Intro duration."),
    option("outro_duration", ["--outro-duration"], "time", "Outro duration."),
    option("combo_duration", ["--combo-duration"], "time", "Combo duration."),
  ],
  "image-anim": [],
  "add-sticker": [
    option("x", ["--x"], "number", "Horizontal position."),
    option("y", ["--y"], "number", "Vertical position."),
    option("scale", ["--scale"], "number", "Uniform scale."),
    option("rotation", ["--rotation"], "number", "Rotation."),
    TRACK_NAME,
  ],
  "audio-fade": [
    option("fade_in", ["--in", "--fade-in"], "number", "Fade-in seconds."),
    option("fade_out", ["--fade-out"], "number", "Fade-out seconds."),
  ],
  "add-cover": [option("time", ["--time"], "number", "Cover timestamp in milliseconds.")],
  "add-filter": [
    TRACK_NAME,
    option("resource_id", ["--resource-id"], "string", "Raw catalogue resource ID (skips slug lookup)."),
    option("effect_id", ["--effect-id"], "string", "Raw effect ID (defaults to --resource-id)."),
    option("intensity", ["--intensity"], "number", "Filter strength 0-1 (default 1)."),
    option("full", ["--full"], "boolean", "Apply to the whole timeline (start 0, duration = draft duration).", {
      default: false,
    }),
  ],
  "bubble-text": [
    option("bubble", ["--bubble"], "enum", "Bubble slug."),
    option("effect_id", ["--effect-id"], "string", "Custom effect ID."),
    option("resource_id", ["--resource-id"], "string", "Custom resource ID."),
  ],
  "add-effect": [
    TRACK_NAME,
    option("params", ["--params"], "json", "Effect parameter array."),
    option("resource_id", ["--resource-id"], "string", "Raw catalogue resource ID (skips slug lookup)."),
    option("effect_id", ["--effect-id"], "string", "Raw effect ID (defaults to --resource-id)."),
    option("intensity", ["--intensity"], "number", "Effect strength 0-1 (default 1)."),
    option("full", ["--full"], "boolean", "Apply to the whole timeline (start 0, duration = draft duration).", {
      default: false,
    }),
    option(
      "bind",
      ["--bind"],
      "string",
      "Experimental: attach to one segment instead of the whole frame (segment ID).",
    ),
  ],
  "save-template": [OUT],
  "make-preset": [OUT],
  "apply-template": [
    option("x", ["--x"], "number", "Horizontal position override."),
    option("y", ["--y"], "number", "Vertical position override."),
  ],
  batch: [
    option(
      "continue_on_error",
      ["--continue-on-error"],
      "boolean",
      "Commit only successful operations and exit 1 if any fail.",
    ),
    option(
      "plan",
      ["--plan"],
      "path",
      "Validate the stdin operations as a real run would and write a reviewable plan file (draft and operations sha256, per-operation preview) instead of changing the draft.",
    ),
    option(
      "apply_plan",
      ["--apply-plan"],
      "path",
      "Apply a plan written by --plan (no stdin). Refused if the draft changed since the plan or its operations were edited.",
    ),
  ],
  "export-srt": [
    option("granularity", ["--granularity"], "enum", "Cue granularity: one cue per caption or per word.", {
      values: ["line", "word"],
      default: "line",
    }),
    option("format", ["--format"], "enum", "Subtitle output format.", { values: ["srt", "vtt"], default: "srt" }),
  ],
  "export-ass": [
    option(
      "karaoke",
      ["--karaoke"],
      "boolean",
      "Emit {\\k} word timing per Dialogue (stored word timings where present, interpolated elsewhere).",
    ),
    OUT,
  ],
  "export-timeline": [
    OUT,
    option(
      "captions",
      ["--captions"],
      "enum",
      "Text/caption tracks: skip them with a note (default), or write every cue as an OTIO timeline marker on the Stack (name = text, marked_range = timing, metadata.capcut.kind = caption) — Resolve/Premiere import those as timeline markers and import-timeline rebuilds the text track from them.",
      { values: ["skip", "markers"], default: "skip" },
    ),
  ],
  "import-timeline": [
    option("out", ["--out"], "path", "Build a NEW draft directory at this path from the OTIO timeline."),
    option(
      "into",
      ["--into"],
      "path",
      "Append the OTIO timeline onto this existing draft as new tracks (existing segments are never touched).",
    ),
    option("template", ["--template"], "path", "Template directory for --out."),
  ],
  "import-srt": [
    SUBTITLE_ENCODING,
    TRACK_NAME,
    STYLE_REF,
    CLONE_STYLE,
    option("time_offset", ["--time-offset"], "time", "Shift imported cues."),
    ...TEXT_STYLE,
    ...KEYWORD_EMPHASIS,
  ],
  "import-ass": [
    SUBTITLE_ENCODING,
    TRACK_NAME,
    STYLE_REF,
    CLONE_STYLE,
    option("time_offset", ["--time-offset"], "time", "Shift imported cues."),
    ...TEXT_STYLE,
  ],
  "text-ranges": [option("styles", ["--styles"], "json", "Inline JSON or @file style ranges.")],
  caption: [
    option(
      "speaker_styles",
      ["--speaker-styles"],
      "path",
      "JSON map of speaker IDs to label/color for diarized --words input. Splits on speaker changes; unknown identities keep base styling. Incompatible with --script, --karaoke, --word-reveal and --translate.",
    ),
    option(
      "script",
      ["--script"],
      "path",
      "Known transcript (plain text). Whisper's word timing is kept, the script's wording is used; each non-empty line is a cue boundary. The result's `script` block reports matched/substituted/inserted words.",
    ),
    option("audio", ["--audio"], "path", "Audio input."),
    option(
      "words",
      ["--words"],
      "path",
      "Word timings from an external aligner instead of running Whisper (path or - for stdin): Whisper segments[].words[], whisper.cpp full JSON (whisper-cli -ojf), WhisperX word_segments[], or an array of {word|text|char, start, end} (seconds; start_ms/end_ms and start_time/end_time also read). The result reports words_format and words_skipped. Not combinable with --audio, --from-segment, --audio-stream or --whisper-*.",
    ),
    option(
      "audio_stream",
      ["--audio-stream"],
      "number",
      "Zero-based audio stream to extract from the input container before transcription.",
    ),
    option("ffmpeg_cmd", ["--ffmpeg-cmd"], "path", "FFmpeg binary used by --audio-stream and the coverage check."),
    option("from_segment", ["--from-segment"], "id", "Audio segment input."),
    option(
      "cloud",
      ["--cloud"],
      "boolean",
      "Experimental and unofficial: uploads the audio to ByteDance's CapCut servers and transcribes it there instead of with local Whisper. Needs ffprobe for the audio length.",
    ),
    option("whisper_cmd", ["--whisper-cmd"], "path", "Whisper binary."),
    option("whisper_engine", ["--whisper-engine"], "enum", "Whisper CLI dialect.", {
      values: ["openai", "whisper-cpp", "faster-whisper"],
    }),
    option("whisper_model", ["--whisper-model"], "string", "Whisper model."),
    option("language", ["--language"], "string", "Language code for Whisper (--cloud detects the language itself)."),
    option(
      "translate",
      ["--translate"],
      "string",
      "Experimental and unofficial: sends the caption text to ByteDance's CapCut servers and translates it into this language (e.g. 'vi', 'es', 'de'), word timings kept. Nothing is sent under --dry-run.",
    ),
    option("karaoke", ["--karaoke"], "boolean", "Create word-highlight caption ranges."),
    option(
      "word_reveal",
      ["--word-reveal"],
      "boolean",
      "Build each cue progressively, adding one timed word at a time.",
    ),
    option(
      "min_script_match",
      ["--min-script-match"],
      "number",
      "Refuse before writing when caption --script exact-token match ratio is below 0..1.",
    ),
    option(
      "max_words",
      ["--max-words"],
      "number",
      "Maximum words per karaoke cue. Unset: 4; for Chinese and Japanese transcripts unlimited (the character cap bounds the cue).",
    ),
    option(
      "max_chars",
      ["--max-chars"],
      "number",
      "Maximum characters per cue (karaoke) or per script line. Unset: 28 / 42; Chinese 16 / 16, Japanese 13 / 13, Korean 16 / 16.",
    ),
    option("max_gap_ms", ["--max-gap-ms"], "number", "Maximum gap inside a karaoke cue."),
    option(
      "min_uncaptioned",
      ["--min-uncaptioned"],
      "number",
      "Shortest stretch of speech without a cue, in seconds, that the coverage check lists in coverage.uncaptioned and warns about.",
      { default: 1.5 },
    ),
    option(
      "no_coverage",
      ["--no-coverage"],
      "boolean",
      'Skip the coverage check. By default, after transcribing (not with --words), ffmpeg measures the speech in the transcribed audio (silencedetect) and the result\'s `coverage` block reports speech_s, captioned_s, ratio, the uncaptioned spans and tail_uncaptioned_s (speech after the last cue); any uncaptioned span prints one `[uncaptioned-speech]` warning on stderr. Without ffmpeg the block is {skipped: "ffmpeg not found"} and the run does not fail.',
    ),
    option(
      "no_cache",
      ["--no-cache"],
      "boolean",
      "Neither read nor write the transcript cache. By default the raw transcription (before --script, grouping, styling and --translate) is cached, keyed by the sha256 of the transcribed audio bytes, the engine, whisper command, model, language and word-timing mode, so a run that only changes those later steps does not transcribe (or, with --cloud, upload) again. The result reports transcript_cache: hit, miss or off. Cache directory: CAPCUT_CLI_CACHE_DIR, else $XDG_CACHE_HOME/capcut-cli/transcripts, else ~/.cache/capcut-cli/transcripts (%LOCALAPPDATA%\\capcut-cli\\cache\\transcripts on Windows). --dry-run reads it but never writes it.",
    ),
    TRACK_NAME,
    STYLE_REF,
    PRESET,
    ...KEYWORD_EMPHASIS,
  ],
  translate: [
    option("to", ["--to"], "string", "Target language."),
    option("from", ["--from"], "string", "Source language."),
    OUT,
    option(
      "cloud",
      ["--cloud"],
      "boolean",
      "Experimental and unofficial: sends the text to ByteDance's CapCut servers and translates it there instead of with the Anthropic API. No API key needed.",
    ),
    option("api_key", ["--api-key"], "string", "Anthropic API key."),
    option("model", ["--model"], "string", "Anthropic model."),
  ],
  migrate: [
    option("from", ["--from"], "string", "Source version."),
    option("to", ["--to"], "string", "Target version."),
    option(
      "like",
      ["--like"],
      "path",
      "Donor project: copy its schema markers (version, new_version, platform, last_modified_platform, color_space, render flags) onto this draft so a build that refused it as 'from an unusual path' opens it (#67, #111). Timeline content is never touched.",
    ),
    option(
      "from_store",
      ["--from-store"],
      "boolean",
      "Like --like, with the newest app-authored project in this draft's own drafts folder as the donor.",
    ),
  ],
  "add-sfx": [option("volume", ["--volume"], "number", "SFX volume."), TRACK_NAME],
  chroma: [
    option("color", ["--color"], "string", "Chroma colour."),
    option("intensity", ["--intensity"], "number", "Key intensity."),
    option("off", ["--off"], "boolean", "Remove chroma key."),
  ],
  matting: [
    option(
      "off",
      ["--off"],
      "boolean",
      "Turn smart matting off: writes the documented flag-0 matting object on the segment's video material (cache fields kept).",
    ),
  ],
  register: [
    option(
      "apply",
      ["--apply"],
      "boolean",
      "Write the repaired draft_meta_info.json / root_meta_info.json entry (default: print the plan only).",
    ),
    option(
      "materials",
      ["--materials"],
      "boolean",
      "Also register the timeline's local media in draft_meta_info.json's draft_materials (the list CapCut 9.1 uses to decide what is imported; empty, every clip shows as 'file inaccessible'). Appends missing entries to the type-0 group, preserves existing ones, no-ops when complete. Reports timeline materials whose local_material_id does not link to their entry; `capcut lint <project> --fix` writes that link.",
    ),
    option("drafts", ["--drafts"], "path", "Draft store root when the draft does not live inside a known one."),
  ],
  rename: [option("drafts", ["--drafts"], "path", "Draft store root when the draft does not live inside a known one.")],
  catalogue: [
    option(
      "kind",
      ["--kind"],
      "enum",
      "Search only this category (default: all categories, filters and bubbles included).",
      {
        values: [
          "transitions",
          "masks",
          "image_intros",
          "image_outros",
          "image_combos",
          "text_intros",
          "text_outros",
          "text_loop_anims",
          "scene_effects",
          "character_effects",
          "audio_effects",
          "fonts",
          "filters",
          "bubbles",
        ],
      },
    ),
    option("limit", ["--limit"], "number", "Keep only the N best matches.", { default: 20 }),
  ],
  "harvest-enums": [
    option("apply", ["--apply"], "boolean", "Write the new entries into the user catalogue (default: plan only)."),
    option(
      "catalogue",
      ["--catalogue"],
      "path",
      "User catalogue file (default: ~/.config/capcut-cli/user-enums.json, or $CAPCUT_CLI_USER_ENUMS).",
    ),
    option("sync", ["--sync"], "boolean", "Harvest every draft in the library (what `projects` lists) in one sweep."),
    option("drafts", ["--drafts"], "path", "Draft library root for --sync (default: the per-OS CapCut/JianYing dirs)."),
    option("add", ["--add"], "boolean", "Register one entry by hand: --add <kind> <slug> <resource-id>."),
    option("effect_id", ["--effect-id"], "string", "Effect id for an --add entry that carries both ids."),
  ],
  relink: [
    option(
      "dir",
      ["--dir"],
      "path",
      "Directory containing replacement files; ambiguous basenames are reported and left unchanged.",
    ),
    option(
      "recursive",
      ["--recursive"],
      "boolean",
      "Search nested directories under --dir; directory symlinks are not followed.",
    ),
    option("from", ["--from"], "path", "Old path prefix."),
    option("to", ["--to"], "path", "New path prefix."),
    option(
      "stage",
      ["--stage"],
      "boolean",
      "Copy each file this run relinks into the draft's assets/<kind>/ and point the material at the copy, so the " +
        "repaired draft is portable (video/audio only; skipped under --dry-run — a copy is a side effect no draft " +
        "write rolls back).",
    ),
  ],
  timeline: [option("cols", ["--cols"], "number", "Timeline columns.", { default: 60 })],
  projects: [
    option("drafts", ["--drafts"], "path", "Draft root directory."),
    option("names", ["--names"], "boolean", "Read project display names."),
  ],
  concat: [OUT],
  diff: [
    option(
      "since_write",
      ["--since-write"],
      "boolean",
      "Compare <project-a> with what capcut-cli itself last wrote to it instead of with a second draft, to see " +
        "what the app changed when it opened or saved a tool-written draft (a = as written, b = now). Adds " +
        "since_write: {file, written_at, written_by, written_sha256, current_sha256, changed, top_level_changed, " +
        "track_order_changed}; changed is false when the file is byte-identical to the write. Every write records " +
        "its result in the draft's history directory; a draft with no recorded write exits 1.",
    ),
  ],
  doctor: [
    option(
      "drafts",
      ["--drafts"],
      "path",
      "Draft library root to inspect for readable / markerless / encrypted / unreadable projects (default: the per-OS CapCut/JianYing dirs).",
    ),
  ],
  diagnose: [option("bundle", ["--bundle"], "path", "Write a redacted JSON diagnostic bundle.")],
  fixture: [
    option(
      "out",
      ["--out"],
      "path",
      "Output directory for the sanitized bundle: a new or empty directory outside the source project.",
    ),
    option(
      "anonymize",
      ["--anonymize"],
      "boolean",
      "Also replace what the draft is about: media file names become media-001.<ext> and folder names on media " +
        "and project paths folder-001 (consistently across every mirror; standard folders such as Desktop are kept), " +
        "the project name becomes project, and every text is replaced character by character with placeholders " +
        "of the same length and script (CJK 字, Latin x/X, digits 0; spaces, punctuation and style ranges kept). " +
        "The report records anonymized: true and counts what was replaced. Media files are never copied.",
    ),
    option(
      "check",
      ["--check"],
      "boolean",
      "Scan the finished bundle (SANITIZE_REPORT.json and README included) for residual home paths, emails, " +
        "device ids and the account name, reporting file:line per finding and exiting non-zero on any. " +
        "New bundles are checked automatically. With only a bundle directory as the argument, " +
        "re-checks an existing bundle without rebuilding.",
    ),
  ],
  "sync-timelines": [
    option(
      "apply",
      ["--apply"],
      "boolean",
      "Rewrite only the drifted mirrors from the canonical timeline (default: print the plan only). " +
        "On the evidenced Windows 8.7.0 active layout, the selected nested document is canonical.",
    ),
    option(
      "nested",
      ["--nested"],
      "boolean",
      "Also reconcile the nested Timelines/<id>/ documents (draft_info.json, draft_content.json, template-2.tmp), " +
        "each keeping its own GUID — the workaround verified on CapCut Mac 9.2.8 in issue #50, as an explicit opt-in. " +
        "On Windows 8.7.0 active layouts only the selected timeline and root mirrors are reconciled, " +
        "even with this flag. Timelines/project.json is never touched.",
    ),
  ],
  "replace-media": [
    option("retime", ["--retime"], "boolean", "Fit the segment to the new clip instead of preserving in/out."),
    option("ffprobe_cmd", ["--ffprobe-cmd"], "path", "ffprobe binary for duration/dimension detection."),
  ],
  restore: [
    option("step", ["--step"], "number", "Snapshot number."),
    option(
      "list",
      ["--list"],
      "boolean",
      "List snapshots, newest first, with the command that made each write and its integrity (intact, changed or unverified against the write journal).",
    ),
  ],
  serve: [
    option("queue", ["--queue"], "path", "JSONL queue file."),
    option("fail_fast", ["--fail-fast"], "boolean", "Stop after first failure."),
    option("workers", ["--workers"], "number", "Maximum parallel workers."),
    option("retries", ["--retries"], "number", "Retries per job."),
    option("timeout", ["--timeout"], "number", "Job timeout in milliseconds."),
    option("backoff_ms", ["--backoff-ms"], "number", "Initial retry backoff in milliseconds."),
    option("max_buffer_mb", ["--max-buffer-mb"], "number", "Maximum captured output per job in MiB."),
  ],
  export: [
    option("batch", ["--batch"], "boolean", "Export every draft."),
    option("app", ["--app"], "enum", "Target editor.", { values: ["capcut", "jianying"] }),
  ],
  init: [TEMPLATE, option("drafts", ["--drafts"], "path", "Draft root directory."), ...CANVAS],
  quickstart: [
    SUBTITLE_ENCODING,
    option("video", ["--video"], "path", "Video or image to add."),
    option("audio", ["--audio"], "path", "Audio file to add."),
    option("srt", ["--srt"], "path", "SRT subtitles to add as caption segments."),
    option("drafts", ["--drafts"], "path", "Draft root directory."),
    TEMPLATE,
    option("ffprobe_cmd", ["--ffprobe-cmd"], "path", "ffprobe binary for duration detection."),
    ...CANVAS,
  ],
  compile: [
    OUT,
    option(
      "into",
      ["--into"],
      "path",
      "Populate an existing empty app-created project, preserving its identity and store registration. Incompatible with --out, --drafts, --template and --data.",
    ),
    option("drafts", ["--drafts"], "path", "Draft root directory."),
    TEMPLATE,
    option("check", ["--check"], "boolean", "Validate without writing."),
    option("plan", ["--plan"], "boolean", "Print the normalized build plan without writing."),
    option(
      "data",
      ["--data"],
      "path",
      "JSONL rows file ('-' for stdin): build one draft per row, substituting {{key}} placeholders from the row into the spec's string values (and so the draft name). Same per-line error contract as batch: the first bad row aborts with its row number before any draft is written.",
    ),
    option(
      "continue_on_error",
      ["--continue-on-error"],
      "boolean",
      "With --data: build only the rows that validate and exit 1 if any fail (batch's contract).",
    ),
  ],
  render: [
    option(
      "start",
      ["--start"],
      "string",
      "Start of the preview range (time format; default 0). The source draft is unchanged.",
    ),
    option(
      "end",
      ["--end"],
      "string",
      "End of the preview range (time format; default timeline end). Requires start < end within the timeline.",
    ),
    OUT,
    option("scale", ["--scale"], "number", "Proxy scale.", { default: 0.5 }),
    option("fps", ["--fps"], "number", "Output FPS."),
    option("ffmpeg_cmd", ["--ffmpeg-cmd"], "path", "FFmpeg binary."),
    option(
      "encoder",
      ["--encoder"],
      "string",
      "Video encoder for the proxy (-c:v; default libvpx-vp9 for WebM, libx264 otherwise). Hardware encoders like h264_videotoolbox/h264_nvenc/h264_qsv work when the build carries them; validated against `ffmpeg -encoders` before rendering.",
    ),
    option(
      "crf",
      ["--crf"],
      "number",
      "Constant-quality value 0..51 (default 28; mutually exclusive with --video-bitrate).",
      {
        default: 28,
      },
    ),
    option(
      "video_bitrate",
      ["--video-bitrate"],
      "string",
      "Target video bitrate such as 2500k or 4M; switches the proxy from CRF to bitrate mode.",
    ),
    option(
      "audio_track",
      ["--audio-track"],
      "number",
      "Play this audio stream of each audio source (0-based; default the first). The result lists each source's stream count; a track a source does not have is refused before rendering.",
    ),
    option(
      "audio_channel",
      ["--audio-channel"],
      "enum",
      "left, right, or mix: play one channel of a stereo source, or both mixed, as mono.",
      { values: ["left", "right", "mix"] },
    ),
    option(
      "burn_captions",
      ["--burn-captions"],
      "boolean",
      "Burn captions (ffmpeg drawtext). Each caption uses its text material's own font file (the first style block's font.path, else font_path) when that file exists and is a .ttf, .otf or .ttc, otherwise ffmpeg's default face; the result's caption_fonts counts both.",
    ),
    option(
      "soft_captions",
      ["--soft-captions"],
      "boolean",
      "Mux text-track cues as toggleable subtitles (WebVTT for WebM, mov_text otherwise); also write <preview>.srt. Skipped with a note when the selected subtitle encoder is unavailable.",
    ),
    option("all_video_tracks", ["--all-video-tracks"], "boolean", "Composite every video track."),
    option("progress", ["--progress"], "boolean", "Stream ffmpeg's progress to stderr instead of buffering it."),
    option(
      "strict",
      ["--strict"],
      "boolean",
      "Refuse (refused [render-unfaithful], nothing rendered) when the fidelity census finds anything the proxy drops: transitions, effects, filters, masks, keyframes, uncomposited tracks, stickers, text, animations, blend modes, chroma, matting, gaps or missing media.",
    ),
    option(
      "verify",
      ["--verify"],
      "boolean",
      "Also exit non-zero when the written file cannot be probed. A render whose probed duration drifts from the draft's by more than one frame always exits non-zero; the file is kept.",
    ),
    option("ffprobe_cmd", ["--ffprobe-cmd"], "path", "ffprobe binary for output verification."),
  ],
  "detect-scenes": [
    option("threshold", ["--threshold"], "number", "Scene-change score a cut must exceed (0..1).", { default: 0.4 }),
    option("min_gap", ["--min-gap"], "number", "Merge cuts closer than this many seconds, keeping the strongest.", {
      default: 2,
    }),
    option("limit", ["--limit"], "number", "Keep only the N strongest cuts."),
    option("ffmpeg_cmd", ["--ffmpeg-cmd"], "path", "FFmpeg binary."),
    option(
      "ffprobe_cmd",
      ["--ffprobe-cmd"],
      "path",
      "ffprobe binary for the video-stream duration (falls back to the container duration without it).",
    ),
    option("json", ["--json"], "boolean", "Force JSON output (the default; overrides -H)."),
  ],
  loudness: [
    option(
      "target",
      ["--target"],
      "number",
      "Delivery loudness in LUFS (e.g. -14 for long-form, -11 for shorts); adds the gain that reaches it.",
    ),
    option(
      "per_clip",
      ["--per-clip"],
      "boolean",
      "Bring every clip to the target on its own instead of one gain for the whole mix (default keeps the mix balance).",
    ),
    option("max_gain_db", ["--max-gain-db"], "number", "Largest boost any clip may get, in dB.", { default: 20 }),
    option("apply", ["--apply"], "boolean", "Write the gain as segment volume (default: report only)."),
    option(
      "tolerance",
      ["--tolerance"],
      "number",
      "Delivery gate (needs --target): exit 1 when the judged loudness sits more than this many LU from the target. " +
        "With --apply the mix after this run's gain is judged, without it the mix as it stands.",
    ),
    option(
      "max_true_peak",
      ["--max-true-peak"],
      "number",
      "Delivery gate: exit 1 when the loudest clip's true peak, at the judged volume, is above this level in dBTP.",
    ),
    option("ffmpeg_cmd", ["--ffmpeg-cmd"], "path", "FFmpeg binary (needs the ebur128 filter)."),
  ],
  "detect-silence": [
    option(
      "threshold_db",
      ["--threshold-db"],
      "number",
      "Noise floor in dBFS; audio at or below this level counts as silence.",
      { default: -30 },
    ),
    option("min_silence", ["--min-silence"], "number", "Shortest silence to report, in seconds.", { default: 0.5 }),
    option(
      "pad",
      ["--pad"],
      "number",
      "Margin in seconds kept around speech: each silence span is shrunk by this on both ends so cuts never clip a word mid-syllable.",
      { default: 0.1 },
    ),
    option("limit", ["--limit"], "number", "Keep only the N longest silences."),
    option("ffmpeg_cmd", ["--ffmpeg-cmd"], "path", "FFmpeg binary."),
    option(
      "ffprobe_cmd",
      ["--ffprobe-cmd"],
      "path",
      "ffprobe binary for the container duration (falls back to ffmpeg's stderr header without it).",
    ),
    option("json", ["--json"], "boolean", "Force JSON output (the default; overrides -H)."),
  ],
  "detect-retakes": [
    SUBTITLE_ENCODING,
    TRACK_NAME,
    option("srt", ["--srt"], "path", "Read cues from this SRT file instead of a draft (no <project> then)."),
    option("window", ["--window"], "number", "Max seconds between the earlier cue's end and the later cue's start.", {
      default: 60,
    }),
    option("similarity", ["--similarity"], "number", "Word-sequence similarity floor, 0..1 (2·LCS/(a+b)).", {
      default: 0.8,
    }),
    option("min_words", ["--min-words"], "number", "Cues with fewer normalised words never count as a take.", {
      default: 4,
    }),
    option("json", ["--json"], "boolean", "Force JSON output (the default; overrides -H)."),
  ],
};
optionsByCommand["image-anim"] = optionsByCommand["text-anim"];

// Flags introduced in this release. parseFlags is a single flat global pass, so
// a value-consuming flag added here would otherwise be stripped from ANY
// command's free-text positionals (e.g. an add-text body containing the
// substring "--limit 5"). These are scoped to the commands that declare them:
//   --easing            -> keyframe
//   --granularity, --format -> export-srt
//   --preset            -> add-text, text-style, caption
//   --apply             -> register, sync-timelines
//   --ratio, --rect, --reset -> crop; --ratio also -> init, quickstart (v0.22 canvas preset)
//   --threshold, --min-gap, --limit, --json -> detect-scenes
//   --highlight-words, --keyword-color, --keyword-size, --color-cycle
//                       -> caption, import-srt (v0.14 keyword emphasis)
//   --new-track          -> duplicate
//   --keep-track, --keep-materials -> remove
//   --full               -> add-filter, add-effect (v0.15 whole-timeline range)
//   --bind               -> add-effect (v0.15 per-segment attachment)
//   --mask-field         -> mask (v0.16 explicit mask array variant)
//   --catalogue          -> harvest-enums (v0.16 user catalogue path)
//   --sync, --add        -> harvest-enums (v0.20 library sweep + manual entry)
//   --data               -> compile (v0.17 one-draft-per-JSONL-row)
//   --into               -> import-timeline (append target), compile (empty app-owned shell)
//   --active-timeline    -> project commands, compile/import-timeline with --into
//   --encoder            -> render (v0.20 proxy video encoder)
//   --crf, --video-bitrate -> render (v0.26 proxy quality controls)
//   --threshold-db, --min-silence, --pad -> detect-silence (v0.20 silence spans)
//   --target, --per-clip, --max-gain-db -> loudness (v0.31 EBU R128 delivery gain)
//   --tolerance, --max-true-peak -> loudness (delivery gate on the judged mix)
//   --text, --text-file, --tts-cmd -> tts (v0.20 voiceover synthesis)
//   --lexicon            -> tts (pronunciation rules for the spoken text)
//   --trim-overlap       -> dub (cut a cue clip at the next cue)
//   --nested             -> sync-timelines (v0.21 nested Timelines/ repair)
//   --pip                -> lint (v0.21 PIP + mask validation report)
//   --kind               -> catalogue (v0.21 cross-category lookup); --limit also scopes there
//   --clone-style        -> import-srt, import-ass (v0.21 id-free style preservation)
//   --stage              -> relink (v0.21 stage relinked media into the draft)
//   --materials          -> register (v0.22 draft_materials registration)
//   --captions           -> export-timeline (v0.22 caption cues as OTIO timeline markers)
//   --script             -> caption (v0.22 transcript-guided alignment)
//   --window, --similarity, --min-words -> detect-retakes (v0.22); --json also scopes there
//   --soft-captions      -> render (v0.22 mov_text subtitle stream)
//   --strict, --verify   -> render (v0.29 fidelity census gate + output duration check)
//   --like, --from-store -> migrate (v0.23 schema-marker restamp from a donor project)
//   --word-reveal, --min-script-match, --audio-stream -> caption (v0.26 caption controls)
//   --min-uncaptioned, --no-coverage -> caption (coverage check)
//   --no-cache           -> caption (transcript cache)
//   --apply-plan         -> batch (v0.29 reviewed batch plans)
//   --from -> shift-all; --ripple -> remove (v0.26 boundary-safe ripple editing)
//   --frame-grid -> lint (v0.26 exact integer timeline preflight)
//   --max-still-secs, --max-shot-secs -> lint (opt-in pacing checks)
//   --min-silent-secs    -> lint (opt-in silent-stretch check)
//   --recursive -> relink (v0.27 nested media search)
//   --anonymize -> fixture (neutral media, folder, project and text placeholders)
//   --since-write -> diff (compare with the CLI's last recorded write)
//   --audio-track, --audio-channel -> render (choose the audio stream or channel)
// Everywhere else they fall through to the positional stream verbatim, matching
// pre-release behaviour where these tokens were unknown and preserved.
export const RELEASE_SCOPED_FLAGS: ReadonlySet<string> = new Set([
  "--normalize-peak",
  "--start",
  "--end",
  "--encoding",
  "--audio-track",
  "--audio-channel",
  "--active-timeline",
  "--target",
  "--per-clip",
  "--max-gain-db",
  "--tolerance",
  "--max-true-peak",
  "--compact",
  "--command",
  "--add",
  "--anonymize",
  "--audio-stream",
  "--apply",
  "--apply-plan",
  "--bind",
  "--captions",
  "--catalogue",
  "--clone-style",
  "--color-cycle",
  "--data",
  "--easing",
  "--encoder",
  "--crf",
  "--format",
  "--from-store",
  "--word-reveal",
  "--video-bitrate",
  "--min-script-match",
  "--min-uncaptioned",
  "--no-cache",
  "--no-coverage",
  "--from",
  "--ripple",
  "--ripple-captions",
  "--frame-grid",
  "--max-still-secs",
  "--max-shot-secs",
  "--min-silent-secs",
  "--full",
  "--granularity",
  "--highlight-words",
  "--into",
  "--json",
  "--keep-materials",
  "--keep-track",
  "--keyword-color",
  "--keyword-size",
  "--kind",
  "--lexicon",
  "--normalize-numbers",
  "--like",
  "--limit",
  "--mask-field",
  "--materials",
  "--min-gap",
  "--min-silence",
  "--min-words",
  "--nested",
  "--new-track",
  "--pad",
  "--pip",
  "--stage",
  "--recursive",
  "--preset",
  "--ratio",
  "--rect",
  "--reset",
  "--script",
  "--similarity",
  "--since-write",
  "--soft-captions",
  "--strict",
  "--sync",
  "--text",
  "--text-file",
  "--threshold",
  "--threshold-db",
  "--tts-cmd",
  "--trim-overlap",
  "--verify",
  "--window",
]);

/** True when `command` declares `flag` among its command-specific options. */
export function commandDeclaresFlag(command: string | undefined, flag: string): boolean {
  if (command === undefined) return false;
  if (flag === "--active-timeline") return supportsActiveTimeline(command);
  const opts = optionsByCommand[command];
  return opts?.some((o) => o.flags.includes(flag)) ?? false;
}

const ACTIVE_TIMELINE_OPTION = option(
  "active_timeline",
  ["--active-timeline"],
  "boolean",
  "Explicitly follow the validated Timelines/project.json pointer on an unverified app build. Invalid, deleted or conflicting selected timelines are refused; write guards remain in force.",
);

function supportsActiveTimeline(command: string): boolean {
  return (
    command === "compile" ||
    command === "import-timeline" ||
    /<project(?:-dir)?>/.test(usages[command as CommandName] ?? "")
  );
}

const mutating = new Set([
  "set-text",
  "shift",
  "shift-all",
  "speed",
  "volume",
  "trim",
  "opacity",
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
  "apply-template",
  "batch",
  "import-srt",
  "import-ass",
  "import-timeline",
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
  "sync-timelines",
  "concat",
  "restore",
  "export",
  "init",
  "quickstart",
  "compile",
]);

const arrayOutputs = new Set(["tracks", "segments", "texts", "materials", "enums", "catalogue", "templates"]);
const textOutputs = new Set(["export-srt", "export-ass", "export-timeline", "completions"]);
const fileOutputs = new Set([
  "render",
  "translate",
  "compile",
  "cut",
  "save-template",
  "make-preset",
  "import-timeline",
]);

function inferType(name: string): ArgumentType {
  if (/project|file|path|dir|template|audio|video|image|media|srt|ass|spec|draft/i.test(name)) return "path";
  if (/^(id|segment-id|resource-id)$/.test(name)) return "id";
  if (/start|end|duration|offset|time/.test(name)) return "time";
  if (/level|multiplier|alpha|value/.test(name)) return "number";
  return "string";
}

function positionalsFromUsage(usage: string): ArgumentSpec[] {
  const args: ArgumentSpec[] = [];
  const seen = new Set<string>();
  for (const match of usage.matchAll(/<([^>]+)>/g)) {
    const name = match[1];
    const previousToken = usage.slice(0, match.index).trim().split(/\s+/).at(-1) ?? "";
    if (name.includes("|") || name.startsWith("--") || previousToken.startsWith("--") || seen.has(name)) continue;
    seen.add(name);
    const before = usage.slice(0, match.index);
    const bracketStart = before.lastIndexOf("[");
    const bracketEnd = before.lastIndexOf("]");
    args.push({ name, type: inferType(name), required: bracketStart <= bracketEnd });
  }
  for (const match of usage.matchAll(/\[([a-z][a-z0-9_-]*)\]/gi)) {
    const name = match[1];
    if (name === "options" || seen.has(name)) continue;
    seen.add(name);
    args.push({ name, type: inferType(name), required: false });
  }
  return args;
}

export function buildCommandSpecs(commands: readonly string[], summaries: Record<string, string>): CommandSpec[] {
  return commands.map((name) => {
    const usage = usages[name as CommandName] ?? `capcut ${name} <project>`;
    const prerequisites: string[] = [];
    if (["render", "detect-scenes", "detect-silence", "loudness"].includes(name)) prerequisites.push("ffmpeg");
    if (["add-video", "add-audio", "tts", "compile", "detect-scenes", "detect-silence"].includes(name)) {
      prerequisites.push("ffprobe (optional)");
    }
    if (name === "dub") prerequisites.push("ffprobe", "a local TTS CLI via --tts-cmd");
    if (name === "caption") prerequisites.push("whisper CLI", "ffmpeg (only with --audio-stream)");
    if (name === "tts") prerequisites.push("a local TTS CLI via --tts-cmd");
    if (name === "translate") prerequisites.push("ANTHROPIC_API_KEY or --api-key");
    if (["add-video", "add-audio"].includes(name)) prerequisites.push("network for Wikimedia URLs only");
    const exitCodes: Record<string, string> = { "0": "success", "1": "invalid input, warning, or operation failure" };
    if (name === "lint") exitCodes["2"] = "lint errors";
    if (name === "decrypt") exitCodes["2"] = "encrypted draft detected";
    return {
      name,
      summary: summaries[name] ?? "",
      usage,
      positionals: positionalsFromUsage(usage),
      options: [...(optionsByCommand[name] ?? []), ...(supportsActiveTimeline(name) ? [ACTIVE_TIMELINE_OPTION] : [])],
      mutates: mutating.has(name),
      prerequisites,
      output: {
        type: arrayOutputs.has(name)
          ? "array"
          : textOutputs.has(name)
            ? "text"
            : fileOutputs.has(name)
              ? "file"
              : name === "serve"
                ? "jsonl"
                : "object",
        description: textOutputs.has(name)
          ? "Plain text on stdout."
          : "JSON by default; use -H where supported for human output.",
      },
      exit_codes: exitCodes,
    };
  });
}

export function completionWords(specs: CommandSpec[]): string[] {
  return [
    ...specs.map((spec) => spec.name),
    ...GLOBAL_OPTION_SPECS.flatMap((spec) => spec.flags),
    ...specs.flatMap((spec) => spec.options.flatMap((item) => item.flags)),
  ].filter((value, index, all) => all.indexOf(value) === index);
}

export function renderCommandIndex(specs: CommandSpec[]): string {
  return specs.map((spec) => `  ${spec.usage.padEnd(76)} ${spec.summary}`).join("\n");
}
