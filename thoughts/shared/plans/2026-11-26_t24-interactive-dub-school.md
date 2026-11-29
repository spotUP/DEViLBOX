---
date: 2026-11-26
topic: T24 Interactive dub school
status: v1 built 2026-11-29 (watch / try / compare), later phases open
ledger: thoughts/spot/progress.md T24
idea: thoughts/spot/todos-recovered.md:1284-1305
depends: T23 (thoughts/shared/plans/2026-11-26_t23-layer-b-per-channel-ops.md), op panel in DubDeckStrip
---

# T24 Interactive dub school

## Goal
"An interactive dub school to teach the users how to dub like the personas." A lesson plays a
phrase, says what the chosen persona would do and why, the user performs the same phrase, and the
two takes are compared move by move. The comparison is the lesson; no video, no prose essays.

## Current state (all building blocks exist)
- Persona rule engine, pure + seedable: `chooseMove(ctx, rng)` `src/engine/dub/AutoDub.ts:954`;
  `AutoDubChoice` `AutoDub.ts:938-948`; module rng `AutoDub.ts:1451` (`_rng`, reset at 2595);
  roulette over `eligible` weights `AutoDub.ts:997-1151` (weights computed but not returned).
- Six personas: `src/engine/dub/AutoDubPersonas.ts:70-324` (custom, tubby, scientist, perry,
  madProfessor, jammy) with gates/biases (budgetCap, densityBias, minBarsBetweenFires, variance).
- Live "what and why": `getPerformanceSnapshot()` `AutoDub.ts:1329-1351`, `getAutoDubIntention()`
  `AutoDub.ts:1317`, shown read-only by `src/components/dub/PerformanceMonitor.tsx` (Gate O1).
- Journal of a take with origin ('user' | 'ai' | 'lane', `src/lib/dub/performanceContext.ts:75`),
  reason, bar, barInPhrase: `src/lib/dub/performanceJournal.ts:26-66`.
- Move-by-move comparator: `compareJournalToReplay(journal, fires)` `src/lib/dub/journalReplay.ts:52`
  returns matched / missing / unexplained / misplaced with a row tolerance. This is the scorer.
- Scheduled move playback: `runDubIntro` `src/engine/dub/DubIntroRunner.ts` + `DubIntroTemplates.ts`.
- Deck tabs: `DubDeckStrip.tsx:322` (`'perform' | 'eq' | 'bus'`), tab bar at 2218-2240.
- AutoDub UI: `src/components/dub/AutoDubPanel.tsx` (328 lines).

## Searched / closest sibling
Searched dub school / lesson / tutorial (none exist), `chooseMove`, journal, `compareJournalToReplay`,
`DubIntroRunner`, `PerformanceMonitor`. Closest siblings: `PerformanceMonitor.tsx` (read-only
"what and why" view) and `journalReplay.ts` (pure take comparison). No new scorer, no new journal.

## Design
Lesson loop, per phrase (default 4 bars of the loaded song, looped with the existing pattern loop):
1. **Watch**: AutoDub runs the chosen persona with a fixed seed over the phrase; its journal is kept
   as the reference take (entries with `origin: 'ai'`, each with `reason`). The panel lists each move
   with bar.beat, channel and reason, highlighting the matching op button on the deck.
2. **Try**: AutoDub off, phrase loops, user performs on the deck or X-Touch; journal collects
   `origin: 'user'` entries.
3. **Compare**: `compareJournalToReplay(referenceJournal, userFires)` with a beat-level tolerance;
   panel shows matched / early-late (misplaced) / missed / extra, per move, plus the persona's reason
   for each missed one.
Lessons = small data table (`src/lib/dub/dubSchoolLessons.ts`): persona, gate taught (energy,
repetition, consequence, phrase arc, surprise), phrase length, which moves are in scope. Teaching one
gate at a time = restrict the reference take to rules gated by that gate.
Explaining weights: extend `AutoDubChoice` with an optional `candidates: {moveId, weight}[]` filled
from the existing `eligible` array (no second engine). Shown as a ranked list, not a chart.
UI: a fourth deck tab "School" (full English label), DOM, `Button`, `CustomSelect` for persona and
lesson, design tokens only, `text-[10px] font-mono` labels. No new control surface beyond Start /
Next / Retry buttons.
Persistence: lesson progress per persona in a versioned localStorage key with migration helper in
`src/lib/persistence/migrations/` (only if D3 = keep progress).

