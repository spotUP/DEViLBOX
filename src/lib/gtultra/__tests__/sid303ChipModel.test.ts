// The real-C64 SID 303 on the two chips: the same cutoff registers through the 6581 and the 8580 filter
// (GoatTracker WASM reSID, headless), and the chip the exported .sid names in its header.
// Numbers: thoughts/shared/research/2026-12-16-sid303-c64-improve.md.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createSid303, DEFAULT_SID303, sid303BaseRegister, sid303DepthRegisters } from '../sid303';
import { useGTUltraStore } from '@/stores/useGTUltraStore';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

/** RMS frequency (Hz) of a held saw C-2 through the low pass at resonance 15 and cutoff register `cut`: a brightness number. */
async function brightness(model: number, cut: number): Promise<number> {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, model);
  const setT = c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
  setT(0, 0, 0x21, 0x00); setT(0, 1, 0xff, 0x00);
  setT(2, 0, 0x90, 0xf1); setT(2, 1, 0x00, cut); setT(2, 2, 0xff, 0x00);
  c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(1, 0, 0);
  c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(1, 15, 0);
  c('gt_set_instrument_firstwave', null, ['number', 'number'])(1, 0x21);
  const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
  tp(1, 0, 1); tp(1, 2, 1);
  c('gt_play_test_note', null, ['number', 'number', 'number'])(0, 0x60 + 24, 1);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  let diff = 0, sum = 0, prev = 0;
  for (let i = 0; i < 30; i++) {
    render(L, R, TICK);
    if (i < 10) continue; // attack and filter settle
    for (const v of new Float32Array(m.HEAPU8.buffer, L, TICK)) { diff += (v - prev) ** 2; sum += v * v; prev = v; }
  }
  return (Math.sqrt(diff / sum) * SR) / (2 * Math.PI);
}

describe('SID 303 on the 6581 and the 8580', () => {
  const base = sid303BaseRegister(DEFAULT_SID303.cutoff);
  const peak = base + sid303DepthRegisters(DEFAULT_SID303.envMod);
  const accentPeak = peak + sid303DepthRegisters(DEFAULT_SID303.accent);

  it('the default patch sweep opens the 8580 filter and does not move the 6581 filter', async () => {
    const row = async (model: number) => Promise.all([base, peak, accentPeak, 64, 96, 128].map((cut) => brightness(model, cut)));
    const mos8580 = await row(1), mos6581 = await row(0);
    console.log('SID303-CHIP registers', [base, peak, accentPeak, 64, 96, 128].join(' '));
    console.log('SID303-CHIP 8580 Hz', mos8580.map(Math.round).join(' '));
    console.log('SID303-CHIP 6581 Hz', mos6581.map(Math.round).join(' '));
    expect(mos8580[2] / mos8580[0]).toBeGreaterThan(1.5); // 8580: accent peak clearly brighter than the base
    expect(mos6581[2] / mos6581[0]).toBeLessThan(1.2); // 6581: the whole default sweep sits below the filter's first moving register (measured 1.13)
    expect(mos6581[5] / mos6581[0]).toBeGreaterThan(1.5); // the 6581 filter does open, higher up
  });

  it('the exported .sid names the chip the song plays on', async () => {
    const flags = async (model: number) => {
      const m = await load();
      const c = m.cwrap.bind(m);
      c('gt_init', null, ['number', 'number'])(SR, 1);
      const song = new Uint8Array(readFileSync(SONG));
      const p = m._malloc(song.length); m.HEAPU8.set(song, p);
      expect(c('gt_load_sng', 'number', ['number', 'number'])(p, song.length)).toBe(1);
      c('gt_set_sid_model', null, ['number', 'number'])(0, model);
      const out = m._malloc(65536);
      const n = c('gt_export_sid', 'number', ['number', 'number'])(out, 65536);
      expect(n).toBeGreaterThan(0x7c);
      return m.HEAPU8[out + 0x77] & 0x30; // PSID v2 flags: $10 = 6581, $20 = 8580
    };
    const got = [await flags(1), await flags(0)];
    console.log('SID303-CHIP export flags 8580/6581', got.map((v) => v.toString(16)).join(' '));
    expect(got).toEqual([0x20, 0x10]);
  });

  it('a new SID 303 starts its song on the 8580, tagged for reload; a song that has one keeps its chip', () => {
    useGTUltraStore.setState({ sidModel: 0, songAuthor: '', songCopyright: '', engine: null });
    expect(createSid303({ ...DEFAULT_SID303, flat: true }, 0)).not.toBeNull();
    expect(useGTUltraStore.getState().sidModel).toBe(1);
    expect(useGTUltraStore.getState().songCopyright).toBe('8580');
    useGTUltraStore.getState().setSidModel(0); // the owner's pick on a song that holds a SID 303
    expect(createSid303({ ...DEFAULT_SID303, flat: true }, 0)).not.toBeNull();
    expect(useGTUltraStore.getState().sidModel).toBe(0);
  });
});
