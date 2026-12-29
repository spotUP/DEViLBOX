import { describe, it, expect } from 'vitest';
import { SH101 } from '../sh101';
import { startWorklet } from '../../__tests__/workletHarness';
import { BLOCK, HAMMER, SLIDE, cents, checkEveryControl, checkPresets, checkTable, lemusRig, peak, testProgram, type Values } from './lemusMachineRig';

const make = lemusRig(SH101);
/** One clear pitch: the sawtooth alone */
const saw: Values = { sub_level: 0, cutoff: 8, resonance: 0, sustain: 10 };

describe('lemus SH-101 without its ROM', () => {
  it('has the table the wasm has', () => checkTable(SH101));

  it('plays seven octaves in tune, beyond its keys too', async () => {
    for (const note of [24, 36, 41, 48, 60, 72, 84, 96, 108]) {
      const u = await make(saw);
      u.on(note);
      u.render(0.3);
      const off = cents(u.render(0.5), note);
      console.log(`[MEASURED] SH-101 note ${note}: ${off.toFixed(1)} cents`);
      expect(Math.abs(off), `note ${note}`).toBeLessThan(15);
    }
  });

  it('goes back to the note still held, and to its octave', async () => {
    const u = await make(saw);
    u.on(60); u.render(0.1);
    u.on(108); u.render(0.3); // the same key as 96, an octave up
    expect(Math.abs(cents(u.render(0.4), 108))).toBeLessThan(15);
    u.off(108); u.render(0.3);
    expect(Math.abs(cents(u.render(0.4), 60))).toBeLessThan(15);
  });

  it('bends with the tracker, and back', async () => {
    const u = await make(saw);
    u.on(48); u.render(0.2);
    u.m._lemus_bend(7); u.render(0.2);
    expect(Math.abs(cents(u.render(0.4), 55))).toBeLessThan(15);
    u.m._lemus_bend(0); u.render(0.2);
    expect(Math.abs(cents(u.render(0.4), 48))).toBeLessThan(15);
  });

  it('strikes again when a note ends and the next starts at the same instant, in every trigger mode', async () => {
    for (const trigger of [0, 1]) for (const next of [48, 50]) {
      const u = await make({ trigger, decay: 3, sustain: 0, vcf_env: 0, cutoff: 7 });
      u.on(48);
      const first = peak(u.render(0.05));
      u.render(1);
      const before = peak(u.render(0.05));
      u.off(48); u.on(next);
      expect(before, `trigger ${trigger}`).toBeLessThan(first / 5);
      expect(peak(u.render(0.05)), `trigger ${trigger}, note ${next}`).toBeGreaterThan(first * 0.6);
    }
  });

  /** Hz between 55 and 150: the first period as good as the best */
  const roughHz = (x: Float32Array) => {
    const like = (lag: number) => { let xy = 0, xx = 0, yy = 0; for (let i = 0; i + lag < x.length; i++) { xy += x[i] * x[i + lag]; xx += x[i] ** 2; yy += x[i + lag] ** 2; } return xy / Math.sqrt(xx * yy); };
    const lags = Array.from({ length: 553 }, (_, i) => 320 + i), scores = lags.map(like), best = Math.max(...scores);
    let i = scores.findIndex((v) => v > best * 0.9);
    while (scores[i + 1] > scores[i]) i++;
    return 48000 / lags[i];
  };

  it('joins a slide to the note before: no gap, a glide with Portamento on Auto, and one end', async () => {
    const heard: number[] = [];
    for (const mode of [0, SLIDE]) {
      const u = await make({ ...saw, porta_mode: 1, portamento: 9, trigger: 1 });
      u.on(36); u.render(0.3);
      if (mode === 0) { u.off(36); u.render(0.02); }
      u.on(48, mode); u.render(0.02);
      heard.push(roughHz(u.render(0.05))); // 131 Hz is the new note, 65 Hz the old
      expect(u.gate()).toBe(true);
      u.off(36); // the late end of the first note changes nothing
      u.render(0.02);
      expect(u.gate()).toBe(true);
      u.off(48); u.render(0.02);
      expect(u.gate()).toBe(false);
    }
    console.log(`[MEASURED] SH-101 just after the step: ${heard.map((hz) => hz.toFixed(0)).join(' Hz struck, ')} Hz joined`);
    expect(heard[0]).toBeGreaterThan(125);
    expect(heard[1]).toBeLessThan(110);
  });

  it('holds a tied note until its own end', async () => {
    const u = await make(saw);
    u.on(48); u.render(0.1);
    u.on(48, HAMMER); u.off(48); u.render(0.1);
    expect(u.gate()).toBe(true);
    u.off(48); u.render(0.1);
    expect(u.gate()).toBe(false);
  });

  it('is silent after all notes off, with the hold pedal down too', async () => {
    const u = await make({ hold_pedal: 1 });
    u.on(48); u.render(0.2); u.off(48); u.render(0.2);
    expect(u.gate(), 'the pedal holds').toBe(true);
    u.m._lemus_all_notes_off();
    u.render(3);
    expect(u.gate()).toBe(false);
    expect(peak(u.render(0.2))).toBeLessThan(1e-4);
    u.on(48); u.render(0.1); u.off(48); u.render(0.1);
    expect(u.gate(), 'the pedal holds again').toBe(true);
  });

  it('hears every control that needs no ROM, and only those', async () => {
    const rich: Values = {
      pulse_level: 6, saw_level: 5, sub_level: 5, noise_level: 2, pulse_width: 4, pwm_source: 0, vco_mod: 3, vcf_mod: 3, resonance: 5, cutoff: 5, vcf_env: 5,
      portamento: 4, porta_mode: 0, bender: 0.5, mod_push: 1, bend_vco: 4, bend_vcf: 4, attack: 1, sustain: 5, release: 3, lfo_rate: 6,
    };
    await checkEveryControl(SH101, rich, (u) => {
      const parts = [u.render(0.02)];
      u.on(48); parts.push(u.render(0.2)); u.on(55, SLIDE); parts.push(u.render(0.15)); u.off(55); parts.push(u.render(0.15));
      return Float32Array.from(parts.flatMap((x) => [...x]));
    });
  }, 120000);

  it('has presets of its own', () => checkPresets(SH101, 'LemusSH101', [[36, 0, 0], [48, 0, 0], [48, 0, 1], [39, 0, 0], null, [43, 0, 1], [36, 0, 0], [55, 0, 0]]), 120000);

  it('keeps a sequence without the ROM', async () => {
    const u = await make();
    const sequence = Array.from({ length: 100 }, (_, i) => (i < 4 ? 0x80 | (7 + i) : 0));
    expect(u.load(sequence)).toBe(0);
    u.render(0.5);
    expect(u.save()).toEqual(sequence);
    expect(u.load([1, 2])).toBe(-1);
  });
});

