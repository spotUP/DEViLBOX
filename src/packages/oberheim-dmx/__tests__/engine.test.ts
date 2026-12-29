/**
 * The shipped wasm of the DMX (public/oberheim-dmx) with synthetic ROMs (testRoms.ts): silent without them, 24 sounds, the
 * circuits against the formulas of the driver, every row of the table heard or read by the CPU, the worklet, the CPU cost.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import { COLUMNS, NOTES, PARAMS, SOUNDS, at, dmxValues, unpackRam, packRam } from '../machine';
import { FIRMWARE_SIZE, IMAGE_SIZE } from '../romFiles';
import { INTERRUPTS_AT, PORTS_AT, compand, fullImage, sampleImage as makeSamples } from './testRoms';

const SAMPLES = makeSamples();
const sampleImage = () => SAMPLES;
const RATE = 48000, BLOCK = 128;
const dir = resolve(__dirname, '../../../../public/oberheim-dmx');

interface Module {
  _dmx_create(rate: number): void;
  _dmx_rom(): number; _dmx_rom_size(): number; _dmx_roms_changed(samples: number, firmware: number): void;
  _dmx_ram(): number; _dmx_reset(): void;
  _dmx_param_count(): number; _dmx_set_param(i: number, v: number): void;
  _dmx_note(card: number, variation: number, level: number): void;
  _dmx_transport(bpm: number, playing: number): void;
  _dmx_display(): number;
  _dmx_process(l: number, r: number, n: number): void;
  _malloc(n: number): number;
  HEAPF32: Float32Array; HEAPU8: Uint8Array;
}
const factory = new Function(`${readFileSync(resolve(dir, 'OberheimDMX.js'), 'utf8')}\nreturn createOberheimDMX;`)() as (o: object) => Promise<Module>;
const wasmBinary = readFileSync(resolve(dir, 'OberheimDMX.wasm'));

async function make(image: Uint8Array | null = sampleImage(), withFirmware = false, rate = RATE) {
  const m = await factory({ wasmBinary });
  m._dmx_create(rate);
  if (image) { m.HEAPU8.set(image, m._dmx_rom()); m._dmx_roms_changed(1, withFirmware ? 1 : 0); }
  const l = m._malloc(BLOCK * 4), r = m._malloc(BLOCK * 4);
  return {
    m,
    note: (card: number, variation: number, level = 1) => m._dmx_note(card, variation, level),
    set: (key: string, value: number) => m._dmx_set_param(at(key), value),
    ram: (offset: number) => m.HEAPU8[m._dmx_ram() + offset],
    display: () => String.fromCharCode(...m.HEAPU8.slice(m._dmx_display(), m._dmx_display() + 16)),
    render(seconds: number): [Float32Array, Float32Array] {
      const out: [Float32Array, Float32Array] = [0, 1].map(() => new Float32Array(Math.ceil((seconds * rate) / BLOCK) * BLOCK)) as [Float32Array, Float32Array];
      for (let i = 0; i < out[0].length; i += BLOCK) {
        m._dmx_process(l, r, BLOCK);
        out[0].set(m.HEAPF32.subarray(l >> 2, (l >> 2) + BLOCK), i);
        out[1].set(m.HEAPF32.subarray(r >> 2, (r >> 2) + BLOCK), i);
      }
      return out;
    },
  };
}
type Unit = Awaited<ReturnType<typeof make>>;

const peak = (x: Float32Array) => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const db = (v: number) => 20 * Math.log10(v + 1e-12);
/** Frequency from the rising zero crossings */
function hz(x: Float32Array, rate = RATE): number {
  const cross: number[] = [];
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) cross.push(i - x[i] / (x[i] - x[i - 1]));
  return ((cross.length - 1) / (cross.at(-1)! - cross[0])) * rate;
}
/** Level of one frequency */
function level(x: Float32Array, f: number, rate = RATE): number {
  let re = 0, im = 0, sum = 0;
  x.forEach((v, i) => { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length); re += w * v * Math.cos((2 * Math.PI * f * i) / rate); im += w * v * Math.sin((2 * Math.PI * f * i) / rate); sum += w; });
  return (2 * Math.hypot(re, im)) / sum;
}

