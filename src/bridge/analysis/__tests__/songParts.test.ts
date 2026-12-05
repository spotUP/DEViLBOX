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

  // The beat grid follows the song's speed, never coarser than 4 rows (measured:
  // world class dub at F0C/F07 loses its one-drop snare on a 2-row beat).
  it.each([
    ['world class dub', 4],
    ['follow me to hell', 8], // speed 2
    ['rumors-riddim', 4], // F06/F03 swing pairs
  ])('%s: onsets carry a %i-row beat and the rows they hold the lane', async (name, rowsPerBeat) => {
    const { analyzeSong } = await import('../songAnalyzer');
    const song = await loadCorpusSong(CORPUS.concat(RUMORS).find((p) => p.includes(name))!);
    const analysis = analyzeSong(song.patterns, song.songPositions ?? [], new Map(song.instruments.map((i) => [i.id, i])));
    expect(analysis.onsets.length).toBeGreaterThan(0);
    for (const o of analysis.onsets) {
      expect(o.rowsPerBeat).toBe(rowsPerBeat);
      expect(o.lengthRows).toBeGreaterThanOrEqual(1);
    }
  });

  it('bookworm: instrument 18 on channel 5 is two parts by register, the low one a bass', async () => {
    const { analyzeSong } = await import('../songAnalyzer');
    const { partKindOf } = await import('../songParts');
    const song = await loadCorpusSong(CORPUS.find((p) => p.includes('bookworm'))!);
    // The low part lives past order 25, whose B01 loops the song: the replayer
    // never reaches it. Read orders 26+ as their own song (unverified: probably a
    // second subsong whose IT end markers the importer drops).
    const analysis = analyzeSong(song.patterns, (song.songPositions ?? []).slice(26), new Map(song.instruments.map((i) => [i.id, i])));
    const low = analysis.onsets.filter((o) => o.part === '18:5:lo');
    const high = analysis.onsets.filter((o) => o.part === '18:5');
    expect(low.length).toBeGreaterThanOrEqual(8);
    expect(high.length).toBeGreaterThan(low.length);
    expect(Math.min(...high.map((o) => o.pitch)) - Math.max(...low.map((o) => o.pitch))).toBeGreaterThanOrEqual(12);
    expect(partKindOf(analysis.parts.get('18:5:lo')!)).toBe('bass');
  });

  // An octave bass hops registers note by note: one part, not two.
  it('hexplosion: the octave bass (instrument 5, channel 1) stays one part', async () => {
    const { analyzeSong } = await import('../songAnalyzer');
    const song = await loadCorpusSong(CORPUS.find((p) => p.includes('hexplosion'))!);
    const analysis = analyzeSong(song.patterns, song.songPositions ?? [], new Map(song.instruments.map((i) => [i.id, i])));
    expect([...analysis.parts.keys()].filter((k) => k === '5:1' || k.startsWith('5:1:'))).toEqual(['5:1']);
  });
  // A tracker chord is one note per channel: each voice alone reads as a lead.
  it.each([
    ['1 for me', 8, [6, 7, 8]], // a triad, one voice per channel
    ['hexplosion', 7, [2, 3]], // two voices that never move by step
    ['dirty walk', 47, [17, 18, 19, 20]], // two-voice chord (17/19) with its late copy (18/20); 17/19 meet in octaves on 3 of 12 strikes
  ])('%s: instrument %i struck together on channels %j is one chord part, not leads', async (name, instrument, channels) => {
    const { parts } = await partsOf(CORPUS.find((p) => p.includes(name))!);
    const on = (kind: 'lead' | 'chord', channel: number) => (parts.parts.get(kind)?.notes ?? []).filter((n) => n.instrument === instrument && n.channel === channel).length;
    for (const channel of channels) {
      expect(on('chord', channel)).toBeGreaterThanOrEqual(8);
      expect(on('lead', channel)).toBe(0);
    }
  });

  // A twin lead in thirds also strikes together, but it moves by step: still the lead.
  it('aces high: the twin lead (instrument 11, channels 2 and 3) stays a lead', async () => {
    const { parts } = await partsOf(CORPUS.find((p) => p.includes('aces_high'))!);
    for (const channel of [2, 3]) {
      expect((parts.parts.get('lead')?.notes ?? []).filter((n) => n.instrument === 11 && n.channel === channel).length).toBeGreaterThanOrEqual(8);
      expect((parts.parts.get('chord')?.notes ?? []).some((n) => n.instrument === 11 && n.channel === channel)).toBe(false);
    }
  });
  // A channel that repeats another channel's line a few rows later is that part's echo, not a second part.
  it.each([
    ['airwolf', 11, 9, 8, 'lead'], // six rows late
    ['airwolf', 8, 4, 3, 'lead'], // three rows late
    ['dirty walk', 41, 10, 9, 'skank'], // read as a lead on its own; the source is a skank
  ] as const)('%s: instrument %i on channel %i is the echo of channel %i, in the same %s part', async (name, instrument, channel, source, kind) => {
    const { parts } = await partsOf(CORPUS.find((p) => p.includes(name))!);
    const on = (ch: number) => [...parts.parts.values()].flatMap((p) => p.notes.filter((n) => n.instrument === instrument && n.channel === ch).map((n) => ({ kind: p.kind, echoOf: n.echoOf })));
    expect(on(channel).length).toBeGreaterThanOrEqual(8);
    for (const n of on(channel)) expect(n).toEqual({ kind, echoOf: source });
    expect(on(source).length).toBeGreaterThanOrEqual(8);
    for (const n of on(source)) expect(n).toEqual({ kind, echoOf: undefined });
  });

  // Chord voices and lanes that only share a rhythm are not echoes.
  it.each(['rumors-riddim', 'bookworm', '1 for me'])('%s: the chord voices are nobody\'s echo', async (name) => {
    const { parts } = await partsOf(CORPUS.concat(RUMORS).find((p) => p.includes(name))!);
    const echoes = [...parts.parts.values()].flatMap((p) => p.notes.filter((n) => n.echoOf !== undefined).map((n) => `${n.instrument}:${n.channel}`));
    expect([...new Set(echoes)]).toEqual(name === '1 for me' ? ['8:11'] : []); // 1 for me: 8:11 repeats 8:9 three rows late
  });

  // A pattern break or position jump ends the position: the rows after it never play,
  // so no note sits there and the last note of a lane lasts to the break, not to the pattern's end.
  it.each(['redrum', 'JosSs-Cream', 'world class dub', 'airwolf'])('%s: no part note sits or lasts beyond a pattern break', async (name) => {
    const { song, order, parts } = await partsOf(CORPUS.find((p) => p.includes(name))!);
    const breakOf = (position: number) => {
      const channels = song.patterns[order[position]]?.channels ?? [];
      for (let row = 0; row < (channels[0]?.rows.length ?? 0); row++) {
        const cell = channels.map((c) => c.rows[row]).find((c) => c.effTyp === 11 || c.effTyp === 13);
        if (cell) return { row, nextRow: cell.effTyp === 13 ? cell.eff : 0 };
      }
      return undefined;
    };
    let endAtBreak = 0;
    for (let position = 0; position < order.length; position++) {
      const end = breakOf(position);
      if (!end || breakOf(position - 1)?.nextRow) continue; // only positions that start on row 0
      if (end.row + 1 >= song.patterns[order[position]].channels[0].rows.length) continue; // a break on the last row cuts nothing
      for (const part of parts.parts.values()) {
        for (const n of part.byPosition.get(position) ?? []) {
          expect(n.row + n.lengthRows).toBeLessThanOrEqual(end.row + 1);
          if (n.row + n.lengthRows === end.row + 1) endAtBreak++;
        }
      }
    }
    expect(endAtBreak).toBeGreaterThan(0);
  });

  let nightmare: Awaited<ReturnType<typeof loadCorpusSong>> | undefined;
  // The song's starting speed and BPM (the transport's, which the owner edits) set the beat grid.
  // One patterns array for every case: an edit must refresh the cached analysis.
  it.each([
    ['as loaded', { speed: 6, bpm: 125 }, 4],
    ['speed 3', { speed: 3, bpm: 125 }, 8],
    ['speed 6 at 250 BPM', { speed: 6, bpm: 250 }, 8],
    ['speed 12 at 250 BPM', { speed: 12, bpm: 250 }, 4],
  ] as const)('nightmare on acid, %s: %j gives %i rows per beat', async (_label, timing, rowsPerBeat) => {
    const { analyzeSong } = await import('../songAnalyzer');
    const { useTransportStore } = await import('@stores/useTransportStore');
    nightmare ??= await loadCorpusSong(CORPUS.find((p) => p.includes('nightmare on acid'))!);
    useTransportStore.setState({ speed: timing.speed, bpm: timing.bpm });
    const analysis = analyzeSong(nightmare.patterns, nightmare.songPositions ?? [], new Map(nightmare.instruments.map((i) => [i.id, i])));
    expect(new Set(analysis.onsets.map((o) => o.rowsPerBeat))).toEqual(new Set([rowsPerBeat]));
  });
  it('airwolf: the song plays the order the replayer plays (B01 at position 9 loops)', async () => {
    const { analyzeSong } = await import('../songAnalyzer');
    const song = await loadCorpusSong(CORPUS.find((p) => p.includes('airwolf'))!);
    const analysis = analyzeSong(song.patterns, song.songPositions ?? [], new Map(song.instruments.map((i) => [i.id, i])));
    const orders = new Set(analysis.onsets.map((o) => o.orderIndex));
    expect(Math.max(...orders)).toBe(9); // order positions 10-13 are never reached
  });

  it('micro15: an E6x loop plays its rows twice, the parts count each cell once', async () => {
    const { analyzeSong } = await import('../songAnalyzer');
    const path = CORPUS.find((p) => p.includes('micro15'))!;
    const song = await loadCorpusSong(path);
    const analysis = analyzeSong(song.patterns, song.songPositions ?? [], new Map(song.instruments.map((i) => [i.id, i])));
    const passes = new Set(analysis.onsets.map((o) => o.position)).size;
    expect(passes).toBeGreaterThan(new Set(analysis.onsets.map((o) => o.orderIndex)).size);
    const { parts } = await partsOf(path);
    const keys = [...parts.parts.values()].flatMap((p) => p.notes.map((n) => `${n.position}:${n.row}:${n.channel}`));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
