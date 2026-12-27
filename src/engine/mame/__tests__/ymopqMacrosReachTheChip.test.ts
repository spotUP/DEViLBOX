// @vitest-environment node
/**
 * The YMOPQ reads whole register values (total level 0-127, attack 0-31, ...). The FM macros and the operator setters
 * sent fractions of full scale, so every value below the top arrived as 0 and the top as 1. Runs the shipped chip WASM.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';

type Message = { type: string; paramId: number; value: number };
interface Synth {
  setParam(key: string, value: number): void;
  setFMSensitivity(v: number): void;
  setAMSensitivity(v: number): void;
  setOperatorTL(op: number, v: number): void;
  setOperatorAR(op: number, v: number): void;
  setOperatorDR(op: number, v: number): void;
  setOperatorSL(op: number, v: number): void;
  setOperatorRR(op: number, v: number): void;
  setOperatorMult(op: number, v: number): void;
  setOperatorDetune(op: number, v: number): void;
}
interface Chip {
  initialize(rate: number): void;
  noteOn(note: number, velocity: number): void;
  setNoteVolume(note: number, velocity: number): void;
  setParameter(id: number, value: number): void;
  process(left: number, right: number, frames: number): void;
}
interface ChipModule { YMOPQSynth: new () => Chip; _malloc(bytes: number): number }

/** What the synth posts to its worklet, without an AudioContext. */
function sent(play: (s: Synth) => void): Message[] {
  const messages: Message[] = [];
  const synth = Object.assign(Object.create(YMOPQSynth.prototype) as object, {
    _isReady: true, _disposed: false, workletNode: { port: { postMessage: (m: Message) => messages.push(m) } },
  }) as unknown as Synth;
  play(synth);
  return messages;
}

/** The shipped chip, with its memory. */
async function loadChip(): Promise<{ m: ChipModule; memory: WebAssembly.Memory }> {
  const dir = resolve(process.cwd(), 'public/mame');
  const js = readFileSync(resolve(dir, 'YMOPQ.js'), 'utf8').replace(/export default \w+;?/, '').replaceAll('import.meta.url', '"file:///x.js"');
  let memory!: WebAssembly.Memory;
  const m = await (new Function(`${js}; return createYMOPQModule;`)() as (o: object) => Promise<ChipModule>)({
    instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) {
      const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(resolve(dir, 'YMOPQ.wasm'))), imports);
      memory = Object.values(instance.exports).find((e): e is WebAssembly.Memory => e instanceof WebAssembly.Memory)!;
      done(instance);
      return instance.exports;
    },
  });
  return { m, memory };
}

// The knob with the same meaning sends the chip's own value; the setter must send the same message.
const PAIRS: Array<[string, number, (s: Synth, v: number) => void]> = [
  ['lfo_pm_sens', 5, (s, v) => s.setFMSensitivity(v)],
  ['lfo_am_sens', 2, (s, v) => s.setAMSensitivity(v)],
  ['op4_total_level', 40, (s, v) => s.setOperatorTL(3, v)],
  ['op1_attack_rate', 12, (s, v) => s.setOperatorAR(0, v)],
  ['op2_decay_rate', 9, (s, v) => s.setOperatorDR(1, v)],
  ['op3_sustain_level', 6, (s, v) => s.setOperatorSL(2, v)],
  ['op4_release_rate', 7, (s, v) => s.setOperatorRR(3, v)],
  ['op1_multiple', 3, (s, v) => s.setOperatorMult(0, v)],
  ['op2_detune', 4, (s, v) => s.setOperatorDetune(1, v)],
];

describe('YMOPQ macros and operator setters', () => {
  it.each(PAIRS)('%s arrives as the value the knob sends', (key, value, set) => {
    const knob = sent((s) => s.setParam(key, value));
    expect(knob).toEqual([{ type: 'setParameter', paramId: expect.any(Number), value }]);
    expect(sent((s) => set(s, value))).toEqual(knob);
  });

  it('a total level macro in the middle of its range makes the note quieter, not full', async () => {
    const { m, memory } = await loadChip();
    const loudness = (level: number) => {
      const chip = new m.YMOPQSynth();
      chip.initialize(48000);
      for (const x of sent((s) => { for (let op = 0; op < 4; op++) s.setOperatorTL(op, level); })) chip.setParameter(x.paramId, x.value);
      chip.noteOn(57, 127);
      const l = m._malloc(512), r = m._malloc(512);
      let sum = 0;
      for (let block = 0; block < 90; block++) {
        chip.process(l, r, 128);
        for (const v of new Float32Array(memory.buffer, l, 128)) sum += v * v;
      }
      return Math.sqrt(sum / (90 * 128));
    };
    const full = loudness(0);
    expect(full).toBeGreaterThan(0.01);
    expect(loudness(64)).toBeLessThan(full / 10);   // 64 steps of 0.75 dB
  });

  it('the level of one key leaves the other sounding key as it was', async () => {
    const { m, memory } = await loadChip();
    const render = (play: (chip: Chip) => void): number[] => {
      const chip = new m.YMOPQSynth();
      chip.initialize(48000);
      play(chip);
      const l = m._malloc(512), r = m._malloc(512);
      const out: number[] = [];
      for (let block = 0; block < 90; block++) {
        chip.process(l, r, 128);
        out.push(...new Float32Array(memory.buffer, l, 128));
      }
      return out;
    };
    const rms = (x: number[]) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
    const alone = render((c) => c.noteOn(57, 127));
    const both = render((c) => { c.noteOn(57, 127); c.noteOn(64, 127); });
    const lowered = render((c) => { c.noteOn(57, 127); c.noteOn(64, 127); c.setNoteVolume(64, 0); });
    const distance = (x: number[]) => rms(x.map((v, i) => v - alone[i])) / rms(alone);
    expect(distance(both)).toBeGreaterThan(0.3);
    expect(distance(lowered)).toBeLessThan(0.01);
  });
});
