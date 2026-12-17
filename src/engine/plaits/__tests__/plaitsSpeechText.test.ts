/**
 * Typed text for the Plaits Speech model: text -> records (TS), records -> word bank (C++),
 * and the text saved with the instrument config.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { plaitsSpeechPhrases, plaitsSpeechRecords, PLAITS_SPEECH_RECORD_SIZE } from '../plaitsSpeechText';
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
});
