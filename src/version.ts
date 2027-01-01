import type { Draft } from "./draft.js";

export type AppSource = "cc" | "lv" | "unknown";

/** Evidence labels, aligned with the taxonomy in docs/version-support.md. */
export type SupportEvidence = "fixture-tested" | "synthetic-tested" | "reported" | "expected-compatible" | "none";

export interface VersionInfo {
  app: "CapCut" | "JianYing" | "unknown";
  app_source: AppSource;
  /** The app version the project was made with (`platform`). */
  app_version: string | null;
  /** Newest version among `platform` and `last_modified_platform` of every readable copy: what `support` and the write
   * guard judge. */
  effective_app_version: string | null;
  os: string | null;
  schema: {
    /** Which mask material array variant(s) hold entries: `mask` = legacy
     * `masks[]`, `common_mask` = the CapCut-verified array this CLI writes,
     * `common_masks` = JianYing 9.6+; `both` = more than one variant is
     * populated (the app reads only one — consolidate with `migrate`). */
    mask_field: "mask" | "common_mask" | "common_masks" | "both" | "none";
    has_text_ranges: boolean;
    has_audio_fades: boolean;
    new_version_field: unknown;
    last_modified_platform: unknown;
    /** Top-level `version` schema integer, when present (the field real
     * app-created drafts carry; CLI-created drafts legitimately lack it). */
    schema_int: number | null;
  };
  support: {
    status: "supported" | "untested" | "known-broken";
    notes: string[];
    /** How the status claim is backed — see docs/version-support.md. */
    evidence: SupportEvidence;
    /** True when a detected version/schema marker is newer than anything this
     * CLI has evidence for. */
    beyond_known_range: boolean;
    /** What saveDraft would do on a write: ok, warn (write + stderr WARNING),
     * or refuse (needs --force-write). */
    write_guard: "ok" | "warn" | "refuse";
  };
}

interface VersionRegistryEntry {
  range: string;
  /** Newest version generation there is any evidence for. Effective versions
   * beyond it refuse at write time (null = no ceiling knowledge). */
  ceiling: string | null;
  /** Versions the CLI round-trips with a committed fixture or a reproducible
   * report, each carrying its honest evidence label. */
  supported: Array<{ version: string; evidence: SupportEvidence; source?: string }>;
  /** Schema inspection suggests compatibility; no committed fixture. */
  expected_compatible: string[];
  /** First version the CLI writes only with a warning: its projects are known from app-saved copies alone. */
  write_unverified_from?: string;
  /** Builds with a report that stops short of a round trip with this CLI, so untested: what it found, what is missing. */
  reported_untested: Array<{ version: string; source: string; finding: string; missing: string }>;
  /** Structured known-broken boundaries: any version >= min matches. */
  broken: Array<{ min: string; reason: string }>;
}

const SUPPORTED_APP_VERSIONS: Record<AppSource, VersionRegistryEntry> = {
  cc: {
    range: "6.x — 9.x; 10.0 and 10.1 with a warning",
    ceiling: "10.1.99",
    // #252: app-saved 10.0.0 and 10.1.0 projects are plaintext with the same schema integer and file layout as 9.x,
    // but nobody has reported the app opening a 10.x project after a tool wrote to it.
    write_unverified_from: "10.0",
    supported: [
      { version: "6.2.8", evidence: "fixture-tested" },
      // Committed synthetic fixture (test/fixtures/capcut-8.7-windows). A real
      // app-created bundle is still wanted before this moves to fixture-tested.
      { version: "8.7.0", evidence: "synthetic-tested" },
      // Reported round trips, no committed app-created bundle yet: Windows 9.5.0.4050 and macOS 9.5.0.
      { version: "9.5.0", evidence: "reported", source: "https://github.com/renezander030/capcut-cli/issues/50" },
    ],
    expected_compatible: ["6.5.0", "7.0.0", "8.0.0", "9.0.0"],
    reported_untested: [
      {
        version: "9.8.0",
        source: "https://github.com/renezander030/capcut-cli/pull/178",
        finding: "a compiled draft is reported to open",
        missing: "no round trip (edit, save, reopen) is reported",
      },
      {
        version: "9.9.0",
        source: "https://github.com/renezander030/capcut-cli/issues/191",
        finding:
          "edits written by another tool into every timeline copy are reported to survive save and reopen (macOS)",
        missing: "no round trip with this CLI is reported",
      },
      ...["10.0.0", "10.1.0"].map((version) => ({
        version,
        source: "https://github.com/renezander030/capcut-cli/issues/252",
        finding: "app-saved projects are reported as plaintext with the 9.x schema integer and file layout (Windows)",
        missing: "no tool-written project is reported to open",
      })),
    ],
    broken: [],
  },
  lv: {
    range: "5.9.x (auto-update destroys pinning — see docs/version-support.md)",
    ceiling: "5.99",
    supported: [{ version: "5.9.0", evidence: "reported" }],
    expected_compatible: [],
    reported_untested: [],
    broken: [{ min: "6.0", reason: "encrypted draft_content.json era — see `capcut decrypt`" }],
  },
  unknown: {
    range: "unknown",
    ceiling: null,
    supported: [],
    expected_compatible: [],
    reported_untested: [],
    broken: [],
  },
};

