import { describe, expect, it } from 'vitest';
import { furnaceToFamistudio } from '../famistudioSong';

type Cell = { note: number; octave: number; instrument: number; volume: number; effects: { type: number; value: number }[] };
const empty = (): Cell => ({ note: 0, octave: 0, instrument: -1, volume: -1, effects: [] });

// One NES song (60 Hz, speed 6, non-linear pitch): pulse 2 row 0 plays G-3 + E2 C3 with an instrument whose arp macro is
// [-1 0] (infinity_lp0 "Lead 2").
function nesE2Arp(arp: number[] | null, note = 7, eff = { type: 0xe2, value: 0xc3 }): Parameters<typeof furnaceToFamistudio>[0] {
  const patterns = new Map<string, { rows: Cell[] }>();
  for (let ch = 0; ch < 5; ch++) {
    patterns.set(`0_${ch}_0`, { rows: Array.from({ length: 16 }, (_, r) => (ch === 1 && r === 0
      ? { ...empty(), note, octave: 3, instrument: 0, effects: [eff] } : empty())) });
  }
  const macros = arp ? [{ code: 1, length: arp.length, loop: 255, release: 255, mode: 0, type: 65, delay: 0, speed: 1, data: arp }] : [];
  return {
    systems: [6], subsongs: [{ speed1: 6, speed2: 6, hz: 60, patLen: 16, ordersLen: 1, orders: [[0], [0], [0], [0], [0]] }],
    patterns, instruments: [{ name: 'Lead 2', type: 34, macros, samples: [], wavetables: [] }], samples: [],
    compatFlags: { linearPitch: 0, pitchSlideSpeed: 4 },
  } as unknown as Parameters<typeof furnaceToFamistudio>[0];
}

// The six bytes before the 0x50 slide note hold 0x4b (arp override + 2-byte envelope pointer) when it is sent.
// Searched in the streams only: packed envelope bytes can hold 0x50 too.
const arpOverride = (song: ReturnType<typeof furnaceToFamistudio>): boolean => {
  const st = song.music.slice(song.sizes.header + song.sizes.samples + song.sizes.envelopes);
  return [...st.slice(st.indexOf(0x50) - 6, st.indexOf(0x50))].includes(0x4b);
};

describe('FamiStudio export: E1/E2 porta skips the instrument arp', () => {
  // Furnace E2xy (y > 0) sets inPorta (playback.cpp 0xe2 PRE_PORTA) and nes.cpp skips the arp macro while it is set
  // (non-NEW_ARP_STRAT). infinity_lp0 pulse2 frame 1755: the engine ran the instrument arp [-1 0] under the slide note
  // and played note 40 on the attack frame (period 369, Furnace 348).
  it('sends a flat arp override before an E2 slide note under an arp instrument', () => {
    expect(arpOverride(furnaceToFamistudio(nesE2Arp([-1, 0])))).toBe(true);
  });

  it('sends no override when the instrument has no arp macro', () => {
    expect(arpOverride(furnaceToFamistudio(nesE2Arp(null)))).toBe(false);
  });

  // An E1/E2 that reaches its target on the row tick clears inPorta at once (nes.cpp NOTE_PORTA sets inPorta=false on
  // arrival; playback.cpp runs it on the first tick), so the arp plays from the dispatch tick. infinity_lp0 pulse2 frame
  // 1580: E-3 + E1 81 (20 periods, speed 32) under arp [-1 0] plays 354 then 334; a flat override played 335.
  it('keeps the instrument arp when the E1 slide arrives on the row tick', () => {
    const music = furnaceToFamistudio(nesE2Arp([-1, 0], 4, { type: 0xe1, value: 0x81 })).music;
    expect([...music].includes(0x4b)).toBe(false);
  });
});
