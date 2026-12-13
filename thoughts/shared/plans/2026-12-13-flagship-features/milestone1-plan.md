---
date: 2026-12-13
topic: Flagship milestone 1, "MOD to Neo Geo, with a receipt" (feature A, Any Machine retarget planner)
status: draft, waiting for owner answers to "Questions for owner"
type: plan
parent: thoughts/shared/plans/2026-12-13-flagship-features/round2.md
phases: [P0 measure ADPCM-A music + sample budget, P1 planner core, P2 pitch baking + ADPCM-B + effect table, P3 lineage + entry point + report panel, P4 corpus check tool]
---

# Milestone 1: MOD to Neo Geo, with a receipt

Binding owner answers (round2.md "Owner answers"): the converted song is a NEW song linked to the
original by lineage; the planner is TypeScript pure functions on the song model; done = the report
lists every change AND the converted song exports 1:1 by the existing Neo Geo check table. Not
reopened here.

Finish line: a stock 4-channel MOD from `public/data/songs` converts in the app, plays on the C++
Furnace sequencer (non-silent), its .fur builds a Neo Geo ROM that passes `tools/neogeo-rom-check.ts`,
and the report names every dropped or changed item with a jump to the cell.

## What exists (reuse, do not rebuild)

| Need | Reuse | Where |
|------|-------|-------|
| MOD in | `parseMODFile` -> `TrackerSong` with Sampler instruments | `src/lib/import/formats/MODParser.ts:534` |
| Sample PCM out of a Sampler | `inst.sample.audioBuffer` is a 16-bit WAV; read with `readWavPcm16` | `src/lib/export/neogeo/neoGeoCompose.ts:379`; same buffer read in `src/lib/export/modExport.ts:55` |
| Trim / resample | `trimWithFade`, `resample` | `neoGeoCompose.ts:346`, `:355` |
| ADPCM voice shape | FurnaceOPNB instrument, `divInsType` 37 (A) / 38 (B), `userSample {data, rate, name}` | `neoGeoCompose.ts:29`, `src/types/instrument/furnace.ts:471`, test example `src/lib/export/__tests__/deriveFurnaceNative.test.ts:125` |
| Neo Geo voice test | `isNeoGeoInstrument` | `src/lib/export/FurnaceModuleExporter.ts:158` |
| 14-channel play layout (FM 4, SSG 3, ADPCM-A 6, ADPCM-B 1) and play gate | `NEO_GEO_CHANNELS`, `composedNeoGeoSequencerRoute`, `composedNeoGeoModuleSong`, `deriveComposedNeoGeo` | `src/engine/replayer/composedNeoGeo.ts:19`, `:45`, `:111`, `:128` |
| Song -> .fur -> parsed native (same path as a .fur import) | `deriveFurnaceNativeFromSong` | `src/lib/export/deriveFurnaceNative.ts:30` |
| .fur export of the live song | `exportFurnaceModuleFile` (drum kits expanded, lint) | `src/lib/export/moduleExportService.ts:111` |
| Drum kit split for nullsound | `expandNeoGeoDrumKits` | `neoGeoCompose.ts:230` |
| Per-channel effect rules | `neoChannelKind`, `neoGeoAllowedEffects` | `src/lib/export/neogeo/neoGeoChannelEffects.ts:8-39` |
| Role analysis (bass, lead, drums) | `analyzeSong(patterns, order, instruments)` | `src/bridge/analysis/songAnalyzer.ts:847` (reads timing via `startTiming()`: pass timing explicitly or accept the store read; decide in P1, see note) |
| Open an in-memory song through the one door | `openSong({ kind: 'song', name, song: () => SongToApply, source })` | `src/lib/song/openSong.ts:312`, `:395`; `SongSource` `src/lib/song/applySong.ts:53` |
| Song metadata saved in .dbx | `ProjectMetadata` (saved as `SongExport.metadata`) | `src/types/project.ts:64`; `src/lib/export/exporters.ts:286` |
| Export area of the hamburger menu | Export dialog, `native` mode block | `src/lib/export/ExportDialog.tsx:728`, `:1130`; handler `src/hooks/dialogs/useExportDialog.ts:800` |
| ROM build + 1:1 check | `.fur -> furtool/nsstool -> nullsound + V ROM -> MAME` vs Furnace CLI; resumable, `--only`, `--failed` | `tools/neogeo-rom-check.ts:1-40`, table `test-data/neogeo-rom-check.json` |
| Lineage | nothing exists (grep `lineage|convertedFrom|parentSong|remixOf` in `src`: no song-level hit) | new, P3 |