/** Clock of a card in Hz, from the equations of dmx.cpp (init_pitch, compute_pitch_variations) written out again */
function clockOf(card: number, variation: number, tune = 50): number {
  const c2 = [3.3e-9, 2.2e-9, 3.3e-9, 3.3e-9, 3.3e-9, 3.3e-9, 4.7e-9, 3.3e-9][card];
  let cv = 10 / 3;
  if ((card === 3 || card === 4) && variation < 3) {
    // Thevenin at pin 5: the divider of the 555 (three 5K) with R5 3.3K, the diode and R12 33K (and R17 18K for variation 1) to ground
    const a = variation === 1 ? 1 + 33 / 18 : 1;
    cv = ((a * 3300 + 33000) * (10 - 3 * 0.48)) / (3 * a * 3300 + 3 * 33000 + 2 * a * 5000) + 0.48;
  }
  const r = 10000 + (100 - tune) * 100, end = (5 * 1000) / (r + 1000), par = (r * 1000) / (r + 1000);
  return 1 / (-r * c2 * Math.log((5 - cv) / (5 - cv / 2)) - par * c2 * Math.log((end - cv / 2) / (end - cv)));
}

describe('without ROM files', () => {
  it('is silent, whatever is played', async () => {
    const u = await make(null);
    for (const { card, variation } of SOUNDS) u.note(card, variation);
    for (const p of PARAMS) if (p.button) u.set(p.key, 1);
    expect(u.render(0.5).map(peak)).toEqual([0, 0]);
  });

  it('has the table and the ROM image the page has', async () => {
    const { m } = await make(null);
    expect([m._dmx_param_count(), m._dmx_rom_size()]).toEqual([PARAMS.length, IMAGE_SIZE]);
  });
});

