import type { FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import type { FurnaceMacro } from '../../../import/formats/furnace/FurnaceInstrumentParser';
import { AY_SYSTEM, NES_SYSTEM } from '../famistudioSong';

const macro = (code: number, data: number[]): FurnaceMacro => ({ code, length: data.length, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data });

/** SYNTHETIC FIXTURE (in memory, no file on disk): a real 2A03 song plus an AY-3-8910 system with the given
 *  chipType flag (2 = Sunsoft 5B). Furnace channel 0 (pulse 1) is copied onto AY channels 5 and 7 with one new AY instrument:
 *  wave macro 3 (tone + noise) and duty macro 10 (noise period 31 - 10 = 21). AY channel 6 stays empty.
 *  Shared by famistudioS5B.test.ts and tools/nes-famistudio-check.ts --s5b-fixture (no 2A03+5B .fur exists in the corpus). */
export const withAy = (m: FurnaceModule, chipType: number): FurnaceModule => {
  const ins = m.instruments.length;
  // Famitune1 is NES + VRC6 (8 channels): drop channels 5-7 so the empty AY channel 6 does not pick up a VRC6 pattern.
  const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].filter(([key]) => Number(key.split('_')[1]) < 5));
  m.subsongs.forEach((_, si) => {
    for (const [key, p] of m.patterns) {
      if (!key.startsWith(`${si}_0_`)) continue;
      const rows = p.rows.map((c) => ({ ...c, instrument: c.instrument >= 0 ? ins : -1 }));
      for (const ch of [5, 7]) patterns.set(`${si}_${ch}_${key.slice(`${si}_0_`.length)}`, { ...p, channel: ch, rows });
    }
  });
  const add = <T,>(a: T[], ch5: T, empty: T): T[] => [...a.slice(0, 5), ch5, empty, ch5];
  return {
    ...m, patterns, chans: 8, systemLen: 2, systems: [NES_SYSTEM, AY_SYSTEM], systemChans: [5, 3],
    chipFlags: [m.chipFlags?.[0] ?? '', `chipType=${chipType}\n`],
    instruments: [...m.instruments, { name: 'AY', type: 6, macros: [macro(0, [15]), macro(3, [3]), macro(2, [10])], samples: [], wavetables: [] }],
    subsongs: m.subsongs.map((s) => ({ ...s, orders: add(s.orders, s.orders[0], Array(s.ordersLen).fill(0)), effectColumns: add(s.effectColumns, s.effectColumns[0], 1), channelNames: add(s.channelNames, '', ''), channelShortNames: add(s.channelShortNames, '', '') })),
  };
};
