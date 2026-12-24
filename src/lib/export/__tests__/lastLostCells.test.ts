/** The last cells an exporter lost: what is typed reads back from the format's own bytes, or the grid refuses it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

import type { TrackerCell } from '@/types';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';
import { encodeStoredCell, storedCellNote } from '@/engine/uade/UADEPatternEncoder';
import { encodeSTPCell } from '@/engine/uade/encoders/STPEncoder';
import { encodeXMFCell } from '@/engine/uade/encoders/XMFEncoder';
import { parseAMSFile } from '@/lib/import/formats/AMSParser';
import { daveLoweEncoderForStep } from '@/lib/import/formats/DaveLoweParser';
import { fieldStoreRefusal } from '@/lib/import/emptyRowRefusal';
import { useFormatStore } from '@/stores/useFormatStore';
import { layoutEditRefusal, useTrackerStore } from '@/stores/useTrackerStore';
import { exportNativeSong } from '../nativeExportRouter';
import { LAYOUT_FIXTURES } from './exporterFixtures.map';
import { readFixture } from './exporterHarness.shared';
import { shimOpenMptScriptTag } from './openMptShim';

const cell = (c: Partial<TrackerCell>): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...c });
const bufferOf = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
/** The effect after a trip through the cell's bytes, over an empty stored cell. */
function effectBack(effTyp: number, eff: number): [number, number] {
  const layout = useFormatStore.getState().uadePatternLayout!;
  const out = layout.decodeCell!(encodeStoredCell(layout, 0, 0, 0, cell({ effTyp, eff }), new Uint8Array(layout.bytesPerCell))!);
  return [out.effTyp, out.eff];
}

describe('an effect typed in the grid reads back from the file', () => {
  beforeEach(() => shimOpenMptScriptTag());

  it('SoundTracker Pro II', async () => {
    await importSong(LAYOUT_FIXTURES.stp);
    for (const [t, e] of [[1, 5], [3, 5], [4, 0x43], [9, 8], [10, 0x40], [10, 4], [11, 3], [12, 32], [14, 0x93], [14, 0xA4], [15, 4], [15, 125]]) {
      expect(effectBack(t, e), `${t}/${e}`).toEqual([t, e]);
    }
    expect([...encodeSTPCell(cell({ effTyp: 12, eff: 32 }))].slice(2)).toEqual([0x0C, 32]);
  });

  it('Imperium Galactica XMF: volume, extended commands, and no command that makes the loader give up', async () => {
    await importSong(LAYOUT_FIXTURES.xmf);
    for (const [t, e] of [[5, 0x20], [6, 2], [12, 0], [12, 1], [12, 32], [12, 64], [14, 0xC3], [15, 6]]) expect(effectBack(t, e), `${t}/${e}`).toEqual([t, e]);
    expect(encodeXMFCell(cell({ effTyp: 0x14, eff: 1 }))[2]).toBe(0);
  });

  it('OctaMED: the tempo is the parameter this song reads as that tempo', async () => {
    await importSong(LAYOUT_FIXTURES.mmdc);
    for (const [t, e] of [[12, 32], [15, 6], [15, 73]]) expect(effectBack(t, e), `${t}/${e}`).toEqual([t, e]);
    expect(Math.abs(effectBack(15, 140)[1] - 140)).toBeLessThan(5);
  });
});

it('Future Composer: every note of the note byte reads back, and none turns into a note off', async () => {
  await importSong('public/data/songs/future-composer-1.4/anthrox.fc');
  const layout = useFormatStore.getState().uadePatternLayout!;
  // null: encodeStoredCell found no bytes for the note.
  const back = (note: number): number | null => {
    const bytes = encodeStoredCell(layout, 0, 0, 0, cell({ note }), new Uint8Array(2));
    return bytes && storedCellNote(layout, 0, 0, 0, bytes);
  };
  for (let n = 14; n <= 85; n++) expect(back(n)).toBe(n);
  expect([back(13), back(86), back(97)]).toEqual([null, null, 97]);
  const refusal = (note: number): string | null => layoutEditRefusal(0, 0, 0, cell({ note }));
  expect([refusal(13), refusal(86)]).toEqual([expect.stringMatching(/no such note/), expect.stringMatching(/no such note/)]);
  expect([refusal(14), refusal(85)]).toEqual([null, null]);
});

it('MusicLine: an instrument on a row without a note is shown, as the replayer uses it', async () => {
  await importSong(LAYOUT_FIXTURES.musicLine);
  const at = useTrackerStore.getState().patterns[0].channels[0].rows.findIndex((r) => !r.note && !r.instrument && !r.effTyp);
  useTrackerStore.getState().setCell(0, at, { instrument: 4 }, 0);
  const out = (await exportNativeSong(null, {}))!;
  const { parseMusicLineFile } = await import('@/lib/import/formats/MusicLineParser');
  const again = parseMusicLineFile(new Uint8Array(await new Response(out.data as BodyInit).arrayBuffer()))!;
  expect(again.patterns[0].channels[0].rows[at]).toMatchObject({ note: 0, instrument: 4 });
});