describe('the voice cards', () => {
  it('all 24 sounds: each at the pitch of its own ROM half and clock, at its place between left and right', async () => {
    const places = [[10, 10], [8.2, 20], [20, 8.2], [6.8, 100], [100, 6.8], [6.8, 100], [100, 6.8], [8.2, 20]];
    for (const { card, variation, name } of SOUNDS) {
      const u = await make();
      u.note(card, variation);
      const [l, r] = u.render(0.25);
      const second = card >= 5 && variation !== 3 ? 32 : 0;
      const want = clockOf(card, variation) / (32 + card * 4 + second);
      const x = card % 2 ? l : r; // the louder side does not matter for the pitch
      const got = hz(x.subarray(240, card === 0 ? 1600 : 2400));
      expect(Math.abs(got / want - 1), `${name}: ${got.toFixed(1)} Hz, ${want.toFixed(1)} wanted`).toBeLessThan(0.01);
      expect(peak(l) / peak(r), name).toBeCloseTo(places[card][1] / places[card][0], 1);
    }
  });

  it('the variations differ as the jumpers of each card say: strength, pitch or sound', async () => {
    const loud = async (card: number, variation: number) => { const u = await make(); u.note(card, variation); const [l, r] = u.render(0.02); return db(Math.max(peak(l), peak(r))); };
    // The DAC's reference current is the strength (init_gain_and_decay_variations)
    const iref = (card: number, variation: number) => {
      const r12 = [750, 1500, 6800, 0, 0, 1500, 1500, 680][card], r17 = [47, 15, 1e8, 0, 0, 30, 30, 100][card], R8 = 2700, R9 = 5600, VD = 0.6;
      if (variation === 3) return 5 / (R8 + R9);
      if (variation === 2) return (r12 * 5 + R8 * VD) / (r12 * R8 + R8 * R9 + r12 * R9);
      return (r12 * r17 * 5 + R8 * r12 * VD + R8 * r17 * VD) / (R8 * r12 * r17 + r12 * r17 * R9 + R8 * r17 * R9 + R8 * r12 * R9);
    };
    for (const card of [0, 1, 2]) for (const v of [1, 2]) {
      const want = db(iref(card, v) / iref(card, 3)), got = (await loud(card, v)) - (await loud(card, 3));
      expect(Math.abs(got - want), `card ${card} variation ${v}: ${got.toFixed(2)} dB, ${want.toFixed(2)} wanted`).toBeLessThan(card === 0 ? 1 : 0.6);
    }
    for (const card of [3, 4]) {
      expect(clockOf(card, 1)).toBeGreaterThan(clockOf(card, 2) * 1.05);
      expect(clockOf(card, 2)).toBeGreaterThan(clockOf(card, 3) * 1.05);
      expect(Math.abs((await loud(card, 1)) - (await loud(card, 3)))).toBeLessThan(0.5);
    }
  });

  it('closed hi-hat dies early, accent later, open rings to the end of the ROM', async () => {
    // A steady tone, so that the envelope alone is heard
    const steady = new Uint8Array(IMAGE_SIZE);
    for (let i = 0; i < 0x1000; i++) steady[FIRMWARE_SIZE + 2 * 0x1000 + i] = compand(0.8 * Math.sin((2 * Math.PI * i) / 16));
    const at30and90 = async (variation: number) => {
      const u = await make(steady);
      u.note(2, variation);
      const [, r] = u.render(0.2);
      const win = (t: number) => db(rms(r.subarray(t * RATE, t * RATE + 480)));
      return [win(0.03) - win(0.005), win(0.09) - win(0.005)];
    };
    const [closed, accent, open] = [await at30and90(1), await at30and90(2), await at30and90(3)];
    expect(closed[0]).toBeLessThan(-8);
    expect(accent[0]).toBeGreaterThan(-1);
    expect(accent[1]).toBeLessThan(-15);
    expect(open[1]).toBeGreaterThan(-1);
    // One RC: tau = (R8 + R9 || R12 || R17) * C3 = 12.7 ms
    const tau = (2700 + 1 / (1 / 5600 + 1 / 6800 + 1 / 1e8)) * 2.2e-6;
    const want = (-20 / Math.LN10) * (0.025 / tau); // between two windows 25 ms apart, both in the decay
    expect(Math.abs(closed[0] - want)).toBeLessThan(1.5);
  });

  it('a card plays one sound at a time and eight cards play together', async () => {
    const u = await make();
    u.note(2, 3);
    u.render(0.05);
    u.note(2, 1);
    u.render(0.12);
    expect(peak(u.render(0.05)[1])).toBeLessThan(2e-3); // the closed hat cut the open one, which would ring 0.17 s
    const alone = await Promise.all(COLUMNS.map(async ({ card }) => { const v = await make(); v.note(card, 3); return v.render(0.1)[0]; }));
    const all = await make();
    for (const { card } of COLUMNS) all.note(card, 3);
    const sum = all.render(0.1)[0];
    expect(Math.max(...sum.map((x, i) => Math.abs(x - alone.reduce((s, a) => s + a[i], 0))))).toBeLessThan(1e-4);
  });

  it('the reconstruction filters are the analog ones: three Sallen-Key stages, high and low set', async () => {
    const gain = (f: number, parts: number[][]) => parts.reduce((g, [r1, r2, c1, c2]) => {
      const w = 2 * Math.PI * f;
      return g / Math.hypot(1 - w * w * r1 * r2 * c1 * c2, w * c2 * (r1 + r2));
    }, 1);
    const LOW = [[6800, 6200, 1e-8, 4.7e-9], [9100, 9100, 1e-8, 5.6e-10], [5100, 5100, 4.7e-8, 2e-10]];
    const HIGH = [[4700, 4700, 1e-8, 4.7e-9], [5600, 5600, 1e-8, 5.6e-10], [3300, 3300, 4.7e-8, 2e-10]];
    // small toms (low set) and percussion 1 (high set), variation 3
    for (const [card, parts] of [[3, LOW], [5, HIGH]] as const) for (const period of [8, 4, 3]) {
      const tone = async (samples: number) => {
        const image = new Uint8Array(IMAGE_SIZE);
        for (let i = 0; i < 0x1000; i++) image[FIRMWARE_SIZE + card * 0x1000 + i] = compand(0.8 * Math.sin((2 * Math.PI * i) / samples));
        const u = await make(image);
        u.note(card, 3);
        u.render(BLOCK / RATE);
        return u.render(0.0015)[0];
      };
      // before the toms' envelope starts (64 clocks, 2.5 ms); against a tone low enough for no filter
      const f = clockOf(card, 3) / period, hold = Math.sin(Math.PI / period) / (Math.PI / period);
      const got = db(level(await tone(period), f) / 1), low = db(level(await tone(16), clockOf(card, 3) / 16));
      const f0 = clockOf(card, 3) / 16, hold0 = Math.sin(Math.PI / 16) / (Math.PI / 16);
      const want = db((gain(f, parts) * hold) / (gain(f0, parts) * hold0));
      expect(Math.abs(got - low - want), `card ${card} ${f.toFixed(0)} Hz: ${(got - low).toFixed(2)} dB, ${want.toFixed(2)} wanted`).toBeLessThan(0.8);
    }
  });

  it('sounds the same at 44.1 and 96 kHz', async () => {
    const seen = await Promise.all([44100, 48000, 96000].map(async (rate) => { const u = await make(sampleImage(), false, rate); u.note(1, 3); const [l] = u.render(0.1); return [db(rms(l)), hz(l.subarray(rate / 200, rate / 20), rate)]; }));
    for (const [loud, f] of seen) { expect(Math.abs(loud - seen[1][0])).toBeLessThan(0.2); expect(Math.abs(f / seen[1][1] - 1)).toBeLessThan(0.005); }
  });
});

