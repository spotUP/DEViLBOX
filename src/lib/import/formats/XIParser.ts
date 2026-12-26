/**
 * FastTracker 2 extended instrument (.xi) reader.
 *
 * Layout and limits from FastTracker 2 clone source, ft2_inst_ed.c (xiHdr_t, loadInstr, sanitizeInstrument)
 * and ft2_sample_ed.c (sanitizeSample), by Olav Sorensen (BSD-3-Clause). The body from the sample map to the
 * fadeout and the sample headers are those of an .xm instrument, so the .xm reader reads them.
 *
 * Files saved by SunVox and PsyTexx carry version 0x5050. FastTracker 2 refuses them; their layout is that of
 * load_xi_instrument in SunVox's psynths_sampler.cpp, by Alexander Zolotov: the 22 unused bytes start
 * with an instrument volume, finetune, panning and relative note. SunVox ignores the panning, and so does this reader.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import { convertToInstrument } from '../InstrumentConverter';
import { XM_MAX_SAMPLES, readXMInstrumentBody } from './xmInstrumentBody';
import { readXMSamples } from './XMParser';

export const XI_ID = 'Extended Instrument: ';
export const XI_NAME_OFFSET = 21;
export const XI_VERSION_OFFSET = 64;
export const XI_BODY_OFFSET = 66;
export const XI_NUM_SAMPLES_OFFSET = 296;
export const XI_HEADER_SIZE = 298;
/** Version 1.01 has no MIDI fields: its sample count and headers sit 20 bytes earlier. */
const XI_101_SHORTER = 20;
const XI_PSYTEXX_VERSION = 0x5050;
const XI_PSYTEXX_FIELDS_OFFSET = 274;
/** Sample type bits that PsyTexx reads as 32-bit float (0x20) and stereo (0x40). */
const PSYTEXX_FLOAT_OR_STEREO = 0x60;

const text = (bytes: Uint8Array): string => {
  const end = bytes.findIndex((b) => b === 0 || b === 0x1a);
  return String.fromCharCode(...(end < 0 ? bytes : bytes.subarray(0, end))).trimEnd();
};

/** Read an .xi file as a sample instrument with id `id`. Throws with a message for the user. */
export function readXI(buffer: ArrayBuffer, id: number): InstrumentConfig {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < XI_HEADER_SIZE - XI_101_SHORTER || text(bytes.subarray(0, 21)) !== XI_ID.trimEnd()) throw new Error('This is not a FastTracker 2 instrument.');
  const view = new DataView(buffer);
  const version = view.getUint16(XI_VERSION_OFFSET, true);
  if (version !== 0x0101 && version !== 0x0102 && version !== XI_PSYTEXX_VERSION) throw new Error('This .xi version is not supported.');
  const shift = version === 0x0101 ? XI_101_SHORTER : 0;
  const body = readXMInstrumentBody(view, XI_BODY_OFFSET);
  const count = view.getInt16(XI_NUM_SAMPLES_OFFSET - shift, true);
  if (count <= 0) throw new Error('This instrument holds no samples.');
  let samples;
  try {
    samples = readXMSamples(view, XI_HEADER_SIZE - shift, count, 40, XM_MAX_SAMPLES).samples;
  } catch {
    throw new Error('This .xi file is cut short.');
  }
  if (version === XI_PSYTEXX_VERSION) {
    for (let i = 0; i < samples.length; i++) {
      if (view.getUint8(XI_HEADER_SIZE + i * 40 + 14) & PSYTEXX_FLOAT_OR_STEREO) throw new Error('This .xi file holds float or stereo samples, which are not supported.');
    }
    const volume = Math.min(64, view.getUint8(XI_PSYTEXX_FIELDS_OFFSET));
    const finetune = view.getInt8(XI_PSYTEXX_FIELDS_OFFSET + 1);
    const relativeNote = view.getInt8(XI_PSYTEXX_FIELDS_OFFSET + 3);
    samples = samples.map((s) => {
      // Finetune counts 128 steps to the semitone; what does not fit in a signed byte moves to the relative note.
      const tune = s.finetune + finetune;
      const carry = tune > 127 ? 1 : tune < -128 ? -1 : 0;
      return { ...s, volume: (s.volume * volume) >> 6, finetune: tune - carry * 128, relativeNote: s.relativeNote + relativeNote + carry };
    });
  }
  samples = samples.map((s) => {
    const loops = s.loopType !== 'none' && s.loopLength > 0 && s.loopStart + s.loopLength <= s.length;
    return {
      ...s,
      volume: Math.min(64, s.volume),
      relativeNote: Math.max(-48, Math.min(71, s.relativeNote)),
      loopType: loops ? s.loopType : 'none' as const,
      loopStart: loops ? s.loopStart : 0,
      loopLength: loops ? s.loopLength : 0,
    };
  });
  const name = text(bytes.subarray(XI_NAME_OFFSET, XI_NAME_OFFSET + 22));
  const [config] = convertToInstrument({ id, name, samples, ...body, volumeType: 'envelope', panningType: 'envelope' }, id, 'XM');
  return {
    ...config,
    name: name || samples[0].name,
    metadata: { ...config.metadata, importedFrom: 'XI', sampleName: samples[0].name },
  };
}