Facts found while mapping that change the round 2 plan:

1. **ADPCM-A is never measured for music.** All 8 rows of `test-data/neogeo-rom-check.json` cover only
   FM, SSG and ADPCM-B channels (no `A1`-`A6` key in any `byChannel`). The in-app lint calls ADPCM-A
   "reserved for sound effects" (`neoGeoCompose.ts:201`, `:282`; `neoGeoChannelEffects.ts:30`), a
   rule from the ArcadeGame build. The driver itself has an ADPCM-A music opcode
   (`third-party/ngdevkit/nullsound/nss-adpcm-a.s`, furtool `make_adpcm_a_instrument` at
   `third-party/ngdevkit/tools/furtool.py:781`), but `nss-adpcm-a.s` is not in the check harness's
   module list (`NGDK_SOUND`, `tools/neogeo-rom-check.ts:27`). P0 must prove ADPCM-A music before
   the planner relies on it.
2. **The app writes a .fur, not a ROM.** The ROM is built by the check harness (ArcadeGame copy +
   vendored ngdevkit + MAME). The owner's "run the ROM in an external emulator" uses the ROM the
   check tool builds (P4 keeps it on request).
3. **The planner targets the 14-channel layout**, not extended FM (17): that is the layout the play
   gate and `composedNeoGeoModuleSong` use, and `neoGeoExportLint` (`neoGeoCompose.ts:211`) is
   skipped for it. P1 adds a 14-channel lint call so the planner's own output is linted.
4. Only 30 `.mod` files live under `public/data/songs` (5 in `mod/`). The corpus is those, 4-channel
   ones first.

## Phase P0: measure ADPCM-A music and the sample budget (S, gate)

Question it answers: does a 14-channel YM2610 song with notes on ADPCM-A 1-6 survive
furtool -> nullsound -> MAME 1:1, and what are the sample count and V ROM byte limits?

- Files: `tools/neogeo-compose/` (add song `anymachine-adpcma`: 6 ADPCM-A drum hits, one melodic
  sample baked at 4 pitches, one ADPCM-B line), `tools/neogeo-rom-check.ts:27` (add `nss-adpcm-a.s`
  to `NGDK_SOUND` if the link needs it), `tools/neogeo-rom-check.ts:34-37` (add the song to `SONGS`),
  scoring already counts ADPCM-A starts (`:7`).
- Reused: the whole check harness; `NeoGeoSongBuilder` (`neoGeoCompose.ts:111`).
- New code: one compose song, one list entry. Limits read from furtool/nsstool source and the
  ArcadeGame V ROM size, written into this plan.
- Tests: the check row itself.
- Success: `nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/neogeo-rom-check.ts --only anymachine-adpcma`
  passes with `A1`-`A6` in `byChannel`, sample match 100. If it fails: stop, record the cause, answer
  question 1 below before P1.
- Ledger row: limits found (max ADPCM-A samples, V ROM bytes) with the check row as proof.

## Phase P1: target profile + planner core (M)

- New files (pure, no store imports except where noted):
  - `src/lib/anyMachine/targetProfile.ts`: `TargetProfile` type (voice classes, channel indices,
    volume range, pitch range, fixed-rate flag, sample budget, allowed effects per class). One
    value, `NEO_GEO_PROFILE`, built from `NEO_GEO_CHANNELS` and `neoGeoAllowedEffects`; budget numbers
    from P0. No second profile in this milestone.
  - `src/lib/anyMachine/planner.ts`: `planRetarget(song, profile) -> { song: SongToApply-shaped
    TrackerSong, report: ReportLine[] }`, stages analyse, allocate, translate drums, emit.
    `ReportLine = { rule, channel, pattern, row, what }` (round 2 shape).
  - Analyse: `analyzeSong` roles per instrument; per channel note count, slide/vibrato count
    (effects 1xx/2xx/3xx/4xx), distinct (instrument, note) pairs.
  - Allocate: 4 MOD channels -> voice classes. Drums/one-shots -> ADPCM-A (one channel per source
    channel, so no merges for 4-channel MODs). Merge rules exist only as a refusal line
    ("channels exceed voices") in this milestone.
  - Translate drums: Sampler WAV -> `readWavPcm16` -> `trimWithFade` -> `resample` to the ADPCM-A
    rate (18500 Hz, as the existing tests use) -> FurnaceOPNB `divInsType` 37 instrument.
  - Emit: patterns in the 14-channel layout, clock effects (Bxx, Dxx, Fxx, E6x, EEx) kept, song
    name `"<source> (Neo Geo)"`.
