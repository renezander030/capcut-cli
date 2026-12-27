// `quickstart` — the one-command path from "I have a file" to "an editable
// draft CapCut will open." It composes the primitives the individual commands
// already use (initDraft + addVideo/addAudio/addText + lintDraft +
// diagnoseDraftStore) so a first-time user does not have to chain five commands
// and guess the open-in-CapCut step. Issue context: the repo has 50+ commands;
// the missing utility was first-run friction, not another feature.

import { existsSync } from "node:fs";
import { basename } from "node:path";
import { readSubtitleCues } from "./bom.js";
import { setTextRanges } from "./decorators.js";
import { isDryRun, loadDraft, saveDraft } from "./draft.js";
import { addAudio, addText, addVideo, type CanvasConfig, initDraft, type TemplateReport } from "./factory.js";
import { lintDraft, summarize } from "./lint.js";
import { probeMedia } from "./probe.js";
import { diagnoseDraftStore } from "./store.js";
import { atLeast } from "./version.js";

// Fallback when ffprobe is unavailable or the input has no readable duration.
// A first draft only needs to be *editable*; the user trims to taste in CapCut.
export const QUICKSTART_FALLBACK_DURATION_US = 5_000_000; // 5s
const DEFAULT_WIDTH = 1920;
const DEFAULT_HEIGHT = 1080;

export interface QuickstartOptions {
  name: string;
  templateDir: string;
  draftsDir: string;
  video?: string;
  audio?: string;
  srt?: string;
  encoding?: string;
  ffprobeCmd?: string;
  now?: number;
  /** Canvas override from --ratio / --width / --height (factory.resolveCanvas); template canvas when absent. */
  canvas?: CanvasConfig;
  /** Store seeding mode handed to initDraft (see InitOptions.seed). */
  seed?: "auto" | "always" | "off";
}

export interface QuickstartStep {
  step: string;
  ok: boolean;
  detail: string;
}

export interface QuickstartResult {
  ok: boolean;
  name: string;
  draft_path: string;
  file_path: string;
  registered: boolean;
  canvas: CanvasConfig | null;
  /** Where the draft's skeleton came from (the store's newest project, or a template directory). */
  template: TemplateReport;
  added: { video: boolean; audio: boolean; captions: number };
  steps: QuickstartStep[];
  lint: { errors: number; warnings: number; info: number; total: number };
  store: { canonical: string; version: string | null; modern_storage: boolean; next_actions: string[] };
  open_hint: string[];
}

function probedDuration(path: string, ffprobeCmd?: string): number {
  const probe = probeMedia(path, ffprobeCmd ?? "ffprobe");
  if (probe?.durationUs && probe.durationUs > 0) return probe.durationUs;
  return QUICKSTART_FALLBACK_DURATION_US;
}

/**
 * Create a minimal editable draft from a single video, audio, and/or SRT input,
 * verify it with the same lint the `lint` command runs, inspect its storage
 * layout the way `diagnose` does, and return an explicit "open in CapCut" hint.
 *
 * Pure orchestration of exported primitives — no new draft-mutation logic — so
 * its output stays identical to running the commands by hand.
 */
