/**
 * The pattern view follows a scratch on every engine.
 *
 * Owner, 2026-12-08: wheel-scratching the pattern editor froze the view
 * instead of following the scratched play head. A scratch pauses the WASM
 * engines (libopenmpt, UADE, ...), so their reported position freezes; the
 * canvas checked that position before the scratch clock, so songs played by
 * a WASM engine never reached the scratch branch.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('../TrackerReplayer', () => ({ getTrackerReplayer: () => null }));
vi.mock('../ToneEngine', () => ({ getToneEngine: () => ({ setScratchLiveGate: () => {} }) }));
vi.mock('../dj/DeckScratchBuffer', () => ({ DeckScratchBuffer: class {}, TRACKER_SCRATCH_BUFFER_ID: 'x' }));
import { TrackerScratchController } from '../TrackerScratchController';
import { useWasmPositionStore } from '@/stores/useWasmPositionStore';
import { useTrackerStore } from '@/stores/useTrackerStore';

describe('pattern view during a scratch', () => {
  it('reads the scratch clock before the WASM engine position', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/tracker/PatternEditorCanvas.tsx'), 'utf8');
    const scratchAt = src.indexOf('if (scratchState) {');
    const wasmAt = src.indexOf('} else if (wasmPos.active) {', scratchAt);
    expect(scratchAt).toBeGreaterThan(0);
    expect(wasmAt).toBeGreaterThan(scratchAt);
    expect(src.slice(scratchAt - 300, scratchAt)).toContain('scratch.getScratchDisplayState(');
    // The 2D grid has its own copy of the same choice.
    const grid2dAt = src.indexOf('if (scratch.isActive) {');
    expect(grid2dAt).toBeGreaterThan(0);
    expect(src.slice(grid2dAt, src.indexOf('} else if (wasmPos.active) {', grid2dAt))).toContain('scratch.getScratchDisplayState(');
  });
});

/*
 * Owner, 2026-12-09: "the patterns follow the scratch now but the pattern
 * position is offset during scratch". The scratch anchored at the replayer's
 * state, which is stale while a WASM engine drives the view, so the first
 * scratch frame jumped away from the row on screen.
 */
describe('scratch anchor on a WASM-engine song', () => {
  it('starts on the row the view showed and moves by the scratched amount', () => {
    useWasmPositionStore.setState({ active: true, row: 40, songPos: 2 });
    useTrackerStore.setState({ patternOrder: [0, 1, 5], currentPatternIndex: 0 });
    const sc = new TrackerScratchController() as unknown as {
      enterScratchMode(r: unknown): void; scratchBufferReady: boolean; startPhysicsLoop(): void;
      engageScratchAudio(r: unknown): void; scratchRowOffset: number;
      getScratchDisplayState: TrackerScratchController['getScratchDisplayState'];
    };
    sc.scratchBufferReady = true;
    sc.startPhysicsLoop = () => {};
    sc.engageScratchAudio = () => {};
    // The replayer only feeds the engine; its own state is stale.
    sc.enterScratchMode({ isSuppressNotes: true, getStateAtTime: () => ({ row: 3, pattern: 0 }) });
    expect(sc.getScratchDisplayState(10)).toMatchObject({ row: 40, pattern: 5, smoothOffset: 0 });
    sc.scratchRowOffset = -2.5;
    expect(sc.getScratchDisplayState(10)).toMatchObject({ row: 37, pattern: 5, smoothOffset: 5 });
    useWasmPositionStore.setState({ active: false });
  });
});
