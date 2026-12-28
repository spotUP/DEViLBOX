// @vitest-environment node
/**
 * Portamento, vibrato and arpeggio were silent on the MAME chip synths: setFrequency posted a message no worklet
 * handles. The YMOPQ volume did the same. Each case drives the real synth class into its real worklet and shipped
 * WASM, and measures the sound that comes out.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { AstrocadeSynth } from '@engine/astrocade/AstrocadeSynth';
import { CEM3394Synth } from '@engine/cem3394/CEM3394Synth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { HC55516Synth } from '@engine/hc55516/HC55516Synth';
import { K054539Synth } from '@engine/k054539/K054539Synth';
import { MEA8000Synth } from '@engine/mea8000/MEA8000Synth';
import { RolandSASynth } from '@engine/roland_sa/RolandSASynth';
import { PS1SPUSynth } from '@engine/ps1spu/PS1SPUSynth';
import { RolandGPSynth } from '@engine/rolandgp/RolandGPSynth';
import { gpTestSetup } from '@engine/rolandgp/__tests__/gpTestRom';
import { S14001ASynth } from '@engine/s14001a/S14001ASynth';
import { SCSPSynth } from '@engine/scsp/SCSPSynth';
import { SN76477Synth } from '@engine/sn76477/SN76477Synth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { SP0250Synth } from '@engine/sp0250/SP0250Synth';
import { TMS36XXSynth } from '@engine/tms36xx/TMS36XXSynth';
import { TMS5220Synth } from '@engine/tms5220/TMS5220Synth';
import { UPD931Synth } from '@engine/upd931/UPD931Synth';
import { VASynthSynth } from '@engine/vasynth/VASynthSynth';
import { VLM5030Synth } from '@engine/vlm5030/VLM5030Synth';
import { VotraxSynth } from '@engine/votrax/VotraxSynth';
import { YMF271Synth } from '@engine/ymf271/YMF271Synth';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';

const RATE = 48000;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
interface Played { triggerAttack(note: number, time?: number, velocity?: number): void; setFrequency(freq: number): void; releaseAll(): void }

const SPEECH = ['MEA8000', 'SP0250', 'TMS5220', 'VLM5030', 'Votrax'];

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

async function start(chip: string, Synth: new () => object, setup: object[] = []) {
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  for (const message of setup) await send(message);
  const synth = Object.assign(new Synth(), {
    _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  }) as unknown as Played;
  // The phrase the speech chips say by default starts with a silent word pause and an H, which have no pitch: hold a vowel instead
  if (SPEECH.includes(chip)) {
    const speech = synth as unknown as { setTextParam(key: string, value: string): void; setParam(param: string, value: number): void };
    speech.setTextParam('vowelSequence', 'AA');
    speech.setParam('vowelLoopSingle', 1);
  }
  const render = (skip = 0) => {
    for (let i = 0; i < skip; i += 128) proc.process([], stereoOutputs(1));
    const sound = new Float32Array(RATE / 2);
    for (let i = 0; i + 128 <= sound.length; i += 128) {
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.set(out[0][0], i);
    }
    return sound;
  };
  return { synth, render, send };
}

/** Pitch by autocorrelation: the first lag about as good as the best one. */
function pitch(sound: Float32Array): number {
  const s = sound.subarray(4000, 9300);
  const match: number[] = [];
  for (let lag = 40; lag < 1200; lag++) {
    let both = 0, a = 0, b = 0;
    for (let i = 0; i < 4000; i++) { both += s[i] * s[i + lag]; a += s[i] ** 2; b += s[i + lag] ** 2; }
    match[lag] = both / Math.sqrt(a * b || 1);
  }
  const best = Math.max(...match.slice(41, 1199));
  expect(best).toBeGreaterThan(0.5);
  let lag = 41;
  while (!(match[lag] > best * 0.97 && match[lag] >= match[lag - 1] && match[lag] >= match[lag + 1])) lag++;
  const [l, m, r] = [match[lag - 1], match[lag], match[lag + 1]];
  return RATE / (lag + (l - r) / (2 * (l - 2 * m + r) || 1));
}
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);

// The four forms a chip's pitchBend() takes are all here. TR707, FZ, KS0164, SWP00 and ZSG2 are silent without ROMs.
// C352, ICS2115, RF5C400 and YMF271 slide in chipsPlayInTune.test.ts.
const CHIPS: Array<[string, new () => object]> = [
  ['ASC', ASCSynth], ['Astrocade', AstrocadeSynth], ['CEM3394', CEM3394Synth], ['ES5503', ES5503Synth], ['HC55516', HC55516Synth],
  ['MEA8000', MEA8000Synth], ['PS1SPU', PS1SPUSynth], ['S14001A', S14001ASynth], ['SCSP', SCSPSynth], ['SN76477', SN76477Synth], ['SNKWave', SNKWaveSynth],
  ['TMS36XX', TMS36XXSynth], ['TMS5220', TMS5220Synth], ['UPD931', UPD931Synth], ['VASynth', VASynthSynth],
  ['Votrax', VotraxSynth], ['YMOPQ', YMOPQSynth],
];

// The sample chips are silent without a ROM: each gets one with a short sine, and a loop that makes it a steady tone.
const sine8 = (size: number, period: number) => Uint8Array.from({ length: size }, (_, i) => Math.round(100 * Math.sin(2 * Math.PI * i / period)));
const sine16 = (size: number, period: number) => Int16Array.from({ length: size }, (_, i) => Math.round(20000 * Math.sin(2 * Math.PI * i / period)));
const rom = (data: Uint8Array | Int16Array, more: object = { offset: 0 }) => ({ type: 'loadROM', data: data.buffer, size: data.byteLength, ...more });
const k054539Rom = sine8(4096, 64);
k054539Rom[2048] = 0x80; // the end mark

