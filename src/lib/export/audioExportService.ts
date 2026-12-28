/**
 * The one audio export (plan 2026-10-07-one-load-save-export-path, U3a).
 *
 * Render strategy: a song the tracker's own scheduler plays is COMPUTED OFFLINE in the hidden
 * render page (offlineSongRender.ts): same engine, mixer and effects, at the machine's own pace.
 * Everything else is a LIVE CAPTURE of the engine's export tap, checked for lost sound (takeGuard.ts),
 * recorded once more when damaged and refused when damaged twice. Why live capture at all:
 *  - It is what the owner hears: every engine (native WASM, UADE, libopenmpt,
 *    Tone synths), every instrument / channel / master effect, mute and solo,
 *    stereo separation and the in-song tracker effects all sit on that graph.
 *  - The offline renders cannot be the canonical one: the Tone-offline render
 *    ignores everything except plain Tone synths (samplers render silence, no
 *    tracker effects, no mixer), and the UADE offline render bypasses the
 *    mixer and effects, so it never equals what the panel exports.
 *  - Stems are solo passes through the whole graph, offline or live.
 * The raw module render (`raw: true`) is an explicit option of the same entry
 * point: the module without mixer and effects. A song with a UADE module file
 * renders offline through UADE (WAV only); a song on another engine is recorded
 * at that engine's own output. A song with neither is refused, never recorded
 * with its effects.
 *
 * Callers: the Export panel (AudioExportPanel) and MCP export_wav /
 * export_mp3 / export_stems. Both pass the same options and get the same
 * bytes for the same song.
 */
import {
  type AudioFormat,
  type StemResult,
  captureLiveSong,
  downloadLiveCaptureStems,
  encodeAudioBuffer,
  estimateSongSeconds,
  exportLiveCaptureStems,
  getUADEInstrument,
  maybeDownload,
  renderUADEToWav,
  rowSeconds,
} from './audioExport';
import { renderSongOffline } from './offlineSongRender';
import { tagAudioBlob } from './audioTags';
import { liveMetadataWithAutoDetails } from '@/lib/song/songAutoInfo';

export type { AudioFormat, StemResult };

export type AudioExportScope = 'song' | 'pattern' | 'stems';

export interface ExportAudioOptions {
  format?: AudioFormat;
  scope?: AudioExportScope;
  /** scope 'pattern': the pattern to export (default: the selected one). Computed offline it has a 2 s tail; recorded live it ends with its last row, because the song plays on. */
  patternIndex?: number;
  /** Capture length; default is estimated from the song (pattern scope: the pattern's rows + 2 s tail). */
  durationSec?: number;
  /** Upper bound on the capture length. */
  maxDurationSec?: number;
  /** Unmute every channel for the capture, restored after (default true: a full mix). */
  unmuteAll?: boolean;
  /** MP3 bitrate (default 192). */
  kbps?: number;
  /** The module without mixer and effects: UADE offline (WAV only), else the engine's own output. Rejects when the song has neither. */
  raw?: boolean;
  /** When set, the result is also saved as a download under this name (extension added). */
  filename?: string;
  onProgress?: (percent: number) => void;
  onStemProgress?: (stemIndex: number, totalStems: number, stemPercent: number) => void;
  /** Aborting it stops the render, saves nothing and rejects with the signal's reason. */
  signal?: AbortSignal;
}

export interface ExportAudioResult {
  method: 'offline' | 'live-capture' | 'uade-raw' | 'engine-raw' | 'live-solo-capture';
  scope: AudioExportScope;
  format: AudioFormat;
  mimeType: string;
  /** Song and pattern scope. */
  blob?: Blob;
  durationSec?: number;
  /** Stems scope. */
  stems?: StemResult[];
}

export const AUDIO_MIME: Record<AudioFormat, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
};

interface RawSource { bytes: ArrayBuffer; filename: string; subsong: number }

