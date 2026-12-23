/**
 * Owner 2026-12-23, Twin Solder (Dirty): the drums "are much louder than the rest". Its drum group, on the song's own
 * beat, was the loudest of the six dirty 303 songs (-15.2 dBFS RMS; the other five, all passed by the owner, -15.8 to
 * -23.6) under 303 lines of the same level as theirs. A file of its own: Tone must first load after Web Audio is installed for Node.
 */
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { songDrumLevels, songVoiceLevels } from '../../../../tools/303-song-balance-measure';

describe('dirty 303 songs, drum group level over the whole song', () => {
  it('Twin Solder (Dirty) drums are no louder than the loudest of the five songs the owner passed', async () => {
    const levels = await songDrumLevels();
    console.log(JSON.stringify(levels));
    const twin = levels['Twin Solder (Dirty).dbx'];
    const others = Object.entries(levels).filter(([file]) => !file.startsWith('Twin Solder')).map(([, level]) => level);
    expect(others).toHaveLength(5);
    expect(twin).toBeLessThanOrEqual(Math.max(...others));
    expect(twin, 'drums still play').toBeGreaterThanOrEqual(Math.min(...others));
  }, 600000);

  // Owner 2026-12-23, after the drum group came down: "hihat too loud", then "half the volume of the hihat". Measured as the hats
  // leave the drum chain beside the other drums (whole render minus the render without them), because the drive gives part of a
  // cut back. The version the owner heard: both hats -27.2 dBFS RMS, closed -32.5, open -28.6, kick -19.3.
  it('Twin Solder (Dirty) hats are at half the level the owner called too loud, and the kick is where it was', async () => {
    const twin = await songVoiceLevels(path.resolve(__dirname, '../../../../public/data/songs/devilbox/303-dirty/Twin Solder (Dirty).dbx'));
    console.log(JSON.stringify(twin));
    for (const [voice, heard] of [['hats', -27.2], ['closedHat', -32.5], ['openHat', -28.6]] as const) {
      expect(twin[voice], `${voice}: 6 dB down, within 1 dB`).toBeLessThanOrEqual(heard - 5);
      expect(twin[voice], `${voice} still play`).toBeGreaterThanOrEqual(heard - 7);
    }
    expect(Math.abs(twin.kick - -19.3), 'kick unchanged').toBeLessThanOrEqual(0.3);
  }, 600000);
});
