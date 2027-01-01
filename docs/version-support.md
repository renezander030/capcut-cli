# Version support matrix

CapCut and JianYing evolve an undocumented on-disk schema. This matrix deliberately separates fixture-backed evidence from compatibility expectations.

Run `capcut version <project>` for schema flags and `capcut diagnose <project> -H` for canonical-file selection, timeline divergence, and editor-process safety. `capcut diagnose <project> --bundle support.json` creates a redacted report suitable for an issue.

## Evidence levels

- **fixture-tested** — committed fixture exercised by automated tests.
- **synthetic-tested** — a minimal version/OS shape exercises an observed storage or schema behavior; still needs a real app-created bundle.
- **reported** — behavior comes from a reproducible user report but is not yet represented by a sanitized real fixture.
- **expected-compatible** — schema inspection suggests compatibility; not a claim of testing in the desktop app.
- **known-broken** — the CLI detects the incompatibility and reports a workaround or refusal.

## CapCut (`platform.app_source == "cc"`)

| Version | Evidence | Status | Notes |
|---|---|---|---|
| 6.2.8 | fixture-tested | supported | Canonical fixture in `test/draft_content.json`; full command suite. |
| 6.5–8.0 | expected-compatible | unverified | No committed app-created fixtures. Enum/schema changes appear additive. |
| 7.9 / 8.9 (International, macOS) | reported | one field measured | A scan of 38 app-authored drafts on one machine established that `materials.texts[].content` → `styles[].range` holds UTF-16 code units, not UTF-16LE bytes: 211 text materials in code units, none in bytes ([#85](https://github.com/renezander030/capcut-cli/issues/85)). That settled a real writer bug, fixed in 0.19.1. It is a measurement of one field, not a suite run — no sanitized app-created folder from either version is committed yet, so these versions stay off "fixture-tested". |
| 8.4.0 (International, macOS) | reported | root → nested on first open | A draft created from a copy of a real 8.4 project (`init --template`), edited on the root files only, opened with every segment intact; the app then created `Timelines/project.json` and `Timelines/<id>/` itself from the root documents ([#50](https://github.com/renezander030/capcut-cli/issues/50), IrizaD, 2026-08-31). The bundled 6.5.0 template's draft was refused on the same build (see the 8.7 row). This is the materialisation direction v0.23's seeding relies on: a seeded draft ships no `Timelines/` and lets the app build it. |
| 8.7.0 Windows, existing active timeline | fixture-tested storage selection; patched desktop round-trip pending | active document → root mirrors | The app-authored fixture from [#50](https://github.com/renezander030/capcut-cli/issues/50#issuecomment-5954728670), fpisasale / Spirito Digitale, 2026-10-02, is committed under `test/fixtures/capcut-8.7-windows-active/`. A valid active pointer selects the nested document; ordinary writes synchronize only that timeline and the root mirrors. Other timelines are preserved. The reporter observed nested content winning on open and close on 8.7.0.3685; a patched app round-trip remains pending. This evidence is specific to this storage shape and OS; the version-only registry retains its narrower existing evidence label. |
| 8.7 Windows | reported + synthetic-tested + one real round-trip (negative with the bundled template, positive with a captured one) | adapter shipped; seed from the store | Issue #35 reports that `draft_content.json` edits may be ignored in favour of `template-2.tmp` / `draft_meta_info.json`. v0.11 discovers nested/string JSON timeline envelopes, selects modern storage, synchronizes every readable target, and provides `diagnose --bundle` and `fixture --out` (one-command sanitized bundle). v0.13 adds `sync-timelines` to reconcile an already-drifted mirror (plan by default, `--apply` to write); `diagnose` names it as the remedy. **Real validation ([#111](https://github.com/renezander030/capcut-cli/issues/111), 2026-09-10):** every draft built from the bundled 6.5.0 template — `quickstart` included — was refused by a real 8.7.0 Windows install as "from an unusual path"; `register --materials`, `relink` and `sync-timelines` changed nothing, because the cause is the template's stale markers (#67), not the path. Compiled against a template captured from the installed app, the same pipeline round-tripped on 9.3.0 (open, edit, save, close, reopen — edit persisted). v0.23 makes that the default: `init` / `quickstart` / `compile` seed new drafts from the store's newest app-authored project, and `migrate --from-store` restamps drafts already built. A reporter-provided real folder is still required before marking this fixture-tested. |
| 9.2.8-beta4 (International, macOS) | reported | nested document authoritative — artifact pending | On this build the app reads `Timelines/<main_timeline_id>/draft_info.json`; the root `draft_info.json` / `template-2.tmp` are legacy mirrors, so a root-only write is a silent no-op from the app's point of view ([#50](https://github.com/renezander030/capcut-cli/issues/50), k12ktv, 2026-08-23). `sync-timelines --nested --apply` is the opt-in repair for a project whose nested document exists; automatic canonical selection stays gated on verified fixtures; `--active-timeline` explicitly selects a validated pointer on an unverified build, refusing conflicting selected documents. Note that `init --template <app project>` used to copy the donor's `Timelines/` too, which is exactly how the report's new draft opened with the donor's empty timeline — v0.23 never carries `Timelines/` over. |
| 9.3.0 (International, macOS) | reported | opens tool-built drafts seeded from a real project | The #111 reporter's real round-trip (above), and the shell-first recipe published at [zxypro1/capcut-shell-inject](https://github.com/zxypro1/capcut-shell-inject) (2026-09-11): create an empty project in the app, quit, write into that folder with this CLI, then `sync-timelines --nested --apply` and `register --materials --apply`. `--template auto` (the v0.23 default) seeds a new project from app-authored settings. `compile --into` instead fills an existing empty app-created project while keeping its identity and shared store registration; nested projects also need `--active-timeline`. The new opt-in paths have automated safety coverage, with desktop round-trip acceptance still pending. Also on 9.3.0: a video material's blank `local_material_id` leaves the clip unresolvable with no in-app repair ([JmsLdrn/capcut-mcp#1](https://github.com/JmsLdrn/capcut-mcp/issues/1)); v0.23 links it at add time and `lint --fix` repairs existing drafts (`media-unlinked`). |
| 9.5.0 (Windows and macOS) | reported | supported | Windows 9.5.0.4050: a root-only write on a fresh app-created project is read on reopen; macOS 9.5.0: an info-primary project round-trips ([#50](https://github.com/renezander030/capcut-cli/issues/50), 12 and 16 Oct). No sanitized app-created bundle is committed yet, so this stays `reported`. |
| 9.8.0 (Windows) | reported: opens | untested | A compiled example draft opens in 9.8.0.4213 ([PR #178](https://github.com/renezander030/capcut-cli/pull/178), 17 Nov). No round trip (edit, save, reopen) is reported and no bundle is committed, so `capcut version` reports `untested` with this link. |
| 9.9.0 (International, macOS) | reported | untested | Edits written by another tool into all four timeline copies (`draft_info.json`, `template-2.tmp` and both under `Timelines/<main_timeline_id>/`) opened, stayed editable and survived save and reopen ([#191](https://github.com/renezander030/capcut-cli/issues/191), 3 Dec). The reporter also saw a project duplicated in the app keep its source's `main_timeline_id`, and writes work with a `draft.extra` file left untouched. No round trip with this CLI is reported and no bundle is committed, so `capcut version` reports `untested` with this link. |
| 9.x (other builds) | expected-compatible | unverified | `common_masks` may coexist with legacy mask fields. Use `version`, `diagnose`, and `migrate`; do not treat this row as desktop-app verification. |
| 10.0 and 10.1 (International) | reported: storage | untested, writes with a warning | App-saved 10.0.0 and 10.1.0.4336 projects on Windows are plaintext, keep the schema integer 360000 and use the 9.x file layout: `draft_content.json` and `template-2.tmp` at the root and under `Timelines/<main_timeline_id>/`, byte-identical after an app save ([#252](https://github.com/renezander030/capcut-cli/issues/252), 31 Dec). That was read-only inspection: no tool-written 10.x project is reported to open in the app, and nothing is reported for macOS. **Writing to 10.0 and 10.1 is unproven.** Mutating commands write and print a warning, and every write keeps the content from before it (`.bak`, and the last 20 writes for `restore --step N`). Edit commands and `restore` write the root files; `sync-timelines --nested --apply` brings the nested copies in line with them. A round trip (scratch project, one edit, sync, open, save, reopen) and its `capcut fixture` bundle are wanted. |
| 10.2 and later | none | write-guarded | No report exists for CapCut. The nearest one is about JianYing: 10.3 on macOS called a tool-written draft corrupted ("内容已损坏"; [pyJianYingDraft#177](https://github.com/GuanYixuan/pyJianYingDraft/issues/177)). Mutating commands refuse without `--force-write`. Fixture wanted — see the write guard section below. |

There is no blanket “6.x–9.x tested” claim. Only versions with committed fixtures receive that label. The `capcut version` registry mirrors this table: 6.2.8 reports `fixture-tested`, 8.7.0 `synthetic-tested`, 9.5.0 `supported` + `reported` with its evidence link, 9.8.0, 9.9.0, 10.0.0 and 10.1.0 `untested` + `reported` with their links, and 6.5.0/7.0.0/8.0.0/9.0.0 report `untested` + `expected-compatible` rather than a tested claim.

## JianYing (`platform.app_source == "lv"`)

| Version | Evidence | Status | Notes |
|---|---|---|---|
| 5.9.x | community-reported | expected-compatible | Last widely used plaintext line; no sanitized app-created fixture is currently committed. |
| 6.0+ | reported | known-broken for encrypted files | `capcut decrypt` detects encryption and explains the workaround; it does not decrypt the file. Plaintext/exported variants can still be inspected normally, but the write guard refuses mutating writes even on plaintext variants without `--force-write` — the 6.0+ app is the encrypted-draft era and a plaintext write may be ignored or shown as corrupted. |
| 9.0.0 (Windows) | reported; storage shape fixture-backed | tool-written plaintext primary accepted on open; the app encrypts the legacy mirrors on close | A draft written by this CLI was closed and opened in 剪映专业版 9.0.0 on Windows (10.0.19045): the added text segment was present and editable. The capture after that open is committed as `test/fixtures/jianying-9-0-0-windows/` — plaintext `draft_info.json` (the primary, carrying `platform.app_version` 9.0.0 / `app_source` `lv`), with `draft_content.json`, `template-2.tmp` and `draft_meta_info.json`, plus a materialised `Timelines/` layout, rewritten by the app into encrypted blobs. The CLI keeps reading the project through the plaintext primary and never writes into those mirrors. Two more observations from the same build: an app-authored project here is a plaintext `draft_content.json` with **no** `draft_info.json`/`template-2.tmp` at all — so "the primary has been `draft_info.json` since 6.0" (the 11.4.0 row below) does not hold for this build; and a segment written by the app can carry a `target_timerange` with no `start` and no `speed`. The write guard stays as the 6.0+ row describes until a second build confirms the round-trip. |
| 11.4.0 (macOS) | reported | plaintext drafts accepted on open — generation is not blocked | A plaintext `draft_info.json` written by a tool is opened, upgraded to the encrypted format in place, and completed with `Timelines/` and a cover by the app itself; the engine probes plaintext vs cipher per file (`DraftIO::getUriCipherTypeStatically`) and the primary file name has been `draft_info.json` since 6.0 — a `draft_content.json` dropped into the folder is what produces "草稿内容已损坏" ([pyJianYingDraft#198](https://github.com/GuanYixuan/pyJianYingDraft/issues/198), 2026-09-10). So encryption limits *reading* an app-authored draft, not writing a new one; the write guard above stays conservative until a fixture from such a build is committed (`--force-write` writes). Media under `~/Desktop`, `~/Documents` or `~/Downloads` triggers a "no access permission" relink prompt on this build (macOS TCC) — `lint` names it and `lint --fix` stages the file into the draft. |
| 11.8 (macOS) | reported | write-only for tools | A new plaintext draft generated by a tool opens and plays in 剪映 11.8.13539 on Apple Silicon; the app encrypts it in place on save, after which it can no longer be read here ([easy-jianying#1](https://github.com/YeJe-cpu/easy-jianying/issues/1), 19 Nov). So for 11.x the working route is writing a new draft; reading or editing an existing 11.x draft is not possible without decryption, which this CLI does not do. `capcut version` names this for 11.x drafts. |

## v0.11 storage and write safety

`capcut-cli` inspects these files in a project directory:

1. `draft_content.json`
2. `draft_info.json`
3. `draft_meta_info.json`
4. `template-2.tmp`

It recognizes a timeline at the root or inside a shallow object/string JSON envelope. For CapCut 8.7+, readable `template-2.tmp` / `draft_meta_info.json` timelines take precedence; older versions retain the content/info preference. Every readable timeline target is synchronized by one atomic save.

Writes use same-directory temporary files, fsync, and rename. Before committing, the CLI refuses if a target changed since it was loaded. Managed CapCut/JianYing draft paths are also protected while the desktop editor is detected. `--force-write` is an explicit override, not a default recovery path.

## Write-time version guard

Every mutating command (the `saveDraft` path, plus `sync-timelines --apply`, which writes mirrors directly) assesses the draft's version markers before writing. It reads `platform.app_version`, `last_modified_platform.app_version` and the schema integer of every readable copy, at the project root and under `Timelines/`. Each copy is judged by the app that saved it. A version without an app name counts for the app the main copy names. One copy saved by a newer app build trips the guard wherever it sits. First matching row wins; a missing or unparseable marker simply never triggers its row:

| Condition | Action |
|---|---|
| JianYing effective version >= 6.0 (encrypted-draft era) | refuse |
| CapCut effective version beyond the known range (> 10.1) | refuse |
| CapCut or JianYing project with a root copy made in another app, or a main copy last saved by one, at a version above the range written without a warning | refuse |
| Top-level `version` schema integer > 360000 in any copy | refuse |
| Unrecognized `app_source` in any copy — or no `app_source` at all while an effective app version within the known range arrives via `last_modified_platform` or a sibling file | warn, then write |
| Top-level `version` schema integer older than 360000 | warn, then write |
| CapCut effective version 10.0 or 10.1 (app-saved projects inspected, no round trip reported) | warn, then write |
| Everything else — including markerless CLI-created drafts | write normally |

The schema-integer boundary (360000) is the constant observed across all known real CapCut 8.x fixtures in a sanitized reference corpus. Evidence level: **reported** — those fixtures are not committed in this repo, so a larger value only means "a generation nothing here has evidence for", not a verified incompatibility.

`--force-write` overrides a refusal, but the WARNING still lands on stderr so a forced write is never silent. `--dry-run` never blocks (it writes nothing) and still prints the WARNING. Refusal messages end with a fixture-collection call to action: if the project opens fine in your app, `capcut fixture <project> --out <dir>` builds a redacted bundle that can move the version to fixture-tested. `restore` and read-only commands are never gated — restoring a backup is the escape hatch, not the hazard. The guard invents no version markers: `capcut create` output stays markerless and is never stamped with a `platform` or `version` field.

## App auto-upgrade tripwire

The guard above answers "is this version beyond the evidence?". A different failure precedes it: the app updates itself, rewrites the drafts it opens, and nothing in a pipeline says so until writes start behaving differently (GuanYixuan/pyJianYingDraft#115, #178). For that, the CLI remembers the last version evidence it saw per draft store — the same effective tuple the guard detects (effective app version, app source, top-level schema integer) — and compares on every mutating write:

- The state lives in the CLI's own config area: `~/.config/capcut-cli/app-versions.json` (`XDG_CONFIG_HOME` respected, `CAPCUT_CLI_APP_VERSIONS` overrides the path). Nothing is ever written into a draft; written drafts stay byte-identical.
- First sighting of a store records silently. When the evidence later differs, the mutating command prints a stderr `WARNING` naming old -> new (e.g. `app version 8.7.0 -> 10.5.0`) and its JSON result gains an `app_version_drift` field (`store_dir`, `from` with its `seen_at`, `to`, `changes`), then updates the record.
- **Warn only — the tripwire never refuses.** Refusals stay with the write-time version guard; a drift within the supported range (say 6.2.8 -> 8.7.0) warns and writes, a drift beyond it warns *and* the guard refuses as before.
- `capcut version <project>` reports `app_version_drift` read-only (it never updates the record, so the drift stays visible until the next mutating write acknowledges it). `capcut doctor` re-inspects every tracked store and reports drift as a warn-level `app-upgrade` check.
- A corrupt state file reads as empty with a `WARNING` and the next mutating write rebuilds it — the same robustness rule as the `user-enums.json` catalogue. Markerless CLI-created drafts carry no evidence and are never tracked.

## Pinning app updates

The tripwire tells you an upgrade happened; it cannot prevent one. Neither CapCut nor JianYing documents a supported, permanent way to opt out of application updates, so this section deliberately sticks to conservative measures that hold regardless of app build. The registry note for JianYing ("auto-update destroys pinning") is exactly this problem: a pinned 5.9.x install that updates itself enters the encrypted-draft era and plaintext tooling stops round-tripping.

What holds on both OSes:

- **Keep the installer of the version you validated.** Once the vendor moves on, old installers are hard to obtain from official channels; archiving the exact build you tested is the only pin that survives everything.
- **Back up the draft store before the first launch after any update.** An updated app can migrate a draft in place when it opens it; once migrated, older tooling may no longer round-trip the file. Copy the whole `com.lveditor.draft` folder while the app is closed — the same folders `doctor` checks.
- **Let the tripwire and guard see writes early.** Run `capcut version <project>` / `capcut doctor` after any suspected update, and treat a drift WARNING on a pipeline write as the signal to stop and validate before bulk operations.
- **Run bulk pipelines against a copy of the store** rather than the live one, so an app that upgraded mid-run has nothing to migrate underneath you.

Windows:

- The draft store is `%LOCALAPPDATA%\CapCut\User Data\Projects\com.lveditor.draft` (JianYing: `%LOCALAPPDATA%\JianyingPro\...`); that folder — not the app installation — is what your pipelines depend on, and what to snapshot before letting an update touch it.
- The app manages its own updates; we know of no documented setting that permanently disables them. Community threads suggest firewall rules against the updater — that approach is unsupported, build-specific, and can break sign-in or effect downloads, so this document does not recommend a specific rule.

macOS:

- The draft store is `~/Movies/CapCut/User Data/Projects/com.lveditor.draft` (JianYing: `~/Movies/JianyingPro/...`).
- If the app came from the **Mac App Store**, updates follow the App Store's own automatic-update setting (App Store → Settings → Automatic Updates). Disabling that prevents unattended upgrades — updates then only apply when you choose to install them. This is standard App Store behaviour, not a CapCut feature.
- If the app was downloaded directly from the vendor, it manages its own updates like the Windows build, and the same conservative advice applies: archive the installer, back up the store, verify with `capcut version` before writing.

## Schema feature detection

`capcut version` reports `app_version`, the version the project was made with, and `effective_app_version`, the newest version that saved any of its copies. Support status and the write guard follow the second. It also reports:

| Flag | Meaning |
|---|---|
| `mask_field` | Legacy `mask`, newer `common_masks`, both, or neither. |
| `has_text_ranges` | At least one text material contains multi-style ranges. |
| `has_audio_fades` | `materials.audio_fades[]` exists. |
| `new_version_field` | Top-level `new_version`, when present. |
| `last_modified_platform` | Cross-platform modification marker, when present. |

## Reporting a broken version

1. Close CapCut/JianYing.
2. Run `capcut diagnose <project> --bundle support.json`.
3. Run `capcut version <project>`.
4. Open an issue with app version, OS, exact command, JSON error, and `support.json`.
5. If possible, attach a sanitized project folder. Run `capcut fixture <project> --out <dir>` with a new or empty directory outside the source project to build one automatically: it copies only the timeline JSON (no media), redacts user home paths and emails, and writes a README plus a diagnose report. Occupied destinations and output symlinks are refused; generation failures leave no partial bundle. Add `--anonymize` when the draft itself is confidential: media file names become `media-001.<ext>`, folder names on media and project paths `folder-001`, the project name `project`, and every text is replaced with placeholders of the same length and script, so the bundle shows the structure without the work. Review the files before sharing.

A version moves to **fixture-tested** only after the sanitized fixture and regression test are committed.
