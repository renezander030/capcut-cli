import { spawnSync } from "node:child_process";
import { existsSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import type { Draft, Segment } from "./draft.js";
import { extractText, resolveSegmentTextMaterial } from "./draft.js";
import { MASK_FIELDS } from "./mask-fields.js";
import { ffprobeAvailable, type MediaProbe, probeMedia, sourceColorMetadata, unsupportedSourceColor } from "./probe.js";
import { renderSrt } from "./srt.js";
import { draftProjectDir } from "./store.js";

/**
 * Headless ffmpeg proxy renderer.
 *
 * Closes the blind-edit loop: a CapCut draft is opaque JSON you cannot watch
 * until you open the app. `render` flattens the draft's MAIN video track
 * (trim source range + apply per-segment speed + scale to a low-res proxy),
 * mixes every audio-track segment, and optionally burns the text segments in
 * with `--burn-captions`. The result is a watchable preview MP4 — NOT CapCut's
 * final render (no multi-track video compositing, no effects/transitions). It
 * exists to verify "did my edit land where I meant it" without launching CapCut.
 * Every plan carries a `fidelity` census of what this proxy leaves out for the
 * draft at hand (`--strict` refuses when it is not faithful), and a real render
 * probes the written file's duration against the draft's (`--verify` gates it).
 *
 * Architecture mirrors `caption` (shell-out to an external binary, here ffmpeg)
 * and `export --batch` (a deterministic, unit-tested command builder, with the
 * live run gated behind host availability). `buildRenderPlan` is pure so the
 * filter graph can be asserted in tests without invoking ffmpeg; `renderDraft`
 * runs it unless `--dry-run`.
 */

const US = 1_000_000; // microseconds per second — CapCut's timing unit

export interface RenderOptions {
  out?: string; // output file; default <draftdir>/preview.mp4
  scale?: number; // proxy scale factor applied to canvas dims (default 0.5)
  fps?: number; // output fps override (default draft.fps or 30)
  ffmpegCmd?: string; // ffmpeg binary (default "ffmpeg")
  encoder?: string; // -c:v encoder; default libvpx-vp9 for WebM, otherwise libx264
  crf?: number; // constant-quality value; default 28, mutually exclusive with videoBitrate
  videoBitrate?: string; // target video bitrate such as 4M; switches from CRF to bitrate mode
  burnCaptions?: boolean; // draw text-track segments onto the video
  softCaptions?: boolean; // mux text-track cues as WebVTT for WebM, otherwise mov_text
  allVideoTracks?: boolean; // composite overlay video tracks
  dryRun?: boolean; // build the plan, do not execute ffmpeg
  progress?: boolean; // stream ffmpeg's own stderr instead of buffering it
  strict?: boolean; // refuse (nothing rendered) when the fidelity census is not faithful
  ffprobeCmd?: string; // ffprobe binary for output verification (default "ffprobe")
  audioTrack?: number; // which audio stream of each audio source to play (0-based; default the first)
  audioChannel?: "left" | "right" | "mix"; // play one channel of a stereo source, or both mixed to mono
  /**
   * Filled by renderDraft from ffprobe: each audio file's channel count per audio stream (null when unreadable). With
   * it, --audio-track applies to files that have several streams and --audio-channel to streams that have several
   * channels; without it (a dry run) both apply as given.
   */
  audioProbe?: ReadonlyMap<string, number[] | null>;
  /** Source video metadata supplied by the execution boundary; pure planning never probes. */
  videoProbe?: ReadonlyMap<string, MediaProbe | null>;
}

/** One audio file of an executed render: how many audio streams it has, which one played and how. */
export interface AudioSourceReport {
  path: string;
  /** Audio streams in the file; null when ffprobe could not count them. */
  streams: number | null;
  used: number;
  /** Channels of the stream that played; null when unknown. */
  channels: number | null;
  /** The --audio-channel applied to this file; null when none was asked or its stream is mono. */
  channel: "left" | "right" | "mix" | null;
}

/** Which stream of an audio file plays, and whether --audio-channel applies to it. */
function audioChoice(path: string, opts: RenderOptions): AudioSourceReport {
  const known = opts.audioProbe?.get(path) ?? null;
  const chooses = opts.audioTrack !== undefined && (known === null || known.length > 1);
  const used = chooses ? (opts.audioTrack as number) : 0;
  const channels = known?.[used] ?? null;
  const pans = opts.audioChannel !== undefined && (channels === null || channels > 1);
  return {
    path,
    streams: known === null ? null : known.length,
    used,
    channels,
    channel: pans ? (opts.audioChannel ?? null) : null,
  };
}

/**
 * `--soft-captions`: reviewers asked for subtitle STREAMS they can toggle in
 * the player rather than pixels burned into the proxy (munim-ffmpeg#3,
 * home-os#86 — "soft subtitle muxing" in ffmpeg terms). The text-track cues
 * are rendered to an SRT beside the output (`<preview>.srt`, which most
 * players auto-load by name anyway) and muxed as an mp4 `mov_text` stream.
 * Two ffmpeg facts shape the plan: mov_text is an encoder some minimal builds
 * lack (probed; skipped with a note, like drawtext), and `-shortest` treats
 * the subtitle stream as a stream — the file would end at the last cue — so
 * the plan drops `-shortest` when a subtitle stream is muxed (the video and
 * audio chains are already bounded by their trims, photos by `-t`).
 */
export interface SoftCaptionsPlan {
  /** Where the SRT is written before ffmpeg runs (next to the output). */
  path: string;
  /** SRT content, one cue per text segment with text. */
  srt: string;
  cues: number;
  /** Input index the SRT occupies in the ffmpeg invocation. */
  inputIndex: number;
}

export function srtPathFor(output: string): string {
  const ext = extname(output);
  return ext ? `${output.slice(0, -ext.length)}.srt` : `${output}.srt`;
}

const RENDER_TIMEOUT_MS = 600_000;

/**
 * ffmpeg writes one stats line per frame to stderr, so a ten-minute 30fps
 * render emits ~18k of them. Node's spawnSync default is 1 MiB, which a long
 * render overruns — and spawnSync reports that through `r.error` with code
 * ENOBUFS rather than by throwing, so the old code fell into the generic
 * failure branch and told the user to install ffmpeg. That advice was wrong
 * twice over: ffmpeg was installed, and it had already rendered most of the
 * file. probe.ts, scenes.ts and probeFfmpegCapabilities all set a cap; this
 * was the one media spawn that did not.
 */
const RENDER_MAX_BUFFER = 64 * 1024 * 1024;

// Keep ordinary plans easy to inspect while moving caption-heavy graphs off
// the command line well before Windows' practical argv ceiling.
export const FILTER_SCRIPT_THRESHOLD = 8_192;
const VIDEO_BITRATE = /^(?:0\.\d*[1-9]\d*|[1-9]\d*(?:\.\d+)?)[kKmM]?$/;

export function filterScriptPathFor(output: string): string {
  return `${output}.filtergraph.txt`;
}

const FFMPEG_FAILURE_HINTS: Array<{ pattern: RegExp; explain: (match: RegExpMatchArray) => string }> = [
  {
    pattern: /Unknown decoder '([^']+)'|Decoder \(codec ([^)]+)\) not found/,
    explain: (m) =>
      `This ffmpeg build has no decoder for '${m[1] ?? m[2]}'. Install a fuller build (the "free" or "full" ffmpeg packages carry AV1/HEVC), or transcode the source first.`,
  },
  {
    pattern: /Unknown encoder '([^']+)'/,
    explain: (m) =>
      `This ffmpeg build has no '${m[1]}' encoder. \`capcut doctor\` reports which encoders were detected; install a build that includes it.`,
  },
  {
    pattern: /No such filter: '([^']+)'|Unknown filter '([^']+)'/,
    explain: (m) =>
      `This ffmpeg build lacks the '${m[1] ?? m[2]}' filter. Rendering without --burn-captions or --all-video-tracks avoids the filters that need it.`,
  },
  {
    pattern: /moov atom not found|Invalid data found when processing input/,
    explain: () =>
      "An input file is truncated or not the container its extension claims. `capcut lint` flags unreadable media before a render reaches ffmpeg.",
  },
  {
    pattern: /No such file or directory/,
    explain: () =>
      "An input path does not exist on this machine. `capcut relink` repairs a draft whose media moved; `capcut lint` lists the missing files.",
  },
  {
    pattern: /Permission denied/,
    explain: () => "ffmpeg could not read an input or write the output. Check permissions on the draft folder.",
  },
];

/**
 * Turn an ffmpeg stderr tail into one actionable line, or "" when nothing in it
 * is recognised. Pure and exported so the mapping is testable without ffmpeg —
 * same reason `buildRenderPlan` is pure.
 */
