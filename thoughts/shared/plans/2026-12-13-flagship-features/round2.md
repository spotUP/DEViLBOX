---
date: 2026-12-13
topic: Flagship features that make DEViLBOX unique (round 2)
status: draft, waiting for owner answers to the six questions at the end
type: plan
---

# Flagship features, round 2

Round 1: `thoughts/shared/plans/2026-12-13-flagship-features/round1.md`. Its "Owner answers (2026-12-13)" are treated as decisions here and are not reopened:
all three audiences, composition first, the full living file, song pages with credits and a remix chain on the existing accounts (no live rooms, compos or voting), rules do the core of Any Machine and AI only explains, free plus donations, and the agent picks the first Any Machine target by driver completeness.

Sizes used below: S = up to 1 day of agent work, M = 2 to 4 days, L = 1 to 2 weeks, XL = 3 weeks or more.

"Unverified" marks a claim taken from round 1 or from reading a header, not re-checked at line level in this round.

## The one-line product

DEViLBOX is the tracker where music moves: between machines (Any Machine), through time (Living .dbx), between songs (Instrument Harvest) and between people (Song Pages). Renoise has none of the four, and none of them can be copied without the format readers, WASM engines and ROM writers DEViLBOX already owns.

## 1. Final flagship set

| # | Feature | Round 1 ideas it absorbs | One sentence |
|---|---------|--------------------------|--------------|
| A | Any Machine | 1 | Pick a target machine; a rules-based planner rewrites the song for that chip, says what it dropped and why, plays it, and writes the ROM. |
| B | Living .dbx | 2, plus the "takes" and "lineage" ideas that needed it | The file is an append-only journal: every edit, every performance take, every branch, and where the song came from. |
| C | Instrument Harvest and Chip Microscope | 3 and 4 | See what a chip voice is doing register by register, then lift any instrument out of any song into your library with its credit attached. |
| D | Song Pages | the credits and remix-chain part of 6 and 7 | A permanent page per published song: player, credits, lineage tree, "Remix this" button. |

Dropped or merged, with the reason:

- Live rooms, compos, voting: owner answer 4.
- Any paid tier, storage quotas sold as upgrades, paid cloud renders: owner answer 6. Consequence for design: server cost per song must stay small (see risks in B and D).
- AI as a generator or as the converter in Any Machine: owner answer 5. AI stays as one optional "explain this report" helper (phase A5).
- Round 1 idea 5 (the demoscene-only tool) and ideas 10 to 12 (high risk): not in the set. Demoscene users are served by A (ROM and executable targets) and D (credits, lineage). Unverified: the exact titles of ideas 5 and 9 to 12 were not re-read in this round.
- Performance takes are not a separate feature; they are journal entries in B.
- Remix lineage is one data model owned by B and displayed by D. It is not built twice.

## 2. Features in detail

### A. Any Machine

**User stories**

- Chip musician: "I load a 4-channel MOD I like, choose Neo Geo, and get an editable Neo Geo song in the pattern editor with a list of the six things that changed. I fix two by hand and export the ROM."
- Demoscene: "I compose freely, then check per target what survives, before I commit to a platform for the release."
- Modern producer: "I write with any synth, press one button, and hear my track as a real console would play it; the report teaches me why the pad became an arpeggio."

**The architecture fact that shapes everything**

Every ROM route gates on the song being in the Furnace model with the right chip (`furnaceNative.chipIds`), and rebuilds its input through `liveFurnaceModule()` (`src/lib/export/liveFurModule.ts:27`). Source: `thoughts/shared/research/2026-12-12-rom-export-gaps.md`. So Any Machine is not a new exporter and not a new player. It is one new stage:

```
any TrackerSong  ->  RETARGET PLANNER (new)  ->  composed single-chip song
                                                   |-> plays through the C++ Furnace sequencer (exists)
                                                   |-> ROM writer for that chip (exists)
```

This respects the owner rules already on file: playback stays in vendored WASM engines, ROM export stays "song data for a real driver", no register-stream capture.

**What exists (evidence)**

