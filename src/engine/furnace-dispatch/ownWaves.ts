/**
 * An instrument's own wavetables (FurnaceConfig.wavetables) on a wavetable chip. The chips read one shared list, so
 * the waves join the module list, as a user's sample does (opnbVoices.ts placeUserSample), and the instrument's wave
 * references are rewritten to their places there.
 */
import type { FurnaceConfig } from '@typedefs/instrument';
import { remapConfigWaves } from '@lib/furnace/waveListOps';

export interface PlacedWave { data: number[]; width: number; height: number; /** Slot of the instrument that placed it. */ owner?: number }

const WAVE_MACRO = 3;
/** What a chip with no song plays on wave 0: a saw. */
const PLAIN_SAW: PlacedWave = { data: Array.from({ length: 32 }, (_, i) => i), width: 32, height: 31 };

export function placeOwnWaves(
  list: readonly PlacedWave[] | null, config: FurnaceConfig, owner: number,
): { list: PlacedWave[]; config: FurnaceConfig } {
  const placed: PlacedWave[] = list?.length ? [...list] : [PLAIN_SAW];
  // An edited or replaced patch takes its earlier places again, so the list does not grow with each change.
  const mine = placed.flatMap((w, i) => (w.owner === owner ? [i] : []));
  const waves = config.wavetables;
  const idsNameWaves = new Set(waves.map((w) => w.id)).size === waves.length;
  const map: number[] = [];
  waves.forEach((w, i) => {
    const at = mine[i] ?? placed.length;
    const height = w.max ?? [15, 31, 63, 255].find((m) => m >= Math.max(...w.data)) ?? Math.max(...w.data);
    placed[at] = { data: w.data, width: w.data.length, height, owner };
    map[idsNameWaves ? w.id : i] = at;
  });
  const out: FurnaceConfig = {
    ...config,
    macros: (config.macros ?? []).map((m) => ({ ...m })),
    ...(config.n163 && { n163: { ...config.n163 } }),
    ...(config.ws && { ws: { ...config.ws } }),
  };
  remapConfigWaves(out, Array.from(map, (to, from) => to ?? from));
  // Without a wave macro the chip would keep wave 0 of the list, which is not this instrument's. An enabled wave
  // synth names its own waves, and a wave macro would replace its first one; so does an N163 record that names one.
  const n163NamesOwnWave = config.n163 !== undefined && map[config.n163.wave] !== undefined;
  if (!out.ws?.enabled && !n163NamesOwnWave && !out.macros.some((m) => m.code === WAVE_MACRO)) {
    out.macros.push({ code: WAVE_MACRO, type: 0, data: [map.find((to) => to !== undefined) ?? 0], loop: -1, release: -1, mode: 0 });
  }
  return { list: placed, config: out };
}
