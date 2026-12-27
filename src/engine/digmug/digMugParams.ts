import type { DigMugConfig, DigMugNative } from '@/types/instrument';

/** Bytes of the 16-byte definition that the panel edits. */
export const DM_WAVE = 0, DM_BLEND = 6, DM_PITCH_SPEED = 10, DM_SOURCE_1 = 12, DM_SOURCE_2 = 13, DM_EFFECT_SPEED = 14;

const waveOf = (native: DigMugNative, index: number) => native.waves.find((w) => w.index === index)?.data;

/** As the exporter: byte 2 names an envelope wave, and a volume still equal to that number was never set. */
const volumeEdited = (c: DigMugConfig, native: DigMugNative) => c.volume !== Math.min(64, native.definition[2]);

/** The loudest level of the instrument: the volume set in the editor, else the peak of its volume envelope (0-63). */
export function digMugLevel(c: DigMugConfig): number {
  const envelope = c.native && !volumeEdited(c, c.native) ? waveOf(c.native, c.native.definition[2]) : undefined;
  return envelope ? Math.max(...Array.from(envelope, (v) => ((127 - v) & 0xFF) >> 2)) : c.volume;
}

export const digMugWaveCount = (file: ArrayBuffer): number => new DataView(file).getUint32(64);

/** Wave `index` of a Digital Mugician module, undefined when the module has no such wave. */
export function digMugSongWave(file: ArrayBuffer | null | undefined, index: number): Uint8Array | undefined {
  if (!file || index >= digMugWaveCount(file)) return undefined;
  const view = new DataView(file);
  // The eight track lists (8 bytes for each count) and the definitions lie before the waves.
  let start = 204 + view.getUint32(60) * 16;
  for (let i = 0; i < 8; i++) start += view.getUint32(28 + i * 4) * 8;
  return new Uint8Array(file.slice(start + index * 128, start + (index + 1) * 128));
}

/** The record with one definition byte changed; `wave`: the bytes of the song wave it now names, for the exporter. */
export function withDefinitionByte(native: DigMugNative, offset: number, value: number, wave?: Uint8Array): DigMugNative {
  const definition = native.definition.slice();
  definition[offset] = value;
  return { ...native, definition, waves: wave && !waveOf(native, value) ? [...native.waves, { index: value, data: wave }] : native.waves };
}

/**
 * The editor's instrument as the replayer's own set_instrument_param() keys. Vibrato speed and depth, Wave 2 and the
 * arpeggio speed have none: the replayer reads no such value. An instrument made here has no place in the song.
 * The bytes of its wave go only when they were drawn: other instruments can play the same wave. `everyWaveByte`: always.
 */
export function digMugParams(c: DigMugConfig | undefined, everyWaveByte = false): Record<string, number> {
  const native = c?.native;
  if (!c || !native) return {};
  const def = native.definition;
  const params: Record<string, number> = {
    waveformNumber: def[DM_WAVE], sourceWave1: def[DM_SOURCE_1], sourceWave2: def[DM_SOURCE_2],
    effectIndex: def[DM_BLEND], effectSpeed: def[DM_EFFECT_SPEED],
    volumeLevel: volumeEdited(c, native) ? c.volume : -1,
    ownArpeggio: c.arpTable.some((v, i) => (v & 0xFF) !== native.arpeggio[i]) ? def[4] + 1 : 0,
  };
  c.arpTable.slice(0, 8).forEach((v, i) => { params[`arpStep${i}`] = v & 0xFF; });
  if (c.pcmData) params.loopStart = c.loopLength ? c.loopStart ?? 0 : -1;
  const drawn = c.waveformData, own = waveOf(native, def[DM_WAVE]);
  if (drawn && (everyWaveByte || drawn.some((v, i) => v !== own?.[i]))) drawn.forEach((v, i) => { params[`wave${def[DM_WAVE]}Sample${i}`] = v; });
  return params;
}

/** The arpeggio as the instrument's own steps, for its keyboard copy: the exporter can give the row another number. */
export const digMugOwnArpeggio = (c: DigMugConfig): Record<string, number> =>
  ({ arpeggioNumber: 0, ownArpeggio: 1, ...Object.fromEntries(c.arpTable.slice(0, 8).map((v, i) => [`arpStep${i}`, v & 0xFF])) });

/** For the keyboard copy made from the instrument alone, where one made here has a place too: the exporter's numbers. */
export function digMugOwnCopyParams(c: DigMugConfig | undefined, everyWaveByte = false): Record<string, number> {
  if (!c) return {};
  if (c.native) return { ...digMugParams(c, everyWaveByte), ...digMugOwnArpeggio(c) };
  const params: Record<string, number> = { volumeLevel: c.volume, ...digMugOwnArpeggio(c) };
  if (!c.pcmData) c.waveformData?.forEach((v, i) => { params[`wave${(c.wavetable?.[0] ?? 0) & 31}Sample${i}`] = v & 0xFF; });
  return params;
}