- Composed-song writer: `exportFurnaceModule` at `src/lib/export/FurnaceModuleExporter.ts:666`; `FurnaceModuleSong` at `:107` with an optional `chip` field; absent chip means Neo Geo YM2610 (`NEO_GEO_SYNTH_TYPE` at `:102`).
- Composed song to the C++ sequencer: `deriveFurnaceNativeFromSong` at `src/lib/export/deriveFurnaceNative.ts:30` (writes a module, parses it back, same path as a real .fur import).
- Chips a composed song may target: `WRITABLE_CHIPS` at `src/lib/export/furnaceChipSpec.ts:28-35`: YM2612, YM2151, NES, AY, SN76489, PC Engine, Game Boy; Neo Geo is the exporter default. SNES and C64 are not in this table.
- Neo Geo compose helpers: `src/lib/export/neogeo/neoGeoCompose.ts`: `NeoGeoSongBuilder` `:111`, `neoGeoExportLint` `:210`, `expandNeoGeoDrumKits` `:230`, `lintNeoGeoSong` `:269`, `adpcmBSampleBytes` `:328`, `trimWithFade` `:346`, `resample` `:355`, `readWavPcm16` `:379`.
- Play gate for a song composed in-app on Neo Geo: `src/engine/replayer/composedNeoGeo.ts` (14 channels: FM 4, SSG 3, ADPCM-A 6, ADPCM-B 1).
- Export routing: `src/lib/export/nativeExportRouter.ts`: `exportNativeSong` `:116`, `nativeExportAvailable` `:209`, `selectNativeExporter` `:706`.
- Role analysis to drive channel allocation: `src/bridge/analysis/` (`songAnalyzer.ts`, `channelEvidence.ts`, `ChannelAudioClassifier.ts`, `SampleSpectrum.ts`, `synthEvidence.ts`); MCP tools `get_channel_roles`, `get_channel_evidence`.
- Rendering any synth to a sample: `src/lib/audio/SynthBaker.ts` (header: bakes synth instruments and chords to buffers for sample-only formats).
- A "what was lost" convention already exists per ROM writer (the `lossy` flags in the `test-data/*-check.json` tables). The planner report reuses that shape.

**What is missing**

1. The retarget planner itself. A grep for retarget, target machine, chip convert and channel reduction found no such code.
2. A per-target constraint profile (voice classes, pitch range, what each voice can do), as data.
3. The report UI (what changed, why, jump to the cell) and an A/B switch between source and result.
4. A corpus check tool for the planner, in the style of `tools/nes-rom-check.ts` (resumable, `--only`, `--failed`).

**Planner design (deterministic, each rule names itself in the report)**

1. Analyse: role per source channel (bass, lead, chords, drums, effects), polyphony per row, distinct (instrument, pitch) pairs, effect usage.
2. Allocate: map source channels to target voice classes by role and cost. When channels exceed voices: merge by priority (drums interleave, chords become arpeggio, quietest overlapping notes drop last-in). Every merge writes a report line.
3. Translate instruments by target voice class. For Neo Geo:
   - Drums and one-shots: ADPCM-A samples (trim with `trimWithFade`, resample with `resample`).
   - ADPCM-A has fixed playback pitch. A melodic sample on ADPCM-A is baked once per distinct pitch the song uses ("pitch baking"); the planner counts the pairs and stays inside the sample ROM budget. Unverified: the exact ADPCM-A sample count and size limits of the furtool route; phase A1 measures them first.
   - The channel that uses the most slides or vibrato gets ADPCM-B (variable pitch, one voice).
   - Chip-like sources (short loops, pulse and saw shapes found by `SampleSpectrum`) go to SSG or to an FM patch chosen from a curated bank by role and spectral centroid. No FM "matching by AI".
4. Translate effects: table per target (supported, approximated, dropped). Approximations and drops go into the report.
5. Emit a normal composed song. From here it is an ordinary editable DEViLBOX song.

**Build plan**

| Phase | Content | Size |
|-------|---------|------|
| A1 | Target profile format plus the Neo Geo profile; measure ADPCM-A limits; planner stages 1, 2, 5 and drum translation; sample-only sources (MOD, XM, S3M, IT) | L |
| A2 | Pitch baking, ADPCM-B selection, effect table, the report panel with jump-to-cell, A/B transport | L |
| A3 | Corpus check tool: N real modules through planner, play and ROM check; verdict table in `test-data/` | M |
| A4 | Second target: NES through the FamiStudio route (pulse duty and volume-macro fitting, triangle bass, noise drums, DPCM) | L |
| A5 | Optional AI helper that rewrites the report in plain words and suggests manual fixes; never edits the song | S |
| A6 | Synth sources (bake with `SynthBaker`, then treat as samples), then Mega Drive, Game Boy, PC Engine profiles | L each target |

