# Execution checklist — "proceed with all todos" (2026-09-24)

Consolidated from `thoughts/spot/todos.md` (31 unchecked items + 15 narrative
entries). Tick here as each completes. Scope cuts are the owner's call.

## A. Format and audio faults — measurable, each has a named next experiment

- [x] T01 DefleMask silent lead-in — NOT REPRODUCIBLE after today's fixes (see todos)

- [x] T02 Delta Music clicks — FIXED ef6f58954, measured (27537 jumps -> 26)

- [x] T03 Mark Cooksey — audio FIXED; patterns now arrive but are WRONG (re-filed)

- [x] T04 Sonix flicker — FIXED 029e0ec3e (needs your eyes to confirm)

- [x] T05 Dub bus silences Furnace — NOT REPRODUCIBLE (measured 4 ways)

- [x] T06 BP SoundMon FIXED; Ashley Hogg re-filed as wrong-data (same class as T03)

- [x] T07 Non-scrolling — FIXED, grid scrolls (globalRow stuck is T08)

- [~] T08 CLASS — census DONE: 7 of 24 engines are never fed; 17 real candidates; per-format shape is your call

- [x] T09 WantedTeam.bin — it is a COMPANION, not a player file; wired + tested

- [x] T10 ay-* — .emul FIXED and playing; .strc/.amad honestly unsupported

- [x] T11 Furnace dropped note — FIXED 029e0ec3e (note held until ready)

## B. Jukebox

- [x] T12 Fault switches — DONE, keyboard toggles too

## C. Controller

- [x] T13 Master fader — lag fixed earlier; motor-echo guard added ab32e6407

- [x] T14 Wrong button lights up in the big bank -- X-Touch Compact lamps came from a fixed table (mute 24-31, solo 32-39) that the preset gives to dub moves; now compactButtonLeds reads preset.noteMappings, src/midi/xTouchFeedback.ts; test src/midi/performance/__tests__/xTouchSupport.test.ts "lamps follow the input note map"; uncommitted, closer commits; owner device check in t1427 result.md

- [~] T15 Motor faders — 2 of 3 theories ruled out in code; rest needs the device

- [~] T16 PERFORM tab — NEEDS YOUR DECISION, not code (which controls belong there)

## D. UI and sweeps — large, mechanical

- [x] T17 Dub deck pushes the pattern editor (commit 432eb5bc6; owner visual PASS 2026-10-24)

- [x] T17b Dub deck height glides on tab and bus power change (HeightGlide; owner visual PASS 2026-10-24; commit c3737038c)

- [ ] T18 Design system audit [2026-12-09 chunk 5 hex accepted 900a16ec80: lint 21 before = 21 after, pre-existing; chunk 6 visualization hex 97 -> 83, 3f8587418f, see thoughts/spot/t18-hex-chunk6.md] (~1863 component violations) -- 2026-11-28 chunk 1: dialogs done, committed beefa5adb7; chunk 2 committed 7c2a832b57; chunk 3 committed 88874d69dc (251 swaps, 19 files, blue=primary purple=secondary green=success orange/amber/yellow=warning red=error; type-check pending). Remaining raw-colour lines: instruments 533 (other agent), tracker 71, effects 46, ui 11, export 11, drumpad 7, automation 7, transport 5, vj/studio/shared 4 each. Button/select swaps not done. Chunk 2 (tracker+effects): 112 swaps in 29 files; kept ~26 decorative lines (tracker/effects remaining raw: 26); type-check pending. Chunk 3 (ui,export,drumpad,automation,transport,vj,shared): 51 swaps, 14 files; kept black/white scrims + StudioCanvasView palette; type-check pending t18c/tc.rc. Chunk 4 (2026-12-09, commit 8fd2874760): raw-colour grep (bg|text|border|ring|from|to|via|fill|stroke|divide|outline-<palette>-N) over ui/export/drumpad/automation/transport/vj/studio/shared = 0 real hits left (only StudioCanvasView L105-109 decorative card borders + 1 comment in controlColor.ts); 2 swaps: PadEditor checkbox->Toggle, PresetSearch select->CustomSelect; no inline px-/bg- buttons left in those folders; type-check passes. Remaining: tracker 26 decorative, instruments (other lane), effects. [2026-12-09 owner: start now; chunk 4 agent adb3e750 running (ui, export, drumpad, automation, transport, vj, studio, shared + Button/select/checkbox swaps)] -- 2026-12-09 chunk 4 committed 8fd2874760; Tailwind raw-colour sweep DONE (left: LoadPresetModal.tsx:363-371, MacroSlotsPanel.tsx:49-63, MaxTraxGrid.tsx:55-62 = decorative palettes). Next: hex literals, 1241 lines (instruments 126 files, visualization 21, tracker 13, dj 11, gtultra 5, effects 5, dialogs 4, ui 3); chunk 5 = non-instrument, non-visualization folders. [chunk 5 hex agent aec36f0c running] | chunk5 (hex, tracker/dj/gtultra/effects/dialogs/ui): commit 900a16ec80, 13 files, hex lines 281 ->      238 (rest decorative, see thoughts/spot/t18-hex-chunk5.md) | 2026-12-23 chunk 7 (instruments/controls, 14 files, hex 396 -> 341, uncommitted, type-check and eye check pending): see thoughts/spot/t18-hex-chunk7.md | 2026-12-23 17:03: agent a29f9fa3 (t18c7) finished chunk 7: src/components/instruments/controls hex 396 to 341, 14 files, uncommitted; type-check and 3 editor tests open; plots may keep old colours after a live theme switch until redraw (no useThemeRevision). See thoughts/spot/t18-hex-chunk7.md. | 2026-12-23 t18c8: chunk 7 theme-switch fault fixed (7 controls, test plotRepaintsOnThemeSwitch red before the fix); chunk 8 (design-system, hex 193 -> 64, uncommitted, type-check and eye check pending): see thoughts/spot/t18-hex-chunk8.md

