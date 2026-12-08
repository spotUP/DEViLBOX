---
date: 2026-12-08
topic: Fullscreen pattern fit, gutter divider, ghost rows in format editors, FamiStudio row ticks
tags: [tracker, renderer, ghost-patterns, fullscreen, famistudio, ci]
status: final
---

# Handoff 2026-12-08: fullscreen fit, ghost rows, FamiStudio ticks

## Tasks

- [x] The fullscreen pattern view zooms to fit every channel. Commit 28b96c8b51. Owner PASS.
- [x] The leftmost channel divider was cut off at the bottom in fullscreen. Fixed in 32a0f4d7f8. Owner PASS.
- [x] Ghost rows (previous and next song position) now show in format-mode editors. Commit 4998c1fce1.
- [x] Ghost rows now show in bitmap-font looks too (PT2.3, Hively Topaz and the other format looks). Owner chose "ghosts in all looks". Commit 197807e9cd. Owner PASS on the ghost rows.
- [x] FamiStudio exporter: Furnace row ticks are counted tick by tick, and arp cuts are marked per note. Commit 2fc62cbbca.
- [x] NES virtual-tempo check: no song got worse (see Learnings).
- [x] The CI gate fix ("Keep native formats off MOD cell limits") landed as eef8300a4f.
- [ ] CI run 47960962781 for head 197807e9cd was in progress at handoff. It was being watched in the background, with the log in the session scratchpad. When it finishes:
  - Check the result with `gh run view 47960962781 --repo spotUP/DEViLBOX`.
  - Confirm the live bundle on https://devilbox.uprough.net changed.
  - The earlier run 47958829718 for eef8300a4f was cancelled; this run supersedes it.

## Critical references

- `src/engine/renderer/TrackerGLRenderer.ts`
  - The `showGhost` line, near line 559, no longer excludes `theme.font`.
  - Ghost alpha is 35%, set near line 812 (text) and near line 595 (row background). This is the only dimming setting, and it is shared by every look.
- `src/hooks/views/usePatternEditor.ts`: the `bitmapFontLook` ghost exclusion was removed.
- `src/engine/renderer/__tests__/channelOverlaysOverRows.test.ts` covers three things:
  - the full-height gutter divider;
  - bitmap-font ghost rows drawn at 35% alpha;
  - current-pattern rows keeping full colour.
- Format views wired for ghost rows:
  - `src/components/hively/HivelyView.tsx`
  - `src/components/klystrack/KlysView.tsx`
  - `src/components/sidfactory2/SF2View.tsx` + `useSF2FormatData.ts`
  - `src/components/cheesecut/CheeseCutterView.tsx` + `useCheeseCutterFormatData.ts`
  - shared types in `src/components/shared/format-editor-types.ts`
  - `src/components/tracker/PatternEditorCanvas.tsx`
- `src/stores/useUIStore.ts`: the fullscreen fit zoom.
- `src/lib/export/nes/famistudioSong.ts` and `tools/nes-famistudio-check.ts`: the tick accumulator.

## Learnings

- The old ghost exclusion for bitmap fonts came from 082ede54f5. Its "dark text" problem was only the 35% ghost alpha, which turns PT2.3 #3344FF into rgb(18,24,89). The current-pattern colour never leaked. The owner accepted the PT2.3 ghost rows as they look now.
- Ghost rows are not wired for three formats:
  - GTUltra: its per-channel order lists use transpose and repeat, so song positions do not line up across channels.
  - JamCracker: patterns load from the engine asynchronously, so there is no builder to call.
  - MusicLine: it uses one canvas per channel.
- The gutter divider is drawn by the GL renderer at `channelOffsets[0] - 1`, at full height. The DOM border on GlobalLaneCurves was removed.
- NES virtual tempo: only Bop (155/112) and infinity (200/150) in the 22-song corpus use it. infinity is FDS; run it with `--fds-bios` (Mesen2 disksys.rom). It has 0 bad frames.
- Agent-brief hook `guard_agent_brief.py`:
  - A brief that builds needs the buildq line with `--result`.
  - The word "worktree" needs a removal clause; write "work directly in the main checkout" instead.
- A fix agent once reloaded the owner's tab and replaced the open song. Briefs must say: do not drive or reload the owner's tab; prefer vitest.

## Unverified

- Ghost rows in Klystrack, SID Factory II and CheeseCutter were not checked live. Only Hively was measured.
- Fullscreen opened through layout presets.
- The divider colour across themes.
- Formats without their own cell limits now get no cell limits (from eef8300a4f).

## Next steps

1. Check the result of CI run 47960962781 and the live bundle.
2. Owner LOCAL tests still open, at http://localhost:5174/?quiet:
   - VU meters in Topaz
   - HivelyTracker CapsLock
   - MusicLine loop
   - GoatTracker 2 SID
   - Sonic Arranger positions
   - TFMX track names
3. Open ledger rows are in `thoughts/spot/todos.md`, including PT23-LAYOUT-FIX, FC-TABLE-STILL-BROWN and FORMAT-TINTED-EDITORS. Standing lanes: ROM exports, editability, draft themes; at most 4 agents.

## Other notes

- Never commit any of these:
  - `src/midi/performance/uadeParameterMaps.ts`
  - `src/generated/*`
  - `yarn.lock`
  - juce-wasm and mame-wasm build dirs
  - `Oops.rej`
  - `cfg/`
  - `scratchpad/`
- Push with `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push https://github.com/spotUP/DEViLBOX.git <sha>:main`.