**Risks**

- The owner rule "a native export is done only when everything is 1:1" was written for chip-to-same-chip export. A cross-machine conversion can never be 1:1 with its source. The definition of done must be: the report is complete and honest, and the result song exports 1:1 (which the existing check tables measure). This needs an owner decision (question 3).
- The owner rule "importers are C++ in WASM, no TypeScript conversion code". The planner is a song-model transform, close to the existing TypeScript `neoGeoCompose.ts`, but it is conversion. Owner decision (question 2).
- Musical quality of merges is a matter of taste. Mitigation: deterministic rules, a visible report, and the result is fully editable.
- Sample ROM budget on dense modules. Mitigation: the planner refuses with a clear count, never truncates silently.

### B. Living .dbx

**User stories**

- Chip musician: "I can scrub back to how the pattern looked before I wrecked the bassline, and branch from there without losing the present."
- Demoscene: "The file itself proves who wrote what and which module it grew from. Two of us work on branches and merge."
- Modern producer: "I jam three takes over the loop, keep the best, and the other two are still in the file."

**What exists (evidence)**

- Saved-song fields: `SavedSongFields` at `src/lib/song/savedSong.ts:26`; `originalModuleData` `:47` (the source module, with format and file name); `performanceJournal` `:54`; `gridBaseline` `:56` (per-cell hashes of the grid as loaded, `src/lib/song/gridBaseline.ts`). No lineage or parent field exists (grep, then read of the interface).
- Typed edit actions: `ActionType` at `src/stores/useHistoryStore.ts:18` (EDIT_CELL, PASTE_BLOCK, TRANSPOSE_BLOCK, RESIZE_PATTERN, ...), `PatternChange` `:69`, `InstrumentChange` `:76`, `HistoryAction` `:87`. In memory only, capped (`maxStackSize`, `:321`).
- Performance journal: `src/lib/dub/performanceJournal.ts` (`JournalEntry` `:26`, `JOURNAL_VERSION` `:60`, recorder `:78`, `parseJournal` `:121`). Its header states the design rule this plan copies: additive, sits beside the data, never affects replay.
- Schema versioning: `SCHEMA_VERSION` at `src/hooks/useProjectPersistence.ts:136`, version notes at `:114-132`; migrations in `src/lib/persistence/migrations/`.
- Three-way merge of a song (cell, order list, instrument): `src/lib/share/shareMerge.ts:1-14`, with a review UI behind `src/lib/share/shareInbox.ts` (`startReview` `:70`, `pickSide` `:88`, `applyReview` `:104`).
- Server-side revisions per saved file: table `file_revisions` at `server/src/db/database.ts:219`, routes `server/src/routes/files.ts:392, 430, 474` (list, read, restore).
- Compression: `projectCompression.ts` (unverified in this round).

**What is missing**

1. Persistence of the edit history. The journal must be the history store's actions written to disk, not a second log (single source of truth).
2. Stable addressing: actions must reference pattern and instrument ids that survive reorder, or replay breaks. Unverified whether today's actions use indexes or ids.
3. Checkpoints (full snapshot every N actions) so time travel does not replay from zero.
4. Branch model and UI; merge reuses `shareMerge.ts`.
5. Takes: a recorded pass as one grouped journal entry that can be muted, kept or discarded.
6. Lineage record: source module hash and format, parent song id, parent page id, harvested instrument credits.
7. A timeline UI (scrubber plus branch list).

**Build plan**

| Phase | Content | Size |
|-------|---------|------|
| B0 | Lineage field in `SavedSongFields` (source hash, format, file name, parent id, instrument credits), schema bump and migration; written by import, by Any Machine and by harvest | S |
| B1 | Journal on disk: history actions appended with time and author, checkpoints, schema bump; read-only "History" list that survives reload | L |
| B2 | Time travel: scrub to any point (read-only preview), "restore here" creates a branch, never destroys the present | M |
| B3 | Branches: named, switch, three-way merge through the existing merge review | L |
| B4 | Takes: record passes as grouped entries; audition, keep, discard | M |
| B5 | Journal for instrument and mixer edits (pattern edits come first) | M |

**Risks**

- File growth. Sample-heavy songs must store samples once (content hash), with the journal holding references only. Without this the free server cannot host the files.
- Actions that are not pure data (bulk imports, generator output) must be journaled as resulting cell changes, or replay depends on code versions.
- A journal that drifts from the song is worse than none. Rule: the song state stays authoritative; the journal is checked against it at save (hash per checkpoint) and a mismatch closes the journal segment and starts a new one from a snapshot.
- Privacy: a published file would carry its whole history. Publish needs a "strip history" choice (question 5).

