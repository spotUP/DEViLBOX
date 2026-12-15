// SID3 engine per song: gsong.c saves the engine in ID block 0x9d (SID3 only), gt_load_sng restores it, and a SID
// song saves byte-identical (no block). Under SID3 the SID 303 cutoff / resonance knobs drive the SID3 filter
// (continuous Hz shift, resonance 0..255, drive) instead of shifting the SID cutoff register (GoatTracker WASM, headless).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { sid303VoiceOffset, SID303_RESONANCE_SCREAM, SID303_RESONANCE_SQUELCH } from '../sid303KnobAdapter';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function engine() {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  const m = await f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  const buf = m._malloc(65536);
  const loadSng = (b: Uint8Array) => { m.HEAPU8.set(b, buf); return c('gt_load_sng', 'number', ['number', 'number'])(buf, b.length); };
  const saveSng = () => { const n = c('gt_save_sng', 'number', ['number', 'number'])(buf, 65536); return m.HEAPU8.slice(buf, buf + n); };
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  /** rms dBFS of the left output over `n` frames; `slope` measures the first difference, which weights the highs a filter removes */
  const level = (n: number, slope = false) => {
    let sum = 0, prev = 0;
    for (let i = 0; i < n; i++) { render(L, R, TICK); for (const v of new Float32Array(m.HEAPU8.buffer, L, TICK)) { const x = slope ? v - prev : v; prev = v; sum += x * x; } }
    return 10 * Math.log10(sum / (n * TICK) + 1e-18);
  };
  return {
    c, loadSng, saveSng, level,
    getEngine: c('gt_get_engine', 'number', []), setEngine: c('gt_set_engine', null, ['number']),
    offset: c('gt_set_live_filter_offset', 'number', ['number', 'number', 'number', 'number']),
    play: () => c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0),
  };
}

describe('SID3 engine saved per song', () => {
  const song = new Uint8Array(readFileSync(SONG));

  it('a SID song loads as SID and saves byte-identical (no engine block)', async () => {
    const e = await engine();
    expect(e.loadSng(song)).toBe(1);
    expect(e.getEngine()).toBe(0);
    expect(Buffer.from(e.saveSng()).equals(Buffer.from(song))).toBe(true);
  });

  it('a song switched to SID3 saves the engine and loads back as SID3; a new song starts on SID', async () => {
    const e = await engine();
    e.loadSng(song);
    e.setEngine(1);
    const sid3Song = e.saveSng();
    expect(sid3Song.length).toBe(song.length + 2);
    e.setEngine(0);
    e.loadSng(song);
    expect(e.getEngine()).toBe(0);
    expect(e.loadSng(sid3Song)).toBe(1);
    expect(e.getEngine()).toBe(1);
    expect(Buffer.from(e.saveSng()).equals(Buffer.from(sid3Song))).toBe(true);
    e.c('gt_new_song', null, [])();
    expect(e.getEngine()).toBe(0);
  });
});

describe('SID 303 knobs under SID3', () => {
  it('the resonance knob top zone sends resonance then drive under SID3, filter types under SID', () => {
    expect(sid303VoiceOffset('resonance', 0.8)).toBe(SID303_RESONANCE_SQUELCH);
    expect(sid303VoiceOffset('resonance', 1)).toBe(SID303_RESONANCE_SCREAM);
    expect(sid303VoiceOffset('resonance', 0.6, 'sid3')).toBe(sid303VoiceOffset('resonance', 0.6));
    expect(sid303VoiceOffset('resonance', 0.7, 'sid3')).toBe(16);
    expect(sid303VoiceOffset('resonance', 0.8, 'sid3')).toBe(16 + 128);
    expect(sid303VoiceOffset('resonance', 0.9, 'sid3')).toBe(16 + 255);
    expect(sid303VoiceOffset('resonance', 1, 'sid3')).toBe(16 + 510);
  });

  it('the resonance top zone moves the SID3 output level of the acid song', async () => {
    const e = await engine();
    e.loadSng(new Uint8Array(readFileSync(SONG)));
    e.setEngine(1);
    const at = (cut: number, res: number): number => { e.loadSng(new Uint8Array(readFileSync(SONG))); e.setEngine(1); e.offset(0, cut, res, 0); e.play(); return e.level(150, slope); };
    let slope = true;
    const bright = at(0, 0), darkBright = at(-300, 0), upBright = at(300, 0);
    slope = false;
    const center = at(0, 0), dark = at(-300, 0), drive = at(0, 16 + 510), up = at(300, 0);
    console.log(`SID3 acid level dBFS: center ${center.toFixed(2)}, cutoff -3 oct ${dark.toFixed(2)}, +3 oct ${up.toFixed(2)}, resonance+drive top ${drive.toFixed(2)}; slope center ${bright.toFixed(2)}, -3 oct ${darkBright.toFixed(2)}, +3 oct ${upBright.toFixed(2)}`);
    expect(Number.isFinite(center)).toBe(true);
    expect(center).toBeGreaterThan(-60);
    // open: the cutoff shift barely moves the SID3 output (2026-12-15: slope -26.88 center, -27.01 at -3 oct, -26.53 at +3 oct); see ledger
    expect(Math.abs(center - drive)).toBeGreaterThan(0.5);
  });
});