- Edit: `src/lib/export/neogeo/neoGeoCompose.ts:211` only if P0 proved ADPCM-A music: allow the
  14-channel layout through lint with ADPCM-A permitted (the "reserved" rule stays for the
  ArcadeGame SFX build, chosen by a lint option, not a fork of the lint).
- Note on `analyzeSong`: if `startTiming()` reads a store, pass speed/BPM from the source song via a
  new optional argument rather than copying the analyser.
- Tests: `src/lib/anyMachine/__tests__/planner.test.ts`: a real MOD from `public/data/songs/mod/`
  through `parseMODFile` -> `planRetarget`; asserts every output instrument passes
  `isNeoGeoInstrument`, `composedNeoGeoSequencerRoute(result)` is true, `deriveComposedNeoGeo` gives
  no warnings, and every source note is either placed or named by a report line (count both from
  the patterns, not from the report).
- Success: `npm run type-check`; that one test file at `nice -n 19 npx vitest run <file> --maxWorkers=2`.

## Phase P2: pitch baking, ADPCM-B, effect table (M)

- `planner.ts` additions:
  - ADPCM-B: the channel with the most slides/vibrato goes to ADPCM-B (`divInsType` 38), pitch free.
  - Pitch baking: every other melodic sample is baked once per distinct note the song plays on it
    (`resample` by the note ratio from the MOD rate, C-2 = period 428, skill format-pitch-octave),
    each bake one ADPCM-A instrument; cells get the baked instrument. Over the P0 budget: refuse
    with the count (question 2).
  - Effect table in `targetProfile.ts`: per voice class supported / dropped, from
    `neoGeoAllowedEffects`; anything else dropped with a report line. No approximations yet.
  - MOD volume column / Cxx -> channel volume in the class range (FM 127, SSG 15, A 31, B 255,
    `neoGeoCompose.ts:32`).
- Tests: extend `planner.test.ts`: a MOD with slides lands that channel on ADPCM-B; a melodic
  sample on 5 notes yields 5 baked instruments; an unsupported effect yields exactly one report line
  per cell.
- Success: type-check; that test file.

## Phase P3: lineage, entry point, report panel (M)

- `src/types/project.ts:64`: add `lineage?: { convertedFrom: { name: string; hash: string };
  target: 'neogeo'; at: string }` to `ProjectMetadata`. Optional field, old .dbx files load
  unchanged, so no localStorage schema bump (check `src/lib/persistence/migrations/` at edit time:
  bump only if metadata is validated against a fixed key list).
- Hash: SHA-1 of the source file bytes if kept, else of the serialised source song; reuse an
  existing hash helper (grep `sha1|crypto.subtle.digest` in `src/lib` first).
- Entry point (one, owner rule "no duplicate UI controls"): in the Export dialog native block
  (`src/lib/export/ExportDialog.tsx:1130`), a `<CustomSelect>` "Target machine" with "This song's
  format" (today's behaviour) and "Neo Geo (convert)". Choosing Neo Geo runs `planRetarget`, opens
  the result through `openSong({ kind: 'song', ... })` (`src/lib/song/openSong.ts:312`) with a new
  `SongSource` value `'retarget'` (`src/lib/song/applySong.ts:53`), writes `lineage`, then shows the
  report. Handler logic lives in `src/hooks/dialogs/useExportDialog.ts` next to
  `handleExportNative` (`:800`), the dialog only renders.
