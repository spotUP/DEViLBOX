/** Notes to cards and variations, velocity, the table and the packing of the memory */
import { describe, expect, it } from 'vitest';
import { FIRST_NOTE, NOTES, PARAMS, SOUNDS, at, dmxValues, hitOf, packRam, unpackRam } from '../machine';
import { oberheimDmxPackage } from '..';
import { isPerChannelNativeSynthType } from '@engine/perChannelNativeSynths';
import { DMX_PRESETS } from '../presets';

const named = (note: number) => NOTES.get(note)?.name;

describe('the notes', () => {
  it('24 sounds: eight cards with three variations each, in panel order from C-4', () => {
    expect(new Set(SOUNDS.map((s) => `${s.card}:${s.variation}`)).size).toBe(24);
    SOUNDS.forEach((s, i) => expect(NOTES.get(FIRST_NOTE + i)).toBe(s));
    expect(hitOf(60, 1, false)).toEqual({ card: 0, variation: 1, level: 1 });
    expect(hitOf(68, 1, false)).toEqual({ card: 2, variation: 3, level: 1 });
    expect(hitOf(77, 1, false)).toEqual({ card: 7, variation: 3, level: 1 });
    expect(hitOf(83, 1, false)).toEqual({ card: 6, variation: 3, level: 1 });
  });

  it('stand where General MIDI has the instrument, and every sound has a key there too', () => {
    const gm = { 35: 'Bass 2', 36: 'Bass 3', 37: 'Rimshot', 38: 'Snare 3', 39: 'Claps', 40: 'Snare 2', 42: 'Hi-Hat Closed', 46: 'Hi-Hat Open', 49: 'Crash', 51: 'Ride 2', 54: 'Tambourine 2', 82: 'Shaker 2' };
    for (const [note, name] of Object.entries(gm)) expect(named(Number(note))).toBe(name);
    // toms fall in pitch: MIDI 50, 48, 47, 45, 43, 41
    expect([50, 48, 47, 45, 43, 41].map(named)).toEqual(['Tom 1', 'Tom 2', 'Tom 3', 'Tom 4', 'Tom 5', 'Tom 6']);
    expect(new Set([...NOTES].filter(([n]) => n < FIRST_NOTE).map(([, s]) => s.name)).size).toBe(24);
    expect(NOTES.size).toBe(48);
    expect(hitOf(20, 1, false)).toBeNull();
  });

  it('velocity is a level, or picks the variation of the drums that have strengths', () => {
    expect(hitOf(36, 0.25, false)).toEqual({ card: 0, variation: 3, level: 0.25 });
    expect([0.1, 0.45, 0.9].map((v) => hitOf(36, v, true))).toEqual([1, 2, 3].map((variation) => ({ card: 0, variation, level: 1 })));
    expect([0.4, 0.9].map((v) => hitOf(42, v, true)?.variation)).toEqual([1, 2]);
    // open hi-hat, rimshot, claps, crash and the toms are sounds of their own
    for (const [note, variation] of [[46, 3], [37, 3], [39, 3], [49, 3], [50, 1], [41, 3]]) expect(hitOf(note, 0.1, true)?.variation, String(note)).toBe(variation);
  });
});

describe('the table', () => {
  it('has 82 rows with keys and names of their own, 58 of them held contacts', () => {
    expect(PARAMS.length).toBe(82);
    expect(new Set(PARAMS.map((p) => p.key)).size).toBe(82);
    expect(new Set(PARAMS.map((p) => p.name)).size).toBe(82);
    expect(PARAMS.filter((p) => p.button).length).toBe(58);
    expect(at('key_2')).toBe(24); // FIRST_BUTTON of the worklet, BUTTON_1 of dmx_machine.h
  });

  it('a held contact is open after a load', () => {
    const stored = PARAMS.map(() => 1);
    expect(dmxValues(stored)[at('play')]).toBe(1);
    expect([dmxValues(stored, false)[at('play')], dmxValues(stored, false)[at('protect')]]).toEqual([0, 1]);
  });

  it('the memory survives the way through a song', () => {
    const ram = Uint8Array.from({ length: 8192 }, (_, i) => (i * 37 + (i >> 8)) & 255);
    const state = JSON.parse(JSON.stringify(packRam(ram))) as number[];
    expect(state.length).toBe(2048);
    expect(unpackRam(state)).toEqual(ram);
  });

  it('a preset keeps the switches and the memory', () => {
    const now = dmxValues();
    now[at('clock_in')] = 2; now[at('master_volume')] = 40;
    const merged = oberheimDmxPackage.mergeConfig!({ params: now, state: [5] }, DMX_PRESETS[1].config) as { params: number[]; state: number[] };
    expect([merged.params[at('clock_in')], merged.params[at('master_volume')], merged.params[at('bass_tune')], merged.state]).toEqual([2, 40, 20, [5]]);
  });

  it('is one machine for all channels', () => expect(isPerChannelNativeSynthType('OberheimDMX')).toBe(false));
});