const SAMPLE_CHIPS: Array<[string, new () => object, number, object[]]> = [
  ['K054539', K054539Synth, 57, [rom(k054539Rom)]],
  ['RolandGP', RolandGPSynth, 57, gpTestSetup()],
];

describe('a pitch effect on a MAME chip synth', () => {
  it.each(CHIPS)('%s slides to the pitch of the target note', async (chip, Synth) => {
    const slid = await start(chip, Synth);
    slid.synth.triggerAttack(57, 0, 1);
    slid.synth.setFrequency(hz(64));
    const target = await start(chip, Synth);
    target.synth.triggerAttack(64, 0, 1);
    const settle = chip === 'TMS5220' ? RATE / 2 : 0; // this chip glides to a new pitch by itself
    expect(Math.abs(cents(pitch(slid.render(settle)), pitch(target.render(settle))))).toBeLessThan(5);
  });

  it.each(SAMPLE_CHIPS)('%s slides its sample to the pitch of the target note', async (chip, Synth, note, setup) => {
    const play = async (from: number, to?: number) => {
      const { synth, render } = await start(chip, Synth, setup);
      synth.triggerAttack(from, 0, 1);
      if (to !== undefined) synth.setFrequency(hz(to));
      return pitch(render());
    };
    const slid = await play(note, note + 7);
    expect(Math.abs(cents(slid, await play(note + 7)))).toBeLessThan(5);
    expect(Math.abs(cents(slid, await play(note)))).toBeGreaterThan(400);
  });

  it('K054539 bends the second note while the first one still sounds', async () => {
    const play = async (bend: boolean) => {
      const { synth, render, send } = await start('K054539', K054539Synth, [rom(k054539Rom)]);
      await send({ type: 'noteOn', note: 57, velocity: 1 });
      synth.triggerAttack(57, 0, 1);
      if (bend) synth.setFrequency(hz(64));
      return pitch(render());
    };
    expect(Math.abs(cents(await play(true), await play(false)) - 700)).toBeLessThan(10);
  });

  // This ROM is noise to the chip (it scrambles the address lines), so the sound is compared sample by sample.
  it('RolandSA slides to the sound of the target note, and starts a note bent', async () => {
    const roms = [0, 1, 2].map((romId) => rom(sine16(0x10000, 16), { romId }));
    const play = async (from: number, to?: number) => {
      const { synth, render } = await start('RolandSA', RolandSASynth, roms);
      synth.triggerAttack(from, 0, 1);
      if (to !== undefined) synth.setFrequency(hz(to));
      return render();
    };
    const target = await play(64);
    expect(await play(57)).not.toEqual(target);
    expect(await play(57, 64)).toEqual(target);
    const { render, send } = await start('RolandSA', RolandSASynth, roms);
    await send({ type: 'pitchBend', value: 3.5 });
    await send({ type: 'noteOn', note: 57, velocity: 127 });
    expect(render()).toEqual(target);
  });

  // Both sing stored frames. C-3 and C-2 are whole numbers of chip samples; the VLM5030's C-4 is 30.5 (8000 / 262.3 Hz),
  // so its pulses come 30 and 31 apart and only every second period is exact. speechChipsSing.test.ts checks C-4 itself.
  it.each([['SP0250', SP0250Synth], ['VLM5030', VLM5030Synth]] as Array<[string, new () => object]>)('%s sings the note that is played and follows a slide', async (chip, Synth) => {
    const sing = async (note: number, to?: number) => {
      const { synth, render } = await start(chip, Synth);
      synth.triggerAttack(note, 0, 1);
      if (to !== undefined) synth.setFrequency(hz(to));
      return pitch(render());
    };
    const upper = await sing(48);
    expect(Math.abs(cents(await sing(36), upper) + 1200)).toBeLessThan(10);
    expect(Math.abs(cents(await sing(48, 36), upper) + 1200)).toBeLessThan(10);
  });

  it('Stop in the middle of a slide leaves the next note in tune', async () => {
    const { synth, render } = await start('YMOPQ', YMOPQSynth);
    synth.triggerAttack(57, 0, 1);
    synth.setFrequency(hz(64));
    render();
    synth.releaseAll();
    synth.triggerAttack(57, 0, 1);
    expect(Math.abs(cents(pitch(render()), hz(57)))).toBeLessThan(5);
  });
});

describe('YMOPQ note volume', () => {
  const level = async (volume: number | null) => {
    const { synth, render } = await start('YMOPQ', YMOPQSynth);
    synth.triggerAttack(57, 0, 1);
    if (volume !== null) (synth as unknown as { writeVolume(v: number): void }).writeVolume(volume);
    return rms(render());
  };
  it('full is the level of the note, half is quieter, zero is silent', async () => {
    const note = await level(null);
    expect(note).toBeGreaterThan(0.05);
    expect(await level(1)).toBe(note);
    const half = await level(0.5);
    expect(half).toBeLessThan(note / 3);
    expect(half).toBeGreaterThan(0);
    expect(await level(0)).toBeLessThan(note / 1000);
  });
});

describe('YMF271 operator macros', () => {
  it('a total level of 127 on every operator silences the note', async () => {
    const level = async (quiet: boolean) => {
      const { synth, render } = await start('YMF271', YMF271Synth);
      synth.triggerAttack(69, 0, 1);
      if (quiet) for (let op = 0; op < 4; op++) (synth as unknown as { setOperatorTL(op: number, tl: number): void }).setOperatorTL(op, 127);
      return rms(render());
    };
    const note = await level(false);
    expect(note).toBeGreaterThan(0.05);
    expect(await level(true)).toBeLessThan(note / 100);
  });
});