### C. Instrument Harvest and Chip Microscope

**User stories**

- Chip musician: "I freeze a C64 lead mid-note, see the pulse-width sweep and the arpeggio as lanes, and save it as my own instrument."
- Demoscene: "I collect a kit from five modules; each instrument keeps the name of the song and author it came from."
- Modern producer: "The archive is my preset library. I search 'bass', audition straight from songs, and drag one into my track."

**What exists (evidence)**

- Automatic harvest of synth instruments on song load: `harvestFromSong` at `src/stores/usePresetStore.ts:179`, called from `src/stores/useInstrumentStore.ts:2024`; pure logic in `src/lib/presets/harvestSongPresets.ts`. Its header says PCM sample instruments are skipped on purpose.
- Attribution on presets: `PresetAttribution` at `src/stores/usePresetStore.ts:31` (author, source, licence, original file), `origin: 'ripped'` at `:50`.
- Save any instrument as a preset: `saveAsPreset` at `src/stores/useInstrumentStore.ts:240`. Preset exchange: NKSF export and import at `usePresetStore.ts:87-89`.
- Register lanes: `src/stores/useRegisterLaneStore.ts:8-22` (lanes keyed by `paramId`, with height).
- Register capture and per-channel native synths: `dispatchRegCapture`, `wholeSongSynths.ts`, `perChannelNativeSynths.ts`, used from `src/lib/export/ChipExporter.ts`, `src/components/furnace/FurnaceMemoryComposition.tsx`, `src/hooks/useChannelAutomationParams.ts`; MCP tool `furnace_cmd_log`.
- Archives: Modland, HVSC, ModArchive, DeepSID routes under `server/src/routes/`.
- Real hardware out: `src/lib/sid/USBSIDPico.ts` (575 lines).

**What is missing**

1. Microscope view: one voice, time-aligned register lanes with the note grid, freeze and step by tick. The lane store exists; the per-voice focused view does not (unverified: how much of this the current register lane UI already shows).
2. Harvest of sample instruments (the current harvester rejects them) with content-hash dedupe and attribution.
3. "Voice to instrument": turn a captured register trace of one note into macros of a chip instrument (volume, duty, arpeggio, pitch). This is the same fitting code Any Machine phase A4 needs for NES; build it once.
4. A library browser across songs: search, audition in place, insert. The owner rule "synths usable outside their format" applies: a harvested instrument must play in any song.
5. Credit flow into the lineage record (B0).

**Build plan**

| Phase | Content | Size |
|-------|---------|------|
| C1 | Chip Microscope for Furnace-model chips: solo voice, lanes beside the grid, freeze and tick step | M |
| C2 | Harvest sample instruments with dedupe and attribution; "used in" credit written to lineage | M |
| C3 | Library browser: search by role and source, audition, insert into the current song | L |
| C4 | Voice to instrument: register trace to macros (shared with A4) | L |
| C5 | Microscope for SID and Paula voices | M each |

**Risks**

- Rights. Harvested material comes from other people's songs. Local use is the tracker tradition; publishing is different (question 6).
- Library size in localStorage or IndexedDB; samples must go to IndexedDB by hash, never into the preset JSON.
- Duplicate UI: the library browser must extend the existing preset dropdown and browser, not sit beside them.

### D. Song Pages

**User stories**

- Chip musician: "My page shows the song playing in the real pattern view, the target machine, and a ROM download."
- Demoscene: "The page lists credits and the tree of what it was remixed from and what was remixed from it."
- Modern producer: "I send one link; the listener presses play; a curious one presses Remix and is in the editor with my song as parent."

**What exists (evidence)**

- Accounts: `server/src/routes/auth.ts:18` (signup), `:83` (login), `:127` (me); table `users` at `server/src/db/database.ts:201`.
- Cloud files with revisions: `server/src/routes/files.ts:177-474`; tables `files` `:209`, `file_revisions` `:219`.
- Share links with a parent pointer: table `share_links` at `server/src/db/database.ts:104` has `parent_id`; routes `server/src/routes/share.ts:60` (create), `:80` (read), `:108-153` (replies). Client: `src/lib/share/shareService.ts` (`sendChangesBack` `:61`, `parentShareId` `:37`), `shareContainer.ts` (`packShare` `:18`).
- Embeddable pattern view: `src/components/embed/PatternEditorEmbed.tsx`.
- Ratings exist (`server/src/routes/ratings.ts`); voting is out of scope and is not extended.

