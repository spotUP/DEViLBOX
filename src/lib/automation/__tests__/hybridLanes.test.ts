/**
 * The automation lanes of an Amiga Hybrid song are its Set and Slide commands: drawn from the cells, written into them, undone,
 * exported and loaded with them, and never stored or played a second time.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => { throw new Error('no audio'); },
  peekTrackerReplayer: () => null,
}));

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TrackerCell } from '@/types';
import { interpolateAutomationValue, type AutomationCurve } from '@/types/automation';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { HYBRID_PARAMS } from '@/engine/amigahybrid/amigaHybridParams';
import { exportAmigaHybrid } from '@/lib/export/AmigaHybridExporter';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { knobLaneMoves } from '@/midi/performance/parameterRouter';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { hybridKnobTicks, hybridRowTicks } from '../hybridKnobLane';
import { hybridLaneSeed, startHybridLanes } from '../hybridLanes';
import { buildLanesSnapshot } from '../laneSnapshot';

const FILE = readFileSync(resolve('public/data/songs/amiga-hybrid/test-song.hyb'));
const SET = 0x10, SLIDE = 0x11, CH = 0, VOLUME = 'amigaHybrid.volume';
const EMPTY = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

let stop = (): void => {};
let restoreFetch = (): void => {};
let song: Awaited<ReturnType<typeof parseAmigaHybridFile>>;
const settled = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });
const auto = () => useAutomationStore.getState();
const pattern = () => useTrackerStore.getState().patterns[song.songPositions[0]];
const cells = (): TrackerCell[] => pattern().channels[CH].rows;
const commands = (): number[][] => cells().flatMap((c, row) => (c.effTyp ? [[row, c.effTyp, c.eff, c.eff2 ?? 0]] : []));
const lane = (parameter = VOLUME): AutomationCurve | undefined =>
  auto().curves.find((c) => c.patternId === pattern().id && c.channelIndex === CH && c.parameter === parameter);
const volumeDef = () => HYBRID_PARAMS[patch().kind].find((p) => p.offset === 0)!;
const patch = () => useInstrumentStore.getState().instruments[0].amigaHybrid!;

/** The first pattern of the song with an empty first track, but for the note of the first instrument and what `at` holds. */
async function load(at: Record<number, Partial<TrackerCell>> = {}): Promise<void> {
  auto().reset();
  useHistoryStore.getState().clearHistory();
  useInstrumentStore.setState({ instruments: structuredClone(song.instruments), currentInstrumentId: song.instruments[0].id });
  useFormatStore.setState({ amigaHybridFileData: song.amigaHybridFileData ?? null });
  const patterns = structuredClone(song.patterns);
  const { channels } = patterns[song.songPositions[0]];
  channels.forEach((c, i) => { c.rows = c.rows.map((_, row) => ({ ...EMPTY, ...(i === CH ? { ...(row ? {} : { note: 37, instrument: song.instruments[0].id }), ...at[row] } : {}) })); });
  useTrackerStore.setState({ patterns, patternOrder: [...song.songPositions], currentPatternIndex: song.songPositions[0], currentPositionIndex: 0 });
  await settled();
}

beforeAll(async () => {
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  song = await parseAmigaHybridFile(FILE.buffer.slice(FILE.byteOffset, FILE.byteOffset + FILE.length) as ArrayBuffer, 'test-song.hyb');
  setGridBaseline(baselineOf(song.patterns)); // as applySong does: the exporter writes the cells that differ from it
  stop = startHybridLanes();
});
afterAll(() => { stop(); restoreFetch(); });
beforeEach(() => load());

