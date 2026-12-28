/**
 * "Duty Cycle" rendered offline through the real drum machine, WobbleBass and effects stands beside the dirty 303
 * song "Twin Solder". A file of its own: Tone must first load after Web Audio is installed for Node, and the song
 * builder and the song load path both import Tone.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OFFSET_STEP, stepKey } from '../../../../tools/speech-offset-step';
import { measured, readSong, OWN, TWIN } from '../../../../tools/electro-song-measure';

describe('Duty Cycle.dbx levels', () => {
  // Owner, 2026-12-28: "the speech synths have very different volume" (Sam stood 20 dB above Reader). The voices only
  // sound in the app, so their loudness is measured there (tools/electro-song-voice-levels) and kept in a table with
  // the volume and strip level step they had. This fails when the song puts a line far from the others.
  it('has every spoken line at one loudness, the sung hook just in front, the wordless voices just under', () => {
    type Voice = { id: number; name: string; synthType: string; volume: number };
    type Measured = { name: string; volume: number; channel: number; viaStrip: boolean; strip: number; lufs: number };
    const saved = readSong(OWN) as unknown as { instruments: Voice[]; mixer: { channels: { insertEffects?: { type: string; parameters: Record<string, number | string> }[] }[] } };
    const table = JSON.parse(readFileSync(join(process.cwd(), 'src/lib/song/__tests__/dutyCycleVoiceLevels.json'), 'utf8')) as { voices: Measured[]; unmeasured: { names: string[] } };
    /** The level step at the end of a strip's chain, dB. */
    const stripOf = (channel: number): number => {
      const last = saved.mixer.channels[channel].insertEffects?.at(-1);
      return last?.type === 'Filter' && last.parameters.type === 'highshelf' && last.parameters.frequency === 10 ? Number(last.parameters.gain) : 0;
    };
    // The V2 singer came after the measurement: its level is computed (SINGER_VOLUME in the builder) until the app is measured again
    const voices = saved.instruments.filter((i) => i.id >= 7 && !table.unmeasured.names.includes(i.name)).map((voice) => {
      const row = table.voices.find((m) => m.name === voice.name);
      expect(row, `${voice.name}: not measured, see tools/electro-song-voice-levels`).toBeDefined();
      const lufs = row!.lufs + voice.volume + (voice.synthType === 'Sam' ? 0 : OFFSET_STEP[stepKey(voice)] ?? 0) - row!.volume + (row!.viaStrip ? stripOf(row!.channel) - row!.strip : 0);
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

  // DUTY_CYCLE_SECTION_WAV=<folder>, after dutyCycleV2Sings.test.ts wrote the singer there: the drums and the bass of the
  // two verses and two choruses with the dry singer on top. A sketch: no arpeggio, no echo or room on the voice, the voice
  // at the level of its own render (no offline render of the whole song exists). Never over a file that is there.
  it.skipIf(!process.env.DUTY_CYCLE_SECTION_WAV)('writes the verse and chorus with drums and bass as a sketch to hear', async () => {
    const folder = process.env.DUTY_CYCLE_SECTION_WAV!, out = join(folder, '2 singer with drums and bass (sketch).wav');
    const voice = readFileSync(join(folder, '1 singer alone, verse chorus verse chorus.wav'));
    expect(voice.readUInt32LE(24), 'one sample rate').toBe(48000);
    const saved = readSong(OWN), samples = (voice.length - 44) / 2, lead = 4800; // the voice file starts 0.1 s before its first key
    const mix = new Float32Array(samples);
    for (let i = 0; i + lead < samples; i++) mix[i] = voice.readInt16LE(44 + (i + lead) * 2) / 32767;
    let at = 0, peak = 0;
    for (const [index, pattern] of saved.patterns.entries()) {
      if (!/^(Verse|Chorus|Verse two|Last chorus) \d$/.test(pattern.name)) continue;
      const { sound } = await measured(pattern.name, saved, index, 0);
      sound.forEach((v, i) => { mix[at + i] += v; });
      at += sound.length;
    }
    expect(at / 48000).toBeCloseTo(8 * 7.5, 1);
    for (const v of mix) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeLessThan(1.4);
    const wav = Buffer.from(voice);
    mix.forEach((v, i) => wav.writeInt16LE(Math.round(v * 0.7 * 32767), 44 + i * 2)); // 3 dB down: drums and voice together pass full scale
    if (!existsSync(out)) writeFileSync(out, wav);
  }, 600000);
});