**What is missing**

1. Permanence and ownership. Share links expire (`expires_at`) and are keyed by an anonymous owner key, not a user. A song page is permanent and belongs to an account.
2. A `song_pages` table: id, user, title, credits, lineage (parent page id, source module hash), file reference, created, unlisted or public.
3. The page itself: player (embed), credits, lineage tree up and down, Remix button, downloads (.dbx, ROM if a target is set).
4. A profile list of a user's pages.
5. Moderation minimum: delete own page, a report link, an admin takedown.

**Build plan**

| Phase | Content | Size |
|-------|---------|------|
| D1 | `song_pages` table and routes; publish from the hamburger menu (one entry point); page with embed player, credits, parent link, Remix button that opens the song with lineage set | L |
| D2 | Lineage tree both directions; profile page; unlisted option | M |
| D3 | ROM and module downloads on the page; target badge from Any Machine | S |
| D4 | Report link and admin takedown | S |

**Risks**

- Hosting cost and abuse with no paid tier: per-account page and size caps, samples stored once by hash.
- Rights on published remixes of archive music (question 6).
- The MCP is localhost only; nothing here may depend on it.

## 3. First Any Machine target: Neo Geo

Owner criterion (answer 7): the machine whose native driver is most complete in code. Measured from the check tables in `test-data/` on 2026-12-13 (all rows pass in every table; the difference is in what each route admits it loses):

| Target | Check table | Songs | Songs with lossy flags | In composed-chip path | Notes |
|--------|-------------|-------|------------------------|-----------------------|-------|
| Neo Geo | `neogeo-rom-check.json` | 8 | 0 | yes (exporter default) | key-on match 96.4 to 100, pitch 99.4 to 100, volume 98.9 to 100, sample 100 |
| NES (FamiStudio) | `nes-famistudio-check.json` | 25 | 23 | yes | most common flag: Furnace PCM on the DPCM channel played as 1-bit DPCM (11 songs) |
| Mega Drive | `md-rom-check.json` | 29 | 13 | yes | open ledger rows ROM-MD-LOSSY |
| Game Boy | `gb-rom-check.json` | 13 | 12 | yes | 75 flags |
| PC Engine | `pce-rom-check.json` | 11 | 10 | yes | 29 flags |
| Master System | `sms-rom-check.json` | 8 | 6 | yes | 18 flags |
| SNES | `snes-rom-check.json` | 25 | 22 with warnings | no | key-on match minimum 66.7 |
| C64 | `c64-rom-check.json` | 5 | no lossy field | no | |

Recommendation: **Neo Geo first, NES second.**

Reasons for Neo Geo:

1. It is the only route with zero lossy flags, so "the result song exports 1:1" holds today.
2. It is the only target with compose-side helpers and an in-app play gate already written (`neoGeoCompose.ts`, `composedNeoGeo.ts`).
3. Seven sample voices make the first conversions sound close to the source. A 4-channel MOD fits with voices to spare, so phase A1 can ship without the hardest rules (sample to chip-voice fitting).
4. It matches the standing project priority (Neo Geo game music first).

Honest weaknesses: the Neo Geo corpus is small (8 songs, mostly in-house test songs), so "most complete" rests on fewer rows than NES; and few people own the hardware, so the audience hook is smaller. That is why NES is second: 25 real songs pass, the NSF corpus is about 25,000 songs, and a NES ROM is the most shareable result. The planner is target-agnostic (profile data plus per-voice translators), so NES costs one L phase (A4), most of it the voice-fitting code that C4 also needs.

## 4. One story

1. **Harvest.** Open a classic from the archive. The Microscope shows how its lead works. Lift the lead and two drums into the library; each carries the song and author as credit.
2. **Compose.** Write a new song with them. Every edit lands in the journal. Jam three takes; keep one. Branch for a risky second half.
3. **Any Machine.** Choose Neo Geo. The planner writes a new branch of the same file, with a report. Fix two lines by hand. A/B against the original branch.
4. **ROM.** Export. The existing writer builds it; it runs in an external emulator or on hardware.
5. **Song page.** Publish. The page plays the song, offers the ROM, lists the harvested credits, and shows the lineage. Someone presses Remix; their file opens with this page as parent; the tree grows.

