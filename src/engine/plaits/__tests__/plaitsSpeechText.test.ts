/**
 * Typed text for the Plaits Speech model: text -> records (TS), records -> word bank (C++),
 * and the text saved with the instrument config.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { plaitsSpeechPhrases, plaitsSpeechRecords, PLAITS_SPEECH_RECORD_SIZE } from '../plaitsSpeechText';
import { AUTHENTIC_PHONEMES } from '@generated/tms5220Phonemes';
import { DEFAULT_PLAITS, PLAITS_CONFIG_KEYS, PLAITS_SPEECH_ENGINE, PlaitsParam, type PlaitsConfig } from '../PlaitsSynth';

interface PlaitsModule {
  _plaits_create(sr: number): number;
  _plaits_set_param(h: number, i: number, v: number): void;
  _plaits_note_on(h: number, note: number, vel: number): void;
  _plaits_process(h: number, l: number, r: number, n: number): void;
  _plaits_set_speech_frames(ptr: number, count: number): number;
  _malloc(n: number): number;
  _free(p: number): void;
  HEAPF32: Float32Array;
  wasmMemory: WebAssembly.Memory;
}

async function loadPlaits(): Promise<PlaitsModule> {
  const dir = resolve(__dirname, '../../../../public/plaits');
  const js = readFileSync(resolve(dir, 'Plaits.js'), 'utf8');
  const factory = new Function(`${js}\nreturn createPlaits;`)() as (o: object) => Promise<PlaitsModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'Plaits.wasm')) });
}

describe('Plaits typed speech text', () => {
  it('turns "hello world" into frame records, one phrase', () => {
    const records = plaitsSpeechRecords('hello world');
    expect(records.length).toBeGreaterThan(0);
    expect(records.length % PLAITS_SPEECH_RECORD_SIZE).toBe(0);
    expect(records[0] & 1).toBe(1);
    expect(plaitsSpeechPhrases('hello world')).toHaveLength(1);
    expect(plaitsSpeechPhrases('hello, world? ...')).toEqual(['hello,', ' world?']);
    expect(plaitsSpeechRecords('').length).toBe(0);
    // a comma is a pause inside one word, never a word break (owner 2026-12-17)
    const two = plaitsSpeechRecords('hello, world');
    const starts = [];
    for (let i = 0; i < two.length; i += PLAITS_SPEECH_RECORD_SIZE) starts.push(two[i] & 1);
    expect(starts.filter(Boolean)).toHaveLength(1);
    const silent = [];
    for (let i = 0; i < two.length; i += PLAITS_SPEECH_RECORD_SIZE) if (two[i + 1] === 0 && two[i + 13] === 150) silent.push(i);
    expect(silent).toHaveLength(1);
  });

  it('keeps the text with the instrument config and out of the numeric parameters', () => {
    const config: PlaitsConfig = { ...DEFAULT_PLAITS, engine: PLAITS_SPEECH_ENGINE, speechText: 'hello world' };
    const restored = JSON.parse(JSON.stringify(config)) as PlaitsConfig;
    expect(restored.speechText).toBe('hello world');
    expect(PLAITS_CONFIG_KEYS).not.toContain('speechText');
  });

  it('packs the records into a word bank the Speech model plays', async () => {
    const m = await loadPlaits();
    const records = plaitsSpeechRecords('hello world, testing');
    const ptr = m._malloc(records.length);
    new Uint8Array(m.wasmMemory.buffer).set(records, ptr);
    const h = m._plaits_create(48000);
    const bytes = m._plaits_set_speech_frames(ptr, records.length / PLAITS_SPEECH_RECORD_SIZE);
    m._free(ptr);
    expect(bytes).toBeGreaterThan(0);

    m._plaits_set_param(h, PlaitsParam.ENGINE, PLAITS_SPEECH_ENGINE);
    m._plaits_set_param(h, PlaitsParam.HARMONICS, 0.95); // word bank zone
    m._plaits_set_param(h, PlaitsParam.MORPH, 0);
    m._plaits_note_on(h, 48, 100);
    const n = 128;
    const l = m._malloc(n * 4), r = m._malloc(n * 4);
    let peak = 0;
    for (let b = 0; b < 200; b++) {
      m._plaits_process(h, l, r, n);
      const out = new Float32Array(m.wasmMemory.buffer, l, n);
      for (const v of out) peak = Math.max(peak, Math.abs(v));
    }
    expect(peak).toBeGreaterThan(0.001);
    expect(m._plaits_set_speech_frames(0, 0)).toBe(0);
  });

  const FRAME = 1200; // one speech frame of 25 ms at 48 kHz

  /** The records through the wasm under one held note, all other knobs at their defaults, as in the song. */
  async function speak(records: Uint8Array, note: number, frames = 120): Promise<Float32Array> {
    const m = await loadPlaits();
    const ptr = m._malloc(records.length);
    new Uint8Array(m.wasmMemory.buffer).set(records, ptr);
    const h = m._plaits_create(48000);
    m._plaits_set_speech_frames(ptr, records.length / PLAITS_SPEECH_RECORD_SIZE);
    m._plaits_set_param(h, PlaitsParam.ENGINE, PLAITS_SPEECH_ENGINE);
    m._plaits_note_on(h, note, 100);
    const l = m._malloc(FRAME * 4), r = m._malloc(FRAME * 4);
    const out = new Float32Array(frames * FRAME);
    for (let b = 0; b < frames; b++) {
      m._plaits_process(h, l, r, FRAME);
      out.set(new Float32Array(m.wasmMemory.buffer, l, FRAME), b * FRAME);
    }
    return out;
  }

  /** Level per speech frame in dB, without the offset the pulse leaves (it is not heard). */
  function frameLevels(audio: Float32Array): number[] {
    const levels: number[] = [];
    for (let at = 0; at < audio.length; at += FRAME) {
      const frame = audio.subarray(at, at + FRAME);
      const mean = frame.reduce((sum, v) => sum + v, 0) / FRAME;
      levels.push(20 * Math.log10(Math.sqrt(frame.reduce((sum, v) => sum + (v - mean) ** 2, 0) / FRAME) + 1e-9));
    }
    return levels;
  }

  function recordFrames(records: Uint8Array): { energy: number; pitch: number; unvoiced: boolean; steps: number }[] {
    const frames = [];
    for (let i = 0; i < records.length; i += PLAITS_SPEECH_RECORD_SIZE) {
      const ms = records[i + 13] | (records[i + 14] << 8);
      frames.push({ energy: records[i + 1], pitch: records[i + 2], unvoiced: (records[i] & 2) !== 0, steps: Math.max(1, Math.floor((ms + 12) / 25)) });
    }
    return frames;
  }

  it('says WHAT IS A HEART in one go, with a clear last T, then falls silent under a held note', async () => {
    const records = plaitsSpeechRecords('WHAT IS A HEART');
    const frames = recordFrames(records);
    // The only silences are the closed mouth before the two Ts (50 ms) and the end; a space between words is none
    expect(frames.filter((f) => f.energy === 0).map((f) => f.steps)).toEqual([2, 2, 1]);
    expect(frames[frames.length - 1].energy).toBe(0);
    // Pitch 0 is noise to the engine: only an unvoiced or silent frame may carry it
    expect(frames.filter((f) => f.energy > 0 && !f.unvoiced && f.pitch === 0)).toEqual([]);

    const level = frameLevels(await speak(records, 64));
    const lineSteps = frames.reduce((sum, f) => sum + f.steps, 0);
    const burst = Math.max(...level.slice(lineSteps - 4, lineSteps - 1));
    const closure = level[lineSteps - 5];
    expect(burst).toBeGreaterThan(-32);
    expect(closure).toBeLessThan(burst - 15);
    expect(Math.max(...level.slice(lineSteps + 2))).toBeLessThan(-66); // the note is still held
  });

  // Owner 2026-12-28: "sounds buggy". Only the first 0.2 s was loud: half of the voiced frames lay 12 to 16 dB under it.
  it.each([['E-3', 52], ['E-4', 64]])('says every word of WHAT IS A HEART at an even level at %s', async (_name, note) => {
    const records = plaitsSpeechRecords('WHAT IS A HEART');
    const level = frameLevels(await speak(records, note));
    const words: number[][] = [];
    let at = 0, wasVoiced = false;
    for (const f of recordFrames(records)) {
      const voiced = f.energy > 0 && !f.unvoiced;
      if (voiced) {
        if (!wasVoiced) words.push([]);
        words[words.length - 1].push(...level.slice(at, at + f.steps));
      }
      wasVoiced = voiced;
      at += f.steps;
    }
    expect(words).toHaveLength(4); // the T, the Z and the H part the four words
    const all = words.flat().sort((a, b) => a - b);
    const loudest = all[all.length - 1];
    expect(loudest - all[all.length >> 1]).toBeLessThan(9);
    for (const word of words) expect(loudest - Math.max(...word)).toBeLessThan(10);
  });

  // The frames count in the TMS5100 tables of the Speak & Spell, the module in the TMS5220 ones.
  it('gives the vowel of HEART its own resonance, not the one the same index has in the module', async () => {
    const aa = AUTHENTIC_PHONEMES.AA[1];
    const record = [1, 12, 16, ...aa.k, 0xe8, 3]; // 1000 ms
    const audio = (await speak(Uint8Array.from(record), 36, 30)).subarray(5 * FRAME, 25 * FRAME);
    const power = (hz: number): number => {
      let re = 0, im = 0;
      audio.forEach((v, i) => {
        const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / audio.length);
        re += v * hann * Math.cos((2 * Math.PI * hz * i) / 48000);
        im += v * hann * Math.sin((2 * Math.PI * hz * i) / 48000);
      });
      return re * re + im * im;
    };
    let loudest = 0, best = 0;
    for (let hz = 200; hz < 3500; hz += 2) {
      const p = power(hz);
      if (p > best) { best = p; loudest = hz; }
    }
    // Peterson and Barney 1952, "ah": 730 and 1090 Hz; this frame 702 and 1019 Hz
    expect(loudest).toBeGreaterThan(620);
    expect(loudest).toBeLessThan(1150);
  });
});