export function runQuickstart(opts: QuickstartOptions): QuickstartResult {
  if (!opts.video && !opts.audio && !opts.srt) {
    throw new Error("quickstart needs at least one input: --video, --audio, or --srt.");
  }
  for (const [flag, p] of [
    ["--video", opts.video],
    ["--audio", opts.audio],
    ["--srt", opts.srt],
  ] as const) {
    if (p && !existsSync(p)) throw new Error(`Input for ${flag} not found: ${p}`);
  }
  // Read and check the subtitles before anything is created, with the same strict UTF-8 reader as import-srt.
  const cues = opts.srt ? readSubtitleCues(opts.srt, opts.encoding) : [];
  if (opts.srt && cues.length === 0) throw new Error(`SRT produced 0 cues: ${opts.srt}`);

  const steps: QuickstartStep[] = [];

  const init = initDraft({
    name: opts.name,
    templateDir: opts.templateDir,
    draftsDir: opts.draftsDir,
    now: opts.now,
    canvas: opts.canvas,
    seed: opts.seed,
  });
  const canvasNote = init.canvas ? ` Canvas ${init.canvas.width}x${init.canvas.height} (${init.canvas.ratio}).` : "";
  const seedNote =
    init.template.source === "store"
      ? ` Skeleton seeded from the store's CapCut ${init.template.app_version} project (${init.template.path}).`
      : "";
  const templateNote = seedNote + (init.template.warning ? ` ${init.template.warning}` : "");
  const dryRun = isDryRun();
  const created = dryRun ? "Draft would be created" : "Draft created";
  steps.push({
    step: "create",
    ok: true,
    detail:
      (init.registered
        ? `${created} and registered in CapCut's project index.`
        : `${created} (could not update root_meta_info.json — may not be listed).`) +
      canvasNote +
      templateNote,
  });

  const { draft, filePath } = dryRun ? init : loadDraft(init.draftPath);

  const added = { video: false, audio: false, captions: 0 };
  const inputs = new Map<string, string>();

  if (opts.video) {
    const probe = probeMedia(opts.video, opts.ffprobeCmd ?? "ffprobe");
    const duration = probe?.durationUs && probe.durationUs > 0 ? probe.durationUs : QUICKSTART_FALLBACK_DURATION_US;
    const video = addVideo(draft, filePath, {
      path: opts.video,
      start: 0,
      duration,
      width: probe?.width ?? DEFAULT_WIDTH,
      height: probe?.height ?? DEFAULT_HEIGHT,
    });
    added.video = true;
    inputs.set(video.materialId, opts.video);
    steps.push({
      step: "add-video",
      ok: true,
      detail:
        (probe?.durationUs
          ? `Added video (${(duration / 1_000_000).toFixed(2)}s, ${probe.width ?? DEFAULT_WIDTH}x${probe.height ?? DEFAULT_HEIGHT}).`
          : `Added video (no readable duration — used ${(duration / 1_000_000).toFixed(0)}s placeholder; trim in CapCut).`) +
        (video.registered ? " Registered in draft_materials." : ""),
    });
  }

  if (opts.audio) {
    const duration = probedDuration(opts.audio, opts.ffprobeCmd);
    const audio = addAudio(draft, filePath, { path: opts.audio, start: 0, duration });
    added.audio = true;
    inputs.set(audio.materialId, opts.audio);
    steps.push({
      step: "add-audio",
      ok: true,
      detail:
        `Added audio (${(duration / 1_000_000).toFixed(2)}s).` +
        (audio.registered ? " Registered in draft_materials." : ""),
    });
  }

  if (opts.srt) {
    for (const cue of cues) {
      const added = addText(draft, filePath, { text: cue.text, start: cue.startUs, duration: cue.endUs - cue.startUs });
      if (cue.spans?.length) setTextRanges(draft, added.segmentId, cue.spans);
    }
    added.captions = cues.length;
    steps.push({ step: "import-srt", ok: true, detail: `Added ${cues.length} caption segment(s).` });
  }

  saveDraft(filePath, draft);

  if (dryRun) {
    // Lint opens the media, and a dry run copied none: check the input files.
    for (const material of [...(draft.materials.videos ?? []), ...(draft.materials.audios ?? [])])
      material.path = inputs.get(material.id) ?? material.path;
  }
  const issues = lintDraft(draft);
  const lint = summarize(issues);
  steps.push({
    step: "lint",
    ok: lint.errors === 0,
    detail:
      lint.errors === 0 ? `Clean (${lint.warnings} warning(s)).` : `${lint.errors} error(s) — see \`capcut lint\`.`,
  });

  const version = draft.platform?.app_version ?? null;
  const store = dryRun
    ? { canonical: basename(filePath), version, modern_storage: atLeast(version, "8.7"), next_actions: [] }
    : diagnoseDraftStore(init.draftPath);

  const open_hint = dryRun
    ? [`Dry run — nothing was written. Run again without --dry-run to create ${init.draftPath}.`]
    : buildOpenHint(opts.name, init.draftPath, init.registered, store.modern_storage, store.next_actions);

  return {
    ok: lint.errors === 0,
    name: opts.name,
    draft_path: init.draftPath,
    file_path: filePath,
    registered: init.registered,
    canvas: init.canvas,
    template: init.template,
    added,
    steps,
    lint,
    store: {
      canonical: store.canonical,
      version: store.version,
      modern_storage: store.modern_storage,
      next_actions: store.next_actions,
    },
    open_hint,
  };
}

function buildOpenHint(
  name: string,
  draftPath: string,
  registered: boolean,
  modernStorage: boolean,
  nextActions: string[],
): string[] {
  const hint: string[] = [`Draft folder: ${draftPath}`];
  if (registered) {
    hint.push(`Restart CapCut — your project "${name}" is now in the project list. Open it and edit.`);
  } else {
    hint.push(
      `CapCut may not list this draft automatically. Open CapCut, then drag the folder above into your Projects directory and restart.`,
    );
  }
  if (modernStorage) {
    hint.push("Detected CapCut >= 8.7 storage layout; the CLI wrote the modern timeline files for this version.");
  }
  // Surface diagnose's actionable warnings (e.g. editor running) without dumping the full report.
  for (const action of nextActions) {
    if (!action.startsWith("Storage targets are readable")) hint.push(action);
  }
  return hint;
}
