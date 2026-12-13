/**
 * Klystrack songs in Grid / Piano Roll / Matrix: the tracker store is a projection of klysNative
 * (klysTrackerProjection). The grid shows the file's real notes, and a grid edit writes klysNative and reaches
 * the engine (setPatternStep), which then saves the edited note.
 */
import { describe, it, expect, vi } from 'vitest';
import { startWorklet, songBuffer } from './workletHarness';
import { KlysEngine, klysTransform, type KlysSongData } from '@/engine/klystrack/KlysEngine';
import { parseKlystrack } from '@/lib/import/formats/KlysParser';
import { klysNativeWithSongData } from '@/engine/klystrack/klysSongData';
import { klysCellAt, klysSequenceSteps } from '@/components/klystrack/klysAdapter';
import { projectKlysSong, sendKlysGridEdit, klysNoteToTracker } from '@/engine/klystrack/klysTrackerProjection';
import { useFormatStore } from '@stores/useFormatStore';

interface Msg { type?: string; data?: ArrayBuffer }
const SONG = 'public/data/songs/klystrack/Ocean Loader III.kt';

async function loaded(buffer: ArrayBuffer) {
  const w = await startWorklet('klystrack', 'Klystrack', klysTransform);
  await w.send({ type: 'loadSong', buffer });
  return { w, data: (w.posted as unknown as Msg[]).find((m) => m.type === 'songData') as unknown as KlysSongData };
}

describe('klystrack grid projection', () => {
  it('shows the file notes and sends a grid edit to the engine', { timeout: 120000 }, async () => {
    const buf = songBuffer(SONG);
    const song = parseKlystrack(buf);
    const { w, data } = await loaded(buf);
    const native = klysNativeWithSongData(song.klysNative!, data);
    useFormatStore.setState({ klysNative: native, klysFileData: song.klysFileData, editorMode: 'klystrack' });

    const { patterns, patternOrder } = projectKlysSong(native);
    const steps = klysSequenceSteps(native);
    // KLYS-ORDER-STEPS (owner 2026-12-14): one order entry per sequence step, not one per song row (1632 here).
    expect(native.songLength).toBe(1632);
    expect(patternOrder).toEqual(steps.map((_, i) => i));
    expect(patternOrder.length).toBeLessThan(100);
    expect(patterns.reduce((n, p) => n + p.length, 0)).toBe(native.songLength - steps[0]!);
    let notes = 0;
    patterns.forEach((p, pi) => p.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      const at = klysCellAt(native, ch, steps[pi]! + r);
      const step = at ? native.patterns[at.patternIdx]?.steps[at.stepIdx] : undefined;
      expect(cell.note).toBe(step ? klysNoteToTracker(step.note) : 0);
      if (cell.note > 0) notes++;
    })));
    expect(notes).toBeGreaterThan(20);

    // First cell with a playing step: edit it to C-4 (tracker 49 = klystrack 48).
    let target: { pi: number; ch: number; r: number; patternIdx: number; stepIdx: number } | undefined;
    patterns.some((p, pi) => p.channels.some((c, ch) => c.rows.some((_, r) => {
      const at = klysCellAt(native, ch, steps[pi]! + r);
      if (at && native.patterns[at.patternIdx]!.steps[at.stepIdx]!.note !== 48) target = { pi, ch, r, ...at };
      return !!target;
    })));
    expect(target).toBeDefined();
    const setPatternStep = vi.fn();
    vi.spyOn(KlysEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(KlysEngine, 'getInstance').mockReturnValue({ setPatternStep } as unknown as KlysEngine);
    sendKlysGridEdit(target!.pi, target!.ch, target!.r, { note: 49 });
    await vi.waitFor(() => expect(setPatternStep).toHaveBeenCalled());
    expect(useFormatStore.getState().klysNative!.patterns[target!.patternIdx]!.steps[target!.stepIdx]!.note).toBe(48);
    const [patIdx, stepIdx, note, instrument, ctrl, volume, cmdLo, cmdHi] = setPatternStep.mock.calls.at(-1)!;
    expect([patIdx, stepIdx, note]).toEqual([target!.patternIdx, target!.stepIdx, 48]);

    // The engine takes the message and saves the edited note.
    await w.send({ type: 'setPatternStep', patIdx, stepIdx, note, instrument, ctrl, volume, cmdLo, cmdHi });
    (w.posted as unknown as Msg[]).splice(0);
    await w.send({ type: 'serializeSong' });
    const saved = (w.posted as unknown as Msg[]).find((m) => m.type === 'serializeSongResult')!.data!;
    expect((await loaded(saved)).data.patterns[patIdx]!.steps[stepIdx]!.note).toBe(48);
  });
});
