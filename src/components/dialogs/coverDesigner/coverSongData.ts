/**
 * Cover designer: what the art draws from the open song, read from the stores when the window opens.
 * Only what the song holds; a song without patterns, samples or a module file gives empty lists.
 */
import { useTrackerStore } from '@stores/useTrackerStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useFormatStore } from '@stores/useFormatStore';
import { xmEffectToString, xmNoteToString } from '@/lib/xmConversions';
import { nativeGridHasNotes } from '@/lib/import/uadeScanQuality';
import type { Pattern } from '@typedefs/tracker';
import { hexByte, type CoverSongData } from './coverDesign';

const SHOWN_CHANNELS = 4;
const SHOWN_FILE_BYTES = 80;
const WAVE_POINTS = 1024;

/**
 * One pattern as text rows: row number, then note, instrument and first effect of the first four channels.
 * shortcut: cells are named with the XM tables, as the standard grid does; a format with its own note column
 * (GoatTracker and the like) needs its column formatter here before its covers show pattern data.
 */
export function patternRowsText(pattern: Pattern | undefined): string[] {
  if (!pattern) return [];
  const channels = pattern.channels.slice(0, SHOWN_CHANNELS);
  return Array.from({ length: pattern.length }, (_, row) => [
    hexByte(row),
    ...channels.map((channel) => {
      const cell = channel.rows[row];
      if (!cell) return '... .. ...';
      return `${xmNoteToString(cell.note)} ${cell.instrument ? hexByte(cell.instrument) : '..'} ${xmEffectToString(cell.effTyp, cell.eff)}`;
    }),
  ].join(' '));
}

/** The song data that needs no decoding. */
export function liveCoverSongData(): CoverSongData {
  const tracker = useTrackerStore.getState();
  const module = useFormatStore.getState().originalModuleData;
  let fileBytes: number[] = [];
  if (module?.base64) {
    // 80 bytes need 108 base64 characters; cut on a multiple of four.
    fileBytes = Array.from(atob(module.base64.slice(0, 108)), (c) => c.charCodeAt(0)).slice(0, SHOWN_FILE_BYTES);
  }
  return {
    // A placeholder grid (SID, VGM, UADE players) is not the song's pattern data: show none.
    patternRows: nativeGridHasNotes(tracker) ? patternRowsText(tracker.patterns[tracker.currentPatternIndex]) : [],
    wave: [],
    sampleNames: useInstrumentStore.getState().instruments.map((i) => i.name ?? ''),
    fileBytes,
  };
}

/** The first sample of the song as WAVE_POINTS peaks, -1..1; empty when the song has no sample that decodes. */
export async function liveCoverWave(): Promise<number[]> {
  const encoded = useInstrumentStore.getState().instruments.find((i) => i.sample?.audioBuffer?.byteLength)?.sample?.audioBuffer;
  if (!encoded || typeof OfflineAudioContext === 'undefined') return [];
  try {
    const data = (await new OfflineAudioContext(1, 1, 44100).decodeAudioData(encoded.slice(0))).getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / WAVE_POINTS));
    return Array.from({ length: Math.min(WAVE_POINTS, data.length) }, (_, i) => data[i * step]);
  } catch {
    return [];
  }
}
