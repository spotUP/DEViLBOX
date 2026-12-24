// @vitest-environment node
/**
 * Macros drawn on a MAME chip instrument did nothing: no code ticked them. Panning did nothing either, and a volume
 * effect moved the instrument's own volume knob and left it there. Each case drives the real synth class into its
 * real worklet and shipped WASM, and measures the sound that comes out.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { CEM3394Synth } from '@engine/cem3394/CEM3394Synth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { SCSPSynth } from '@engine/scsp/SCSPSynth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { TMS36XXSynth } from '@engine/tms36xx/TMS36XXSynth';
import { UPD931Synth } from '@engine/upd931/UPD931Synth';
import { UPD933Synth } from '@engine/upd933/UPD933Synth';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

const [VOLUME, ARPEGGIO, WAVETABLE, PITCH] = [0, 1, 3, 4];
const macro = (type: number, data: number[], loop = -1, release = -1) => ({ macros: [{ type, data, loop, release }] });

async function start(chip: string, Synth: new () => MAMEBaseSynth) {
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  const sent: string[] = [];
  const synth = Object.assign(new Synth(), {
    _isReady: true, workletNode: { port: { postMessage: (m: { type: string }) => { sent.push(m.type); void send(m); } } },
  });
  const render = (length = 9600) => {
    const sound = [new Float32Array(length), new Float32Array(length)];
    for (let i = 0; i + 128 <= length; i += 128) {
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.forEach((side, s) => side.set(out[0][s], i));
    }
    return sound;
  };
  return { synth, sent, render };
}
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
/** Rising edges through the mean: enough to tell an octave on a plain wave. */
function edges(s: Float32Array): number {
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return s.reduce((n, v, i) => n + (i > 0 && s[i - 1] <= mean && v > mean ? 1 : 0), 0);
}

const CHIPS: Array<[string, new () => MAMEBaseSynth]> = [
  ['ASC', ASCSynth], ['CEM3394', CEM3394Synth], ['ES5503', ES5503Synth], ['SCSP', SCSPSynth], ['SNKWave', SNKWaveSynth],
  ['TMS36XX', TMS36XXSynth], ['UPD931', UPD931Synth], ['UPD933', UPD933Synth],
];

describe('a volume or panning effect on a MAME chip synth', () => {
  it.each(CHIPS)('%s: half is half, zero is silent, the knob stays, the next note is full', async (chip, Synth) => {
    const plain = await start(chip, Synth);
    plain.synth.triggerAttack(57, 0, 1);
    const full = rms(plain.render()[0]);
    expect(full).toBeGreaterThan(0.001);

    const { synth, sent, render } = await start(chip, Synth);
    synth.triggerAttack(57, 0, 1);
    synth.setNoteVolume(32);
    expect(rms(render()[0]) / full).toBeCloseTo(0.5, 2);
    synth.setNoteVolume(0);
    expect(rms(render()[0])).toBe(0);
    expect(sent.filter((type) => /^set(Voice)?Volume$|^setParameter$/.test(type))).toEqual([]);
    synth.triggerAttack(57, 0, 1);
    expect(rms(render()[0])).toBeGreaterThan(full / 2);
  });

  it.each(CHIPS)('%s: hard right is silent on the left, centre is both again after Stop', async (chip, Synth) => {
    const { synth, render } = await start(chip, Synth);
    synth.triggerAttack(57, 0, 1);
    synth.setPanning(255);
    const [left, right] = render();
    expect(rms(left)).toBe(0);
    expect(rms(right)).toBeGreaterThan(0.001);
    synth.releaseAll();
    synth.triggerAttack(57, 0, 1);
    expect(rms(render()[0])).toBeGreaterThan(0.001);
  });

  it('sent ahead of time it waits for its moment, and never comes before its own note', async () => {
    const { synth, render } = await start('ASC', ASCSynth);
    synth.applyStoredParameters(macro(VOLUME, [0, 0]));
    synth.triggerAttack(81, 0, 1);
    synth.processTick(0.001); // 48 frames into the first block
    const [left] = render(128);
    expect(rms(left.subarray(0, 48))).toBeGreaterThan(0);
    expect(rms(left.subarray(48))).toBe(0);

    synth.triggerAttack(81, 0.001, 1);
    synth.setNoteVolume(0);
    expect(rms(render(1280)[0].subarray(48))).toBe(0);
  });
});

describe('the macros stored with a MAME chip instrument', () => {
  it('arpeggio and pitch reach the sound, a new note starts plain', async () => {
    const { synth, render } = await start('ASC', ASCSynth);
    synth.triggerAttack(57, 0, 1);
    const plain = edges(render()[0]);
    synth.applyStoredParameters(macro(ARPEGGIO, [0, 12], 1));
    synth.triggerAttack(57, 0, 1);
    synth.processTick(0);
    expect(Math.abs(edges(render()[0]) - plain)).toBeLessThanOrEqual(1);
    synth.processTick(0);
    expect(Math.abs(edges(render()[0]) - 2 * plain)).toBeLessThanOrEqual(2);
    synth.triggerAttack(57, 0, 1);
    expect(Math.abs(edges(render()[0]) - plain)).toBeLessThanOrEqual(1);

    synth.applyStoredParameters(macro(PITCH, [100, 100])); // cents, as the editor says
    synth.triggerAttack(57, 0, 1);
    synth.processTick(0);
    const semitoneUp = edges(render(48000)[0]) / 0.9984; // whole blocks only
    expect(1200 * Math.log2(semitoneUp / 220)).toBeGreaterThan(80);
    expect(1200 * Math.log2(semitoneUp / 220)).toBeLessThan(120);
  });

  it('volume loops while the key is held and goes on from the release point after it', async () => {
    const { synth } = await start('ASC', ASCSynth);
    synth.applyStoredParameters(macro(VOLUME, [127, 0], 0, 1));
    const write = vi.spyOn(synth as unknown as { writeVolume(v: number): void }, 'writeVolume');
    synth.triggerAttack(57, 0, 1);
    for (let i = 0; i < 3; i++) synth.processTick(0);
    expect(write.mock.calls.map(([v]) => v)).toEqual([1, 0, 1]);
    synth.triggerRelease(0);
    for (let i = 0; i < 3; i++) synth.processTick(0);
    expect(write.mock.calls.slice(3).map(([v]) => v)).toEqual([0, 0, 0]);
  });

  it.each([['UPD933', UPD933Synth], ['SNKWave', SNKWaveSynth]] as const)('wavetable changes the wave of %s', async (chip, Synth) => {
    const waves = [];
    for (const wave of [0, 2]) {
      const { synth, render } = await start(chip, Synth);
      synth.applyStoredParameters(macro(WAVETABLE, [wave, wave]));
      synth.triggerAttack(57, 0, 1);
      synth.processTick(0);
      waves.push(render()[0]);
    }
    expect(waves[1]).not.toEqual(waves[0]);
  });
});
