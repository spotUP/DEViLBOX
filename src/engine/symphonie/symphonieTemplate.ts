/**
 * A standalone SymphonieSynth (made in an empty song, no .symmod loaded) plays a sampled instrument of
 * the shipped template song, through the same WASM replayer a loaded song uses: a key loads a
 * one-pattern song (one note of that instrument on row 0) into SymphonieEngine and plays it.
 */
import type { SymphonieConfig } from '@/types/instrument/exotic';
import type { SymphonieInstrumentData, SymphoniePlaybackData } from './SymphoniePlaybackData';
import { parseSymphonieForPlayback } from '@/lib/import/formats/SymphonieProParser';

export const SYMPHONIE_TEMPLATE_URL = '/data/songs/symphonie/pas 2 jade.symmod';

/** The first sampled instrument of the template song, from its raw bytes. */
export async function symphonieTemplateInstrumentFrom(buffer: ArrayBuffer): Promise<SymphonieInstrumentData> {
  const data = await parseSymphonieForPlayback(buffer, 'template.symmod');
  const inst = data.instruments.find((i) => i.samples && i.samples.length > 0 && i.type >= 0);
  if (!inst) throw new Error('Symphonie template has no sampled instrument');
  return inst;
}

let cached: Promise<SymphonieInstrumentData> | null = null;

/** Fetch + decode the template instrument once per page. */
export function loadSymphonieTemplateInstrument(): Promise<SymphonieInstrumentData> {
  cached ??= fetch(encodeURI(SYMPHONIE_TEMPLATE_URL))
    .then((r) => {
      if (!r.ok) throw new Error(`Symphonie template fetch failed: ${r.status}`);
      return r.arrayBuffer();
    })
    .then(symphonieTemplateInstrumentFrom);
  cached.catch(() => { cached = null; });
  return cached;
}

/** The editor fields of an instrument (same shape the importer writes into instrument.symphonie). */
export function symphonieConfigFrom(inst: SymphonieInstrumentData): SymphonieConfig {
  const { type, volume, tune, fineTune, noDsp, multiChannel, loopStart, loopLen, numLoops, newLoopSystem, sampledFrequency } = inst;
  return { type, volume, tune, fineTune, noDsp, multiChannel, loopStart, loopLen, numLoops, newLoopSystem, sampledFrequency };
}

const SILENT: SymphonieInstrumentData = {
  name: '', type: -8, volume: 0, tune: 0, fineTune: 0, noDsp: false, multiChannel: 0,
  loopStart: 0, loopLen: 0, numLoops: 0, newLoopSystem: false, samples: null, sampledFrequency: 8363,
};

/**
 * One pattern, one stereo channel pair, the instrument keyed at `rawPitch` (0-84; tracker note - 25)
 * on row 0. The instrument sits at `index` so the editor's live writes (setInstrumentParam(index))
 * reach the voice that is sounding.
 */
export function buildSymphoniePreviewSong(
  inst: SymphonieInstrumentData,
  index: number,
  rawPitch: number,
): SymphoniePlaybackData {
  const instruments = Array.from({ length: index }, () => SILENT).concat(inst);
  return {
    title: 'preview', bpm: 125, cycle: 6, numChannels: 2,
    orderList: [0], orderSpeeds: [6], orderTranspose: [0],
    patterns: [{
      numRows: 64,
      events: [{ row: 0, channel: 0, note: Math.max(0, Math.min(84, rawPitch)) + 1, instrument: index + 1, volume: 255, cmd: 0, param: 0 }],
      dspEvents: [],
    }],
    instruments,
    globalDspType: 0, globalDspFeedback: 0, globalDspBufLen: 0, sampleDiff: 0,
  };
}
