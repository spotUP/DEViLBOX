/**
 * Hively waveform numbers are read the way the replayer reads them.
 *
 * aces_high.ahx (owner report 2026-12-09): channel 1 carries the drums but was
 * classified lead, so "No Drums" sent Chip Metal to every channel. The timbre
 * reader took performance-list waveform 3 as noise; the replayer does
 * `vc_Waveform = ple_Waveform - 1` (hvl_replay.c), so 3 is square and 4 is
 * noise. The square arpeggios came out as drums and the noise snare as bass.
 */
import { describe, it, expect } from 'vitest';
import { classifyInstrument } from '../ChannelNaming';
import { analyzeSong } from '../songAnalyzer';
import { loadCorpusSong } from './classifierCorpus';
import type { InstrumentConfig } from '@typedefs/instrument';

describe('aces_high.ahx synth drums', () => {
  it('finds the noise snare and leaves the square arpeggios pitched', async () => {
    const song = await loadCorpusSong('public/data/songs/ahx/aces_high.ahx');
    const byId = new Map(song.instruments.map((i) => [i.id, i as InstrumentConfig]));
    expect(classifyInstrument(byId.get(6)!).role).toBe('percussion');
    expect(classifyInstrument(byId.get(10)!).subrole).toBe('kick');
    expect(classifyInstrument(byId.get(3)!).role).not.toBe('percussion');
  });

  // Owner decision 2026-12-09: synth percussion >= 0.8 outranks the pitch
  // count (inst 6 plays 18 pitches, inst 10 plays 16).
  it('reads the drum channel as drums, not lead', async () => {
    const song = await loadCorpusSong('public/data/songs/ahx/aces_high.ahx');
    const a = analyzeSong(song.patterns, song.songPositions ?? [], new Map(song.instruments.map((i) => [i.id, i as InstrumentConfig])));
    // The drum channel is where the snare (inst 6) plays most; its stray hits
    // on the harmony and lead channels do not make those channels drums.
    const snareParts = [...a.parts].filter(([k]) => k.startsWith('6:'));
    expect(snareParts.length).toBeGreaterThan(0);
    const [drumKey] = snareParts.reduce((best, p) => (p[1].usage.onsets > best[1].usage.onsets ? p : best));
    expect(a.channelRoles[Number(drumKey.split(':')[1])]).toBe('drums');
    expect(a.channelRoles.filter((r) => r === 'drums').length).toBeLessThan(a.channelRoles.length);
  });
});