describe('every row of the table does what it says', () => {
  const strike = async (setup: (u: Unit) => void, card: number) => { const u = await make(); setup(u); u.render(0.05); u.note(card, 3); return u.render(0.1); };

  it.each(COLUMNS.map((c) => [c.name, c] as const))('%s: fader and trimmer move this card and no other', async (_name, c) => {
    const other = COLUMNS.find((o) => o.card !== c.card)!;
    const plain = await strike(() => {}, c.card), otherPlain = await strike(() => {}, other.card);
    const half = await strike((u) => u.set(`${c.key}_volume`, 50), c.card);
    // an audio taper is at a tenth in the middle, and the mixing resistors load it
    expect(db(rms(half[0]) / rms(plain[0]))).toBeLessThan(-15);
    expect(db(rms(half[0]) / rms(plain[0]))).toBeGreaterThan(-25);
    expect(peak((await strike((u) => u.set(`${c.key}_volume`, 0), c.card))[0])).toBeLessThan(1e-5);
    for (const tune of [0, 100]) {
      const x = (await strike((u) => u.set(`${c.key}_tune`, tune), c.card))[0];
      expect(Math.abs((hz(x.subarray(240, 1600)) / hz(plain[0].subarray(240, 1600))) / (clockOf(c.card, 3, tune) / clockOf(c.card, 3)) - 1), `tune ${tune}`).toBeLessThan(0.015);
    }
    const untouched = await strike((u) => { u.set(`${c.key}_volume`, 0); u.set(`${c.key}_tune`, 0); }, other.card);
    expect(untouched[0].every((v, i) => v === otherPlain[0][i])).toBe(true);
  });

  it('master volume, output', async () => {
    const plain = await strike(() => {}, 3);
    expect(db(rms((await strike((u) => u.set('master_volume', 50), 3))[0]) / rms(plain[0]))).toBeCloseTo(-20, 0);
    const mono = await strike((u) => u.set('output', 0), 3);
    expect(mono[0].every((v, i) => v === mono[1][i])).toBe(true);
    expect(rms(mono[0]) / (0.5 * (rms(plain[0]) + rms(plain[1])))).toBeCloseTo(1, 2);
  });

  it('all buttons, footswitches, trigger inputs and switches reach the CPU at the bit the driver has them', async () => {
    const u = await make(fullImage(), true);
    u.render(0.05);
    const ports = () => Array.from({ length: 8 }, (_, i) => u.ram(PORTS_AT + i));
    const rest = [0, 0, 0, 0, 0, 0, 0xff, 0xf8];
    expect(ports()).toEqual(rest);
    const contacts = PARAMS.flatMap((p, i) => (p.button ? [{ p, i }] : []));
    contacts.forEach(({ p }, n) => {
      u.set(p.key, 1);
      u.render(0.01);
      const want = [...rest];
      if (n < 48) want[n >> 3] = 1 << (n & 7);
      else if (n < 50) want[7] = 0xf8 & ~(0x10 << (n - 48));
      else want[6] = 0xff & ~(1 << (n - 50));
      expect(ports(), p.name).toEqual(want);
      u.set(p.key, 0);
      u.render(0.05);
      expect(ports(), `${p.name} let go`).toEqual(rest);
    });
    for (const [key, bit] of [['cassette', 0x08], ['sync_in', 0x40], ['protect', 0x80]] as const) {
      u.set(key, 1); u.render(0.01);
      expect(u.ram(7), key).toBe(0xf8 & ~bit);
      u.set(key, 0); u.render(0.01);
    }
  });

  it('a tap within one block is held long enough for the CPU to see', async () => {
    const u = await make(fullImage(), true);
    u.render(0.05);
    u.set('play', 1); u.set('play', 0);
    u.render(0.01);
    expect(u.ram(2)).toBe(0x10);
    u.render(0.04);
    expect(u.ram(2)).toBe(0);
  });

  it('without a firmware the drum buttons play their own sound', async () => {
    for (const { key, card } of COLUMNS) for (const variation of [1, 2, 3]) {
      const byButton = await make(), byNote = await make();
      byButton.set(`${key}_${variation}`, 1);
      byNote.note(card, variation);
      const [a, b] = [byButton.render(0.05), byNote.render(0.05)];
      expect(peak(a[0])).toBeGreaterThan(1e-3);
      expect(a[0].every((v, i) => v === b[0][i]), `${key} ${variation}`).toBe(true);
    }
  });
});

