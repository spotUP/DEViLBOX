/**
 * Song parts: the dub moves' target is a part (instrument plus its notes on
 * whatever channel), not a channel. Real songs only.
 * Plan: thoughts/shared/plans/2026-12-05_part-detection-for-dub.md
 */
import { describe, it, expect, vi } from 'vitest';
import { CORPUS, loadCorpusSong } from './classifierCorpus';

vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));

const RUMORS = 'src/__tests__/fixtures/classifier-corpus/rumors-riddim.mod';

async function partsOf(path: string) {
  const { songPartsOf } = await import('../songParts');
  const song = await loadCorpusSong(path);
  const order = song.songPositions ?? [];
  const parts = songPartsOf(song.patterns, order, new Map(song.instruments.map((i) => [i.id, i])));
  return { song, order, parts };
}

describe('song parts', () => {
  it('rumors riddim: the skank and the snare are two parts on the one channel', async () => {
    const { partChannelsAt, nextPartNote } = await import('../songParts');
    const { order, parts } = await partsOf(RUMORS);
    const position = order.indexOf(0); // pattern 0: snare (6) on rows 8/24/40, skank chops (9/10/11) around it
    expect(position).toBeGreaterThanOrEqual(0);

    const skank = parts.parts.get('skank');
    expect(skank?.channels).toEqual([1]);
    expect(skank?.instruments.slice().sort((a, b) => a - b)).toEqual([9, 10, 11]);
    expect(partChannelsAt(parts, 'skank', position)).toEqual([1]);
    // The back-beat hit (instrument 6, verdict 'chord') keeps the channel too.
    expect(partChannelsAt(parts, 'chord', position)).toContain(1);

    // From row 5 the lane's next note is the skank chop on row 7, which owns the
    // lane for one row: the snare lands on row 8. A throw gated on that note
    // sends the chop and not the snare.
    const chop = nextPartNote(parts, 'skank', position, 5, 16, 1);
    expect(chop).toMatchObject({ row: 7, channel: 1, instrument: 9, lengthRows: 1 });
    const snare = nextPartNote(parts, 'chord', position, 5, 16, 1);
    expect(snare).toMatchObject({ row: 8, channel: 1, instrument: 6, lengthRows: 4 });
    // No skank note ever lasts into a snare hit.
    const drumRows = new Set((parts.parts.get('chord')?.byPosition.get(position) ?? []).filter((n) => n.channel === 1).map((n) => n.row));
    for (const n of skank?.byPosition.get(position) ?? []) {
      for (let r = n.row + 1; r < n.row + n.lengthRows; r++) expect(drumRows.has(r)).toBe(false);
    }
  });

  it.each(CORPUS.slice(0, 6).concat(RUMORS))('%s: every note has one part, a lane length and a place', async (path) => {
    const { song, order, parts } = await partsOf(path);
    const seen = new Set<string>();
    for (const part of parts.parts.values()) {
      expect(part.notes.length).toBeGreaterThan(0);
      for (const n of part.notes) {
        const key = `${n.position}:${n.row}:${n.channel}`;
        expect(seen.has(key)).toBe(false); // one part per note
        seen.add(key);
        const rows = song.patterns[order[n.position]].channels[n.channel].rows;
        expect(rows[n.row].note).toBeGreaterThanOrEqual(1);
        expect(n.lengthRows).toBeGreaterThanOrEqual(1);
        expect(n.row + n.lengthRows).toBeLessThanOrEqual(rows.length);
        expect(part.channels).toContain(n.channel);
        expect(part.instruments).toContain(n.instrument);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });
});
