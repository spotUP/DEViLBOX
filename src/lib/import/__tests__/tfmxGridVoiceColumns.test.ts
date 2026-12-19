/**
 * TFMX grid columns are Paula voices, not trackstep tracks (owner report: "the notes in channel 4
 * for the drums are missing completely", mdat.turrican_bonus). The decoder sends every note to the
 * voice its command names (Chris/TFMXDecoder.cpp noteCmd: channelToVoiceMap[cd & 7], AND 3 for a
 * four-voice module), so Turrican's drum patterns, which sit on tracks 0-2, play on voice 3. The
 * grid must show each note in the column of the voice that sounds it.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { TFMX_NOTE_EFFTYP } from '@/types/tfmxNative';
import { tfmxTrackTiming } from '@/lib/import/formats/TFMXParser';

const DIR = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');

/** Ticks with a note, per voice, in one TFMX pattern up to a pattern tick, read from the raw bytes the way the decoder routes them. */
function rawNoteTicksPerVoice(mdat: Uint8Array, pointers: number[], patternOffset: number, lastTick: number, step: number): number[][] {
  const perVoice: number[][] = [[], [], [], []];
  // The decoder's own walk (tfmxTrackTiming, Chris/Pattern.cpp), loop passes included: the grid shows each pass
  // (owner 2026-12-18). A pass that repeats inside one row is shown once.
  const runs = tfmxTrackTiming(mdat, pointers, patternOffset).runs;
  const seen = new Set<string>();
  for (let i = 0; i + 1 < runs.length; i += 2) {
    const o = runs[i], tick = runs[i + 1], key = `${o}:${Math.floor(tick / step)}`;
    if (tick > lastTick || mdat[o] >= 0xF0 || seen.has(key)) continue;
    seen.add(key);
    perVoice[mdat[o + 2] & 3].push(tick);
  }
  return perVoice;
}

describe('TFMX grid: a note sits in the column of the voice it plays on (mdat.turrican_bonus)', () => {
  it('every voice of every step shows the notes the decoder plays on it', async () => {
    const mdatBytes = readFileSync(resolve(DIR, 'mdat.turrican_bonus'));
    const smplBytes = readFileSync(resolve(DIR, 'smpl.turrican_bonus'));
    const mdat = new Uint8Array(mdatBytes);
    const companions = new Map<string, ArrayBuffer>([['smpl.turrican_bonus', smplBytes.buffer.slice(smplBytes.byteOffset, smplBytes.byteOffset + smplBytes.byteLength) as ArrayBuffer]]);
    const file = new File([mdatBytes], 'mdat.turrican_bonus');
    const song = await parseModuleToSong(file, undefined, undefined, undefined, companions);

    const native = song.tfmxNative!;
    expect(native).toBeDefined();
    let voice3Notes = 0;
    native.gridSteps.forEach((step, gridPattern) => {
      const entry = native.tracksteps.find((t) => t.stepIndex === step)!;
      // The step ends on the first F0 any track reaches: notes before that tick are shown, notes after it are
      // not, and a note on that tick only when its track runs before the ending one.
      const end = native.gridStepTicks![gridPattern];
      // A row is the song's step (owner 2026-12-17): notes of one voice in one row stack, the note column holds one
      // and each other one shows as a K effect column. Nothing is dropped, so every note command counts.
      const before = [0, 0, 0, 0], upTo = [0, 0, 0, 0];
      entry.voices.forEach((v) => {
        if (v.patternNum < 0) return;
        rawNoteTicksPerVoice(mdat, native.patternPointers, native.patternPointers[v.patternNum], end - 1, native.gridTicksPerRow ?? 1).forEach((ticks, voice) => { before[voice] += ticks.length; });
        rawNoteTicksPerVoice(mdat, native.patternPointers, native.patternPointers[v.patternNum], end, native.gridTicksPerRow ?? 1).forEach((ticks, voice) => { upTo[voice] += ticks.length; });
      });
      const typs = ['effTyp', 'effTyp2', 'effTyp3', 'effTyp4', 'effTyp5', 'effTyp6', 'effTyp7', 'effTyp8'] as const;
      const shown = song.patterns[gridPattern].channels.slice(0, 4).map((c) => c.rows.reduce((n, r) => n + (r.note > 0 && r.note < 97 ? 1 : 0) + typs.filter((k) => r[k] === TFMX_NOTE_EFFTYP).length, 0));
      shown.forEach((n, voice) => {
        expect(n, `step ${step} voice ${voice}`).toBeGreaterThanOrEqual(before[voice]);
        expect(n, `step ${step} voice ${voice}`).toBeLessThanOrEqual(upTo[voice]);
      });
      voice3Notes += shown[3];
    });
    // The drums: voice 3 (the owner's "channel 4") carries notes.
    expect(voice3Notes).toBeGreaterThan(0);
    expect(song.patterns[1].channels[3].rows.some((r) => r.note > 0)).toBe(true);
  }, 60_000);
});