The thread that ties the four together is one record: lineage (B0). Harvest writes credits into it, Any Machine writes "converted from" into it, the journal carries it, the page displays it. That is why B0 is in the first milestone even though the rest of B comes later.

## 5. Recommended first milestone

**"MOD to Neo Geo, with a receipt."** One shippable slice, about 1 to 2 weeks of agent work.

Scope:

- A1 in full: Neo Geo target profile, ADPCM-A limits measured, planner stages analyse, allocate and emit, drum and one-shot translation, sample-only sources.
- From A2: pitch baking for melodic samples and ADPCM-B for the most slide-heavy channel. Effects outside the supported table are dropped and reported (the full approximation table waits).
- The report as a plain list (rule, channel, pattern, row, what happened), click jumps to the cell. No A/B transport yet; the source song stays open as it is today.
- B0: lineage field, written by the conversion ("converted from <source hash>, target Neo Geo").
- A3 in small: a resumable check tool over about 20 real MODs from `public/data/songs`, table in `test-data/any-machine-neogeo-check.json`: planner ran, result plays (non-silent), ROM builds, existing ROM check passes.
- One entry point: the target choice lives in the existing export area of the hamburger menu, no second button elsewhere.

Done means: a stock 4-channel MOD converts, plays in the app, exports a ROM that passes the existing Neo Geo ROM check, and the report lists every dropped or changed item. Owner test: load a MOD on `http://localhost:5174`, convert, listen, run the ROM in an external emulator.

Not in the milestone: synth sources, XM or IT envelopes beyond volume, NES, journal, pages, AI helper.

Order after it: C1 (Microscope, size M, quick visible win) beside B1 (journal on disk, the long pole), then A4 (NES) with C4, then D1.

## Questions for owner

1. **Where does the converted song live?**
   - New song beside the original, linked by lineage (Recommended): works now, before branches exist; costs a second file until B3 folds it into a branch.
   - Wait for branches and convert into a branch of the same file: cleaner, but puts Any Machine behind the journal work (weeks).
   - Convert in place with undo: simplest, but one save destroys the original arrangement.

2. **What language is the retarget planner written in?**
   - TypeScript, pure functions on the song model, next to `neoGeoCompose.ts` (Recommended): fastest, testable, works on any loaded song; it is an exception to "conversion code is C++ in WASM".
   - C++ in WASM: keeps the rule without exception; needs a serialised song interface first and roughly doubles the milestone.

3. **When is an Any Machine target "done"?**
   - The report lists every change, and the result song exports 1:1 by the existing check table (Recommended): measurable; accepts that a conversion is never identical to its source.
   - Also a listening sign-off by the owner on a fixed list of 10 songs per target: higher quality bar, each target waits on owner time.

4. **How much history does a .dbx keep?**
   - Everything, with checkpoints; compaction only when the user asks (Recommended): true time travel; files grow, samples must be stored once by hash.
   - Rolling window (for example the last 5,000 actions) plus named checkpoints: bounded size; old history is gone.

5. **What does a published song page expose?**
   - Song, credits, lineage and a Remix button by default; history stripped unless the author ticks "include history"; author may turn Remix off (Recommended): remix chain grows by default, no accidental leak of work history.
   - Remix off by default, author opts in: safer for authors, but the chain stays thin.
   - Always the full file with history: richest pages, privacy risk.

6. **May a song that uses harvested instruments or is converted from an archive module be published?**
   - Yes, with automatic credits from lineage and a takedown route (Recommended): matches tracker and remix culture; the site carries some rights risk.
   - Only when every source is the author's own or marked free by licence field: safest, blocks most of the "harvest to page" story.
   - Yes, but as unlisted pages only (link works, not shown on profiles): middle path, weak discovery.

## Owner answers (2026-12-13)

1. Converted song lives as a new song beside the original, linked by lineage.
2. Retarget planner is TypeScript, pure functions on the song model (accepted exception to "conversion is C++ in WASM").
3. A target is done when the report lists every change and the converted song exports 1:1 by the existing check table. No per-target listening sign-off.
4. .dbx keeps everything, with checkpoints; compaction only on user request; samples stored once by hash.
5. Song page default: song, credits, lineage, Remix button on; history stripped unless the author ticks "include history"; author may turn Remix off.
6. Harvested / converted material may be published, with automatic credits from lineage and a takedown route.
