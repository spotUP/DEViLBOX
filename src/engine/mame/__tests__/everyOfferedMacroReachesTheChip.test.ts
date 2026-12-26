// @vitest-environment node
/**
 * The macro editor offered Duty, Algorithm, Feedback, Wavetable and Phase Reset on chips that threw them away: the
 * curve could be drawn and nothing was heard. A macro is offered only where the chip has the feature, and there it
 * changes the sound of the held note. Measured on the real synth class, its real worklet and the shipped WASM.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { CHIP_CAPABILITIES, MacroType, getChipCapabilities, getOfferedMacroTypes } from '@engine/mame/MAMEMacroTypes';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { C352Synth } from '@engine/c352/C352Synth';
import { CMISynth } from '@engine/cmi/CMISynth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { ICS2115Synth } from '@engine/ics2115/ICS2115Synth';
import { K054539Synth } from '@engine/k054539/K054539Synth';
import { KS0164Synth } from '@engine/ks0164/KS0164Synth';
import { PS1SPUSynth } from '@engine/ps1spu/PS1SPUSynth';
import { RolandGPSynth } from '@engine/rolandgp/RolandGPSynth';
import { RF5C400Synth } from '@engine/rf5c400/RF5C400Synth';
import { RolandSASynth } from '@engine/roland_sa/RolandSASynth';
import { SCSPSynth } from '@engine/scsp/SCSPSynth';
import { SN76477Synth } from '@engine/sn76477/SN76477Synth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { SWP00Synth } from '@engine/swp00/SWP00Synth';
import { UPD933Synth } from '@engine/upd933/UPD933Synth';
import { VASynthSynth } from '@engine/vasynth/VASynthSynth';
import { YMF271Synth } from '@engine/ymf271/YMF271Synth';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';
import { ZSG2Synth } from '@engine/zsg2/ZSG2Synth';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

type Synth = new () => MAMEBaseSynth;
const RATE = 48000;
const NOTE = 57;
const macros = (type: number, value: number) => ({ macros: [{ type, data: [value, value], loop: -1, release: -1 }] });
const rom = (data: Uint8Array | Int16Array, more: object = { offset: 0 }) => ({ type: 'loadROM', data: data.buffer, size: data.byteLength, ...more });
const EMPTY = () => [rom(new Uint8Array(4096))];
/** Noise never repeats, so a wave heard again was started again. 0x8000 to 0x8220 is the sample table of the KS0164. */
const NOISE = () => {
  let seed = 1;
  return [rom(Uint8Array.from({ length: 0x20000 }, (_, i) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return i >= 0x8000 && i < 0x8220 ? 0 : seed >>> 16;
  }))];
};
/** What a chip is silent without. */
const SETUP: Record<string, () => object[]> = {
  ICS2115: EMPTY, C352: EMPTY, K054539: EMPTY, RF5C400: EMPTY, ZSG2: NOISE, KS0164: NOISE, SWP00: NOISE,
  RolandSA: () => [0, 1, 2].map((romId) => rom(Int16Array.from({ length: 0x10000 }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * i) / 16))), { romId })),
  CMI: () => [{ type: 'loadSample', voice: -1, data: Uint8Array.from({ length: 128 }, (_, i) => 2 * i).buffer }],
};

async function start(chip: string, SynthClass: Synth) {
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  for (const message of SETUP[chip]?.() ?? []) await send(message);
  const sent: string[] = [];
  const synth = Object.assign(new SynthClass(), {
    _isReady: true, workletNode: { port: { postMessage: (m: { type: string }) => { sent.push(m.type); void send(m); } } },
  });
  const render = (blocks: number) => {
    const sound = new Float32Array(blocks * 128);
    for (let b = 0; b < blocks; b++) {
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.set(out[0][0], b * 128);
    }
    return sound;
  };
  /** Starts a note with one macro held at a value, or with none. */
  const play = (type?: MacroType, value = 0) => {
    // applyStoredParameters only adds: with an empty list the macro of the note before stays and is sent again
    synth.clearMacros();
    if (type !== undefined) synth.applyStoredParameters(macros(type, value));
    synth.triggerAttack(NOTE, 0, 1);
    synth.processTick(0);
  };
  return { synth, sent, send, render, play };
}