describe('a lane is drawn from the cells', () => {
  it('the first knob of the patch is the one these tests move', () => {
    expect(`amigaHybrid.${volumeDef().key}`).toBe(VOLUME);
  });
  it('the strip on screen holds what the player has at the start of each row', async () => {
    await load({ 4: { effTyp: SET, eff: 0, eff2: 40 }, 8: { effTyp: SLIDE, eff: 0, eff2: 3 }, 9: { effTyp: SLIDE, eff: 0, eff2: 3 }, 12: { effTyp: SET, eff: 0, eff2: 200 } });
    const curve = lane()!;
    expect(curve.fromCells).toBe(true);
    const snapshot = buildLanesSnapshot(useTrackerStore.getState().patterns, auto().curves, auto().channelLanes, null);
    expect(JSON.stringify(snapshot)).toContain('volume');
    const ticks = hybridRowTicks(cells().map((c) => [c]), song.initialSpeed);
    const played = hybridKnobTicks(cells(), { parameter: 0, max: 255, start: 0, ticks, reload: () => patch().params[0] });
    for (let row = 4; row < cells().length; row++) { // the lane begins at its first command
      expect(Math.round(interpolateAutomationValue(curve.points, row, curve.interpolation, curve.mode)! * 255)).toBe(played[row].at(-1));
    }
  });
  it('a typed command moves the lane, and a deleted one empties it', async () => {
    useTrackerStore.getState().setCell(CH, 5, { effTyp: SET, eff: 0, eff2: 99 });
    await settled();
    expect(lane()?.points).toEqual([{ row: 5, value: 99 / 255, command: 'set' }]);
    useTrackerStore.getState().setCell(CH, 5, { effTyp: 0, eff: 0, eff2: 0 });
    await settled();
    expect(lane()?.points ?? []).toEqual([]);
  });
});

describe('an edited lane goes into the cells', () => {
  it('a drawn point is a Set, a moved one takes its command along, and one undo takes back one gesture', async () => {
    const id = auto().addCurve(pattern().id, CH, VOLUME);
    const before = auto().curves;
    auto().addPoint(id, 2, 100 / 255);
    auto().movePoint(id, 2, 3, 120 / 255);
    useHistoryStore.getState().pushCurvesAction('Draw', before, auto().curves);
    expect(commands()).toEqual([[3, SET, 0, 120]]);
    auto().updatePoint(id, 3, 50 / 255);
    expect(commands()).toEqual([[3, SET, 0, 50]]);
    useTrackerStore.getState().undoEdit();
    await settled();
    expect(commands()).toEqual([[3, SET, 0, 120]]);
    expect(lane()?.points[0]).toMatchObject({ row: 3, value: 120 / 255 });
    useTrackerStore.getState().undoEdit();
    await settled();
    expect(commands()).toEqual([]);
    expect(lane()?.points).toEqual([]);
  });
  it('a straight ramp is Slides, and the handles of a bent one stay while its cells are the same', async () => {
    const id = auto().addCurve(pattern().id, CH, VOLUME);
    auto().updateCurve(id, { points: [{ row: 0, value: 0 }, { row: 8, value: 1 }], mode: 'curve' });
    expect(commands().slice(1, 8).every(([, command]) => command === SLIDE)).toBe(true);
    auto().setPointHandles(id, 0, { handleOut: { row: 6, value: 0 } });
    expect(commands().map(([, command]) => command)).toEqual(Array(9).fill(SET));
    await settled();
    expect(lane()?.points[0].handleOut).toEqual({ row: 6, value: 0 });
  });
  it('a taken cell uses its next column; only a full one is refused, marked and told', async () => {
    const taken = { effTyp: 0x17, eff: 0, eff2: 15 };
    const full = { ...taken, effTyp3: SET, eff3: 1, eff4: 1, effTyp5: SET, eff5: 2, eff6: 1, effTyp7: SET, eff7: 4, eff8: 1 };
    await load({ 2: taken, 3: full });
    const told = vi.spyOn(useNotificationStore.getState(), 'addNotification');
    const id = auto().addCurve(pattern().id, CH, VOLUME);
    auto().addPoint(id, 2, 10 / 255);
    expect(cells()[2]).toMatchObject({ ...taken, effTyp3: SET, eff3: 0, eff4: 10 });
    expect(lane()?.refused).toBeUndefined();
    auto().addPoint(id, 3, 20 / 255);
    expect(cells()[3]).toMatchObject(full);
    expect(lane()?.refused).toEqual([3]);
    expect(lane()?.points.some((p) => p.row === 3 && p.value === 20 / 255)).toBe(false);
    told.mockRestore();
  });
  it('a recorded knob is written too, and a removed lane takes its commands away', () => {
    auto().recordPoint(pattern().id, CH, VOLUME, 6, 80 / 255);
    expect(commands()).toEqual([[6, SET, 0, 80]]);
    auto().removeCurve(lane()!.id);
    expect(commands()).toEqual([]);
    expect(lane()).toBeUndefined();
  });
  it('a knob with a middle is written as bytes from -128 to 127', async () => {
    const def = HYBRID_PARAMS[patch().kind].find((p) => p.min < 0)!;
    const id = auto().addCurve(pattern().id, CH, `amigaHybrid.${def.key}`);
    auto().updateCurve(id, { points: [{ row: 1, value: 0 }, { row: 5, value: 1 }], mode: 'curve' });
    expect(commands()).toEqual([[1, SET, def.offset, 0x80], [2, SET, def.offset, 0xc0], [3, SET, def.offset, 0x00], [4, SET, def.offset, 0x3f], [5, SET, def.offset, 0x7f]]);
    useTrackerStore.setState((s) => { s.patterns = JSON.parse(JSON.stringify(s.patterns)); });
    await settled();
    expect(lane(`amigaHybrid.${def.key}`)?.points.map((p) => p.value)).toEqual([0, 1]);
  });
});

