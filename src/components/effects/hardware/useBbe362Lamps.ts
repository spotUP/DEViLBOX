/** The three lamps of a running BBE 362, for its drawn panel and its editor. With several copies running: the brightest. */
import { bbe362Lamps } from '@engine/lemus/lemusEffects';
import { useLemusEffectLamps } from './useLemusEffectLamps';

export function useBbe362Lamps(effectId: string): ReturnType<typeof bbe362Lamps> {
  return useLemusEffectLamps(effectId).map(bbe362Lamps).reduce((a, b) => ({
    clipA: Math.max(a.clipA, b.clipA),
    clipB: Math.max(a.clipB, b.clipB),
    functionIn: a.functionIn || b.functionIn,
    functionOut: a.functionOut || b.functionOut,
  }), bbe362Lamps(0));
}