/**
 * Where a version sits against its app's registry entry: the first
 * known-broken boundary it reaches (any version >= `min`), and whether it is
 * newer than the evidence ceiling. The one place these two registry rules are
 * read, so the write guard and the `capcut version` assessment cannot drift.
 */
function registryVerdict(
  registry: VersionRegistryEntry,
  version: string | null,
): { broken: VersionRegistryEntry["broken"][number] | undefined; beyondCeiling: boolean } {
  if (version === null) return { broken: undefined, beyondCeiling: false };
  return {
    broken: registry.broken.find((entry) => atLeast(version, entry.min)),
    beyondCeiling: registry.ceiling !== null && !atLeast(registry.ceiling, version),
  };
}

// Highest top-level `version` schema integer observed in any real draft corpus
// (constant across all known CapCut 8.x fixtures). Evidence level: reported —
// the observing fixtures are not committed in this repo. A larger value means
// a schema generation nothing here has evidence for.
export const KNOWN_SCHEMA_INT_MAX = 360000;

export function versionTuple(version: string | null): number[] {
  return (version ?? "")
    .split(".")
    .map((part) => Number.parseInt(part, 10))
    .filter(Number.isFinite);
}

export function atLeast(version: string | null, wanted: string): boolean {
  const a = versionTuple(version);
  const b = versionTuple(wanted);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return true;
}

/**
 * Whether a version string carries a pre-release marker — `9.2.8-beta4` and
 * `8.4.0-beta6` are both real CapCut builds seen on issue #50 — as opposed to a
 * plain numeric release like `8.5.0`.
 *
 * `versionTuple` parses per dot-segment with `parseInt`, so `8.5.0-beta1` yields
 * `[8, 5, 0]` and compares *equal* to the 8.5.0 release. `atLeast` keeps that
 * numeric behaviour deliberately: for a hazard gate it is the safe direction, so
 * a beta still trips a known-broken range instead of slipping under it.
 *
 * It is the wrong direction for a gate that *grants* reassurance, which is what
 * issue #102 is about — a pre-release would inherit an evidence-derived promise
 * ("the app regenerates the nested document from the root file, so your edit
 * survives") drawn from a release build it may not resemble. Callers on that
 * side require a release build via this predicate, so a pre-release resolves
 * toward caution in both directions rather than only the convenient one.
 */
export function isPreRelease(version: string | null): boolean {
  if (version === null) return false;
  const trimmed = version.trim();
  // Anything that does not start with a digit is not a version string we can
  // reason about; absence of a marker is reported rather than a guess.
  if (!/^\d/.test(trimmed)) return false;
  return !/^\d+(?:\.\d+)*$/.test(trimmed);
}

/** Top-level `version` integer: absent in CLI-created and both committed
 * fixtures, so absence is normal and never penalized. */