describe('the processor board', () => {
  it('writes the display, strikes a card and clicks the metronome, whose fader works', async () => {
    const u = await make(fullImage(), true);
    expect(peak(u.render(0.1)[0])).toBe(0);
    expect(u.display()).toBe(`${' '.repeat(14)}OK`);
    u.set('bass_1', 1);
    u.render(0.03);
    u.set('bass_1', 0);
    expect(peak(u.render(0.03)[0])).toBeGreaterThan(5e-3);
    u.render(1);
    const click = (v: Unit) => { v.set('play', 1); v.render(0.03); v.set('play', 0); return peak(v.render(0.01)[0]); };
    const plain = click(u);
    expect(plain).toBeGreaterThan(5e-3);
    u.render(0.5);
    u.set('metronome_volume', 50);
    u.render(0.05);
    expect(db(click(u) / plain)).toBeLessThan(-15);
  });

  it('its interval timer runs at CPU clock / 256 / (preset + 1), and a clock at CLK IN takes its place', async () => {
    const u = await make(fullImage(), true);
    const count = (seconds: number) => { const before = u.ram(INTERRUPTS_AT); u.render(seconds); return (u.ram(INTERRUPTS_AT) - before) & 255; };
    u.render(0.1);
    // 4.9152 MHz / 2 / 256 = 9600 Hz; the preset of the program is 32
    expect(Math.abs(count(0.8) - (0.8 * 9600) / 33)).toBeLessThanOrEqual(1.5);
    for (const [choice, perBeat] of [[1, 24], [2, 48], [3, 96]]) {
      u.set('clock_in', choice);
      u.m._dmx_transport(120, 0);
      u.render(0.05);
      expect(count(0.5), 'the song stands').toBe(0);
      u.m._dmx_transport(120, 1);
      expect(Math.abs(count(1) - 2 * perBeat), `${perBeat} per beat`).toBeLessThanOrEqual(1);
    }
  });

  it('the memory outlives a reset, the display does not', async () => {
    const u = await make(fullImage(), true);
    u.render(0.05);
    u.m.HEAPU8[u.m._dmx_ram() + 0x1000] = 77;
    u.m._dmx_reset();
    expect([u.ram(0x1000), u.display().trim()]).toEqual([77, '']);
  });
});

