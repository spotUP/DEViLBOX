/**
 * upRoughTingCurves.ts - the plots of the chosen pad of Up Rough Ting: its sound with the trim, and its attack and release.
 * Laws: up-rough-ting/core/ur_kit.c. ur_key_on: the trim (a length of 0, or one past the end, runs to the end). make_patch:
 * attack = pad + group, release = the pad's up to the group's, sustain full. The envelope is the Hybrid core's at the kit's
 * Paula period (ur_init writes 124): hybridEnvelope, with the time bytes of upRoughTingTables.ts.
 */
import { base64ToBytes } from '@/lib/persistence/typedJson';
import { tingSoundOf, tingValue, TING_GROUP_PADS } from '@/engine/upRoughTing/upRoughTingKit';
import type { UpRoughTingConfig } from '@/engine/upRoughTing/upRoughTingParams';
import { TING_ATTACK, TING_KEY_RELEASE, TING_RELEASE } from '@/engine/upRoughTing/upRoughTingTables';
import { hybridEnvelope, hybridSamplePlot, type HybridPlot } from './amigaHybridCurves';

const PERIOD = 124;
const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

/** The frames a pad plays of a sound of `frames` frames: [first, behind the last]. */
export function tingTrim(config: UpRoughTingConfig, pad: number, frames: number): [number, number] {
  const start = Math.min(frames, tingValue(config, 'pad', pad, 'trimStart')), length = tingValue(config, 'pad', pad, 'trimLength');
  return [start, !length || length > frames - start ? frames : start + length];
}

/** Attack and release of the pad with its group, 0 to 255. */
export function tingEnvelope(config: UpRoughTingConfig, pad: number): { attack: number; release: number } {
  const group = Math.floor(pad / TING_GROUP_PADS);
  return {
    attack: clamp(tingValue(config, 'pad', pad, 'attack') + tingValue(config, 'group', group, 'attack'), 0, 255),
    release: clamp(tingValue(config, 'pad', pad, 'release'), 0, tingValue(config, 'group', group, 'release')),
  };
}

// The high byte of the left channel is enough for a picture. One sound is kept: a knob turn does not decode it again.
let decoded: { pcm: string; data: Int8Array } | undefined;
function highBytes(pcm: string, channels: number): Int8Array {
  if (decoded?.pcm !== pcm) {
    const bytes = base64ToBytes(pcm);
    decoded = { pcm, data: Int8Array.from({ length: Math.floor(bytes.length / 2 / channels) }, (_, i) => bytes[i * 2 * channels + 1]) };
  }
  return decoded.data;
}

export function tingPlots(config: UpRoughTingConfig, pad: number, colors: readonly string[]): HybridPlot[] {
  const sound = tingSoundOf(config, pad), [first, second = first] = colors;
  const data = sound ? highBytes(sound.pcm, sound.channels) : new Int8Array(0), rate = sound?.rate ?? 1;
  const wave = hybridSamplePlot({ data, rate, loopStart: 0, loopLength: 0 }, first);
  const [from, to] = tingTrim(config, pad, data.length);
  const { attack, release } = tingEnvelope(config, pad);
  // Oneshot falls from the note on; Key and Legato from the note off; Loop has no release, and 255 plays through
  const mode = tingValue(config, 'pad', pad, 'playMode'), falls = release < 255 && mode < 3;
  const whole = hybridEnvelope(TING_ATTACK[attack], 0, 255, (mode ? TING_KEY_RELEASE : TING_RELEASE)[release], PERIOD);
  const down = whole[4][0] - whole[3][0], up = whole[1][0];
  const shape = !falls ? whole.slice(0, 4) : mode ? whole : [...whole.slice(0, 2), [up + down, 0] as [number, number]];
  return [
    {
      curve: { ...wave.curve, label: 'Sound And Trim' },
      series: [...wave.series, ...(sound ? [from, to].map((frame) => ({ points: [[frame / rate, -1], [frame / rate, 1]] as Array<[number, number]>, color: second })) : [])],
      readout: sound ? `${(from / rate).toFixed(3)} s to ${(to / rate).toFixed(3)} s of ${(data.length / rate).toFixed(3)} s` : 'No sound on this pad',
    },
    {
      curve: { ...wave.curve, label: 'Attack And Release', xDomain: [0, shape[shape.length - 1][0]], yDomain: [0, 1.05] },
      series: [{ points: shape, color: first, fill: true }],
      readout: `${(up * 1000).toFixed(0)} ms up, ${falls ? `${(down * 1000).toFixed(0)} ms down` : 'no fall'}`,
    },
  ];
}