- [x] T19 App-wide sweep continuation | TRIAGE 2026-12-22: see T18. | CLOSED 2026-12-23 ledgerclose: duplicate of T18

- [x] T20 Responsive / mobile | TRIAGE 2026-12-22: see MOBILE-TABLET-ALL-VIEWS in todos.md. | CLOSED 2026-12-23 ledgerclose: duplicate of MOBILE-TABLET-ALL-VIEWS in todos.md

- [x] T21 UI polish queue remainder -- 2026-11-28: list = todos-recovered.md "## UI polish queue" (L736-855); every row there is [x]; what remains is owner-only: INTENSITY disabled, live-row sliders -> house Fader (DubDeckStrip.tsx holds foreign WIP), two browser checks from a0964bd18. Questions + steps: thoughts/spot/ledger-owner-questions.md (T21-INTENSITY, T21-LIVE-ROW-SLIDERS, T21-BROWSER-CHECKS). No code-only bounded item left. | CLOSED 2026-12-13: owner PASS both T21-BROWSER-CHECKS (dub move auto-enables bus + sounds; long-name hover icons on row background).

- [x] T22 Dead video source — can no longer be selected (feature call still open)

## E. Needs a decision or a human, not code

- [x] T23 Layer B carries the per-channel ops (idea) -- plan written, awaiting owner: thoughts/shared/plans/2026-11-26_t23-layer-b-per-channel-ops.md (finding: Layer B mapping exists since fe9336311, but MIDI path fires with channelId undefined, so ops likely no-op; static read only) -- LANDED 348073e4c1 2026-11-29; owner hardware test pending; DubDeckStrip extraction uncommitted

- [x] T24 Interactive dub school -- v1 LANDED 377ff5f4e9 2026-11-29 (watch / try / compare panel from Auto Dub settings > Dub School); later phases in thoughts/spot/todos.md T24-BUILD; plan thoughts/shared/plans/2026-11-26_t24-interactive-dub-school.md

- [x] T25 Channel Intelligence plan (closed 2026-11-28: plan exists thoughts/shared/plans/2026-09-22-channel-intelligence.md)

- [ ] T26 Dub BASS listening test (owner's ears only) | ONLY OWNER TEST LEFT

- [x] T27 UADE findings passed on by Up Rough, never checked here -- 5 of 6 fixed (one resolver src/lib/import/companionResolver.ts: guard 1 :203, shared-bank guard, Samples/ cap :131; CF-9 all seven songs play 3709eb4dd), BUG 1 prefix table n/a (UADE core picks player). Left: owner live CF-10 folder drop (plan 2026-09-22-uade-companion-discovery.md)

- [x] T28 Stereo separation defaults to ModPlug — 283684463 (persist v10 + migration)

- [x] T29 SunVox no-sound (MetaModule note target) — 937c96a69

- [x] T30 SunVox preset selector, 621 bundled instruments — c3c28eeda (owner listening test open)

- [x] T31 SunVox FMX patches get a note target — 59e540864

- [x] T32 Hively import opens bundled songs (closes SunVox plan B5, 16 of 16) — fb9f589cc

- [x] T33 Hively import-from-song REMOVED on owner decision 2026-10-24 ("never asked for it"); load from disk stays as the .ahi upload/download icons on the Hively row in the instrument list

Running count: 20 of 33.
