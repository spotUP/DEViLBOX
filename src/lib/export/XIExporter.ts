/**
 * FastTracker 2 extended instrument (.xi) writer, and the .xm instrument a sample instrument stands for.
 * Layout from FastTracker 2 clone source, ft2_inst_ed.c (saveInstr, xiHdr_t), by Olav Sorensen (BSD-3-Clause).
 */
import type { InstrumentConfig, SampleConfig } from '@typedefs/instrument';
import { noteToMidi } from '@/lib/xmConversions';
import { samplerSamplePcm } from '@engine/libopenmpt/OpenMPTEditBridge';
import { XM_BODY_SIZE, XM_MAX_SAMPLES, writeXMInstrumentBody } from '@lib/import/formats/xmInstrumentBody';
import { XI_BODY_OFFSET, XI_HEADER_SIZE, XI_ID, XI_NAME_OFFSET, XI_NUM_SAMPLES_OFFSET, XI_VERSION_OFFSET } from '@lib/import/formats/XIParser';
import { writeXMSamples, type XMInstrumentData, type XMSampleData } from './XMExporter';

interface StoredSample { sample: SampleConfig; name: string; finetune?: number; relativeNote?: number; volume: number; panning: number }

/** Every sample of the instrument. The live sample is the first one: the sample editor changes it there. */
function storedSamples(inst: InstrumentConfig): StoredSample[] {
  const meta = inst.metadata;
  const first: StoredSample[] = inst.sample ? [{
    sample: inst.sample,
    name: meta?.sampleName ?? inst.name,
    finetune: meta?.modPlayback?.finetune,
    relativeNote: meta?.modPlayback?.relativeNote,
    volume: meta?.modPlayback?.defaultVolume ?? 64,
    panning: Math.round(((inst.pan ?? 0) * 127) / 100 + 128),
  }] : [];
  const rest = (meta?.multiSamples ?? []).slice(1).map((s) => ({ ...s, name: s.name ?? '', volume: s.defaultVolume, panning: s.panning ?? 128 }));
  return [...first, ...rest].slice(0, XM_MAX_SAMPLES);
}

async function toXMSample(stored: StoredSample, gain: number): Promise<XMSampleData> {
  const { sample } = stored;
  const wav = await samplerSamplePcm(sample);
  if (!wav) throw new Error(`The sample "${stored.name}" cannot be read.`);
  let pcm: Int16Array = Int16Array.from(wav.pcm, (x) => Math.max(-32768, Math.min(32767, Math.round(x * gain * 32768))));
  // Loop frames count at the sample's own rate; an edited sample may be stored at another one.
  const scale = sample.sampleRate ? wav.sampleRate / sample.sampleRate : 1;
  const start = Math.max(0, Math.min(pcm.length, Math.round((sample.loopStart || 0) * scale)));
  let end = Math.max(start, Math.min(pcm.length, Math.round((sample.loopEnd || pcm.length / scale) * scale)));
  let pingpong = sample.loopType === 'pingpong';
  // The import plays a ping-pong loop as a forward loop with its way back appended: store the original again.
  const turn = start + (end - start) / 2 + 1;
  if (sample.loop && !pingpong && end === pcm.length && Number.isInteger(turn) && end - turn > 0
    && pcm.subarray(turn).every((v, i) => v === pcm[turn - 2 - i])) {
    pingpong = true;
    pcm = pcm.slice(0, turn);
    end = turn;
  }
  // Pitch in 1/128 semitones; the file's own split into note and finetune is kept while it says the same.
  const pitch = Math.round(128 * (12 * Math.log2(wav.sampleRate / 8363) + noteToMidi('C4') - noteToMidi(sample.baseNote || 'C4') + (sample.detune || 0) / 100));
  const same = stored.relativeNote !== undefined && stored.finetune !== undefined && stored.relativeNote * 128 + stored.finetune === pitch;
  const relativeNote = same ? stored.relativeNote! : Math.max(-48, Math.min(71, Math.floor((pitch + 64) / 128)));
  const finetune = same ? stored.finetune! : Math.max(-128, Math.min(127, pitch - relativeNote * 128));
  const is8Bit = pcm.every((v) => (v & 0xff) === 0);
  const frameBytes = is8Bit ? 1 : 2;
  const loops = sample.loop && end > start;
  return {
    name: stored.name,
    pcmData: is8Bit ? Int8Array.from(pcm, (v) => v >> 8).buffer : pcm.slice().buffer,
    loopStart: loops ? start * frameBytes : 0,
    loopLength: loops ? (end - start) * frameBytes : 0,
    volume: stored.volume,
    finetune,
    relativeNote,
    panning: stored.panning,
    type: (loops ? (pingpong ? 2 : 1) : 0) | (is8Bit ? 0 : 16),
  };
}

/** The .xm instrument of a sample instrument; `gain` scales its samples (the play-time module's level). */
export async function toXMInstrument(inst: InstrumentConfig, gain = 1): Promise<XMInstrumentData> {
  const samples: XMSampleData[] = [];
  for (const s of storedSamples(inst)) samples.push(await toXMSample(s, gain));
  if (samples.length === 0) throw new Error('This instrument holds no sample.');
  const meta = inst.metadata;
  return {
    name: inst.name,
    samples,
    sampleMap: meta?.sampleMap,
    volumeEnvelope: meta?.originalEnvelope,
    panningEnvelope: meta?.panningEnvelope,
    autoVibrato: meta?.autoVibrato,
    fadeout: meta?.fadeout,
  };
}

/** The .xi file of a sample instrument. */
export async function writeXI(inst: InstrumentConfig): Promise<ArrayBuffer> {
  const xm = await toXMInstrument(inst);
  const header = new Uint8Array(XI_HEADER_SIZE);
  const view = new DataView(header.buffer);
  const put = (at: number, s: string, length: number): void => {
    for (let i = 0; i < length; i++) header[at + i] = i < s.length ? s.charCodeAt(i) & 0xff : 0x20;
  };
  put(0, XI_ID, 21);
  put(XI_NAME_OFFSET, xm.name, 22);
  header[XI_NAME_OFFSET + 22] = 0x1a;
  put(XI_NAME_OFFSET + 23, 'DEViLBOX', 20);
  view.setUint16(XI_VERSION_OFFSET, 0x0102, true);
  writeXMInstrumentBody(xm, new DataView(header.buffer, XI_BODY_OFFSET, XM_BODY_SIZE), 0);
  view.setInt16(XI_NUM_SAMPLES_OFFSET, xm.samples.length, true);
  const samples = writeXMSamples(xm.samples);
  const out = new Uint8Array(header.length + samples.length);
  out.set(header);
  out.set(samples, header.length);
  return out.buffer;
}
