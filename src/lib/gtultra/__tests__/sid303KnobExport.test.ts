import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { load, pushLiveEnvelope, ROWS, SONG_DIR, tracePositions, type M } from './sid303DemoSongBuilder';
import { getSid303, retimeSid303Slides, SID303_KNOB_COMMAND, withSid303Baked } from '../sid303';
import { planKnobBake, type KnobBakeSet, type KnobBakeSong } from '../sid303KnobExport';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { sequenceRows } from '../gtTableMemory';

// .sid export of a flat demo: the knob commands (B on the flat set, one per section) must become stock data.
async function loadSong(file: string): Promise<{ m: M; c: M['cwrap'] }> {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(48000, 1);
  const sng = readFileSync(join(SONG_DIR, file));
  const p = m._malloc(sng.length);
  m.HEAPU8.set(sng, p);
  expect(c('gt_load_sng', 'number', ['number', 'number'])(p, sng.length)).toBeTruthy();
  return { m, c };
}

function readSong(m: M, c: M['cwrap']): { song: KnobBakeSong; positions: number } {
  const ip = c('gt_get_instrument_ptr', 'number', ['number']);
  const name = (i: number) => String.fromCharCode(...m.HEAPU8.subarray(ip(i) + 10, ip(i) + 26)).replace(/\0.*$/, '');
  const filterPtrs = Array.from({ length: 64 }, (_, i) => (i ? m.HEAPU8[ip(i) + 4] : 0)); // INSTR: ad, sr, ptr[wave, pulse, filter, speed]
  useGTUltraStore.setState({ instrumentData: Array.from({ length: 64 }, (_, i) => ({ ...useGTUltraStore.getState().instrumentData[i], name: i ? name(i) : '' })) });
  const flatSets: KnobBakeSet[] = [];
  for (let s = 1; s + 3 <= 63; s++) { const set = getSid303(s); if (set?.cfg.flat) { flatSets.push({ slot: s, cfg: set.cfg, voice: set.voice }); s += 3; } }
  const orders = [0, 1, 2].map((ch) => m.HEAPU8.slice(c('gt_get_order_ptr', 'number', ['number', 'number'])(0, ch), c('gt_get_order_ptr', 'number', ['number', 'number'])(0, ch) + c('gt_get_order_length', 'number', ['number', 'number'])(0, ch) + 2));
  const patterns = new Map<number, { length: number; data: Uint8Array }>();
  for (const o of orders) for (const e of o) if (e < 0xd0 && !patterns.has(e)) {
    const length = c('gt_get_pattern_length', 'number', ['number'])(e);
    const at = c('gt_get_pattern_ptr', 'number', ['number'])(e);
    patterns.set(e, { length, data: m.HEAPU8.slice(at, at + length * 4 + 4) });
  }
  const lt = c('gt_get_ltable_ptr', 'number', ['number'])(2), rt = c('gt_get_rtable_ptr', 'number', ['number'])(2);
  const song = { orders, patterns, filterLeft: m.HEAPU8.slice(lt, lt + 255), filterRight: m.HEAPU8.slice(rt, rt + 255), filterPtrs, flatSets };
  return { song, positions: c('gt_get_order_length', 'number', ['number', 'number'])(0, 0) };
}

const peaks = (t: ReturnType<typeof tracePositions>) => t.map((p) => Math.max(...p.cutoffs));

/** The song in the store as the app holds it (no engine: the export writes the store only), from the loaded engine. */
function songToStore(m: M, c: M['cwrap'], song: KnobBakeSong): void {
  const ip = c('gt_get_instrument_ptr', 'number', ['number']);
  const instrumentData = Array.from({ length: 64 }, (_, i) => {
    const b = m.HEAPU8.subarray(ip(i), ip(i) + 26);
    return { ad: b[0], sr: b[1], wavePtr: b[2], pulsePtr: b[3], filterPtr: b[4], speedPtr: b[5], vibdelay: b[6], gatetimer: b[7], firstwave: b[8], name: i ? String.fromCharCode(...b.subarray(10)).replace(/\0.*$/, '') : '' };
  });
  const table = (t: number) => {
    const lt = c('gt_get_ltable_ptr', 'number', ['number'])(t), rt = c('gt_get_rtable_ptr', 'number', ['number'])(t);
    return { left: m.HEAPU8.slice(lt, lt + 255), right: m.HEAPU8.slice(rt, rt + 255) };
  };
  useGTUltraStore.setState({
    engine: null, sidModel: 1, instrumentData, orderData: song.orders, patternData: new Map([...song.patterns].map(([p, v]) => [p, { length: v.length, data: v.data.slice() }])),
    tableData: { wave: table(0), pulse: table(1), filter: table(2), speed: table(3) },
  });
}

