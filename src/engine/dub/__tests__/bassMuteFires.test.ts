/**
 * Owner, 2026-12-06: on a song with no skank channel (Nuade budokan.rh: bass,
 * bass, percussion, bass) Auto Dub never muted a channel. Mutes are strips:
 * they open only at a phrase seam on a planner DROP. Two of the first three
 * seams go to the forced signature drops, and the free seam was still won by
 * those same signatures in the roulette, so the bass mute almost never came.
 */
import { describe, it, expect } from 'vitest';
import { AUTO_DUB_PERSONAS } from '../AutoDubPersonas';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import { performFires } from './autoDubCensus';

const NUADE_ROLES: ChannelRole[] = ['bass', 'bass', 'percussion', 'bass'];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

describe('a song without a skank still hears a bass mute', () => {
  it('mutes a bass channel in at least a quarter of the 64-bar performances', () => {
    const personas = Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[];
    let withMute = 0;
    for (const personaId of personas) {
      for (const seed of SEEDS) {
        const mutes = performFires(personaId, seed, 1, NUADE_ROLES, 64).filter(f => f.moveId === 'channelMute');
        for (const f of mutes) expect(NUADE_ROLES[f.channelId ?? -1], `${personaId} seed ${seed} bar ${f.bar}`).toBe('bass');
        if (mutes.length > 0) withMute++;
      }
    }
    expect(withMute).toBeGreaterThanOrEqual(personas.length * SEEDS.length / 4);
  });
});
