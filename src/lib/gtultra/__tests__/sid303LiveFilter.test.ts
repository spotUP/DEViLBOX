// SID 303 live knobs: gt_live_filter moves the filter of a note that is already sounding on the next
// playroutine frame, and in record mode writes GoatTracker C (cutoff) / B (filter control) into the
// current pattern row (GoatTracker WASM, headless).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

const CUTOFF = 0x80, RES = 8, NOTE = 0x60 + 36;

/** Instrument 1: saw, filter program "set lowpass, resonance 8, voice 1; set cutoff 0x80; stop". */
async function engine() {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, 1);
  const setT = c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
  setT(0, 0, 0x21, 0x00); setT(0, 1, 0xff, 0x00); // wave: saw + gate, stop
  setT(2, 0, 0x90, (RES << 4) | 1); setT(2, 1, 0x00, CUTOFF); setT(2, 2, 0xff, 0x00);
  c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(1, 0, 0);
  c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(1, 15, 0);
  c('gt_set_instrument_firstwave', null, ['number', 'number'])(1, 0x21);
  c('gt_set_instrument_gatetimer', null, ['number', 'number'])(1, 2);
  const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
  tp(1, 0, 1); tp(1, 2, 1);
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  const frame = () => { render(L, R, TICK); const p = regs(0); return { cut: m.HEAPU8[p + 0x16], ctrl: m.HEAPU8[p + 0x17] }; };
  const patPtr = c('gt_get_pattern_ptr', 'number', ['number']);
  const cell = (pat: number, row: number) => Array.from(m.HEAPU8.subarray(patPtr(pat) + row * 4, patPtr(pat) + row * 4 + 4));
  return {
    c, frame, cell, live: c('gt_live_filter', 'number', ['number', 'number', 'number', 'number']),
    offset: c('gt_set_live_filter_offset', 'number', ['number', 'number', 'number', 'number']),
  };
}

describe('SID 303 live filter knobs', () => {
  it('a cutoff/resonance move under a held note reaches the filter registers on the next frame', async () => {
    const e = await engine();
    e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, NOTE, 1);
    let f = e.frame();
    for (let i = 0; i < 10; i++) f = e.frame();
    expect(f.cut).toBe(CUTOFF);
    expect(f.ctrl >> 4).toBe(RES);
    expect(e.live(1, 0x20, -1, 0)).toBe(-1); // stopped: nothing recorded
    f = e.frame();
    expect(f.cut).toBe(CUTOFF + 0x20);
    expect(f.ctrl >> 4).toBe(RES);
    e.live(1, 0, 3, 0);
    f = e.frame();
    expect(f.cut).toBe(CUTOFF + 0x20);
    expect(f.ctrl).toBe((3 << 4) | 1);
    // Another instrument range does not touch this note
    e.live(5, -0x40, 15, 0);
    expect(e.frame().cut).toBe(CUTOFF + 0x20);
  });

  it('record mode writes C / B filter commands into the playing row, never over a note or another command', async () => {
    const e = await engine();
    const set = e.c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number']);
    set(0, 0, NOTE, 1, 0, 0);
    set(0, 4, 0xbd, 0, 3, 0x10); // a slide row stays a slide
    e.c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
    for (let i = 0; i < 3; i++) e.frame();
    // Fetched row is the note row: the note's filter program owns it, nothing written
    expect(e.live(1, 0x10, -1, 1)).toBe(-1);
    for (let i = 0; i < 8; i++) e.frame(); // speed 6: row 1 is now fetched
    expect(e.live(1, 0x10, -1, 1)).toBe(0);
    const cut = e.frame().cut;
    const recorded = [1, 2, 3].map((r) => e.cell(0, r)).find((x) => x[2] === 12);
    expect(recorded?.[3]).toBe(cut);
    for (let i = 0; i < 6; i++) e.frame(); // next row
    expect(e.live(1, 0, 5, 1)).toBe(0);
    expect(e.frame().ctrl).toBe((5 << 4) | 1);
    expect([1, 2, 3].map((r) => e.cell(0, r)).filter((x) => x[2] === 11).map((x) => x[3])).toEqual([(5 << 4) | 1]);
    for (let i = 0; i < 12; i++) e.frame(); // reach row 4
    e.live(1, 0x08, -1, 1);
    expect(e.cell(0, 4).slice(2)).toEqual([3, 0x10]);
    expect(e.cell(0, 0)).toEqual([NOTE, 1, 0, 0]);
  });

  it('the voice offset goes back to none when a new song starts', async () => {
    const e = await engine();
    const base = e.frame().cut;
    e.offset(0, 0x20, 0, 0);
    expect(e.frame().cut).toBe(base + 0x20);
    e.c('gt_new_song', null, [])();
    expect(e.frame().cut).toBe(base);
  });

  it('a voice knob turn recorded while off-center plays back as heard, not offset twice', async () => {
    const e = await engine();
    e.c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number'])(0, 0, NOTE, 1, 0, 0);
    const play = () => e.c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
    play();
    for (let i = 0; i < 11; i++) e.frame(); // row 1 fetched
    e.offset(0, 0x20, 0, 0); // knob off-center, not recorded
    expect(e.frame().cut).toBe(CUTOFF + 0x20);
    expect(e.offset(0, 0x30, 0, 1)).toBe(0); // recorded turn
    const heard = e.frame().cut;
    expect(heard).toBe(CUTOFF + 0x30);
    // The row holds the song's value without the standing offset; the standing offset is unchanged
    expect([1, 2, 3].map((r) => e.cell(0, r)).filter((x) => x[2] === 12).map((x) => x[3])).toEqual([CUTOFF + 0x10]);
    // Play it again with the knob where it was left: the recorded row sounds as heard
    // (the first frames still hold the cutoff left from before; the note's filter program then sets the song value)
    play();
    let cuts: number[] = [];
    for (let i = 0; i < 22; i++) cuts.push(e.frame().cut);
    const noteRow = cuts.indexOf(CUTOFF + 0x20); // note row: song filter + standing offset, as before the turn
    expect(noteRow).toBeGreaterThanOrEqual(0);
    expect(cuts.lastIndexOf(heard)).toBeGreaterThan(noteRow);
    expect(Math.max(...cuts)).toBe(heard);
    // The knob stays continuous: turning it down by 0x30 from where it was left lowers everything by 0x30
    e.offset(0, 0, 0, 0);
    play();
    cuts = [];
    for (let i = 0; i < 22; i++) cuts.push(e.frame().cut);
    // Skip the leading frames that still hold the cutoff left from the previous run
    const fresh = cuts.slice(cuts.findIndex((c) => c !== heard));
    expect(Math.max(...fresh)).toBe(heard - 0x30);
  });
});