/** The store's song written into an engine's memory (instruments, tables, patterns), as the export hands it over. */
function storeToEngine(m: M, c: M['cwrap']): void {
  const s = useGTUltraStore.getState();
  const ip = c('gt_get_instrument_ptr', 'number', ['number']);
  s.instrumentData.forEach((d, i) => m.HEAPU8.set([d.ad, d.sr, d.wavePtr, d.pulsePtr, d.filterPtr, d.speedPtr, d.vibdelay, d.gatetimer, d.firstwave], ip(i)));
  (['wave', 'pulse', 'filter', 'speed'] as const).forEach((k, t) => {
    m.HEAPU8.set(s.tableData[k].left, c('gt_get_ltable_ptr', 'number', ['number'])(t));
    m.HEAPU8.set(s.tableData[k].right, c('gt_get_rtable_ptr', 'number', ['number'])(t));
  });
  for (const [p, v] of s.patternData) m.HEAPU8.set(v.data.subarray(0, v.length * 4), c('gt_get_pattern_ptr', 'number', ['number'])(p));
}

const usedRows = (t: { left: Uint8Array; right: Uint8Array }) => t.left.reduce((n, l, i) => n + (l || t.right[i] ? 1 : 0), 0);

describe('SID 303 knob commands in a .sid export', () => {
  it.each(['sid303-devilfish flat.sng', 'sid303-screams flat.sng', 'sid303-sid-effects flat.sng'])('turns every knob command of %s into baked filter programs that play the app\'s sections', async (file) => {
    // The app: flat set with the live envelope and the knob commands.
    const live = await loadSong(file);
    const { song, positions } = readSong(live.m, live.c);
    expect(song.flatSets.length).toBe(1);
    pushLiveEnvelope(live.c, song.flatSets[0].slot, song.flatSets[0].cfg);
    const want = peaks(tracePositions(live.m, live.c, positions));
    const plan = planKnobBake(song);
    // sid-effects plays one pattern row after different accent runs; the row keeps its first build-up program (known limit).
    expect(plan.conflicts).toBe(file.startsWith('sid303-sid-effects') ? 2 : 0);

    // The export path (withSid303Baked) on the store; a second engine with no live envelope (a stock player) plays what it hands over.
    songToStore(live.m, live.c, song);
    retimeSid303Slides(); // as a song load does (syncSid303LiveEnvelopes)
    const before = structuredClone({ t: useGTUltraStore.getState().tableData, p: [...useGTUltraStore.getState().patternData], i: useGTUltraStore.getState().instrumentData });
    const out = await loadSong(file);
    let rowsInExport = 0;
    await withSid303Baked(async () => { storeToEngine(out.m, out.c); rowsInExport = usedRows(useGTUltraStore.getState().tableData.filter); });
    console.log(`${file}: filter table rows: song ${usedRows(before.t.filter)}, export ${rowsInExport}`);
    // The song comes back as it plays: the patterns (knob commands) byte for byte, every instrument's filter program and
    // every knob snapshot. (The flat set's own program may sit on other rows: withSid303Baked reinstalls it.)
    const after = useGTUltraStore.getState();
    expect([...after.patternData]).toEqual(before.p);
    const program = (t: { left: Uint8Array; right: Uint8Array }, ptr: number) => sequenceRows(t.left, ptr).map((r) => [t.left[r], t.right[r]]);
    after.instrumentData.forEach((d, i) => expect(program(after.tableData.filter, d.filterPtr), `instrument ${i}`).toEqual(program(before.t.filter, before.i[i].filterPtr)));
    for (const ptr of planKnobBake(song).knobPtrs) expect(program(after.tableData.filter, ptr)).toEqual(program(before.t.filter, ptr));

    // No knob command left for a stock player to read as filter control.
    const pp = out.c('gt_get_pattern_ptr', 'number', ['number']);
    for (const [p] of song.patterns) for (let r = 0; r < ROWS; r++) expect(out.m.HEAPU8[pp(p) + r * 4 + 2], `pattern ${p} row ${r}`).not.toBe(SID303_KNOB_COMMAND);
    const got = peaks(tracePositions(out.m, out.c, positions));

    // Sections differ as in the app (more than one peak level), and each position peaks where the app's does.
    expect(new Set(want).size).toBeGreaterThan(1);
    const diffs = got.map((g, i) => Math.abs(g - want[i]));
    console.log(`${file}: peak cutoff difference per position: max ${Math.max(...diffs)}, ${JSON.stringify(diffs)}`);
    got.forEach((g, i) => expect(Math.abs(g - want[i]), `position ${i}: export ${g}, app ${want[i]}`).toBeLessThanOrEqual(8));
  });
});