/** The module file a raw render plays, from the UADE instrument or the stored original. */
async function rawSource(): Promise<RawSource | null> {
  const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
  const uadeInst = getUADEInstrument(useInstrumentStore.getState().instruments);
  if (uadeInst?.uade?.fileData) {
    return {
      bytes: uadeInst.uade.fileData,
      filename: uadeInst.uade.filename ?? 'module',
      subsong: uadeInst.uade.currentSubsong ?? 0,
    };
  }
  const { useFormatStore } = await import('@/stores/useFormatStore');
  const original = useFormatStore.getState().originalModuleData;
  if (original?.base64 && !['XM', 'IT', 'S3M'].includes(original.format)) { // UADE plays no PC module
    const bin = atob(original.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return {
      bytes: bytes.buffer,
      filename: original.sourceFile || `module.${original.format.toLowerCase()}`,
      subsong: 0,
    };
  }
  return null;
}

export const NO_RAW_RENDER = 'This song has no raw module sound: no module player plays all of it.';

/** How a raw render of the loaded song would be made; null when it cannot be. */
export async function rawRenderMethod(): Promise<'uade-raw' | 'engine-raw' | null> {
  if (await rawSource()) return 'uade-raw';
  const { hasRawEngineOutput } = await import('@/engine/replayer/NativeEngineRouting');
  return await hasRawEngineOutput() ? 'engine-raw' : null;
}

/** Record the engine's own output, with no channel taken out of it by an effect slot. */
async function captureRawEngine(options: Parameters<typeof captureLiveSong>[0]): Promise<AudioBuffer> {
  const { rawEngineOutput } = await import('@/engine/replayer/NativeEngineRouting');
  const rawTap = await rawEngineOutput();
  if (!rawTap) throw new Error(NO_RAW_RENDER);
  const { holdChannelIsolation } = await import('@/engine/tone/ChannelRoutedEffects');
  await holdChannelIsolation(true);
  try {
    return await captureLiveSong({ ...options, rawTap });
  } finally {
    await holdChannelIsolation(false);
  }
}

async function patternSeconds(patternIndex: number | undefined): Promise<number> {
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { useTransportStore } = await import('@/stores/useTransportStore');
  const tr = useTrackerStore.getState();
  const idx = patternIndex ?? tr.currentPatternIndex;
  const pattern = tr.patterns[idx];
  if (!pattern) throw new Error(`Pattern ${idx} not found`);
  return pattern.length * rowSeconds(useTransportStore.getState()) + 2;
}

export async function exportAudio(options: ExportAudioOptions = {}): Promise<ExportAudioResult> {
  const format = options.format ?? 'wav';
  const scope = options.scope ?? 'song';
  const kbps = options.kbps ?? 192;

  if (scope === 'stems') {
    const stemOptions = {
      durationSec: options.durationSec,
      maxDurationSec: options.maxDurationSec,
      format,
      kbps,
      onProgress: options.onStemProgress,
      signal: options.signal,
    };
    const stems = options.filename
      ? await downloadLiveCaptureStems(options.filename, stemOptions)
      : await exportLiveCaptureStems(stemOptions);
    return { method: stems[0].method, scope, format, mimeType: AUDIO_MIME[format], stems };
  }

  const src = options.raw ? await rawSource() : null;
  if (src) {
    options.onProgress?.(0);
    const raw = await renderUADEToWav(src.bytes, src.filename, src.subsong, options.onProgress);
    const byteRate = new DataView(await raw.slice(28, 32).arrayBuffer()).getUint32(0, true); // WAV header, bytes per second
    const blob = await tagAudioBlob(raw, 'wav', liveMetadataWithAutoDetails());
    options.signal?.throwIfAborted();
    maybeDownload(blob, options.filename, 'wav');
    return {
      method: 'uade-raw', scope, format: 'wav', mimeType: AUDIO_MIME.wav, blob,
      durationSec: +((raw.size - 44) / byteRate).toFixed(2),
    };
  }

  const patternIndex = scope === 'pattern' ? options.patternIndex ?? (await import('@/stores/useTrackerStore')).useTrackerStore.getState().currentPatternIndex : undefined;
  const durationSec = options.durationSec ?? (scope === 'pattern' ? await patternSeconds(patternIndex) : undefined);
  // Computed offline where the song can be: no dropout of a busy machine reaches the file. Else the guarded live take.
  let offline: AudioBuffer | null = null;
  if (!options.raw) {
    const songSec = durationSec ?? await estimateSongSeconds();
    offline = await renderSongOffline({
      unmuteAll: options.unmuteAll ?? true,
      patternIndex,
      seconds: options.maxDurationSec && options.maxDurationSec > 0 ? Math.min(songSec, options.maxDurationSec) : songSec,
      onProgress: options.onProgress, signal: options.signal,
    });
  }
  const buffer = offline ?? await (options.raw ? captureRawEngine : captureLiveSong)({
    durationSec: patternIndex === undefined ? durationSec : options.durationSec,
    patternIndex,
    maxDurationSec: options.maxDurationSec,
    unmuteAll: options.unmuteAll ?? true,
    onProgress: options.onProgress,
    signal: options.signal,
  });
  const blob = await tagAudioBlob(await encodeAudioBuffer(buffer, format, kbps), format, liveMetadataWithAutoDetails());
  options.signal?.throwIfAborted();
  maybeDownload(blob, options.filename, format);
  return {
    method: offline ? 'offline' : options.raw ? 'engine-raw' : 'live-capture', scope, format, mimeType: AUDIO_MIME[format], blob,
    durationSec: +(buffer.length / buffer.sampleRate).toFixed(2),
  };
}