describe('lemus SH-101 with a program in its CPU', () => {
  it('takes 2048 bytes and nothing else, and plays from the keys the firmware sees', async () => {
    const u = await make({ sustain: 10 });
    expect(u.rom(new Uint8Array(100))).toBe(-1);
    expect(u.rom(testProgram('sh101'))).toBe(0);
    u.on(53);
    expect(peak(u.render(0.5))).toBeGreaterThan(0.01); // the MODULATOR's square opens the gate
  });

  it('is clocked by the song when synced, and stands still while the song stands', async () => {
    const edges = async (bpm: number, playing: number) => {
      const u = await make({ sync: 1, sync_clock: 0 });
      u.rom(testProgram('sh101'));
      u.m._lemus_transport(bpm, playing);
      let n = 0, before = false;
      for (let i = 0; i < 750; i++) { u.render(BLOCK / 48000); const now = u.gate(); if (now && !before) n++; before = now; }
      return n;
    };
    expect(await edges(120, 1)).toBe(4); // two seconds
    expect(await edges(240, 1)).toBe(8);
    expect(await edges(120, 0)).toBe(0);
  });
});

it('the shared worklet takes the steps, the pitch and the ROM', async () => {
  const { proc, send, posted } = await startWorklet('lemus', 'Lemus', undefined, 'sh101');
  const run = (blocks: number) => {
    let top = 0;
    for (let b = 0; b < blocks; b++) { const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]; proc.process([[]], [out]); top = Math.max(top, peak(out[0])); }
    return top;
  };
  await send({ type: 'noteOn', note: 48, velocity: 90, mode: 0 });
  expect(run(100)).toBeGreaterThan(0.05);
  await send({ type: 'noteOn', note: 55, velocity: 90, mode: SLIDE });
  await send({ type: 'noteOff', note: 48 });
  await send({ type: 'bend', semitones: 2 });
  await send({ type: 'transport', bpm: 125, playing: true });
  expect(run(50)).toBeGreaterThan(0.05);
  await send({ type: 'noteOff', note: 55 });
  run(20);
  const messages = posted as Array<{ type?: string; lamps?: number }>;
  const gates = messages.filter((m) => m.type === 'lamps').map((m) => m.lamps! & 1);
  expect(gates.filter((g, i) => g !== gates[i - 1])).toEqual([...(gates[0] ? [] : [0]), 1, 0]);
  expect(messages.some((m) => m.type === 'lamps' && (m.lamps! & 256) !== 0), 'the lamp of the modulator').toBe(true);
  await send({ type: 'rom', index: 0, data: testProgram('sh101') });
  await send({ type: 'rom', index: 0, data: new Uint8Array(3) });
  expect(messages.filter((m) => m.type === 'error').length).toBe(1);
});
