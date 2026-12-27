/**
 * "Duty Cycle" rendered offline through the real drum machine, WobbleBass and effects stands beside the dirty 303
 * song "Twin Solder". A file of its own: Tone must first load after Web Audio is installed for Node, and the song
 * builder and the song load path both import Tone.
 */
import { describe, it, expect } from 'vitest';
import { measured, readSong, OWN, TWIN } from '../../../../tools/electro-song-measure';

describe('Duty Cycle.dbx levels', () => {
  it('sits at the drum level of Twin Solder, does not clip, and leaves the low end to kick and bass alike', async () => {
    const saved = readSong(OWN), twinSong = readSong(TWIN);
    const at = (name: string): number => saved.patterns.findIndex((p) => p.name === name);
    const twin = await measured('Twin Solder (Dirty)', twinSong, Math.floor(twinSong.patterns.length / 2));
    const groove = await measured('Duty Cycle', saved, at('Riff 2'), 0);
    const second = await measured('Duty Cycle', saved, at('Gallop 2'), 0);
    const back = await measured('Duty Cycle', saved, at('Return 2'), 0);
    console.log([twin, groove, second, back].map((m) => m.lines.join('\n')).join('\n'));
    for (const m of [groove, second, back]) {
      expect(Math.abs(m.kitRms - twin.kitRms), 'drum kit RMS against Twin Solder').toBeLessThan(2);
      expect(m.mixPeak, 'kit and bass peak, dBFS').toBeLessThan(-1);
      expect(m.bassRms, 'bass sounds').toBeGreaterThan(-30);
      // Under 120 Hz neither the bass nor the kick buries the other.
      expect(Math.abs(m.bassLow - m.kickLow), 'bass against kick under 120 Hz').toBeLessThan(6);
    }
  }, 600000);
});
