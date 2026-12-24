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
import { MEA8000Synth } from '@engine/mea8000/MEA8000Synth';
import { S14001ASynth } from '@engine/s14001a/S14001ASynth';
import { SCSPSynth } from '@engine/scsp/SCSPSynth';
import { SN76477Synth } from '@engine/sn76477/SN76477Synth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { TMS36XXSynth } from '@engine/tms36xx/TMS36XXSynth';
import { TMS5220Synth } from '@engine/tms5220/TMS5220Synth';
import { UPD931Synth } from '@engine/upd931/UPD931Synth';
import { VASynthSynth } from '@engine/vasynth/VASynthSynth';
import { VotraxSynth } from '@engine/votrax/VotraxSynth';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';

const RATE = 48000;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
interface Played { triggerAttack(note: number, time?: number, velocity?: number): void; setFrequency(freq: number): void; releaseAll(): void }

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

async function start(chip: string, Synth: new () => object) {
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  const synth = Object.assign(new Synth(), {
    _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  }) as unknown as Played;
  // The phrase the speech chips say by default starts with an H, which has no pitch: hold a vowel instead
  if (chip === 'TMS5220' || chip === 'Votrax') {
    const speech = synth as unknown as { setTextParam(key: string, value: string): void; setParam(param: string, value: number): void };
    speech.setTextParam('vowelSequence', 'AA');
    speech.setParam('vowelLoopSingle', 1);
  }
  const render = () => {
    const sound = new Float32Array(RATE / 2);
    for (let i = 0; i + 128 <= sound.length; i += 128) {
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.set(out[0][0], i);
    }
    return sound;
  };
  return { synth, render };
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
// SP0250 and VLM5030 are left out: they speak stored frames with a pitch of their own, which the C++ does not bend.
const CHIPS: Array<[string, new () => object]> = [
  ['ASC', ASCSynth], ['Astrocade', AstrocadeSynth], ['CEM3394', CEM3394Synth], ['ES5503', ES5503Synth], ['HC55516', HC55516Synth],
  ['MEA8000', MEA8000Synth], ['S14001A', S14001ASynth], ['SCSP', SCSPSynth], ['SN76477', SN76477Synth], ['SNKWave', SNKWaveSynth],
  ['TMS36XX', TMS36XXSynth], ['TMS5220', TMS5220Synth], ['UPD931', UPD931Synth], ['VASynth', VASynthSynth],
  ['Votrax', VotraxSynth], ['YMOPQ', YMOPQSynth],
];

describe('a pitch effect on a MAME chip synth', () => {
  it.each(CHIPS)('%s slides to the pitch of the target note', async (chip, Synth) => {
    const slid = await start(chip, Synth);
    slid.synth.triggerAttack(57, 0, 1);
    slid.synth.setFrequency(hz(64));
    const target = await start(chip, Synth);
    target.synth.triggerAttack(64, 0, 1);
    expect(Math.abs(cents(pitch(slid.render()), pitch(target.render())))).toBeLessThan(5);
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