const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
function likeness(a: Float32Array, b: Float32Array): number {
  const [ma, mb] = [a, b].map((s) => s.reduce((x, y) => x + y, 0) / s.length);
  let ab = 0, aa = 0, bb = 0;
  a.forEach((v, i) => { ab += (v - ma) * (b[i] - mb); aa += (v - ma) ** 2; bb += (b[i] - mb) ** 2; });
  return ab / Math.sqrt(aa * bb);
}
/** Level of the first harmonics of the note. */
function harmonics(s: Float32Array, count = 16): number[] {
  const hz = 440 * 2 ** ((NOTE - 69) / 12);
  return Array.from({ length: count }, (_, h) => {
    let re = 0, im = 0;
    s.forEach((v, i) => {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / s.length);
      const angle = (2 * Math.PI * hz * (h + 1) * i) / RATE;
      re += v * w * Math.cos(angle);
      im += v * w * Math.sin(angle);
    });
    return Math.hypot(re, im) / s.length;
  });
}
/** Share of the time a pulse wave is high, and its frequency. */
function pulse(s: Float32Array) {
  const middle = (Math.max(...s) + Math.min(...s)) / 2;
  const rises: number[] = [];
  for (let i = 1; i < s.length; i++) if (s[i - 1] <= middle && s[i] > middle) rises.push(i);
  const [from, to] = [rises[0], rises[rises.length - 1]];
  let high = 0;
  for (let i = from; i < to; i++) if (s[i] > middle) high++;
  return { high: high / (to - from), hz: (RATE * (rises.length - 1)) / (to - from) };
}

describe('the macros offered for a MAME chip', () => {
  it('are the ones the chip has', () => {
    const common: MacroType[] = [MacroType.VOLUME, MacroType.ARPEGGIO, MacroType.PITCH, MacroType.PANNING];
    const special = (chip: string) => getOfferedMacroTypes(getChipCapabilities(chip)).filter((t) => !common.includes(t));
    const offered = Object.fromEntries(Object.keys(CHIP_CAPABILITIES).map((chip) => [chip, special(chip)]).filter(([, t]) => t.length));
    expect(offered).toEqual({
      SCSP: [MacroType.FB],
      C352: [MacroType.PHASE_RESET],
      K054539: [MacroType.PHASE_RESET],
      RF5C400: [MacroType.PHASE_RESET],
      CMI: [MacroType.PHASE_RESET],
      ZSG2: [MacroType.PHASE_RESET],
      KS0164: [MacroType.PHASE_RESET],
      SWP00: [MacroType.PHASE_RESET],
      RolandSA: [MacroType.PHASE_RESET],
      ES5503: [MacroType.WAVETABLE, MacroType.PHASE_RESET],
      SNKWave: [MacroType.WAVETABLE],
      UPD933: [MacroType.WAVETABLE],
      YMF271: [MacroType.ALG, MacroType.FB, MacroType.PHASE_RESET],
      YMOPQ: [MacroType.ALG, MacroType.FB],
      ICS2115: [MacroType.PHASE_RESET],
      SN76477: [MacroType.DUTY, MacroType.PHASE_RESET],
      VASynth: [MacroType.WAVETABLE, MacroType.PHASE_RESET],
      ASC: [MacroType.WAVETABLE, MacroType.PHASE_RESET],
    });
  });

  it.each<[string, Synth]>([
    ['ASC', ASCSynth], ['ES5503', ES5503Synth], ['ICS2115', ICS2115Synth], ['SCSP', SCSPSynth], ['SN76477', SN76477Synth],
    ['SNKWave', SNKWaveSynth], ['UPD933', UPD933Synth], ['VASynth', VASynthSynth], ['YMF271', YMF271Synth], ['YMOPQ', YMOPQSynth],
    ['C352', C352Synth], ['CMI', CMISynth], ['K054539', K054539Synth], ['KS0164', KS0164Synth],
    ['PS1SPU', PS1SPUSynth], ['RF5C400', RF5C400Synth], ['RolandGP', RolandGPSynth], ['RolandSA', RolandSASynth], ['SWP00', SWP00Synth], ['ZSG2', ZSG2Synth],
  ])('%s: each of them sends something to the chip', async (chip, SynthClass) => {
    for (const type of getOfferedMacroTypes(getChipCapabilities(chip))) {
      const { sent, play } = await start(chip, SynthClass);
      play();
      const plain = sent.length;
      sent.length = 0;
      play(type, 1);
      expect(sent.length, `${chip} macro ${type}`).toBeGreaterThan(plain - (type === MacroType.VOLUME ? 1 : 0));
    }
  });
});