describe('what the format has no place for is refused', () => {
  it('David Hanney: an effect value above 0F', () => {
    expect(fieldStoreRefusal('davidHanney', cell({ effTyp: 12, eff: 32 }), cell({}))).toMatch(/up to 0F/);
    expect(fieldStoreRefusal('davidHanney', cell({ note: 40, effTyp: 12, eff: 32 }), cell({}))).toMatch(/up to 0F/);
    expect(fieldStoreRefusal('davidHanney', cell({ effTyp: 12, eff: 15 }), cell({}))).toBeNull();
  });

  it('Dave Lowe: an instrument inside a held note, not in a rest', () => {
    const { refuseCell } = daveLoweEncoderForStep(1);
    const typed = cell({ instrument: 2 });
    const refusal = (before: number, was = cell({})): string | null => refuseCell!(typed, 0, { rows: [cell({ note: before }), cell({}), typed], row: 2, was });
    expect(refusal(40)).toMatch(/while a note is held/);
    expect([refusal(97), refusal(0), refusal(40, cell({ instrument: 1 }))]).toEqual([null, null, null]);
  });
});

describe('Velvet Studio (AMS)', () => {
  beforeEach(() => shimOpenMptScriptTag());

  it('shows the notes libopenmpt plays, row for row', async () => {
    const raw = readFixture(LAYOUT_FIXTURES.ams);
    const { parseWithOpenMPT } = await import('@/lib/import/wasm/OpenMPTConverter');
    const theirs = await parseWithOpenMPT(bufferOf(raw), 'kernel.ams');
    const ours = parseAMSFile(new Uint8Array(raw), 'kernel.ams')!;
    const notes = (s: typeof ours) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => `${r.note}/${r.instrument}`).join(' ')));
    expect(ours.songPositions).toEqual(theirs.songPositions);
    expect(ours.patterns.map((p) => [p.length, p.channels.length])).toEqual(theirs.patterns.map((p) => [p.length, p.channels.length]));
    expect(notes(ours)).toEqual(notes(theirs));
    expect([ours.initialSpeed, ours.initialBPM]).toEqual([theirs.initialSpeed, theirs.initialBPM]);
    const pitch = (s: typeof ours) => s.instruments.filter((i) => i.sample?.audioBuffer).map((i) => [i.id, i.sample!.baseNote, i.sample!.sampleRate, i.sample!.audioBuffer!.byteLength, i.sample!.detune, i.sample!.loopType, ...(i.sample!.loop ? [i.sample!.loopStart, i.sample!.loopEnd] : [])]);
    expect(pitch(ours)).toEqual(pitch(theirs));
  });

  it('keeps the instrument numbers when a slot before them has no samples', async () => {
    const raw = readFixture(LAYOUT_FIXTURES.ams);
    const header = 8 + raw[7]; // version low, version high, instrument count
    const first = header + 7 + (raw[header] >= 2 ? 8 : 3);
    const gapped = new Uint8Array([...raw.subarray(0, first), 0, 0, ...raw.subarray(first)]); // no name, no samples
    gapped[header + 2]++;
    const { parseWithOpenMPT } = await import('@/lib/import/wasm/OpenMPTConverter');
    const theirs = await parseWithOpenMPT(bufferOf(gapped), 'gapped.ams');
    const ours = parseAMSFile(gapped, 'gapped.ams')!;
    const sounding = (s: typeof ours) => s.instruments.filter((i) => i.sample?.audioBuffer).map((i) => [i.id, i.sample!.sampleRate]);
    expect(sounding(ours)[0][0]).toBe(2);
    expect(sounding(ours)).toEqual(sounding(theirs));
  });

  it('an edited song is saved as AMS with only that cell changed, and the edit reaches the playing module', async () => {
    await importSong(LAYOUT_FIXTURES.ams);
    const before = structuredClone(useTrackerStore.getState().patterns);
    const bridge = await import('@/engine/libopenmpt/OpenMPTEditBridge');
    expect(bridge.isActive()).toBe(true);
    useTrackerStore.getState().setCell(0, 5, { note: 49, instrument: 1 }, 0);
    const out = (await exportNativeSong(null, {}))!;
    expect(out.filename).toMatch(/\.ams$/);
    const again = parseAMSFile(new Uint8Array(await new Response(out.data as BodyInit).arrayBuffer()), 'x.ams')!;
    before[0].channels[0].rows[5] = { ...before[0].channels[0].rows[5], note: 49, instrument: 1 };
    const grid = (ps: typeof before) => ps.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff].join('/')).join(' ')));
    expect(grid(again.patterns)).toEqual(grid(before));
  });
});
