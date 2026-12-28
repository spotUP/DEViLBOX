/**
 * The chip voices of "Duty Cycle" (Tutor, Vera, Mia, Abel) play through their own mixer strip since 2026-12-28; before,
 * they sounded on the shared synth bus, so their chain, pan and sends did nothing. Those now sound, and the level step at
 * the end of each chain (`trim` in tools/build-electro-song.ts) keeps the voice as loud as it was without them.
 * Each line is rendered by the real chip, set to the loudness it had on the bus, then sent through the strip the song has.
 * shortcut: the strip is the chain, the pan and the two send buses by their formulas, not the app's mixer; record the song
 * with tools/electro-song-voice-levels when an exact level in the app is needed.
 */
import { describe, it, expect, vi } from 'vitest';
vi.mock('@/utils/audio-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDevilboxAudioContext: () => ({
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  }),
}));
import { renderChain, type Fx, type Stereo } from '@/test/audio/masterChainRig';
import { OFFSET_STEP } from '../../../../tools/speech-offset-step';
import { measureBufferLoudness } from '@/lib/audio/loudnessMeter';

/** Integrated loudness of each chip line on the shared bus, at the instrument volume beside it: dutyCycleVoiceLevels.json before the strips reached them. */
const ON_THE_BUS: Record<string, [volume: number, lufs: number]> = {
  'Tutor: H E A R T': [-8, -16.8],
  'Tutor: CHILD TOMORROW': [-8, -12.6],
  'Vera: I HAVE NO HEART': [-8, -3.2],
  'Vera: I WANT ONE MORE COIN': [-8, -4.1],
  'Vera: I AM TIRED. WAKE ME WHEN': [-8, -4.2],
  'Mia: ONLY THE CLOCK': [-8, -12.7],
  'Mia: I WANT TO BE WARM': [-8, -12.7],
  'Abel: I COUNT. I DO NOT FEEL': [-8, -2.5],
  'Abel: NO. NOTHING HURTS': [-8, -5.6],
};
const RATE = 48000;
const lufs = (x: Stereo): number => measureBufferLoudness(x, RATE).integrated;
const mix = (parts: [Stereo, number][]): Stereo => [0, 1].map((side) => parts[0][0][side].map((_, n) => parts.reduce((s, [x, g]) => s + x[side][n] * g, 0))) as Stereo;
/** StereoPannerNode, stereo input. */
const panned = ([l, r]: Stereo, pan: number): Stereo => {
  const near = Math.sin(Math.abs(pan) * Math.PI / 2), far = Math.cos(Math.abs(pan) * Math.PI / 2);
  return pan > 0 ? [l.map((v) => v * far), r.map((v, n) => v + l[n] * near)] : [l.map((v, n) => v + r[n] * near), r.map((v) => v * far)];
};

describe('Duty Cycle.dbx chip strips', () => {
  it('leaves every chip line as loud as it was on the shared bus', async () => {
    await renderChain(null, new Float32Array(64)); // installs Web Audio for Node, before anything loads Tone
    const { lines, said, saved, SLOT } = await import('./dutyCycleChips');
    const song = saved as unknown as { patterns: { channels: { pan: number; rows: { instrument: number }[] }[] }[]; mixer: { channels: { insertEffects: Fx[]; sendLevels: number[] }[]; sendBuses: { volume: number; effects: Fx[] }[] } };
    const found: { name: string; strip: number; heard: number }[] = [];
    for (const line of lines) {
      const channel = song.patterns[0].channels.findIndex((_, n) => song.patterns.some((p) => p.channels[n].rows.some((r) => r.instrument === line.id)));
      const { insertEffects, sendLevels } = song.mixer.channels[channel];
      const dry = await said(line, SLOT);
      const [volume, level] = ON_THE_BUS[line.name];
      const bus = level + line.volume + (OFFSET_STEP[line.synthType] ?? 0) - volume, gain = 10 ** ((bus - lufs([dry, dry])) / 20);
      const strip = panned(await renderChain(insertEffects, dry.map((v) => v * gain)), song.patterns[0].channels[channel].pan / 100);
      const parts: [Stereo, number][] = [[strip, 1]];
      for (const send of [1, 2]) {
        if (!sendLevels[send]) continue;
        const { effects, volume: fader } = song.mixer.sendBuses[send];
        const l = await renderChain(effects, strip[0]), r = await renderChain(effects, strip[1]); // one at a time: the rig sets Tone's one context
        parts.push([[l[0], r[1]], sendLevels[send] * fader]);
      }
      const row = { name: line.name, strip: lufs(strip) - bus, heard: lufs(mix(parts)) - bus };
      console.log(`[MEASURED] bus ${bus.toFixed(1)} LUFS, strip ${row.strip.toFixed(1)} dB, with sends ${row.heard.toFixed(1)} dB: ${line.name}`);
      found.push(row);
    }
    expect(found).toHaveLength(9);
    for (const { name, heard } of found) expect(Math.abs(heard), `${name}: dB against its level on the bus`).toBeLessThan(0.7);
  }, 600000);
});