describe('the Duty macro of the SN76477', () => {
  it('sets the pulse width of the held note, the next note has the knob width', async () => {
    const { synth, play, render } = await start('SN76477', SN76477Synth);
    play();
    const plain = pulse(render(200));
    const steps = [0, 2, 4, 7].map((step) => { play(MacroType.DUTY, step); return pulse(render(200)); });
    console.log('SN76477 duty', JSON.stringify({ plain, steps }));
    // The chip charges and discharges at different speeds: share high = 1 / (1 + ((1 - duty) * 2)^2)
    [0.18, 0.34, 0.5, 0.74].forEach((duty, i) => expect(steps[i].high).toBeCloseTo(1 / (1 + ((1 - duty) * 2) ** 2), 1));
    expect(steps[0].high).toBeLessThan(steps[1].high);
    expect(steps[1].high).toBeLessThan(steps[2].high);
    expect(steps[2].high).toBeLessThan(steps[3].high);
    synth.releaseAll();
    play();
    const next = pulse(render(200));
    expect(next.high).toBeCloseTo(plain.high, 2);
    expect(next.hz).toBeCloseTo(plain.hz, 0);
  });
});

describe('the default wave of the SCSP', () => {
  it('is a clean saw: harmonic n has 1/n of the level of the first', async () => {
    const { play, render } = await start('SCSP', SCSPSynth);
    play();
    const sound = render(400);
    const levels = harmonics(sound, 12);
    console.log('SCSP saw', JSON.stringify({ rms: rms(sound), times: levels.map((v, h) => ((v / levels[0]) * (h + 1)).toFixed(3)) }));
    expect(rms(sound)).toBeGreaterThan(0.01);
    levels.forEach((v, h) => expect((v / levels[0]) * (h + 1), `harmonic ${h + 1}`).toBeCloseTo(1, 1));
  });

  it.each([48, 72])('plays note %i within 0.1 cent', async (note) => {
    const { synth, render } = await start('SCSP', SCSPSynth);
    synth.triggerAttack(note, 0, 1);
    const sound = render(750); // 2 s
    const hz = 440 * 2 ** ((note - 69) / 12), size = RATE / 10;
    const phase = (from: number) => {
      let re = 0, im = 0;
      for (let i = 0; i < size; i++) {
        const v = sound[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)), angle = (2 * Math.PI * hz * (from + i)) / RATE;
        re += v * Math.cos(angle);
        im -= v * Math.sin(angle);
      }
      return Math.atan2(im, re) / (2 * Math.PI);
    };
    // Cycles the first harmonic drifts from the wanted pitch, a tenth of a second at a time so no whole cycle is missed
    let drift = 0;
    for (let k = 0; k < 19; k++) drift += ((phase((k + 1) * size) - phase(k * size) + 1.5) % 1) - 0.5;
    const cents = 1200 * Math.log2(1 + drift / 1.9 / hz);
    console.log('SCSP pitch', note, cents);
    expect(Math.abs(cents)).toBeLessThan(0.1);
  });
});

describe('the Feedback macro of the SCSP', () => {
  it('changes the harmonics of the held note, 0 is the plain wave', async () => {
    const sound = async (fb?: number) => {
      const { play, render } = await start('SCSP', SCSPSynth);
      if (fb === undefined) play(); else play(MacroType.FB, fb);
      return render(150);
    };
    const plain = await sound();
    expect(rms(plain)).toBeGreaterThan(0.001);
    expect(await sound(0)).toEqual(plain);
    const reference = harmonics(plain);
    const change: number[] = [];
    for (let fb = 1; fb <= 7; fb++) {
      const levels = harmonics(await sound(fb));
      change.push(Math.sqrt(levels.reduce((sum, v, h) => sum + (v - reference[h]) ** 2, 0) / reference.reduce((sum, v) => sum + v * v, 0)));
    }
    console.log('SCSP feedback', JSON.stringify(change));
    expect(change[6]).toBeGreaterThan(0.2);
    expect(change[6]).toBeGreaterThan(change[0]);
  });
});