describe('the rest of the program', () => {
  it('a turned knob names its lane, and a new lane starts at the value of the patch', () => {
    const prev = useInstrumentStore.getState().instruments[0];
    const next = { ...prev, amigaHybrid: { ...patch(), params: patch().params.map((v, i) => (i === 0 ? 77 : v)) } };
    expect(knobLaneMoves(prev, next)).toContainEqual({ param: VOLUME, value: 77 / 255 });
    expect(hybridLaneSeed(VOLUME, CH)).toBeCloseTo(patch().params[0] / 255, 9);
  });
  it('the lane is not played beside its commands, and other lanes are', () => {
    auto().recordPoint(pattern().id, CH, VOLUME, 6, 0.5);
    expect(auto().buildAutomationData()).toEqual({});
    expect(auto().automation).toEqual({});
    auto().recordPoint(pattern().id, CH, 'mixer.volume', 6, 0.5);
    expect(Object.keys(auto().buildAutomationData()[pattern().id][CH])).toEqual(['mixer.volume']);
  });
  it('the exported song loads with the same cells and the same lane', async () => {
    const id = auto().addCurve(pattern().id, CH, VOLUME);
    auto().updateCurve(id, { points: [{ row: 0, value: 0 }, { row: 8, value: 1 }], mode: 'curve' });
    await load(Object.fromEntries(cells().map((c, row) => [row, { ...c }])));
    const written = commands(), points = lane()!.points;
    const { patterns } = useTrackerStore.getState();
    const { data, warnings } = await exportAmigaHybrid({ ...song, patterns });
    expect(warnings).toEqual([]);
    const again = await parseAmigaHybridFile(data, 'again.hyb');
    useTrackerStore.setState({ patterns: again.patterns });
    await settled();
    expect(commands()).toEqual(written);
    expect(lane()?.points).toEqual(points);
  });
  it('the player holds every knob to the limit the lane uses', () => {
    const source = readFileSync(resolve('amiga-hybrid/core/hy_tables.i'), 'utf8').split('tab_limits:')[1].split('\n').slice(1, 10).join(',');
    const limits = [...source.matchAll(/\$([0-9a-f]{2})/g)].map((m) => parseInt(m[1], 16));
    for (const kind of [0, 1, 2] as const) {
      for (const def of HYBRID_PARAMS[kind]) if (def.bit === undefined) expect([kind, def.key, limits[kind * 48 + def.offset]]).toEqual([kind, def.key, def.min < 0 ? 255 : def.max]);
    }
  });
});