export function explainFfmpegFailure(stderr: string): string {
  for (const { pattern, explain } of FFMPEG_FAILURE_HINTS) {
    const match = stderr.match(pattern);
    if (match) return explain(match);
  }
  return "";
}

export interface RenderInput {
  index: number;
  path: string;
  kind: "video" | "photo" | "audio" | "subtitle";
}

export interface RenderPlan {
  output: string;
  width: number;
  height: number;
  fps: number;
  inputs: RenderInput[];
  filterComplex: string;
  args: string[];
  videoSegments: number;
  audioSegments: number;
  textOverlays: number;
  skipped: Array<{ segmentId: string; reason: string }>;
  overlaySegments: number;
  capabilities?: FfmpegCapabilities;
  /** Present only with --soft-captions and at least one cue. */
  softCaptions?: SoftCaptionsPlan;
  /** Long graphs are supplied through a file so Windows command-line limits cannot truncate them. */
  filterScript?: { path: string; content: string };
  /** Present only with --burn-captions: how many burned captions use the draft's own font file, how many ffmpeg's default face. */
  caption_fonts?: { from_draft: number; default: number };
  quality: { mode: "crf"; crf: number } | { mode: "bitrate"; bitrate: string };
  /** What the draft carries that this proxy does not reproduce (see fidelityCensus). */
  fidelity: FidelityCensus;
}

export interface RenderResult extends RenderPlan {
  ok: boolean;
  executed: boolean;
  /** Present after a real render: the written file's duration against the draft's. */
  verification?: OutputVerification;
  /** Present after a real render: each audio source's stream count and the stream that played. */
  audio_sources?: AudioSourceReport[];
}

/**
 * The --strict gate, shared by renderDraft and the CLI's ffmpeg-free dry-run
 * path. Throws before anything is written.
 */
export function assertFaithful(census: FidelityCensus): void {
  if (census.faithful) return;
  throw new Error(
    `refused [render-unfaithful]: the proxy would drop ${describeDropped(census)} that the app shows. ` +
      "Nothing was rendered. Drop --strict to render the approximation anyway; the result's `fidelity` lists the affected segment ids.",
  );
}

/**
 * Filters the base render chain hard-requires on every segment, regardless of
 * any user-facing flag (`--burn-captions`/`--all-video-tracks` gate drawtext/
 * overlay instead — see the fallback in renderDraft). A minimal/custom ffmpeg
 * build (e.g. Remotion's bundled compositor binary, which compiles in only an
 * explicit filter allowlist) can lack one of these silently: the graph still
 * spawns, but ffmpeg's own parser error ("No option name near ...") names a
 * fragment of the filter_complex string, not the missing filter (#89).
 */
const BASE_CHAIN_FILTERS = ["fps", "scale", "pad", "setsar", "format", "concat", "trim", "setpts"] as const;

// The audio side of the same graph has the same failure class (#91).
// Unconditional per audio segment: atrim/asetpts/adelay, then anull (one
// segment) or amix (several). The conditional three are emitted only when the
// draft sets a speed/volume/fade, so they are checked against the built plan
// rather than up front — and they fail rather than degrade, because silently
// dropping them changes the audio (unlike the drawtext/overlay flag fallbacks,
// which only withhold an explicitly optional extra).
const AUDIO_CHAIN_FILTERS = ["atrim", "asetpts", "adelay", "anull", "amix", "apad"] as const;
const AUDIO_CONDITIONAL_FILTERS = ["atempo", "volume", "afade", "pan"] as const;

/**
 * Every filter name the -filters probe checks. The chain/probe guard test
 * asserts the generated filter_complex never uses a name outside this list
 * (plus its explicit allowlist), so graph and probe cannot drift apart again.
 */
export const PROBED_FILTERS = [
  "drawtext",
  "overlay",
  ...BASE_CHAIN_FILTERS,
  ...AUDIO_CHAIN_FILTERS,
  ...AUDIO_CONDITIONAL_FILTERS,
] as const;

export interface FfmpegCapabilities {
  available: boolean;
  drawtext: boolean;
  overlay: boolean;
  x264: boolean;
  fps: boolean;
  scale: boolean;
  pad: boolean;
  setsar: boolean;
  format: boolean;
  concat: boolean;
  trim: boolean;
  setpts: boolean;
  atrim: boolean;
  asetpts: boolean;
  adelay: boolean;
  anull: boolean;
  amix: boolean;
  apad: boolean;
  atempo: boolean;
  volume: boolean;
  afade: boolean;
  pan: boolean;
}

type ProbedFilterFlags = Record<(typeof PROBED_FILTERS)[number], boolean>;

