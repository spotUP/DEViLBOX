// At player speed 4x the SID drum kit must keep its 50 Hz timing: the kick's wave-table pitch drop (click, then
// 123/98/73/49 Hz one step per frame) ran once per 5 ms player call, so the punch was over in 20 ms and the kick
// sounded missing. setGTSpeedMultiplier now retimes the kit; every table step spans `multiplier` calls.
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import { useGTUltraStore, type GTInstrumentView } from '@/stores/useGTUltraStore';
import { createSidDrumKit, setGTSpeedMultiplier, sidDrumGatetimer, SID_DRUM_GATETIMER, scaleSidModRows } from '../sid303';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });

/** Wave and note after each player call, per gplay.c WAVEEXEC (delay rows $01-$0F hold, then apply their note). */
function waveTimeline(ptr: number, calls: number, base = 48): string[] {
  const { left, right } = useGTUltraStore.getState().tableData.wave;
  let p = ptr - 1, time = 0, wave = 0, note = base;
  const out: string[] = [];
  for (let c = 0; c < calls; c++) {
    if (p >= 0) {
      const l = left[p], r = right[p];
      if (l <= 0x0f && time !== l) time++;
      else {
        time = 0;
        p++;
        if (left[p] === 0xff) p = right[p] - 1;
        if (l >= 0x10 && l <= 0xdf) wave = l;
        if (!(l >= 0xf0 && l <= 0xfe) && r !== 0x80) note = r < 0x80 ? (base + r) & 0x7f : r & 0x7f;
      }
    }
    out.push(`${wave.toString(16)}:${note}`);
  }
  return out;
}

/** Cutoff after each call, per gplay.c filter execution (set row absorbs a following $00 cutoff row). */
function filterTimeline(rows: { left: number[]; right: number[] }, calls: number): number[] {
  let p = 0, time = 0, cutoff = 0;
  const out: number[] = [];
  for (let c = 0; c < calls; c++) {
    if (p >= 0 && rows.left[p] === 0xff) p = -1;
    if (p >= 0) {
      if (!time) {
        if (rows.left[p] >= 0x80) { p++; if (rows.left[p] === 0x00) cutoff = rows.right[p++]; }
        else if (rows.left[p]) time = rows.left[p];
        else cutoff = rows.right[p++];
      }
      if (time) { cutoff = (cutoff + rows.right[p]) & 0xff; if (!--time) p++; }
    }
    out.push(cutoff);
  }
  return out;
}

describe('SID drum kit at player speed 4x', () => {
  beforeEach(() => {
    useGTUltraStore.setState({ engine: null, sidModel: 1, multiplier: 1, instrumentData: Array.from({ length: 64 }, empty),
      tableData: { wave: table(), pulse: table(), filter: table(), speed: table() }, patternData: new Map(), orderData: [] });
  });

  it.each([2, 4])('kit wave programs at %dx play the 1x timeline with each step held', (mul) => {
    const slot = createSidDrumKit()!.slot;
    const names = useGTUltraStore.getState().instrumentData.map(i => i.name);
    const at1 = names.map((n, s) => n && s >= slot ? waveTimeline(useGTUltraStore.getState().instrumentData[s].wavePtr, 30) : null);
    setGTSpeedMultiplier(mul);
    const data = useGTUltraStore.getState().instrumentData;
    const kick = data.findIndex(i => i.name === 'SID Kick');
    expect(kick).toBeGreaterThan(0);
    for (let s = slot; s < data.length; s++) {
      if (!at1[s]) continue;
      expect(data[s].gatetimer, data[s].name).toBe(sidDrumGatetimer(mul));
      const want = at1[s]!.flatMap(x => Array(mul).fill(x));
      expect(waveTimeline(data[s].wavePtr, 30 * mul), data[s].name).toEqual(want);
    }
    expect(sidDrumGatetimer(mul) & 0x3f).toBe((SID_DRUM_GATETIMER & 0x3f) * mul);
    // And back to 1x: the original programs.
    setGTSpeedMultiplier(1);
    const back = useGTUltraStore.getState().instrumentData;
    for (let s = slot; s < back.length; s++) if (at1[s]) expect(waveTimeline(back[s].wavePtr, 30), back[s].name).toEqual(at1[s]);
  });

  // SID303-KICK-LONGER-TAIL (owner: "Longer, louder low tail"): same click and 123/98/73/49 Hz drop, then the 49 Hz
  // body at sustain E with the gate held 12 frames (240 ms) from the hit and release 8 set from the table before the
  // gate-off. Was decay 9 / sustain 0: the body was below -6 dB of the hit 40 ms in and the kick sounded high.
  it.each([1, 2, 4])('kick at %dx: sustain E body, gate off 12 frames after the hit, release 8', (mul) => {
    createSidDrumKit();
    setGTSpeedMultiplier(mul);
    const data = useGTUltraStore.getState().instrumentData;
    const kick = data.find(i => i.name === 'SID Kick')!;
    expect([kick.ad, kick.sr, kick.gatetimer]).toEqual([0x06, 0xe0, sidDrumGatetimer(mul)]);
    const t = waveTimeline(kick.wavePtr, 20 * mul);
    const notes = [0, 1, 2, 3, 4].map(f => Number(t[f * mul].split(':')[1]));
    expect(notes.slice(1).map(n => Math.round(440 * 2 ** ((n - 57) / 12)))).toEqual([123, 98, 73, 49]);
    expect(t.findIndex(x => x.startsWith('10:'))).toBe(12 * mul);
    expect(t.slice(mul, 12 * mul).every(x => x.startsWith('11:'))).toBe(true);
    const { left, right } = useGTUltraStore.getState().tableData.wave;
    const f6 = [...left].findIndex((l, i) => i >= kick.wavePtr - 1 && l === 0xf6);
    expect(right[f6]).toBe(0xe8);
  });

  it('filter modulation keeps its total change and 50 Hz timing', () => {
    const kick = { left: [0x90, 0x00, 0x05, 0xff], right: [0x23, 48, 0xf8, 0] };
    const clap = { left: [0x90, 0x02, 0xff], right: [0x40, 0xfe, 0] };
    for (const rows of [kick, clap]) {
      const at1 = filterTimeline(rows, 12);
      expect(filterTimeline(scaleSidModRows(rows, 4), 48).filter((_, i) => i % 4 === 3)).toEqual(at1);
    }
  });
});
