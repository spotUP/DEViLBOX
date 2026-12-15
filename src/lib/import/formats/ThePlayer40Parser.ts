/**
 * ThePlayer40Parser.ts - The Player 4.0A (.p40a / p40a.*) import: the grid is decoded from the file by the C++
 * codec (thePlayer40Codec.ts, p40a-wasm), not captured from playback. UADE keeps playing the module; grid edits
 * reach it through the exporter (ThePlayer40Exporter.ts), which re-encodes only the tracks that changed.
 * Spec: public/data/format-docs/gmc/Formats.guide.txt (The Player 4.0A / 4.0B).
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern } from '@/types';
import type { UADEVariablePatternLayout, VariableLengthEncoder } from '@/engine/uade/UADEPatternEncoder';
import { createSamplerInstrument } from './AmigaUtils';
import { decodeP40a, isThePlayer40Format, loadP40aCodec, type CreateP40aEdit } from './thePlayer40Codec';

export { isThePlayer40Format };

const SAMPLE_RATE = 8287;

// shortcut: never called, the byLayout exporter writes the file (layoutPatch.ts is not on this format's path).
const noBlockEncoder: VariableLengthEncoder = { formatId: 'thePlayer40', encodePattern: () => new Uint8Array(0) };

/** The 4 track words of each position, relative to the track data, and the track data's file offset. */
function trackWords(b: Uint8Array): { tda: number; positions: number[][] } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const listPos = 20 + 16 * b[6];
  const base = dv.getUint32(12) - listPos; // ripped modules hold absolute addresses
  const positions: number[][] = [];
  for (let i = 0; i < b[5]; i++) positions.push([0, 1, 2, 3].map((c) => dv.getUint16(listPos + 8 * i + 2 * c)));
  return { tda: dv.getUint32(8) - base, positions };
}

export async function parseThePlayer40File(buffer: ArrayBuffer, filename: string, create?: CreateP40aEdit): Promise<TrackerSong | null> {
  const buf = new Uint8Array(buffer);
  if (!isThePlayer40Format(buf)) return null;
  await loadP40aCodec(create);
  const song = decodeP40a(buf);
  if (!song) return null;

  const patterns: Pattern[] = song.patterns.map((rows, p) => ({
    id: `pattern-${p}`, name: `Pattern ${p}`, length: rows.length,
    channels: [0, 1, 2, 3].map((ch) => ({
      id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
      rows: rows.map((row) => ({ ...row[ch], volume: 0, effTyp2: 0, eff2: 0 })),
    })),
  }));
  patterns[0].importMetadata = {
    sourceFormat: 'MOD' as const, sourceFile: filename, importedAt: new Date().toISOString(),
    originalChannelCount: 4, originalPatternCount: patterns.length, originalInstrumentCount: song.samples.length,
  };

  const instruments = song.samples.map((s, i) => {
    const pcm = buf.slice(s.offset, Math.min(buf.length, s.offset + s.length));
    const looped = s.loopLength > 2;
    const inst = createSamplerInstrument(i + 1, `Sample ${i + 1}`, pcm, s.volume, SAMPLE_RATE,
      looped ? s.loopStart : 0, looped ? Math.min(pcm.length, s.loopStart + s.loopLength) : 0);
    if (s.finetune && inst.metadata?.modPlayback) inst.metadata.modPlayback.finetune = s.finetune;
    return inst;
  });

  // File patterns = the distinct tracks; a grid pattern is the first position that plays it.
  const { tda, positions } = trackWords(buf);
  const words = [...new Set(positions.flat())];
  const firstPos = song.order.map((p, i) => song.order.indexOf(p) === i ? i : -1).filter((i) => i >= 0);
  const layout: UADEVariablePatternLayout = {
    formatId: 'thePlayer40',
    numChannels: 4,
    numFilePatterns: words.length,
    rowsPerPattern: patterns.map((p) => p.length),
    moduleSize: buf.length,
    encoder: noBlockEncoder,
    filePatternAddrs: words.map((w) => tda + w),
    // shortcut: track byte sizes are not tracked (back references share bytes); only layoutPatch reads them, and it is not on this format's path.
    filePatternSizes: words.map(() => 0),
    trackMap: firstPos.map((i) => positions[i].map((w) => words.indexOf(w))),
  };

  const result: TrackerSong = {
    name: `${filename.replace(/^.*[/\\]/, '')} [The Player 4.0A]`,
    format: 'MOD' as TrackerFormat,
    patterns, instruments, songPositions: song.order, songLength: song.order.length, restartPosition: 0,
    numChannels: 4, initialSpeed: 6, initialBPM: 125, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0), uadeEditableFileName: filename,
  };
  (result as unknown as { uadeVariableLayout: UADEVariablePatternLayout }).uadeVariableLayout = layout;
  return result;
}