## Phases
- P1 Engine hooks: `candidates` on `AutoDubChoice`; seeded run helper `runPersonaTake(persona, seed,
  bars)` returning a journal. Done: vitest, same seed -> identical journal twice; candidates sum to
  the roulette's totalWeight.
- P2 Scorer glue: user-take vs reference via `compareJournalToReplay`, beat tolerance. Done: vitest with
  hand-made journals covering matched / misplaced / missing / extra.
- P3 School tab UI (watch / try / compare), MCP readback via existing `get_performance_journal`.
  Done: agent drives a lesson on `http://localhost:5174/?quiet` via MCP, reads both journals and the
  report; then `stop`.
- P4 Lesson table: one lesson per persona x first gate (6 lessons). Done: each lesson's reference take
  contains at least one move on a real song from `public/data/songs`.
- P5 Owner test LOCAL `http://localhost:5174`: deck, School tab, pick Tubby lesson 1, Watch, Try,
  Compare. PASS = list of persona moves with reasons, user's moves scored against them. `stop` after.
- P6 `npm run type-check`, commit by path.

## Risks
- AutoDub reacts to live audio (energy ledger, transients), so the same seed can still diverge if
  audio timing differs; reference take is recorded once and replayed from its journal, not re-run.
- Persona takes can be sparse (budget 0-2 moves/bar, `AutoDub.ts:961-965`); a 4-bar lesson may hold
  one move. Lesson table needs a minimum-moves check (P4).
- DubDeckStrip.tsx size: the tab must live in its own component (`DubSchoolPanel.tsx`).
- Scope creep: no scoring stars, achievements or audio grading in v1.

## Open decisions for the owner
- D1 Where it lives: (a) fourth deck tab "School" next to Perform / EQ / Bus (Recommended: the op
  buttons a lesson points at are on screen); (b) separate modal; (c) section inside AutoDubPanel.
- D2 Reference take: (a) recorded once from the persona, then replayed (Recommended: stable, audible
  demo); (b) re-run live each time (more alive, not repeatable).
- D3 Progress: (a) no saved progress in v1 (Recommended: smallest); (b) save per-persona progress in
  versioned localStorage.
- D4 Timing: (a) after T23 lands (Recommended: lessons point at Layer B too); (b) start P1-P2 now
  (engine-only, no UI dependency).
- D5 Lesson source: (a) user's loaded song (Recommended: teaches on their music); (b) bundled demo
  songs per lesson.

## Decisions taken 2026-11-29 (recommended defaults, owner may veto)
- D1 -> (a) intent, placed as (b'): the deck tab needs `DubDeckStrip.tsx`, which holds another
  session's staged work and could not be committed. v1 is a floating, non-modal "Dub School" panel
  (`src/components/dub/DubSchoolPanel.tsx`) opened from the Auto Dub settings popover
  (`AutoDubPanel.tsx`), so it works from both the tracker deck strip and the DJ view and stays open
  while the user clicks deck buttons. Moving it into a fourth deck tab is a later row.
- D2 -> (a) recorded once: Watch runs the persona live for the phrase and keeps its `origin: 'ai'`
  journal slice as the reference; Try scores against that recording, never a re-run.
- D3 -> (a) no saved progress in v1 (no localStorage key, no migration).
- D4 -> owner said BUILD; T23 not waited for. Lessons score whatever moves the persona fires,
  so Layer B ops are included once T23 makes AutoDub fire them.
- D5 -> (a) the user's loaded song.
- Implementation defaults: 5 lessons (one per named persona; `custom` has no style to teach),
  4 bars each, half-beat tolerance, takes aligned by beats since the button press (song time,
  not pattern rows, since journal rows are pattern-relative), tempo from the tracker transport.

## Built in v1 (2026-11-29)
- `src/lib/dub/dubSchool.ts`: lesson table, step machine, `takeSince`, `scoreDubSchoolTake`
  (wraps `compareJournalToReplay` on beat offsets). Tests: `src/lib/dub/__tests__/dubSchool.test.ts`.
- Still open (later phases): P1 `candidates` weights on `AutoDubChoice` + seeded `runPersonaTake`;
  gate-restricted reference takes (one gate per lesson); op-button highlight on the deck; take start
  snapped to the bar and phrase loop; fourth deck tab; P3 MCP drive of a lesson; P4 minimum-moves
  check per lesson on a real song; DJ-deck tempo instead of transport BPM.
