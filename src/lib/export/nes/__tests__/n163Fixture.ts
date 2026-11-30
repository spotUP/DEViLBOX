import type { FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import type { FurnaceMacro } from '../../../import/formats/furnace/FurnaceInstrumentParser';
import { N163_SYSTEM, NES_SYSTEM } from '../famistudioSong';

const macro = (code: number, data: number[]): FurnaceMacro => ({ code, length: data.length, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data });

/** Fixture waves: 0 = saw 0..31 (max 31), 1 = square 15 / 0 (max 15), 32 samples each. */
export const N163_FIXTURE_WAVES = [
  { name: 'saw', width: 32, height: 31, data: Array.from({ length: 32 }, (_, i) => i) },
  { name: 'square', width: 32, height: 15, data: Array.from({ length: 32 }, (_, i) => (i < 16 ? 15 : 0)) },
];

/** SYNTHETIC FIXTURE (in memory, no file on disk): a real 2A03 song (its other chips dropped) plus a Namco 163 system with flag channels=1 (2 channels,
 *  n163.cpp setFlags). Furnace channel 0 (pulse 1) is copied onto N163 channel 5 with one new N163 instrument: wave position 0,
 *  length 32, wave macro [0, 1] (played only in wave mode, `waveMode`). N163 channels 6-12 stay empty.
 *  Shared by famistudioN163.test.ts and tools/nes-famistudio-check.ts --n163-fixture (no 2A03-first N163 .fur in the corpus). */
export const withN163 = (m: FurnaceModule, waveMode = 1): FurnaceModule => {
  const ins = m.instruments.length;
  // Famitune1 is NES + VRC6 (8 channels): drop channels 5-7 so the empty N163 channels do not pick up VRC6 patterns.
  const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].filter(([key]) => Number(key.split('_')[1]) < 5));
  m.subsongs.forEach((_, si) => {
    for (const [key, p] of m.patterns) {
      if (!key.startsWith(`${si}_0_`)) continue;
      const rows = p.rows.map((c) => ({ ...c, instrument: c.instrument >= 0 ? ins : -1 }));
      patterns.set(`${si}_5_${key.slice(`${si}_0_`.length)}`, { ...p, channel: 5, rows });
    }
  });
  const add = <T,>(a: T[], ch5: T, empty: T): T[] => [...a.slice(0, 5), ch5, ...Array<T>(7).fill(empty)];
  return {
    ...m, patterns, chans: 13, systemLen: 2, systems: [NES_SYSTEM, N163_SYSTEM], systemChans: [5, 8],
    chipFlags: [m.chipFlags?.[0] ?? '', 'channels=1\n'],
    wavetables: N163_FIXTURE_WAVES,
    instruments: [...m.instruments, { name: 'N163', type: 17, macros: [macro(0, [15]), macro(3, [0, 1])], samples: [], wavetables: [], n163: { wave: 0, wavePos: 0, waveLen: 32, waveMode } }],
    subsongs: m.subsongs.map((s) => ({ ...s, orders: add(s.orders, s.orders[0], Array(s.ordersLen).fill(0)), effectColumns: add(s.effectColumns, s.effectColumns[0], 1), channelNames: add(s.channelNames, '', ''), channelShortNames: add(s.channelShortNames, '', '') })),
  };
};