/** One `ffmpeg -hide_banner <listing>` run: its exit status and stdout+stderr text. */
function ffmpegListing(command: string, listing: "-filters" | "-encoders"): { status: number | null; text: string } {
  const r = spawnSync(command, ["-hide_banner", listing], {
    encoding: "utf-8",
    timeout: 10_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return { status: r.status, text: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

export function probeFfmpegCapabilities(command = "ffmpeg"): FfmpegCapabilities {
  const filterFlags = (test: (name: string) => boolean): ProbedFilterFlags =>
    Object.fromEntries(PROBED_FILTERS.map((name) => [name, test(name)])) as ProbedFilterFlags;
  try {
    const filters = ffmpegListing(command, "-filters");
    const encoders = ffmpegListing(command, "-encoders");
    return {
      available: filters.status === 0,
      x264: /\blibx264\b/.test(encoders.text),
      ...filterFlags((name) => new RegExp(`\\b${name}\\b`).test(filters.text)),
    };
  } catch {
    return { available: false, x264: false, ...filterFlags(() => false) };
  }
}

/**
 * Filter names used in a filter_complex string, in the grammar buildRenderPlan
 * emits: `;`-separated chains of `,`-separated filters, each surrounded by
 * optional [labels], with single-quoted option values that may themselves
 * carry commas and brackets (drawtext's enable='between(t,..)'). Pure and
 * exported for the chain/probe guard test; renderDraft uses it to check the
 * conditional audio filters against what the plan actually emits.
 */
export function filterNamesInGraph(filterComplex: string): string[] {
  const names = new Set<string>();
  let element = "";
  let quoted = false;
  const flush = () => {
    const name = element.split("=", 1)[0]?.trim();
    element = "";
    if (name) names.add(name);
  };
  for (let i = 0; i < filterComplex.length; i++) {
    const ch = filterComplex[i];
    if (ch === "'") quoted = !quoted;
    if (!quoted) {
      if (ch === "," || ch === ";") {
        flush();
        continue;
      }
      if (ch === "[") {
        const close = filterComplex.indexOf("]", i);
        i = close === -1 ? filterComplex.length : close;
        continue;
      }
    }
    element += ch;
  }
  flush();
  return [...names].sort();
}

/**
 * Encoder names from `ffmpeg -hide_banner -encoders` output. Rows look like
 * ` V....D libx264              libx264 H.264 / ...`: a six-character
 * capability column whose first letter is the codec type, then the name. The
 * legend at the top reuses the column shape (` V..... = Video`), so the name
 * token must not be `=`. Pure and exported so it can be fed captured output
 * strings in tests, the same reason parse helpers elsewhere are.
 */
export function parseFfmpegEncoders(output: string): Set<string> {
  const names = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^ ?[VAS][F.][S.][X.][B.][D.] +([^\s=]+)/);
    if (match?.[1]) names.add(match[1]);
  }
  return names;
}

/**
 * The one extra spawn --encoder costs, run only when the flag was given
 * (renderDraft) — the default libx264 path never pays it. `listed: false`
 * means the binary would not enumerate its encoders at all; validation is then
 * skipped so the render still reaches ffmpeg, whose own "Unknown encoder"
 * error explainFfmpegFailure already maps.
 */
export function probeFfmpegEncoders(command = "ffmpeg"): { listed: boolean; encoders: Set<string> } {
  try {
    const r = ffmpegListing(command, "-encoders");
    return { listed: r.status === 0, encoders: parseFfmpegEncoders(r.text) };
  } catch {
    return { listed: false, encoders: new Set() };
  }
}

function findVideoPath(draft: Draft, materialId: string): string | undefined {
  const m = draft.materials.videos?.find((v) => v.id === materialId);
  return m?.path;
}

function findAudioPath(draft: Draft, materialId: string): string | undefined {
  const m = draft.materials.audios?.find((a) => a.id === materialId);
  return m?.path;
}

function isPhoto(draft: Draft, materialId: string): boolean {
  const m = draft.materials.videos?.find((v) => v.id === materialId);
  return (m?.type ?? "video") === "photo";
}

// The "main" video track = the first track of type "video" (CapCut lays the
// timeline out bottom->top from the tracks array, so the first video track is
// the base layer). Overlay video tracks are not composited in the proxy.
function mainVideoSegments(draft: Draft): Segment[] {
  const track = draft.tracks.find((t) => t.type === "video");
  if (!track) return [];
  return [...track.segments].sort((a, b) => a.target_timerange.start - b.target_timerange.start);
}

function overlayVideoSegments(draft: Draft): Segment[] {
  const tracks = draft.tracks.filter((track) => track.type === "video").slice(1);
  return tracks.flatMap((track) => track.segments).sort((a, b) => a.target_timerange.start - b.target_timerange.start);
}

function audioSegments(draft: Draft): Segment[] {
  const segs: Segment[] = [];
  for (const t of draft.tracks) {
    if (t.type === "audio") segs.push(...t.segments);
  }
  return segs.sort((a, b) => a.target_timerange.start - b.target_timerange.start);
}

interface TextOverlay {
  seg: Segment;
  text: string;
  color: string;
  fontSize: number;
  y: number;
  /** The draft's font file, already escaped for drawtext's fontfile option; undefined = ffmpeg's default face. */
  fontFile?: string;
  /** The font file the draft names when none of them can be used here; undefined when one resolved or none is named. */
  missingFont?: string;
}

function textSegments(draft: Draft): TextOverlay[] {
  const out: TextOverlay[] = [];
  const fonts = new Map<string, { file?: string; missing?: string }>();
  for (const t of draft.tracks) {
    if (t.type !== "text") continue;
    for (const s of t.segments) {
      const mat = resolveSegmentTextMaterial(draft, s)?.material;
      const raw = typeof mat?.content === "string" ? extractText(mat.content) : "";
      if (raw) {
        const material = mat as unknown as Record<string, unknown>;
        if (!fonts.has(s.material_id)) fonts.set(s.material_id, draftFont(material));
        out.push({
          seg: s,
          text: raw,
          color: safeColor(material.text_color),
          fontSize: Number(material.font_size ?? 15),
          y: s.clip?.transform.y ?? -0.6,
          fontFile: fonts.get(s.material_id)?.file,
          missingFont: fonts.get(s.material_id)?.missing,
        });
      }
    }
  }
  return out.sort((a, b) => a.seg.target_timerange.start - b.seg.target_timerange.start);
}

const FONT_FILE_EXTENSIONS = new Set([".ttf", ".otf", ".ttc"]);

/**
 * The font file a text material uses, escaped for drawtext's `fontfile=`, or
 * undefined to keep ffmpeg's default face. CapCut renders from the content's
 * style blocks, so the first block's `font.path` is tried first, then the
 * material's own `font_path`. Only an existing .ttf/.otf/.ttc file whose path
 * can be written into the filter graph is used.
 */
function draftFont(material: Record<string, unknown>): { file?: string; missing?: string } {
  const candidates: unknown[] = [];
  if (typeof material.content === "string") {
    try {
      const parsed = JSON.parse(material.content) as { styles?: Array<{ font?: { path?: unknown } }> };
      candidates.push(parsed.styles?.[0]?.font?.path);
    } catch {
      /* content without style blocks: only font_path can name the font */
    }
  }
  candidates.push(material.font_path);
  for (const path of candidates) {
    if (typeof path !== "string" || !FONT_FILE_EXTENSIONS.has(extname(path).toLowerCase())) continue;
    const escaped = escapeFilterPath(path);
    if (escaped === undefined) continue;
    try {
      if (statSync(path).isFile()) return { file: escaped };
    } catch {
      /* missing or unreadable: try the next candidate */
    }
  }
  // A font was named and none could be used: the caption falls back to ffmpeg's default face.
  const named = candidates.find((path): path is string => typeof path === "string" && path.trim() !== "");
  return named === undefined ? {} : { missing: named };
}

/**
 * Fidelity census: what the draft carries that this proxy does not put on the
 * picture. The header comment above states the limits (main track only unless
 * --all-video-tracks, no effects/transitions); the census turns those limits
 * into counts for THIS draft, so a reader of `render`'s JSON knows whether the
 * preview can be trusted as "what the app shows" or only as a timing check.
 *
 * Pure, deterministic and one pass over tracks + materials (no ffmpeg, no
 * clock). It is computed from the options the plan was actually built with,
 * so renderDraft's drawtext/overlay fallbacks show up as dropped text/overlays.
 */
export const FIDELITY_CATEGORIES = [
  "missing_media",
  "hdr_color",
  "main_track_gaps",
  "overlay_tracks",
  "text",
  "missing_fonts",
  "stickers",
  "transitions",
  "effects",
  "filters",
  "masks",
  "keyframes",
  "text_animations",
  "video_animations",
  "mix_modes",
  "chroma",
  "matting",
] as const;

export type FidelityCategory = (typeof FIDELITY_CATEGORIES)[number];

/** Affected segment ids are listed up to this many per category; `count` is always the full total. */
export const FIDELITY_ID_CAP = 20;

const FIDELITY_HINTS: Record<FidelityCategory, string> = {
  hdr_color:
    "known HDR or wide-gamut source color is not preserved or tone-mapped by this proxy; use the editor for a color-managed export",
  missing_media: "segment media is missing or has no path; `capcut relink` repairs moved media",
  main_track_gaps: "the proxy concatenates main-track segments, so timeline gaps close up and later clips play early",
  overlay_tracks: "extra video tracks are not composited; pass --all-video-tracks",
  text: "text is not drawn on the picture; pass --burn-captions (--soft-captions only adds a subtitle stream)",
  missing_fonts:
    "a caption's draft font file is missing or unusable here, so it is drawn in ffmpeg's default face; install the font or point the draft at its file",
  stickers: "sticker tracks are not rendered",
  transitions: "transitions are not rendered; segments cut hard",
  effects: "video effects are not rendered",
  filters: "filters (colour looks) are not rendered",
  masks: "masks are not applied",
  keyframes: "keyframed animation is not applied; segments hold their base transform/volume",
  text_animations: "text intro/outro animations are not rendered",
  video_animations: "video/photo in/out/combo animations are not rendered",
  mix_modes: "blend modes are not applied; overlays composite as Normal",
  chroma: "chroma key is not applied",
  matting: "smart portrait matting is not applied",
};

export interface FidelityEntry {
  count: number;
  segment_ids: string[];
  hint: string;
  /** missing_fonts only: each font file the draft names that could not be used, once. */
  fonts?: string[];
}

export interface FidelityCensus {
  /** True when no category below has anything dropped. */
  faithful: boolean;
  /** The draft duration the proxy targets (draft.duration, else the last segment end). */
  expected_duration_us: number;
  /** Only categories with at least one affected segment, in FIDELITY_CATEGORIES order. */
  dropped: Partial<Record<FidelityCategory, FidelityEntry>>;
  /** Every category the census checks, so an absent key reads as "checked, none". */
  checked: FidelityCategory[];
  source_color: { mode: "not_probed" | "probed"; probed: number; unknown_paths: string[] };
}

export function expectedDurationUs(draft: Draft): number {
  if (Number.isFinite(draft.duration) && draft.duration > 0) return draft.duration;
  let end = 0;
  for (const track of draft.tracks) {
    for (const seg of track.segments) {
      end = Math.max(end, seg.target_timerange.start + seg.target_timerange.duration);
    }
  }
  return end;
}

function hasKeyframes(seg: Segment): boolean {
  const lists = seg.common_keyframes;
  if (!Array.isArray(lists)) return false;
  return lists.some((list) => {
    const frames = (list as { keyframe_list?: unknown } | null)?.keyframe_list;
    return !Array.isArray(frames) || frames.length > 0;
  });
}

function sourceVideoPaths(draft: Draft): string[] {
  const used = new Set(
    draft.tracks
      .filter((track) => track.type === "video")
      .flatMap((track) => track.segments.map((seg) => seg.material_id)),
  );
  return [
    ...new Set(
      draft.materials.videos
        .filter((material) => used.has(material.id))
        .map((material) => material.path)
        .filter((path): path is string => typeof path === "string" && !!path),
    ),
  ];
}

/** Execution-boundary IO; callers of the pure planner may supply this map explicitly. */
export function collectVideoProbes(draft: Draft, command = "ffprobe"): ReadonlyMap<string, MediaProbe | null> {
  return new Map(sourceVideoPaths(draft).map((path) => [path, probeMedia(path, command)]));
}

function sourceColorReport(
  draft: Draft,
  probes?: ReadonlyMap<string, MediaProbe | null>,
): FidelityCensus["source_color"] {
  const paths = sourceVideoPaths(draft);
  return {
    mode: probes ? "probed" : "not_probed",
    probed: paths.filter((path) => probes?.get(path) != null).length,
    unknown_paths: paths.filter((path) => {
      const metadata = probes?.get(path);
      return (
        !metadata || !(metadata.colorTransfer || metadata.colorPrimaries || metadata.colorSpace || metadata.dolbyVision)
      );
    }),
  };
}

export function fidelityCensus(
  draft: Draft,
  opts: Pick<RenderOptions, "allVideoTracks" | "burnCaptions" | "videoProbe">,
  skipped: Array<{ segmentId: string; reason: string }> = [],
): FidelityCensus {
  const hits = new Map<FidelityCategory, string[]>();
  const add = (category: FidelityCategory, segId: string) => {
    const list = hits.get(category) ?? [];
    if (!list.includes(segId)) list.push(segId);
    hits.set(category, list);
  };
  const materials = draft.materials as Record<string, unknown>;
  const byId = (field: string): Map<string, Record<string, unknown>> => {
    const arr = materials[field];
    const map = new Map<string, Record<string, unknown>>();
    if (Array.isArray(arr)) {
      for (const m of arr as Array<Record<string, unknown>>) if (m && typeof m.id === "string") map.set(m.id, m);
    }
    return map;
  };
  const transitions = byId("transitions");
  const chromas = byId("chromas");
  const animations = byId("material_animations");
  const effectMaterials = new Map([...byId("effects"), ...byId("video_effects")]);
  const maskIds = new Set(MASK_FIELDS.flatMap((field) => [...byId(field).keys()]));
  const videoMaterials = new Map((draft.materials.videos ?? []).map((v) => [v.id, v as Record<string, unknown>]));

  const segmentIds = new Set(draft.tracks.flatMap((t) => t.segments.map((s) => s.id)));
  for (const { segmentId } of skipped) if (segmentIds.has(segmentId)) add("missing_media", segmentId);

  // Gaps on the main track: concat ignores target starts, so any segment that
  // begins after the previous one ended (or after 0) is shifted earlier.
  let cursor = 0;
  for (const seg of mainVideoSegments(draft)) {
    if (seg.target_timerange.start > cursor) add("main_track_gaps", seg.id);
    cursor = Math.max(cursor, seg.target_timerange.start + seg.target_timerange.duration);
  }

  const mainTrack = draft.tracks.find((t) => t.type === "video");
  for (const track of draft.tracks) {
    for (const seg of track.segments) {
      if (track.type === "video") {
        const material = videoMaterials.get(seg.material_id);
        const path = typeof material?.path === "string" ? material.path : "";
        const color = { ...sourceColorMetadata(material ?? {}), ...(opts.videoProbe?.get(path) ?? {}) };
        if (unsupportedSourceColor(color)) add("hdr_color", seg.id);
      }
      if (track.type === "video" && track !== mainTrack && !opts.allVideoTracks) add("overlay_tracks", seg.id);
      if (track.type === "sticker") add("stickers", seg.id);
      if (track.type === "effect") add("effects", seg.id);
      if (track.type === "filter") add("filters", seg.id);
      if (hasKeyframes(seg)) add("keyframes", seg.id);
      for (const ref of seg.extra_material_refs ?? []) {
        if (transitions.has(ref)) add("transitions", seg.id);
        if (maskIds.has(ref)) add("masks", seg.id);
        if (chromas.has(ref)) add("chroma", seg.id);
        const effect = effectMaterials.get(ref);
        if (effect) add(effect.type === "filter" ? "filters" : "effects", seg.id);
        const anim = animations.get(ref);
        if (anim && Array.isArray(anim.animations) && anim.animations.length > 0) {
          if (track.type === "text") add("text_animations", seg.id);
          else if (track.type === "video") add("video_animations", seg.id);
        }
      }
      if (track.type === "video") {
        const mat = videoMaterials.get(seg.material_id);
        const mix = mat?.mix_mode;
        if (typeof mix === "string" && mix !== "" && mix !== "Normal") add("mix_modes", seg.id);
        const flag = (mat?.matting as { flag?: unknown } | undefined)?.flag;
        if (typeof flag === "number" && flag !== 0) add("matting", seg.id);
      }
    }
  }
  if (!opts.burnCaptions) for (const { seg } of textSegments(draft)) add("text", seg.id);
  const missingFonts: string[] = [];
  if (opts.burnCaptions) {
    for (const { seg, missingFont } of textSegments(draft)) {
      if (missingFont === undefined) continue;
      add("missing_fonts", seg.id);
      if (!missingFonts.includes(missingFont)) missingFonts.push(missingFont);
    }
  }

  const dropped: Partial<Record<FidelityCategory, FidelityEntry>> = {};
  for (const category of FIDELITY_CATEGORIES) {
    const ids = hits.get(category);
    if (!ids || ids.length === 0) continue;
    dropped[category] = {
      count: ids.length,
      segment_ids: ids.slice(0, FIDELITY_ID_CAP),
      hint: FIDELITY_HINTS[category],
      ...(category === "missing_fonts" ? { fonts: missingFonts } : {}),
    };
  }
  return {
    faithful: Object.keys(dropped).length === 0,
    expected_duration_us: expectedDurationUs(draft),
    dropped,
    checked: [...FIDELITY_CATEGORIES],
    source_color: sourceColorReport(draft, opts.videoProbe),
  };
}

/** One-line summary of a census for refusal messages: "transitions 2, masks 1". */
export function describeDropped(census: FidelityCensus): string {
  return Object.entries(census.dropped)
    .map(([category, entry]) => `${category} ${entry?.count}`)
    .join(", ");
}

/**
 * Output verification: the written file's duration against the draft's, with
 * a one-frame tolerance at the render fps. Pure so the arithmetic is testable
 * without ffprobe; probeRenderOutput does the probing.
 */
export interface OutputVerification {
  verified: boolean;
  /** Present when verified is false. */
  reason?: string;
  duration_us?: number;
  expected_duration_us: number;
  drift_us?: number;
  tolerance_us: number;
  within_tolerance?: boolean;
  /**
   * Set when the proxy cannot play the draft's whole length: it closes main-track gaps, and its picture ends with the
   * main track's last clip (music or captions past it are cut). The file is then held to what the proxy plays: the
   * sum of the main-track segment durations.
   */
  proxy?: ProxyLength;
}

export type ProxyShortening = "main_track_gaps" | "past_main_track";

export interface ProxyLength {
  duration_us: number;
  reasons: ProxyShortening[];
  drift_us?: number;
  within_tolerance?: boolean;
}

/**
 * The length the proxy writes when it is shorter than the draft, with why; null when it writes the draft's length (or
 * there is no main video track to end it). It follows the plan's own arguments: with -shortest the file ends with
 * the main track (gaps closed); with a soft-caption stream there is no -shortest, so the file runs to its longest
 * stream: the audio, padded to the draft's length, or else the main track or the last cue, whichever ends later.
 */
export function proxyLength(
  draft: Draft,
  census: FidelityCensus,
  toleranceUs: number,
  streams: { softCaptions: boolean; audio: boolean } = { softCaptions: false, audio: false },
): ProxyLength | null {
  const main = mainVideoSegments(draft);
  if (main.length === 0) return null;
  const reasons: ProxyShortening[] = [];
  if (census.dropped.main_track_gaps) reasons.push("main_track_gaps");
  const mainEnd = Math.max(...main.map((seg) => seg.target_timerange.start + seg.target_timerange.duration));
  if (census.expected_duration_us - mainEnd > toleranceUs) reasons.push("past_main_track");
  if (reasons.length === 0) return null;
  // With --soft-captions and audio, the padded audio carries the file to the draft's length. Without audio the
  // container ends with the video: ffmpeg leaves the mov_text track out of the file's duration, so a cue past the
  // main track does not lengthen it (rio, ffmpeg 7.1.5).
  if (streams.softCaptions && streams.audio) return null;
  return { duration_us: closedGapsDurationUs(draft), reasons };
}

const PROXY_REASON_TEXT: Record<ProxyShortening, string> = {
  main_track_gaps: "closes main-track gaps (fidelity.dropped.main_track_gaps)",
  past_main_track: "ends with the main track's last clip (music or captions past it are cut)",
};

/**
 * What a render tells its caller beyond the JSON result: stderr notes, and the error that fails it. One place for
 * the exit rules: a duration that misses the draft's fails; a draft with main-track gaps is held to its gaps-closed
 * length instead (a match is a note, short of it fails); --verify fails any drift and an unmeasured file.
 */
export function renderOutcome(
  result: RenderPlan & Partial<Pick<RenderResult, "verification" | "audio_sources">>,
  opts: { verify?: boolean; audioTrack?: number } = {},
): { notes: string[]; error?: string } {
  const notes: string[] = [];
  for (const font of result.fidelity.dropped.missing_fonts?.fonts ?? []) {
    notes.push(`Note: font ${font} is missing or unusable here; its captions are drawn in ffmpeg's default face.`);
  }
  for (const source of result.audio_sources ?? []) {
    if (source.streams !== null && source.streams > 1 && opts.audioTrack === undefined) {
      notes.push(
        `Note: ${source.path} has ${source.streams} audio streams; stream 0 played (choose another with --audio-track <n>).`,
      );
    }
  }
  const check = result.verification;
  if (!check) return { notes };
  const proxy = check.proxy;
  const why = proxy?.reasons.map((reason) => PROXY_REASON_TEXT[reason]).join(" and ");
  if (proxy?.within_tolerance && !opts.verify) {
    notes.push(
      `Note: output is ${check.duration_us}us against the draft's ${check.expected_duration_us}us because the proxy ` +
        `${why}: it plays ${proxy.duration_us}us; --verify makes this an error.`,
    );
    return { notes };
  }
  if (proxy?.within_tolerance === false && !opts.verify) {
    return {
      notes,
      error:
        `render: output duration ${check.duration_us}us is ${proxy.drift_us}us off the ${proxy.duration_us}us the proxy ` +
        `plays (it ${why}${proxy.reasons.includes("main_track_gaps") ? ", so with gaps closed" : ""}), beyond the ` +
        `one-frame tolerance of ${check.tolerance_us}us. The file was kept at ${result.output}.`,
    };
  }
  if (opts.verify && !check.verified) {
    return { notes, error: `render --verify: output could not be verified: ${check.reason}` };
  }
  if (check.verified && !check.within_tolerance) {
    return {
      notes,
      error:
        `render: output duration ${check.duration_us}us drifts ${check.drift_us}us from the draft's ` +
        `${check.expected_duration_us}us, beyond the one-frame tolerance of ${check.tolerance_us}us. ` +
        `The file was kept at ${result.output}; the result's \`fidelity\` lists what the proxy dropped (main_track_gaps shortens it).`,
    };
  }
  return { notes };
}

/** The proxy's length with main-track gaps closed: concat plays each main-track segment for its timeline duration. */
export function closedGapsDurationUs(draft: Draft): number {
  return mainVideoSegments(draft).reduce((sum, seg) => sum + seg.target_timerange.duration, 0);
}

export function frameToleranceUs(fps: number): number {
  return Math.round(US / (fps > 0 ? fps : 30));
}

export function checkOutputDuration(durationUs: number, expectedUs: number, fps: number): OutputVerification {
  const tolerance = frameToleranceUs(fps);
  const drift = durationUs - expectedUs;
  return {
    verified: true,
    duration_us: durationUs,
    expected_duration_us: expectedUs,
    drift_us: drift,
    tolerance_us: tolerance,
    within_tolerance: Math.abs(drift) <= tolerance,
  };
}

export function probeRenderOutput(
  output: string,
  expectedUs: number,
  fps: number,
  ffprobeCmd = "ffprobe",
): OutputVerification {
  const unverified = (reason: string): OutputVerification => ({
    verified: false,
    reason,
    expected_duration_us: expectedUs,
    tolerance_us: frameToleranceUs(fps),
  });
  if (!existsSync(output)) return unverified(`output file not found: ${output}`);
  if (!ffprobeAvailable(ffprobeCmd)) {
    return unverified(`ffprobe is unavailable at '${ffprobeCmd}'; install ffmpeg or pass --ffprobe-cmd <path>`);
  }
  const probe = probeMedia(output, ffprobeCmd, false);
  if (!probe || probe.durationUs === null) return unverified(`ffprobe could not read a duration from ${output}`);
  return checkOutputDuration(probe.durationUs, expectedUs, fps);
}

// --audio-channel: one channel of a stereo source (left/right) or both mixed down, as mono.
function panFor(channel: RenderOptions["audioChannel"]): string | null {
  if (channel === "left") return "pan=mono|c0=c0";
  if (channel === "right") return "pan=mono|c0=c1";
  if (channel === "mix") return "pan=mono|c0=0.5*c0+0.5*c1";
  return null;
}

/**
 * A file's audio streams as their channel counts, in stream order, from ffprobe; null when it cannot be read. Each
 * stream index counts once: ffprobe can list a stream again under each program of a container (MPEG-TS).
 */
export function probeAudioStreams(path: string, ffprobeCmd = "ffprobe"): number[] | null {
  const r = spawnSync(
    ffprobeCmd,
    ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index,channels", "-of", "csv=p=0", path],
    {
      encoding: "utf-8",
      timeout: 30_000,
    },
  );
  if (r.status !== 0 || typeof r.stdout !== "string") return null;
  const byIndex = new Map<number, number>();
  const lines = r.stdout.split(/\r?\n/).filter((line) => line.trim() !== "");
  for (const line of lines) {
    const match = /^(\d+),(\d*)/.exec(line.trim());
    if (!match) return null; // not ffprobe's index,channels answer: unknown, so the flags apply as given
    const index = Number(match[1]);
    if (!byIndex.has(index)) byIndex.set(index, match[2] === "" ? 0 : Number(match[2]));
  }
  return [...byIndex.entries()].sort((x, y) => x[0] - y[0]).map(([, channels]) => channels);
}

// atempo accepts 0.5..2.0 per filter instance, so a speed outside that range
// is a chain of stages whose product is the speed (3x = 2 x 1.5, 0.25x = 0.5 x 0.5).
function atempoFor(speed: number): string | null {
  if (!speed || speed === 1 || !Number.isFinite(speed) || speed < 0) return null;
  const stages: number[] = [];
  let rest = speed;
  while (rest > 2) {
    stages.push(2);
    rest /= 2;
  }
  while (rest < 0.5) {
    stages.push(0.5);
    rest /= 0.5;
  }
  if (Math.abs(rest - 1) > 1e-9) stages.push(rest);
  return stages.map((stage) => `atempo=${round3(stage)}`).join(",");
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

// drawtext options are colon-separated, so a draft-supplied colour that carries a
// `:` escapes the fontcolor value and appends options of its own — `textfile=`
// would read a local file into the render. Accept only ffmpeg's two colour
// spellings: `0xRRGGBB[AA]` hex (what `#rrggbb` becomes) or a bare colour name,
// either with an optional `@alpha`. The charset has no `:` and no backslash, so a
// value that matches provably cannot leave the option it is written into. Names
// are checked on shape rather than against ffmpeg's ~140-entry colour list — the
// charset is what makes them safe, and passing them through keeps an unknown name
// failing in ffmpeg the way it does today instead of being silently repaired.
const FFMPEG_COLOR = /^(?:0x[0-9a-fA-F]{3,8}|[a-zA-Z]+)(?:@(?:0|1|0?\.\d+))?$/;

function safeColor(raw: unknown): string {
  if (typeof raw !== "string") return "white";
  const color = raw.replace("#", "0x");
  return FFMPEG_COLOR.test(color) ? color : "white";
}

// A file path cannot be sanitized the way caption text is (dropping a `:` or a
// `\` names another file), so it is escaped instead and written inside single
// quotes: the quotes keep the filtergraph parser off `[],;`, and drawtext's
// option parser then reads `\\` as a backslash and `\:` as a colon, so the
// path cannot end the option early and append options of its own. A single
// quote cannot be written inside the quotes and a control character has no
// place in a font path; a path with either is not used.
function escapeFilterPath(path: string): string | undefined {
  if (path.includes("'") || /\p{Cc}/u.test(path)) return undefined;
  return path.replace(/\\/g, "\\\\").replace(/:/g, "\\:");
}

// drawtext is whitespace/colon/quote sensitive; sanitize aggressively for a proxy.
function escapeDrawtext(s: string): string {
  return s
    .replace(/\\/g, "")
    .replace(/:/g, " ")
    .replace(/'/g, "")
    .replace(/"/g, "")
    .replace(/%/g, " ")
    .replace(/\r?\n/g, " ")
    .trim()
    .slice(0, 120);
}

/**
 * Build the ffmpeg invocation for a draft. Pure and deterministic given the
 * draft + options (no uuids, no clock) so it can be asserted in tests.
 */

/** Output-container policy shared by pure planning and execution preflight. */
function renderCodecs(output: string, encoder?: string) {
  const webm = extname(output).toLowerCase() === ".webm";
  const video = encoder ?? (webm ? "libvpx-vp9" : "libx264");
  if (
    webm &&
    !["libvpx", "libvpx-vp9", "libaom-av1", "libsvtav1", "librav1e"].includes(video) &&
    !/^(?:vp8|vp9|av1)_[a-z0-9_]+$/.test(video)
  ) {
    throw new Error(
      `render: WebM requires a VP8, VP9 or AV1 video encoder; '${video}' is incompatible. Omit --encoder for libvpx-vp9 or choose a compatible encoder.`,
    );
  }
  return { webm, video, audio: webm ? "libopus" : "aac", subtitle: webm ? "webvtt" : "mov_text" };
}

// The frame rate comes from the draft file and is written into the filtergraph
// as it is, so a string there could add filters of its own — `movie=` would read
// another local file into the render. Only a real number passes. A canvas size
// that is not a number cannot do that, but it would reach ffmpeg as NaN.
function draftNumber(value: unknown, field: string): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  throw new Error(
    `render: the draft's ${field} must be a positive number, got: ${JSON.stringify(value)?.slice(0, 80)}`,
  );
}

export function buildRenderPlan(draft: Draft, opts: RenderOptions): RenderPlan {
  if (opts.crf !== undefined && opts.videoBitrate !== undefined) {
    throw new Error("render: crf and videoBitrate are mutually exclusive");
  }
  if (opts.crf !== undefined && (!Number.isInteger(opts.crf) || opts.crf < 0 || opts.crf > 51)) {
    throw new Error("render: crf must be an integer in range 0..51");
  }
  if (opts.videoBitrate !== undefined && !VIDEO_BITRATE.test(opts.videoBitrate)) {
    throw new Error("render: videoBitrate must be a positive ffmpeg rate such as 2500k or 4M");
  }
  const scale = opts.scale && opts.scale > 0 ? opts.scale : 0.5;
  const canvas = draft.canvas_config ?? { width: 1920, height: 1080, ratio: "16:9" };
  const width = Math.max(2, Math.round((draftNumber(canvas.width, "canvas_config.width") * scale) / 2) * 2);
  const height = Math.max(2, Math.round((draftNumber(canvas.height, "canvas_config.height") * scale) / 2) * 2);
  const fps = opts.fps && opts.fps > 0 ? opts.fps : draftNumber(draft.fps || 30, "fps");
  const output = opts.out ?? join(dirname(""), "preview.mp4");
  const codecs = renderCodecs(output, opts.encoder);

  const inputs: RenderInput[] = [];
  const skipped: Array<{ segmentId: string; reason: string }> = [];
  const inputArgs: string[] = [];
  const filterParts: string[] = [];
  const videoLabels: string[] = [];

  // --- video segments (main track) ---
  const vSegs = mainVideoSegments(draft);
  for (const seg of vSegs) {
    const path = findVideoPath(draft, seg.material_id);
    if (!path) {
      skipped.push({ segmentId: seg.id, reason: "no material path" });
      continue;
    }
    if (!existsSync(path)) {
      skipped.push({ segmentId: seg.id, reason: `file missing: ${path}` });
      continue;
    }
    const photo = isPhoto(draft, seg.material_id);
    const targetDur = round3(seg.target_timerange.duration / US);
    const idx = inputs.length;
    inputs.push({ index: idx, path, kind: photo ? "photo" : "video" });
    if (photo) {
      inputArgs.push("-loop", "1", "-t", String(targetDur), "-i", path);
    } else {
      inputArgs.push("-i", path);
    }
    const label = `v${idx}`;
    if (photo) {
      filterParts.push(
        `[${idx}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p,` +
          `trim=duration=${targetDur},setpts=PTS-STARTPTS[${label}]`,
      );
    } else {
      const srcStart = round3(seg.source_timerange.start / US);
      const srcDur = round3(seg.source_timerange.duration / US);
      const speed = seg.speed || 1;
      const setpts = speed === 1 ? "setpts=PTS-STARTPTS" : `setpts=(PTS-STARTPTS)/${round3(speed)}`;
      filterParts.push(
        `[${idx}:v]trim=start=${srcStart}:duration=${srcDur},${setpts},` +
          `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[${label}]`,
      );
    }
    videoLabels.push(`[${label}]`);
  }

  if (videoLabels.length === 0) {
    throw new Error(
      "render: no usable video segments found on the main video track " +
        "(missing material paths or files). Proxy render needs at least one video segment.",
    );
  }

  // concat video parts into a single stream
  let vOut = "vout";
  if (videoLabels.length === 1) {
    // single segment: rename its label to vout via a passthrough null filter
    filterParts.push(`${videoLabels[0]}null[${vOut}]`);
  } else {
    filterParts.push(`${videoLabels.join("")}concat=n=${videoLabels.length}:v=1:a=0[${vOut}]`);
  }

  // --- overlay video tracks ---
  let overlaySegments = 0;
  if (opts.allVideoTracks) {
    for (const seg of overlayVideoSegments(draft)) {
      const path = findVideoPath(draft, seg.material_id);
      if (!path || !existsSync(path)) {
        skipped.push({ segmentId: seg.id, reason: path ? `file missing: ${path}` : "no overlay material path" });
        continue;
      }
      const photo = isPhoto(draft, seg.material_id);
      const targetStart = round3(seg.target_timerange.start / US);
      const targetDur = round3(seg.target_timerange.duration / US);
      const idx = inputs.length;
      inputs.push({ index: idx, path, kind: photo ? "photo" : "video" });
      if (photo) inputArgs.push("-loop", "1", "-t", String(targetDur), "-i", path);
      else inputArgs.push("-i", path);

      const clip = seg.clip;
      const scale = clip?.scale.x ?? 1;
      const alpha = clip?.alpha ?? 1;
      const rotation = clip?.rotation ?? 0;
      const x = clip?.transform.x ?? 0;
      const y = clip?.transform.y ?? 0;
      const sourceStart = round3(seg.source_timerange.start / US);
      const sourceDur = round3(seg.source_timerange.duration / US);
      const speed = seg.speed || 1;
      const label = `ovsrc${overlaySegments}`;
      const filters = photo
        ? [`trim=duration=${targetDur}`, "setpts=PTS-STARTPTS"]
        : [
            `trim=start=${sourceStart}:duration=${sourceDur}`,
            speed === 1 ? "setpts=PTS-STARTPTS" : `setpts=(PTS-STARTPTS)/${round3(speed)}`,
          ];
      filters.push(
        `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
        `scale=iw*${round3(scale)}:ih*${round3(scale)}`,
        rotation === 0 ? "null" : `rotate=${round3(rotation)}*PI/180:c=none:ow=rotw(iw):oh=roth(ih)`,
        "format=rgba",
        alpha === 1 ? "null" : `colorchannelmixer=aa=${round3(alpha)}`,
        `setpts=PTS+${targetStart}/TB`,
      );
      filterParts.push(`[${idx}:v]${filters.join(",")}[${label}]`);
      const next = `ovout${overlaySegments}`;
      filterParts.push(
        `[${vOut}][${label}]overlay=x='(W-w)/2+(${round3(x)}*W/2)':` +
          `y='(H-h)/2-(${round3(y)}*H/2)':enable='between(t,${targetStart},${round3(targetStart + targetDur)})':` +
          `eof_action=pass[${next}]`,
      );
      vOut = next;
      overlaySegments++;
    }
  }

  // --- captions (optional) ---
  const texts = opts.burnCaptions ? textSegments(draft) : [];
  let textOverlays = 0;
  const captionFonts = { from_draft: 0, default: 0 };
  for (const { seg, text, color, fontSize, y, fontFile } of texts) {
    const t = escapeDrawtext(text);
    if (!t) continue;
    const start = round3(seg.target_timerange.start / US);
    const end = round3((seg.target_timerange.start + seg.target_timerange.duration) / US);
    const next = `vt${textOverlays}`;
    if (fontFile) captionFonts.from_draft++;
    else captionFonts.default++;
    filterParts.push(
      `[${vOut}]drawtext=text='${t}':${fontFile ? `fontfile='${fontFile}':` : ""}fontcolor=${color}:fontsize=${Math.max(12, Math.round((height / 640) * fontSize))}:` +
        `box=1:boxcolor=black@0.5:boxborderw=8:x=(w-text_w)/2:y=(h-text_h)/2-(${round3(y)}*h/2):` +
        `enable='between(t,${start},${end})'[${next}]`,
    );
    vOut = next;
    textOverlays++;
  }

  // --- audio segments ---
  const aSegs = audioSegments(draft);
  const audioLabels: string[] = [];
  for (const seg of aSegs) {
    const path = findAudioPath(draft, seg.material_id);
    if (!path) {
      skipped.push({ segmentId: seg.id, reason: "no audio material path" });
      continue;
    }
    if (!existsSync(path)) {
      skipped.push({ segmentId: seg.id, reason: `file missing: ${path}` });
      continue;
    }
    const idx = inputs.length;
    const choice = audioChoice(path, opts);
    inputs.push({ index: idx, path, kind: "audio" });
    inputArgs.push("-i", path);
    const srcStart = round3(seg.source_timerange.start / US);
    const srcDur = round3(seg.source_timerange.duration / US);
    const startMs = Math.round(seg.target_timerange.start / 1000);
    const vol = seg.volume ?? 1;
    const tempo = atempoFor(seg.speed || 1);
    const fade = (draft.materials.audio_fades ?? []).find((item) =>
      (seg.extra_material_refs ?? []).includes(String(item.id)),
    ) as { fade_in_duration?: number; fade_out_duration?: number } | undefined;
    const fadeIn = (fade?.fade_in_duration ?? 0) / US;
    const fadeOut = (fade?.fade_out_duration ?? 0) / US;
    const targetDuration = seg.target_timerange.duration / US;
    const chain = [
      `atrim=start=${srcStart}:duration=${srcDur}`,
      "asetpts=PTS-STARTPTS",
      panFor(choice.channel ?? undefined),
      tempo,
      vol !== 1 ? `volume=${round3(vol)}` : null,
      fadeIn > 0 ? `afade=t=in:st=0:d=${round3(fadeIn)}` : null,
      fadeOut > 0 ? `afade=t=out:st=${round3(Math.max(0, targetDuration - fadeOut))}:d=${round3(fadeOut)}` : null,
      `adelay=${startMs}|${startMs}`,
    ].filter(Boolean);
    const label = `a${idx}`;
    const stream =
      choice.used > 0 || (opts.audioTrack !== undefined && choice.streams === null)
        ? `${idx}:a:${choice.used}`
        : `${idx}:a`;
    filterParts.push(`[${stream}]${chain.join(",")}[${label}]`);
    audioLabels.push(`[${label}]`);
  }

  let aOut: string | null = null;
  if (audioLabels.length === 1) {
    aOut = "aout";
    filterParts.push(`${audioLabels[0]}anull[${aOut}]`);
  } else if (audioLabels.length > 1) {
    aOut = "aout";
    filterParts.push(`${audioLabels.join("")}amix=inputs=${audioLabels.length}:normalize=0[${aOut}]`);
  }
  if (aOut) {
    // A sound shorter than the timeline must not end the proxy: pad the mix to the draft's duration, so
    // -shortest stops at the video and the written file keeps the timeline's length.
    filterParts.push(`[${aOut}]apad=whole_dur=${round3(expectedDurationUs(draft) / US)}[apadded]`);
    aOut = "apadded";
  }

  // --- soft captions (optional): SRT input + mov_text stream ---
  let softCaptions: SoftCaptionsPlan | undefined;
  if (opts.softCaptions) {
    const cues = textSegments(draft).map(({ seg, text }) => ({
      startUs: seg.target_timerange.start,
      endUs: seg.target_timerange.start + seg.target_timerange.duration,
      text,
    }));
    if (cues.length === 0) {
      skipped.push({ segmentId: "captions", reason: "no text segments to mux as soft captions" });
    } else {
      const srtPath = srtPathFor(output);
      const inputIndex = inputs.length;
      inputs.push({ index: inputIndex, path: srtPath, kind: "subtitle" });
      inputArgs.push("-i", srtPath);
      softCaptions = { path: srtPath, srt: renderSrt(cues), cues: cues.length, inputIndex };
    }
  }

  const filterComplex = filterParts.join(";");
  const filterScript =
    filterComplex.length > FILTER_SCRIPT_THRESHOLD
      ? { path: filterScriptPathFor(output), content: filterComplex }
      : undefined;
  const quality =
    opts.videoBitrate !== undefined
      ? ({ mode: "bitrate", bitrate: opts.videoBitrate } as const)
      : ({ mode: "crf", crf: opts.crf ?? 28 } as const);
  const args = [
    "-y",
    ...inputArgs,
    ...(filterScript ? ["-filter_complex_script", filterScript.path] : ["-filter_complex", filterComplex]),
    "-map",
    `[${vOut}]`,
    ...(aOut ? ["-map", `[${aOut}]`] : []),
    ...(softCaptions ? ["-map", `${softCaptions.inputIndex}:0`] : []),
    "-c:v",
    codecs.video,
    ...(codecs.webm ? [] : ["-preset", "veryfast"]),
    ...(quality.mode === "bitrate"
      ? ["-b:v", quality.bitrate]
      : ["-crf", String(quality.crf), ...(codecs.webm ? ["-b:v", "0"] : [])]),
    "-pix_fmt",
    "yuv420p",
    ...(aOut ? ["-c:a", codecs.audio, "-b:a", "128k"] : ["-an"]),
    ...(softCaptions ? ["-c:s", codecs.subtitle, "-metadata:s:s:0", "language=und"] : ["-shortest"]),
    output,
  ];

  return {
    output,
    width,
    height,
    fps,
    inputs,
    filterComplex,
    args,
    videoSegments: videoLabels.length,
    audioSegments: audioLabels.length,
    textOverlays,
    overlaySegments,
    skipped,
    ...(softCaptions ? { softCaptions } : {}),
    ...(filterScript ? { filterScript } : {}),
    ...(opts.burnCaptions ? { caption_fonts: captionFonts } : {}),
    quality,
    fidelity: fidelityCensus(draft, opts, skipped),
  };
}

/** The refusal for filters a render chain needs but the ffmpeg build lacks;
 * `why` says which chain needs them and what skipping them would cost. */
function missingFiltersError(command: string, missing: readonly string[], why: string): Error {
  const list = missing.map((name) => `'${name}'`).join(", ");
  return new Error(
    `render: ffmpeg at '${command}' is missing the filter${missing.length > 1 ? "s" : ""} ${list}, ` +
      why +
      `Install a full ffmpeg build, or point --ffmpeg-cmd at one that has it ('${command} -hide_banner -filters' lists what's compiled in).`,
  );
}

const MINIMAL_BUILD_NOTE =
  "This is common on minimal/custom ffmpeg builds — e.g. Remotion's bundled compositor binary — that compile in only an explicit filter allowlist. ";

export function renderDraft(draft: Draft, filePath: string, opts: RenderOptions): RenderResult {
  const out = opts.out ?? join(draftProjectDir(filePath), "preview.mp4");
  const codecs = renderCodecs(out, opts.encoder);
  const capabilities = probeFfmpegCapabilities(opts.ffmpegCmd ?? "ffmpeg");
  if (!capabilities.available) {
    throw new Error(
      `render: ffmpeg is unavailable at '${opts.ffmpegCmd ?? "ffmpeg"}'. ` +
        "Install ffmpeg or pass --ffmpeg-cmd <path>.",
    );
  }
  const missingBaseFilters = BASE_CHAIN_FILTERS.filter((name) => !capabilities[name]);
  if (missingBaseFilters.length > 0) {
    throw missingFiltersError(
      opts.ffmpegCmd ?? "ffmpeg",
      missingBaseFilters,
      "which the base render chain applies to every segment unconditionally (not gated by any flag). " +
        MINIMAL_BUILD_NOTE,
    );
  }
  const missingAudioFilters = AUDIO_CHAIN_FILTERS.filter((name) => !capabilities[name]);
  if (missingAudioFilters.length > 0) {
    throw missingFiltersError(
      opts.ffmpegCmd ?? "ffmpeg",
      missingAudioFilters,
      "which the audio mix chain applies to every audio segment unconditionally (not gated by any flag). " +
        MINIMAL_BUILD_NOTE,
    );
  }
  if (opts.encoder || codecs.webm) {
    const { listed, encoders } = probeFfmpegEncoders(opts.ffmpegCmd ?? "ffmpeg");
    if (listed && !encoders.has(codecs.video)) {
      throw new Error(
        `render: ffmpeg at '${opts.ffmpegCmd ?? "ffmpeg"}' has no '${codecs.video}' encoder. ` +
          (codecs.webm
            ? "WebM needs a build with a VP8, VP9 or AV1 encoder. "
            : "Hardware encoders (h264_videotoolbox, h264_nvenc, h264_qsv, ...) exist only in builds compiled for them — ") +
          `'${opts.ffmpegCmd ?? "ffmpeg"} -hide_banner -encoders' lists what this build carries.` +
          (codecs.webm ? "" : " Omit --encoder to use libx264."),
      );
    }
    if (
      codecs.webm &&
      listed &&
      !encoders.has(codecs.audio) &&
      audioSegments(draft).some((seg) => {
        const path = findAudioPath(draft, seg.material_id);
        return !!path && existsSync(path);
      })
    )
      throw new Error(
        `render: ffmpeg at '${opts.ffmpegCmd ?? "ffmpeg"}' has no '${codecs.audio}' encoder, required for WebM audio. Nothing was rendered.`,
      );
  }
  const fallbackSkipped: Array<{ segmentId: string; reason: string }> = [];
  const effective = { ...opts, out, videoProbe: opts.videoProbe ?? collectVideoProbes(draft, opts.ffprobeCmd) };
  if (effective.burnCaptions && !capabilities.drawtext) {
    effective.burnCaptions = false;
    fallbackSkipped.push({ segmentId: "captions", reason: "ffmpeg lacks drawtext; caption burn disabled" });
  }
  if (effective.allVideoTracks && !capabilities.overlay) {
    effective.allVideoTracks = false;
    fallbackSkipped.push({ segmentId: "overlays", reason: "ffmpeg lacks overlay filter; extra video tracks disabled" });
  }
  if (effective.softCaptions) {
    // Same shape as the drawtext fallback: an optional extra is withheld with
    // a note rather than failing the render. Only a build that LISTS its
    // encoders and lacks mov_text is treated as lacking it.
    const { listed, encoders } = probeFfmpegEncoders(opts.ffmpegCmd ?? "ffmpeg");
    if (listed && !encoders.has(codecs.subtitle)) {
      effective.softCaptions = false;
      fallbackSkipped.push({
        segmentId: "captions",
        reason: `ffmpeg lacks the ${codecs.subtitle} encoder; soft captions disabled`,
      });
    }
  }
  // Each audio file is probed once: which stream plays and whether --audio-channel applies depend on what it holds.
  const audioPaths = [
    ...new Set(
      audioSegments(draft)
        .map((seg) => findAudioPath(draft, seg.material_id))
        .filter((path): path is string => !!path && existsSync(path)),
    ),
  ];
  effective.audioProbe = new Map(
    audioPaths.map((path) => [path, probeAudioStreams(path, opts.ffprobeCmd ?? "ffprobe")]),
  );
  const basePlan = buildRenderPlan(draft, effective);
  const plan = { ...basePlan, capabilities, skipped: [...basePlan.skipped, ...fallbackSkipped] };
  if (opts.strict) assertFaithful(plan.fidelity);

  // Speed/volume/fade filters are checked against the plan actually built:
  // a draft that never sets them must keep rendering on a build without them,
  // and one that does must fail here rather than silently lose the retiming.
  const usedFilters = new Set(filterNamesInGraph(plan.filterComplex));
  const missingConditional = AUDIO_CONDITIONAL_FILTERS.filter((name) => usedFilters.has(name) && !capabilities[name]);
  if (missingConditional.length > 0) {
    throw missingFiltersError(
      opts.ffmpegCmd ?? "ffmpeg",
      missingConditional,
      "which this draft's audio needs (atempo = speed retiming, volume = per-segment volume, afade = fades, " +
        "pan = --audio-channel). " +
        "Rendering without them would silently change the audio, so render refuses instead of degrading. ",
    );
  }

  if (opts.dryRun) {
    return { ...plan, ok: true, executed: false };
  }

  // One report per audio file: how many streams it has and which one plays. A file without the chosen stream among
  // several, or with no audio stream at all, is refused before ffmpeg runs.
  const audio_sources = audioPaths.map((path) => audioChoice(path, effective));
  for (const source of audio_sources) {
    if (source.streams === 0) {
      throw new Error(`render: ${source.path} has no audio stream. Nothing was rendered.`);
    }
    if (source.streams !== null && source.used >= source.streams) {
      throw new Error(
        `render: ${source.path} has ${source.streams} audio streams; --audio-track ${source.used} does not exist ` +
          "(streams count from 0). Nothing was rendered.",
      );
    }
  }

  // The SRT must exist before ffmpeg opens its inputs; it stays next to the
  // output afterwards (players auto-load a same-named .srt).
  if (plan.softCaptions) writeFileSync(plan.softCaptions.path, plan.softCaptions.srt, "utf-8");
  if (plan.filterScript) {
    try {
      writeFileSync(plan.filterScript.path, plan.filterScript.content, { encoding: "utf-8", flag: "wx" });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EEXIST") {
        throw new Error(
          `render: temporary filter script already exists at ${plan.filterScript.path}; ` +
            "remove or rename that file, or choose another --out path",
        );
      }
      throw error;
    }
  }

  const cmd = opts.ffmpegCmd ?? "ffmpeg";
  // --progress hands ffmpeg's stderr straight to the terminal. That is both the
  // live progress surface (a 600s render otherwise prints nothing at all, so a
  // working job and a hung one look identical) and the escape hatch for a
  // render whose output would outgrow RENDER_MAX_BUFFER, since inherited output
  // is never buffered by this process.
  const streamProgress = opts.progress === true;
  let r: ReturnType<typeof spawnSync>;
  try {
    r = spawnSync(cmd, plan.args, {
      encoding: "utf-8",
      timeout: RENDER_TIMEOUT_MS,
      maxBuffer: RENDER_MAX_BUFFER,
      ...(streamProgress ? { stdio: ["ignore", "pipe", "inherit"] } : {}),
    });
  } catch (e) {
    throw new Error(
      `render: ffmpeg is unavailable at '${cmd}'. Install ffmpeg (\`brew install ffmpeg\` / \`apt install ffmpeg\`) ` +
        `or pass --ffmpeg-cmd <path>. (${e instanceof Error ? e.message : String(e)})`,
    );
  } finally {
    if (plan.filterScript) {
      try {
        unlinkSync(plan.filterScript.path);
      } catch {
        /* ignore cleanup errors; ffmpeg's result remains the primary outcome */
      }
    }
  }
  if (r.error) {
    // spawnSync reports its own limits via r.error, not by throwing — a tripped
    // timeout/buffer means ffmpeg RAN, so "install ffmpeg" would be a lie.
    const code = (r.error as NodeJS.ErrnoException).code;
    if (code === "ETIMEDOUT") {
      throw new Error(
        `render: ffmpeg timed out after ${RENDER_TIMEOUT_MS / 1000}s writing ${plan.output}. ` +
          "Lower --scale, shorten the timeline, or drop --all-video-tracks.",
      );
    }
    if (code === "ENOBUFS") {
      throw new Error(
        `render: ffmpeg produced more output than the ${Math.round(RENDER_MAX_BUFFER / (1024 * 1024))} MiB buffer ` +
          `while writing ${plan.output}. The render itself was fine — only this process's capture overflowed. ` +
          "Re-run with --progress, which streams ffmpeg's output instead of buffering it.",
      );
    }
    throw new Error(
      `render: ffmpeg is unavailable at '${cmd}'. Install ffmpeg (\`brew install ffmpeg\` / \`apt install ffmpeg\`) ` +
        `or pass --ffmpeg-cmd <path>. (${code ?? r.error.message})`,
    );
  }
  if (r.status !== 0) {
    const stderr = typeof r.stderr === "string" ? r.stderr : "";
    const tail =
      stderr.slice(-600) || (streamProgress ? "(ffmpeg output was streamed above)" : `ffmpeg exited ${r.status}`);
    const hint = explainFfmpegFailure(stderr);
    throw new Error(
      `render: ffmpeg failed.\n${tail}\n` +
        (hint ? `${hint}\n` : "") +
        "Re-run with --dry-run to inspect the filter graph without executing.",
    );
  }
  const verification = probeRenderOutput(
    plan.output,
    plan.fidelity.expected_duration_us,
    plan.fps,
    opts.ffprobeCmd ?? "ffprobe",
  );
  // A file whose measured duration misses the draft's by more than a frame is not a faithful proxy. Where the proxy
  // cannot play the draft's whole length (gaps closed, picture ending with the last main-track clip), the file is held
  // to what the proxy plays instead: matching it is ok, falling short of it is a truncation like any other.
  let ok = !(verification.verified && verification.within_tolerance === false);
  const proxy = proxyLength(draft, plan.fidelity, verification.tolerance_us, {
    softCaptions: plan.softCaptions !== undefined,
    audio: plan.inputs.some((input) => input.kind === "audio"),
  });
  if (proxy) {
    if (verification.verified && verification.duration_us !== undefined) {
      const against = checkOutputDuration(verification.duration_us, proxy.duration_us, plan.fps);
      proxy.drift_us = against.drift_us;
      proxy.within_tolerance = against.within_tolerance;
      ok = against.within_tolerance === true;
    }
    verification.proxy = proxy;
  }
  return { ...plan, ok, executed: true, verification, audio_sources };
}
