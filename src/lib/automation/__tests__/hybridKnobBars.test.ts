/**
 * The knob column of an Amiga Hybrid track as bar columns: one column per knob the track moves,
 * drawn from the same lanes the S and Z codes make. Showing them stores nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { knobBarsExtra, laneStripeReserve } from '@engine/renderer/laneRects';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useUIStore } from '@/stores/useUIStore';
import { startHybridLanes } from '../hybridLanes';
import { stripeCounts, stripeParameters } from '../laneBars';
import { buildLanesSnapshot } from '../laneSnapshot';

const FILE = readFileSync(resolve('public/data/songs/amiga-hybrid/test-song.hyb'));
const SET = 0x10, CH = 0, CELL_W = 90;
const EMPTY = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
const settled = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });
const auto = () => useAutomationStore.getState();
let stop = (): void => {};
let restoreFetch = (): void => {};
let patternId = '';
let channel: unknown;
const snapshot = (options = {}) => buildLanesSnapshot(useTrackerStore.getState().patterns, auto().curves, auto().channelLanes, null, options)?.[patternId]?.[CH] ?? null;

beforeAll(async () => {
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  const song = await parseAmigaHybridFile(FILE.buffer.slice(FILE.byteOffset, FILE.byteOffset + FILE.length) as ArrayBuffer, 'test-song.hyb');
  stop = startHybridLanes();
  auto().reset();
  useInstrumentStore.setState({ instruments: structuredClone(song.instruments), currentInstrumentId: song.instruments[0].id });
  useFormatStore.setState({ amigaHybridFileData: song.amigaHybridFileData ?? null });
  const patterns = structuredClone(song.patterns);
  const at = song.songPositions[0];
  // Two knobs on the first track: knob 0 set on rows 4 and 12, knob 1 set on row 8.
  const cells: Record<number, object> = { 0: { note: 37, instrument: song.instruments[0].id }, 4: { effTyp: SET, eff: 0, eff2: 40 }, 8: { effTyp: SET, eff: 1, eff2: 90 }, 12: { effTyp: SET, eff: 0, eff2: 200 } };
  // Every pattern is emptied: a track has one bar column per knob it moves anywhere in the song (stripeParameters), and the song's own patterns move more.
  patterns.forEach((p, index) => p.channels.forEach((c, i) => { c.rows = c.rows.map((_, row) => ({ ...EMPTY, ...(index === at && i === CH ? cells[row] : {}) })); }));
  useTrackerStore.setState({ patterns, patternOrder: [...song.songPositions], currentPatternIndex: at, currentPositionIndex: 0 });
  await settled();
  patternId = patterns[at].id;
  channel = patterns[at].channels[CH];
});
afterAll(() => { stop(); restoreFetch(); });

describe('the knob column as bar columns', () => {
  it('a track with two knobs has two bar columns and no stripe for them', () => {
    const knobs = stripeParameters(auto().curves, CH, true);
    expect(knobs).toHaveLength(2);
    const bars = snapshot({ knobBars: true })!;
    expect(bars.knobBars).toHaveLength(2);
    expect(bars.stripes ?? []).toHaveLength(0);
    expect(stripeCounts(auto().curves, 'cells')[CH]).toBe(2);
    expect(stripeCounts(auto().curves, 'stored')[CH] ?? 0).toBe(0);
    // The track grows by one knob cell for the second knob, and by nothing else.
    expect(knobBarsExtra(bars, channel as never, CELL_W)).toBe(CELL_W);
    expect(laneStripeReserve(bars, channel as never, CELL_W)).toBe(CELL_W);
  });

  it('the bars are the lanes the code view draws as stripes, also with the lanes switched off', () => {
    const codes = snapshot()!;
    const bars = snapshot({ knobBars: true })!;
    expect(codes.knobBars).toBeUndefined();
    expect(bars.knobBars).toEqual(codes.stripes);
    expect(snapshot({ knobBars: true, knobBarsOnly: true })!.knobBars).toEqual(codes.stripes);
  });

  it('an edit in one view is in the other, and showing bars stores nothing', async () => {
    const before = JSON.stringify(auto().curves);
    snapshot({ knobBars: true });
    snapshot({ knobBars: true, knobBarsOnly: true });
    expect(JSON.stringify(auto().curves)).toBe(before);
    useTrackerStore.getState().setCell(CH, 6, { effTyp: SET, eff: 1, eff2: 10 }); // typed as a code
    await settled();
    expect(snapshot({ knobBars: true })!.knobBars).toEqual(snapshot()!.stripes);
    expect(JSON.stringify(snapshot({ knobBars: true }))).not.toBe(JSON.stringify(null));
    expect(JSON.stringify(auto().curves)).not.toBe(before);
  });

  it('settings saved before the switch existed open with bars', () => {
    expect(useUIStore.getState().showKnobCodes).toBe(false);
    const merge = useUIStore.persist.getOptions().merge!;
    const { showKnobCodes: _dropped, ...old } = useUIStore.getState();
    expect((merge({ ...old, showAutomationLanes: false }, useUIStore.getState()) as { showKnobCodes: boolean }).showKnobCodes).toBe(false);
    expect((merge({ ...old, showKnobCodes: true }, useUIStore.getState()) as { showKnobCodes: boolean }).showKnobCodes).toBe(true);
  });
});