describe('the Wavetable macro', () => {
  it.each<[string, Synth, number, number]>([['ASC', ASCSynth, 1, 24], ['VASynth', VASynthSynth, 1, 5]])(
    '%s: each number plays the wave the knob gives, a number past the end the last one',
    async (chip, SynthClass, knob, count) => {
      const waves: Float32Array[] = [];
      for (let wave = 0; wave < count; wave++) {
        const byKnob = await start(chip, SynthClass);
        await byKnob.send({ type: 'setParameter', paramId: knob, value: wave });
        byKnob.play();
        const byMacro = await start(chip, SynthClass);
        byMacro.play(MacroType.WAVETABLE, wave);
        waves.push(byMacro.render(75));
        expect(waves[wave]).toEqual(byKnob.render(75));
      }
      for (let a = 0; a < count; a++) for (let b = 0; b < a; b++) expect(waves[a], `${a} and ${b}`).not.toEqual(waves[b]);
      const past = await start(chip, SynthClass);
      past.play(MacroType.WAVETABLE, 99);
      expect(past.render(75)).toEqual(waves[count - 1]);
    });
});

describe('the note after a note with a macro', () => {
  it.each<[string, Synth, MacroType, number]>([
    ['SCSP', SCSPSynth, MacroType.FB, 7], ['ASC', ASCSynth, MacroType.WAVETABLE, 3], ['VASynth', VASynthSynth, MacroType.WAVETABLE, 3],
  ])('%s: sounds as if the macro had never been there', async (chip, SynthClass, type, value) => {
    const second = async (first: () => [MacroType, number] | []) => {
      const { synth, send, play, render } = await start(chip, SynthClass);
      play(...(first() as [MacroType, number]));
      const held = render(20);
      synth.triggerRelease(0);
      await send({ type: 'allNotesOff' }); // The harness clock stands still, so the timed release never comes due
      render(3000); // Until the first note has died away
      play();
      return { held, next: render(75) };
    };
    // Same chip, same timing, first note with and without the macro: only what the macro left behind can differ
    const [after, plain] = [await second(() => [type, value]), await second(() => [])];
    expect(after.held).not.toEqual(plain.held);
    expect(rms(after.next)).toBeGreaterThan(0.001);
    expect(after.next).toEqual(plain.next);
  });
});

describe('the Phase Reset macro', () => {
  it.each<[string, Synth]>([
    ['ASC', ASCSynth], ['ICS2115', ICS2115Synth], ['SN76477', SN76477Synth], ['VASynth', VASynthSynth],
    ['ES5503', ES5503Synth], ['YMF271', YMF271Synth], ['C352', C352Synth], ['CMI', CMISynth], ['K054539', K054539Synth], ['KS0164', KS0164Synth],
    ['RF5C400', RF5C400Synth], ['RolandSA', RolandSASynth], ['SWP00', SWP00Synth], ['ZSG2', ZSG2Synth],
  ])(
    '%s: the wave of the held note starts again', async (chip, SynthClass) => {
      const after = async (blocks: number, reset: boolean) => {
        const { synth, play, render } = await start(chip, SynthClass);
        play();
        render(blocks);
        if (reset) synth.applyStoredParameters(macros(MacroType.PHASE_RESET, 1));
        synth.processTick(0);
        return render(8);
      };
      // The RolandSA runs at 20 kHz: three blocks later it stands at the same fraction of its own sample
      const later = chip === 'RolandSA' ? 153 : 151;
      const free = likeness(await after(150, false), await after(later, false));
      const restarted = likeness(await after(150, true), await after(later, true));
      console.log(chip, 'phase reset', JSON.stringify({ free, restarted }));
      expect(free).toBeLessThan(0.5);
      expect(restarted).toBeGreaterThan(0.98);
    });

  it('restarts the wave once per step, not on every tick of a held note', async () => {
    const { synth, sent, play } = await start('ASC', ASCSynth);
    play(MacroType.PHASE_RESET, 1);
    for (let tick = 1; tick < 10; tick++) synth.processTick(0);
    expect(sent.filter((type) => type === 'phaseReset')).toHaveLength(2); // Two steps
  });
});