describe('the worklet', () => {
  it('needs ROMs, strikes a note at its own frame, sets a level, cancels on Stop, reports display and memory', async () => {
    const { proc, send, posted } = await startWorklet('oberheim-dmx', 'OberheimDMX');
    const block = () => { const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]; proc.process([], [out]); return out; };
    const hit = { type: 'noteOn', card: 0, variation: 3, level: 1 };
    await send({ type: 'setParams', values: dmxValues() });
    await send(hit);
    expect(peak(block()[0])).toBe(0);

    await send({ type: 'rom', data: sampleImage(), firmware: false });
    await send(hit);
    let loud = 0;
    for (let i = 0; i < 20; i++) loud = Math.max(loud, peak(block()[0]));
    expect(loud).toBeGreaterThan(0.05);

    // currentTime stands at 0 in this scope: a note at frame 64 of the block
    for (let i = 0; i < 900; i++) block();
    await send({ ...hit, time: 64 / RATE });
    const out = block()[0];
    expect(peak(out.subarray(0, 60))).toBeLessThan(1e-4);

    for (let i = 0; i < 900; i++) block();
    await send({ ...hit, time: 0.5 });
    await send({ type: 'allNotesOff' });
    expect((proc as unknown as { noteEvents: { events: unknown[] } }).noteEvents.events.length).toBe(0);

    await send({ type: 'rom', data: fullImage(), firmware: true });
    for (let i = 0; i < 40; i++) block();
    const shown = posted.filter((p) => p.type === 'display').at(-1) as unknown as { text: Uint8Array };
    expect(String.fromCharCode(...shown.text).trim()).toBe('OK');
    expect(posted.some((p) => p.type === 'ram')).toBe(false); // nothing was pressed yet
    await send({ type: 'setParam', index: at('key_7'), value: 1 });
    await send({ type: 'setParam', index: at('key_7'), value: 0 });
    for (let i = 0; i < 400; i++) block();
    const saved = posted.filter((p) => p.type === 'ram') as unknown as Array<{ data: Uint8Array }>;
    expect(saved.map((s) => s.data.length)).toEqual([8192]);
    // and back into another machine
    const next = await startWorklet('oberheim-dmx', 'OberheimDMX');
    await next.send({ type: 'loadRam', data: unpackRam(packRam(saved[0].data)) });
    const inner = (next.proc as unknown as { module: Module }).module;
    expect(inner.HEAPU8.slice(inner._dmx_ram(), inner._dmx_ram() + 8192)).toEqual(saved[0].data);
  });
});

it('the CPU cost stays small', async () => {
  const cost = async (cards: number, image: Uint8Array | null, firmware: boolean) => {
    const u = await make(image, firmware);
    const seconds = 10, step = 0.1; // a stroke on every card ten times a second: no card ever rests
    const run = () => { const t0 = performance.now(); for (let t = 0; t < seconds; t += step) { for (let c = 0; c < cards; c++) u.note(c, 3); u.render(step); } return (performance.now() - t0) / (10 * seconds); };
    run();
    return Math.min(run(), run(), run());
  };
  const results = {
    'at rest, no firmware': await cost(0, sampleImage(), false),
    'one card': await cost(1, sampleImage(), false),
    'eight cards': await cost(8, sampleImage(), false),
    'firmware alone': await cost(0, fullImage(), true),
    'eight cards and firmware': await cost(8, fullImage(), true),
  };
  for (const [what, percent] of Object.entries(results)) console.log(`[MEASURED] ${what}: ${percent.toFixed(2)} % of real time at 48 kHz`);
  expect(results['eight cards and firmware']).toBeLessThan(25);
});

it('every note of the map strikes a sound', async () => {
  for (const [note, { card, variation }] of NOTES) {
    const u = await make();
    u.note(card, variation);
    expect(peak(u.render(0.02)[0]), String(note)).toBeGreaterThan(1e-3);
  }
});