- Report panel: new `src/components/anyMachine/RetargetReport.tsx`, a plain list (rule, channel,
  pattern, row, what); click moves the cursor with the existing cursor action (reuse what MCP
  `move_cursor` calls). Tokens and DS components only (`Button`, `Modal`), labels in full words.
  Report kept in a small store slice so it survives closing the dialog.
- Tests: `RetargetReport` click calls the cursor action with pattern/row/channel; lineage survives a
  .dbx export -> import round trip (`exporters.ts` path).
- Success: type-check; those tests; full wiring walk (menu -> handler -> planner -> openSong ->
  report -> cursor).

## Phase P4: corpus check tool (S-M)

- New `tools/any-machine-neogeo-check.ts`, same shape as `tools/nes-rom-check.ts` (resumable by input
  hash, `--only <name>`, `--failed`, `nice -n 19`). Per MOD: parse, `planRetarget`, refusal or
  report count, `deriveComposedNeoGeo` without warnings, write the .fur, hand it to the
  `neogeo-rom-check` pipeline (factor its per-song runner into an exported function in the same
  file rather than copying it; add a `fur` path entry per song), record verdict.
  `--keep-rom <dir>` copies the built ROM out of the harness for the owner test.
- Table: `test-data/any-machine-neogeo-check.json`: `planned`, `reportLines`, `refused`, `romBuilt`,
  `romCheckPass`, plus the ROM check's own match fields.
- "Result plays (non-silent)" is measured offline from the Furnace CLI render of the same .fur the
  ROM check already runs (non-zero peak), not in a browser.
- Corpus: the 4-channel `.mod` files under `public/data/songs` (up to 20; owner may veto, none asked).
- Success: every corpus row either passes or is refused with a count; zero rows with an unreported
  change (P1 test rule applied per row).

## Owner test (LOCAL, after P3; ROM part after P4)

LOCAL, `http://localhost:5174/?quiet` (dev stack `npm run dev:fullstack`).
1. Load `public/data/songs/mod/world class dub.mod` (drop it on the page).
2. Hamburger menu -> Export -> Native -> Target machine "Neo Geo (convert)".
3. PASS: a new song "world class dub (Neo Geo)" opens; Play sounds like the MOD on Neo Geo voices;
   the report lists changes; clicking a line jumps the cursor to that cell; Song info shows
   "converted from world class dub.mod, target Neo Geo".
4. ROM: `nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/any-machine-neogeo-check.ts --only "world class dub" --keep-rom <dir>`,
   open the ROM in MAME (`neogeo`). PASS: music plays as in the app; the table row says `romCheckPass: true`.

## Questions for owner

1. **ADPCM-A may carry music in a converted song?** (P0 measures whether the driver can.)
   - Yes, Any Machine output uses all 6 ADPCM-A voices for drums and baked samples (Recommended):
     MOD drums and samples survive; a game that plays this song has no free ADPCM-A voice for sound
     effects while it plays, and the ArcadeGame "reserved for effects" lint stays only for that build.
   - No, ADPCM-A stays reserved: drums go to ADPCM-B (one voice) and SSG noise; the game keeps its
     effects, but most MOD drums and every melodic sample beyond one are lost.
2. **A song whose samples exceed the Neo Geo sample ROM?**
   - Refuse with the count and the instruments to blame; the user trims by hand (Recommended):
     honest, nothing silent; dense MODs will not convert until edited.
   - Auto-reduce (lower sample rate, then drop the least-used baked pitches), each step a report line:
     every MOD converts; quality drops without the user choosing where.
3. **Where does the original song go when the converted one opens?** (The editor holds one song.)
   - Auto-save the original to the project library first, then open the converted song; lineage
     names it (Recommended): one click, nothing lost, adds a library entry per conversion.
   - Download the converted song as a .dbx and keep the original open: no library entries, but the
     user must open the file to hear the result.

## Owner answers (2026-12-13)

1. ADPCM-A may carry music: yes, all 6 voices. The lint rule "reserved for sound effects" must not block a retargeted song; a converted song leaves no free ADPCM-A voice for game sound effects, and the report says so.
2. Samples exceed the sample ROM: refuse the conversion. The report names the total size, the ROM limit and the instruments that cause the overflow. No automatic rate reduction.
3. Original song: auto-save the original to the project library first, then open the converted song (SongSource 'retarget', lineage points at the saved original).