function schemaInt(draft: Draft): number | null {
  const raw = (draft as Record<string, unknown>).version;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export interface WriteSafety {
  action: "ok" | "warn" | "refuse";
  /** Human sentences, one per trigger; ends with the fixture-collection CTA
   * whenever action is not "ok". */
  reasons: string[];
  detected: {
    app_source: AppSource;
    app_version: string | null;
    /** The newest version that may belong to the app the draft names. */
    own_version: string | null;
    schema_int: number | null;
    beyond_known_range: boolean;
  };
}

const APP_NAMES = { cc: "CapCut", lv: "JianYing" } as const;

const FIXTURE_ASK =
  "If this project opens fine in your app, run `capcut fixture <project> --out <dir>` to build a redacted bundle " +
  "and attach it to an issue so this version can move to fixture-tested";
const FIXTURE_CTA = `${FIXTURE_ASK}; or pass --force-write to write anyway.`;

/** The newest version markers a set of drafts carries: what the write guard judges. */
export interface VersionEvidence {
  /** Newest version that may be CapCut's or JianYing's. An unrecognized app's version only when there is no other. */
  app_version: string | null;
  /** Newest version per app that wrote it, since each app numbers its versions separately. `unnamed` has no app name. */
  by_source: { cc: string | null; lv: string | null; unnamed: string | null; unrecognized: string | null };
  /** App names in the markers that are neither CapCut's nor JianYing's. */
  unrecognized_apps: string[];
  /** Newest version the written copies were made with, whatever app they name. */
  made_version: string | null;
  schema_int: number | null;
}

type MarkerSource = keyof VersionEvidence["by_source"];

function appSource(value: unknown): AppSource {
  return value === "cc" || value === "lv" ? value : "unknown";
}

function markerSource(value: unknown): MarkerSource {
  if (value === "cc" || value === "lv") return value;
  return value === undefined || value === null || value === "" ? "unnamed" : "unrecognized";
}

function newestVersion(versions: unknown[]): string | null {
  const usable = versions.filter(
    (value): value is string => typeof value === "string" && versionTuple(value).length > 0,
  );
  return usable.sort((a, b) => (atLeast(a, b) ? -1 : 1))[0] ?? null;
}

/** The app name and version a draft was made with, and those of its last save. */
function versionMarkers(draft: Draft): Array<{ app: unknown; version: unknown }> {
  const made = draft.platform as { app_source?: unknown; app_version?: unknown } | null | undefined;
  const saved = (draft as Record<string, unknown>).last_modified_platform as typeof made;
  return [
    { app: made?.app_source, version: made?.app_version },
    { app: saved?.app_source ?? made?.app_source, version: saved?.app_version },
  ];
}

/**
 * Newest app version and schema integer across `drafts`. Each draft counts with
 * the version it was made with (`platform`) and the one that saved it last
 * (`last_modified_platform`), so one copy saved by a newer app is enough.
 * `known` adds evidence gathered earlier.
 */
export function newestVersionEvidence(drafts: Draft[], known: Partial<VersionEvidence> | null = null): VersionEvidence {
  const markers = drafts.flatMap(versionMarkers);
  const newestOf = (source: MarkerSource): string | null =>
    newestVersion([
      ...markers.filter((marker) => markerSource(marker.app) === source).map((marker) => marker.version),
      known?.by_source?.[source],
    ]);
  const by_source = {
    cc: newestOf("cc"),
    lv: newestOf("lv"),
    unnamed: newestOf("unnamed"),
    unrecognized: newestOf("unrecognized"),
  };
  const names = markers.filter((marker) => markerSource(marker.app) === "unrecognized").map(({ app }) => String(app));
  const schemas = [...drafts.map(schemaInt), known?.schema_int ?? null].filter(
    (value): value is number => value !== null,
  );
  return {
    app_version: newestVersion([by_source.cc, by_source.lv, by_source.unnamed]) ?? by_source.unrecognized,
    by_source,
    unrecognized_apps: [...new Set([...names, ...(known?.unrecognized_apps ?? [])])],
    made_version: known?.made_version ?? null,
    schema_int: schemas.length > 0 ? Math.max(...schemas) : null,
  };
}

/** Newest version in `evidence` that may belong to the app `source` names; without a known app, the newest of all. */
function ownVersion(source: AppSource, evidence: VersionEvidence): string | null {
  if (source === "unknown") return evidence.app_version;
  return newestVersion([evidence.by_source[source], evidence.by_source.unnamed]);
}

/** The newest version one draft carries of the app it names. */
export function ownAppVersion(draft: Draft): string | null {
  return ownVersion(appSource(draft.platform?.app_source), newestVersionEvidence([draft]));
}

/**
 * Write-time version boundary (mined pain: NEW app builds reject tool-written
 * drafts as "content corrupted" / 内容已损坏, and no version marker was checked
 * at write time). Refuses when the draft's detected version or schema
 * generation is beyond the registry's evidence or known-broken; warns on
 * versions known only from app-saved projects, on unrecognized-but-marked
 * sources and on old schema generations. Markerless drafts (`capcut create`
 * output has no platform and no top-level `version`) never trigger — every marker is optional.
 *
 * `evidence` is the newest version and schema integer across every readable
 * copy in the project (`DraftStore.evidence`), so one copy saved by a newer app
 * build trips the guard too. Pass null when no store has been discovered
 * (single-draft assessment).
 */
export function assessWriteSafety(draft: Draft, evidence: VersionEvidence | null): WriteSafety {
  const rawSource = draft.platform?.app_source;
  const app_source = appSource(rawSource);
  // The draft counts too, not only the copies on disk: a command may have just restamped it.
  const newest = newestVersionEvidence([draft], evidence);
  const { app_version, by_source, schema_int } = newest;
  const own_schema = schemaInt(draft);
  const own_version = ownVersion(app_source, newest);

  // Each app's newest version is judged by that app's own registry entry. A
  // version without an app name counts for the app this draft names.
  const judged = (["cc", "lv"] as const).flatMap((source) => {
    const version = source === app_source ? own_version : by_source[source];
    if (version === null) return [];
    const registry = SUPPORTED_APP_VERSIONS[source];
    return [{ name: APP_NAMES[source], version, registry, ...registryVerdict(registry, version) }];
  });
  const broken = judged.find((entry) => entry.broken);
  const beyond = judged.find((entry) => entry.beyondCeiling);
  const beyond_known_range = beyond !== undefined || (schema_int !== null && schema_int > KNOWN_SCHEMA_INT_MAX);
  const detected = { app_source, app_version, own_version, schema_int, beyond_known_range };

  if (broken?.broken) {
    return {
      action: "refuse",
      reasons: [
        `${broken.name} ${broken.version} is known-broken (>= ${broken.broken.min}: ${broken.broken.reason}). ` +
          'A plaintext write may be ignored or shown as corrupted ("内容已损坏") by the app. See docs/version-support.md.',
        FIXTURE_CTA,
      ],
      detected,
    };
  }
  if (beyond) {
    return {
      action: "refuse",
      reasons: [
        `${beyond.name} ${beyond.version} is newer than any version this CLI has evidence for ` +
          `(supported range ${beyond.registry.range}): nobody has reported this version opening a project after a tool wrote to it.`,
        "To test it, make a scratch project in the app and close the app. Edit the project once with --force-write, then " +
          "run `capcut sync-timelines <project> --nested --apply`. Open it in the app, save and reopen. Then attach " +
          "`capcut fixture <project> --out <dir>` and what you saw to an issue.",
      ],
      detected,
    };
  }
  // Another app's version says nothing certain about this app. Two of them
  // still refuse above the versions written without a warning: the one a
  // written copy was made with, and this draft's own last save.
  if (app_source !== "unknown") {
    const registry = SUPPORTED_APP_VERSIONS[app_source];
    const version = newestVersion([evidence?.made_version, ...versionMarkers(draft).map((marker) => marker.version)]);
    const limit = registry.write_unverified_from;
    const verdict = registryVerdict(registry, version);
    if (
      verdict.broken ||
      verdict.beyondCeiling ||
      (limit && version !== null && !(own_version !== null && atLeast(own_version, version)) && atLeast(version, limit))
    ) {
      return {
        action: "refuse",
        reasons: [
          `A copy of this ${APP_NAMES[app_source]} project carries version ${version} of another app, above the versions ` +
            `this CLI writes for ${APP_NAMES[app_source]} (supported range ${registry.range}).`,
          FIXTURE_CTA,
        ],
        detected: { ...detected, beyond_known_range: true },
      };
    }
  }
  if (schema_int !== null && schema_int > KNOWN_SCHEMA_INT_MAX) {
    return {
      action: "refuse",
      reasons: [
        `Draft schema integer ${schema_int} is newer than the newest known generation (${KNOWN_SCHEMA_INT_MAX}), ` +
          "so a round-trip through this CLI is unverified and the app may reject the written draft.",
        FIXTURE_CTA,
      ],
      detected,
    };
  }

  const reasons: string[] = [];
  const unrecognized =
    app_source === "unknown" && rawSource !== undefined && (app_version !== null || schema_int !== null)
      ? [...new Set([String(rawSource), ...newest.unrecognized_apps])]
      : newest.unrecognized_apps;
  if (unrecognized.length > 0) {
    const names = unrecognized.map((name) => `"${name}"`).join(", ");
    reasons.push(`Unrecognized app source ${names} — proceeding, but round-trip is unverified.`);
  } else if (app_source === "unknown" && app_version !== null) {
    // Markerless canonical (no `platform` block at all) whose effective app
    // version comes from `last_modified_platform` or a newer readable sibling:
    // an app build wrote part of this store, so a silent overwrite would hide
    // that. (A markerless draft with no version marker anywhere stays silent —
    // that is exactly what `capcut create` emits.)
    reasons.push(
      `Draft has no app-source marker but carries app version ${app_version} ` +
        "(from last_modified_platform or a sibling file) — proceeding, but round-trip is unverified.",
    );
  }
  if (own_schema !== null && own_schema < KNOWN_SCHEMA_INT_MAX) {
    reasons.push(`Older schema generation ${own_schema} — round-trip untested.`);
  }
  const unverified = judged.find(
    ({ registry, version }) => registry.write_unverified_from && atLeast(version, registry.write_unverified_from),
  );
  if (unverified) {
    reasons.push(
      `${unverified.name} ${unverified.version}: projects from this version are readable here, but no tool-written one is reported to open ` +
        "in the app yet. The content from before this write is kept: `capcut restore <project>` brings it back. If the " +
        "project has a Timelines/ folder, run `capcut sync-timelines <project> --nested --apply` after a write or a restore.",
    );
  }
  if (reasons.length > 0) {
    return { action: "warn", reasons: [...reasons, `${FIXTURE_ASK}.`], detected };
  }
  return { action: "ok", reasons: [], detected };
}

/** `evidence` covers the other copies in the project; without it the draft is judged alone. */
export function detectVersion(draft: Draft, evidence: VersionEvidence | null = null): VersionInfo {
  const platform = draft.platform;
  const app_source: AppSource = platform?.app_source === "cc" ? "cc" : platform?.app_source === "lv" ? "lv" : "unknown";
  const app = app_source === "cc" ? "CapCut" : app_source === "lv" ? "JianYing" : "unknown";
  const app_version = platform?.app_version ?? null;
  const os = platform?.os ?? null;

  const mask_field = detectMaskField(draft);
  const has_text_ranges = detectTextRanges(draft);
  const has_audio_fades = Array.isArray((draft.materials as Record<string, unknown>).audio_fades);
  const new_version_field = (draft as Record<string, unknown>).new_version ?? null;
  const last_modified_platform = (draft as Record<string, unknown>).last_modified_platform ?? null;
  const schema_int = schemaInt(draft);

  // Write-guard preview, so
  // `capcut version` answers "will a write be allowed?" without attempting one.
  const safety = assessWriteSafety(draft, evidence);
  const effective_app_version = safety.detected.app_version;
  const own_version = safety.detected.own_version;

  const support = assessSupport(app_source, own_version);
  if (mask_field === "common_masks") {
    support.notes.push(
      "Draft uses `common_masks` (JianYing 9.6+ era) — `mask` follows the populated variant, so new masks land there too",
    );
  }
  if (mask_field === "both") {
    support.notes.push(
      "Mask materials are split across variant arrays (`masks`/`common_mask`/`common_masks`) — the app reads only " +
        "one; consolidate with `capcut migrate --from <ver> --to <ver>` (lint reports which arrays are populated)",
    );
  }
  if (isPreRelease(own_version)) {
    // Surface the marker the version comparison drops, so a bug report carries
    // the distinction instead of it being flattened before anyone reads it (#102).
    support.notes.push(
      `${own_version} is a pre-release build — version comparisons treat it as ${versionTuple(own_version).join(".")}, ` +
        "and guidance derived from release-build evidence is withheld rather than extended to it",
    );
  }
  if (app_source === "lv" && own_version && !own_version.startsWith("5.9")) {
    // Never downgrade a structured known-broken verdict to untested.
    if (support.status !== "known-broken") support.status = "untested";
    support.notes.push(`JianYing ${own_version} is post-5.9 — likely encrypted; pinning to 5.9 strongly recommended`);
    if (atLeast(own_version, "11.0")) {
      // Reported: a new plaintext draft written by a tool opens in 11.4 and 11.8, and the app encrypts it on save.
      support.notes.push(
        `JianYing ${own_version} is write-only for tools: a new plaintext draft opens and the app encrypts it on save ` +
          "(https://github.com/YeJe-cpu/easy-jianying/issues/1, https://github.com/GuanYixuan/pyJianYingDraft/issues/198); " +
          "an existing 11.x draft cannot be read or edited here because it is encrypted",
      );
    }
  }

  for (const reason of safety.reasons) support.notes.push(reason);

  return {
    app,
    app_source,
    app_version,
    effective_app_version,
    os,
    schema: { mask_field, has_text_ranges, has_audio_fades, new_version_field, last_modified_platform, schema_int },
    support: {
      status: support.status,
      notes: support.notes,
      evidence: support.evidence,
      beyond_known_range: safety.detected.beyond_known_range,
      write_guard: safety.action,
    },
  };
}

function detectMaskField(draft: Draft): VersionInfo["schema"]["mask_field"] {
  const mats = draft.materials as Record<string, unknown>;
  const populated = (key: string) => Array.isArray(mats[key]) && (mats[key] as unknown[]).length > 0;
  const present: Array<VersionInfo["schema"]["mask_field"]> = [];
  if (populated("masks")) present.push("mask");
  if (populated("common_mask")) present.push("common_mask");
  if (populated("common_masks")) present.push("common_masks");
  if (present.length > 1) return "both";
  return present[0] ?? "none";
}

function detectTextRanges(draft: Draft): boolean {
  for (const mat of draft.materials.texts ?? []) {
    if (typeof mat.content !== "string") continue;
    try {
      const parsed = JSON.parse(mat.content) as { styles?: unknown[] };
      if (Array.isArray(parsed.styles) && parsed.styles.length > 1) return true;
    } catch {
      /* not parseable, skip */
    }
  }
  return false;
}

function assessSupport(
  app_source: AppSource,
  app_version: string | null,
): { status: VersionInfo["support"]["status"]; notes: string[]; evidence: SupportEvidence } {
  const notes: string[] = [];
  const matrix = SUPPORTED_APP_VERSIONS[app_source];
  notes.push(
    `${app_source === "cc" ? "CapCut" : app_source === "lv" ? "JianYing" : "Unknown app"} supported range: ${matrix.range}`,
  );
  if (!app_version) {
    return {
      status: "untested",
      evidence: "none",
      notes: [...notes, "No `platform.app_version` field — cannot assess compatibility"],
    };
  }
  const verdict = registryVerdict(matrix, app_version);
  const brokenMatch = verdict.broken;
  if (brokenMatch) {
    notes.push(`Version ${app_version} listed as known-broken (>= ${brokenMatch.min}: ${brokenMatch.reason})`);
    return { status: "known-broken", evidence: "reported", notes };
  }
  const supportedMatch = matrix.supported.find((entry) => entry.version === app_version);
  if (supportedMatch) {
    if (supportedMatch.source) {
      notes.push(`Version ${app_version} is ${supportedMatch.evidence}: ${supportedMatch.source}`);
    }
    return { status: "supported", evidence: supportedMatch.evidence, notes };
  }
  const reportedMatch = matrix.reported_untested.find((entry) => entry.version === app_version);
  if (reportedMatch) {
    notes.push(
      `Version ${app_version}: ${reportedMatch.finding} (${reportedMatch.source}); ${reportedMatch.missing}, so it is ` +
        "not called supported",
    );
    return { status: "untested", evidence: "reported", notes };
  }
  if (matrix.expected_compatible.includes(app_version)) {
    notes.push(
      `Version ${app_version} is expected-compatible (schema inspection only; no committed fixture — see docs/version-support.md)`,
    );
    return { status: "untested", evidence: "expected-compatible", notes };
  }
  if (verdict.beyondCeiling) {
    notes.push(
      `Version ${app_version} is beyond the known range (${matrix.range}) — no evidence this CLI can round-trip it`,
    );
    return { status: "untested", evidence: "none", notes };
  }
  notes.push(
    `Version ${app_version} not in the evidence-backed list (${matrix.supported.map((entry) => entry.version).join(", ") || "none yet"}) — may work`,
  );
  return { status: "untested", evidence: "none", notes };
}
