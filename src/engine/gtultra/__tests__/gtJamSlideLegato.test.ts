// TD-3 legato on the GoatTracker jam (SID 303 over MIDI): a key pressed while the channel's jam key is still held
// glides there with no new attack (gt_play_test_note_slide); a key pressed after the release retriggers
// (GoatTracker WASM, headless).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, TICK = SR / 50, STBL = 3;
const LOW = 0x60 + 36, HIGH = 0x60 + 43;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function engine() {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  const m = await f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  c('gt_new_song', null, [])();
  c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(1, 0, 9);
  c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(1, 0xa, 9);
  c('gt_set_instrument_firstwave', null, ['number', 'number'])(1, 0x21);
  c('gt_set_instrument_gatetimer', null, ['number', 'number'])(1, 2);
  // The set's slide speed row, as installSid303 points every slot of a SID 303 set at it
  c('gt_set_table_entry', null, ['number', 'number', 'number', 'number'])(STBL, 0, 0x00, 0x40);
  c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number'])(1, STBL, 1);
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  let gate = 0, edges = 0, gateOffFrames = 0;
  const freq = () => { const r = regs(0); return m.HEAPU8[r] | (m.HEAPU8[r + 1] << 8); };
  const frame = () => { render(L, R, TICK); const g = m.HEAPU8[regs(0) + 4] & 1; if (g && !gate) edges++; if (!g) gateOffFrames++; gate = g; return freq(); };
  return {
    frame, freq,
    press: c('gt_play_test_note', null, ['number', 'number', 'number']),
    slide: c('gt_play_test_note_slide', null, ['number', 'number', 'number']),
    release: c('gt_release_note', null, ['number']),
    bend: c('gt_set_voice_bend', null, ['number', 'number']),
    edges: () => edges,
    gateOff: () => gateOffFrames,
  };
}

describe('GoatTracker jam legato', () => {
  it('gt_set_voice_bend scales the held voice frequency with no new attack (tracker pitch effects)', async () => {
    const e = await engine();
    for (let i = 0; i < 5; i++) e.frame();
    e.press(0, LOW, 1);
    for (let i = 0; i < 10; i++) e.frame();
    const base = e.freq();
    e.bend(0, 0.5);
    e.frame(); e.frame();
    expect(e.freq() / base).toBeCloseTo(0.5, 2);
    expect(e.edges()).toBe(1);
    e.bend(1, 0.5); // another voice: this one keeps its pitch
    e.frame();
    expect(e.freq() / base).toBeCloseTo(0.5, 2);
    e.bend(0, 1);
    e.frame(); e.frame();
    expect(e.freq()).toBe(base);
  });

  it('glides to a key pressed while the first is held, with no new attack', async () => {
    const e = await engine();
    for (let i = 0; i < 5; i++) e.frame();
    e.press(0, LOW, 1);
    for (let i = 0; i < 10; i++) e.frame();
    const from = e.freq(), offBefore = e.gateOff();
    expect(e.edges()).toBe(1);

    e.slide(0, HIGH, 1);
    const path: number[] = [];
    for (let i = 0; i < 40; i++) path.push(e.frame());
    expect(e.edges()).toBe(1);
    expect(e.gateOff()).toBe(offBefore);
    // the pitch moves through the interval (glide, not a jump) and lands on the new note
    expect(path.some(f => f > from && f < path[path.length - 1])).toBe(true);
    expect(path[path.length - 1]).toBeGreaterThan(from * 1.4);
    expect(path[path.length - 2]).toBe(path[path.length - 1]);
  });

  it('retriggers a key pressed after the held key is released', async () => {
    const e = await engine();
    for (let i = 0; i < 5; i++) e.frame();
    e.press(0, LOW, 1);
    for (let i = 0; i < 10; i++) e.frame();
    e.slide(0, HIGH, 1);
    for (let i = 0; i < 40; i++) e.frame();
    const glided = e.freq();
    e.release(0);
    for (let i = 0; i < 10; i++) e.frame();
    // nothing held: the slide call is a normal note, new attack and an instant pitch
    e.slide(0, LOW, 1);
    for (let i = 0; i < 6; i++) e.frame();
    expect(e.edges()).toBe(2);
    expect(e.freq()).toBeLessThan(glided / 1.4);
    // and a plain jam note after a slide does not glide either
    e.release(0);
    for (let i = 0; i < 10; i++) e.frame();
    e.press(0, HIGH, 1);
    const first = [e.frame(), e.frame(), e.frame(), e.frame()];
    expect(e.edges()).toBe(3);
    expect(first[first.length - 1]).toBe(glided);
  });
});
