/**
 * Off-beat arpeggio stabs are a skank, not a lead.
 *
 * lickaget.mod channel 3 plays 0xy chord arps (037 / 059) on rows 2, 6, 10 ...
 * with two instruments: one only stabs (skank), the other stabs plus fills
 * (read as lead). They trade the two positions 1-1, and the tie between
 * sections used to go to whichever role was seen first - the lead - so
 * AutoDub skank moves aimed at the wrong channel. A tie no longer goes to
 * lead (the catch-all role). The owner-labelled lead must stay lead.
 *
 * Not listed: `a sleep so deep.mod` ch3 (owner: lead) and space_debris ch0
 * (draft label: bass) read as bass with no tie (24/11 and 29/7/5 positions,
 * measured 2026-11-30), so they say nothing about this tie rule; the sleep
 * miss is scored in channelClassifierScore.test.ts.
 */
import { describe, it, expect, vi } from 'vitest';
import { loadCorpusSong } from './classifierCorpus';

vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));

async function roles(path: string) {
  const { classifySongRoles } = await import('../ChannelNaming');
  const song = await loadCorpusSong(path);
  return classifySongRoles(song.patterns, new Map(song.instruments.map((i) => [i.id, i])), song.songPositions ?? []);
}

describe('arpeggiated off-beat stabs classify as skank', () => {
  it('lickaget.mod channel 3 is the skank', async () => {
    const r = await roles('src/__tests__/fixtures/classifier-corpus/lickaget.mod');
    expect(r[2]).toBe('skank');
    expect(r.slice(0, 2)).toEqual(['percussion', 'bass']);
  });

  // Owner report 2026-12-05: channel 2 is an obvious skank - G-3 chops on
  // beats 2 and 4 (rows 4, 12) with swung ghost chops, never on beats 1/3 -
  // but the 250 ms chop samples read as drums and the channel as percussion.
  it('rumors-riddim.mod channel 2 (back-beat chops) is the skank', async () => {
    const { analyzeSong } = await import('../songAnalyzer');
    const song = await loadCorpusSong('src/__tests__/fixtures/classifier-corpus/rumors-riddim.mod');
    const inst = new Map(song.instruments.map((i) => [i.id, i]));
    const r = await roles('src/__tests__/fixtures/classifier-corpus/rumors-riddim.mod');
    expect(r[1]).toBe('skank');
    const parts = analyzeSong(song.patterns, song.songPositions ?? [], inst).parts;
    for (const id of [9, 10, 11]) expect(parts.get(`${id}:1`)?.harmonyKind, `instrument ${id}`).toBe('skank');
    expect(parts.get('6:1')?.harmonyKind).not.toBe('skank');
  });

  it.each([
    ['src/__tests__/fixtures/micro15-goto80.mod', 3],
  ])('%s channel %i stays lead', async (path, ch) => {
    expect((await roles(path))[ch]).toBe('lead');
  });
});
