/**
 * "Duty Cycle" rendered offline through the real drum machine, WobbleBass and effects stands beside the dirty 303
 * song "Twin Solder". A file of its own: Tone must first load after Web Audio is installed for Node, and the song
 * builder and the song load path both import Tone.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { measured, readSong, OWN, TWIN } from '../../../../tools/electro-song-measure';

describe('Duty Cycle.dbx levels', () => {
  // Owner, 2026-12-28: "the speech synths have very different volume" (Sam stood 20 dB above Reader). The voices only
  // sound in the app, so their loudness is measured there (tools/electro-song-voice-levels) and kept in a table with
  // the volume and strip level step they had. This fails when the song puts a line far from the others.
  it('has every spoken line at one loudness, the sung hook just in front, the wordless voices just under', () => {
    type Voice = { id: number; name: string; volume: number };
    type Measured = { name: string; volume: number; channel: number; viaStrip: boolean; strip: number; lufs: number };
    const saved = readSong(OWN) as unknown as { instruments: Voice[]; mixer: { channels: { insertEffects?: { type: string; parameters: Record<string, number | string> }[] }[] } };
    const table = JSON.parse(readFileSync(join(process.cwd(), 'src/lib/song/__tests__/dutyCycleVoiceLevels.json'), 'utf8')) as { voices: Measured[] };
    /** The level step at the end of a strip's chain, dB. */
    const stripOf = (channel: number): number => {
      const last = saved.mixer.channels[channel].insertEffects?.at(-1);
      return last?.type === 'Filter' && last.parameters.type === 'highshelf' && last.parameters.frequency === 10 ? Number(last.parameters.gain) : 0;
    };
    const voices = saved.instruments.filter((i) => i.id >= 7).map((voice) => {
      const row = table.voices.find((m) => m.name === voice.name);
      expect(row, `${voice.name}: not measured, see tools/electro-song-voice-levels`).toBeDefined();
      const lufs = row!.lufs + voice.volume - row!.volume + (row!.viaStrip ? stripOf(row!.channel) - row!.strip : 0);
      return { name: voice.name, lufs, kind: voice.id < 9 ? 'wordless' : voice.name.includes(' sings: ') ? 'sung' : 'spoken' };
    });
    const spoken = voices.filter((v) => v.kind === 'spoken').map((v) => v.lufs).sort((a, b) => a - b);
    const middle = spoken[spoken.length >> 1];
    console.log(voices.map((v) => `${v.lufs.toFixed(1)} ${v.name}`).join('\n'));
    for (const v of voices) {
      const [low, high] = v.kind === 'spoken' ? [-2, 2] : v.kind === 'sung' ? [0, 3.5] : [-4, 0.5];
      expect(v.lufs - middle, `${v.name}: dB against the middle spoken line (${middle.toFixed(1)} LUFS)`).toBeGreaterThanOrEqual(low);
      expect(v.lufs - middle, `${v.name}: dB against the middle spoken line (${middle.toFixed(1)} LUFS)`).toBeLessThanOrEqual(high);
    }
  });

  it('sits at the drum level of Twin Solder, does not clip, and leaves the low end to kick and bass alike', async () => {
    const saved = readSong(OWN), twinSong = readSong(TWIN);
    const at = (name: string): number => saved.patterns.findIndex((p) => p.name === name);
    const twin = await measured('Twin Solder (Dirty)', twinSong, Math.floor(twinSong.patterns.length / 2));
    const groove = await measured('Duty Cycle', saved, at('Wish 1'), 0);
    const second = await measured('Duty Cycle', saved, at('Want 1'), 0);
    const back = await measured('Duty Cycle', saved, at('Go on 1'), 0);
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
