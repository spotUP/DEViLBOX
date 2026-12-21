/**
 * What the app knows about its own sound right now: transport, master mute, and
 * the best available account of what the engine renders. Shared by the
 * get_playback_silence MCP read and the always-on audioHealthMonitor.
 *
 * Each poller owns an instance: the silence clock and the row comparison are
 * relative to that poller's previous read.
 */
import { useTransportStore } from '@stores/useTransportStore';
import { useAudioStore } from '@stores/useAudioStore';
import { SilenceClock } from '@/lib/audio/playbackSilenceWatchdog';

/** AudioContext.playbackStats (Chrome); not in lib.dom yet. */
export interface AudioPlaybackStats {
  underrunDuration: number;
  underrunEvents: number;
  totalDuration: number;
  averageLatency: number;
  maximumLatency: number;
}

export function playbackStatsOf(ctx: BaseAudioContext): AudioPlaybackStats | undefined {
  return (ctx as unknown as { playbackStats?: AudioPlaybackStats }).playbackStats;
}

export interface EngineRender {
  diagAvailable: boolean;
  /** Where lastRenderRms came from: the worklet knows more than the meter. */
  source: 'none' | 'libopenmpt-worklet' | 'master-meter';
  lastRenderRms: number;
  silentReason: string | null;
}

/** What the playing engine renders: its own worklet report, else the master meter. */
export async function readEngineRender(): Promise<EngineRender> {
  try {
    const { LibopenmptEngine } = await import('../libopenmpt/LibopenmptEngine');
    if (LibopenmptEngine.hasInstance()) {
      const diag = await LibopenmptEngine.getInstance().getWorkletDiag();
      if (diag) {
        return {
          diagAvailable: true,
          source: 'libopenmpt-worklet',
          lastRenderRms: typeof diag.lastRenderRms === 'number' ? diag.lastRenderRms : 0,
          silentReason: typeof diag.silentReason === 'string' ? diag.silentReason : null,
        };
      }
    }
  } catch { /* engine module not loaded */ }

  // Fall back to the master meter for every engine that is NOT libopenmpt.
  //
  // The worklet diag only exists for libopenmpt, so this read answered
  // `diagAvailable: false` and judged nothing for Hively/AHX, UADE, Furnace and
  // the rest, which is precisely the class of song reported as going silent
  // (`jennipha.ahx`, 2026-09-21).
  //
  // The master meter is a weaker signal: it measures what reached the output,
  // so it cannot say WHERE the audio was lost the way `silentReason` can.
  try {
    const { AudioDataBus } = await import('../vj/AudioDataBus');
    const bus = AudioDataBus.getShared();
    bus.update();
    const frame = bus.getFrame();
    if (typeof frame.rms === 'number') {
      return { diagAvailable: true, source: 'master-meter', lastRenderRms: frame.rms, silentReason: null };
    }
  } catch { /* no audio graph yet */ }
  return { diagAvailable: false, source: 'none', lastRenderRms: 0, silentReason: null };
}

export interface TransportReading {
  isPlaying: boolean;
  currentRow: number;
  currentGlobalRow: number;
  /** Did the row move since this reader's previous read? True on the first one. */
  rowsAdvancing: boolean;
  masterMuted: boolean;
}

export class PlaybackSilenceReader {
  private readonly clock = new SilenceClock();
  private lastRow: { global: number; row: number } | null = null;

  /** The store half: cheap enough for every tick. */
  readTransport(): TransportReading {
    const { isPlaying, currentRow, currentGlobalRow } = useTransportStore.getState();
    const prev = this.lastRow;
    this.lastRow = { global: currentGlobalRow, row: currentRow };
    return {
      isPlaying,
      currentRow,
      currentGlobalRow,
      // First read has nothing to compare against; do not call a stall on it.
      rowsAdvancing: !prev || prev.global !== currentGlobalRow || prev.row !== currentRow,
      masterMuted: useAudioStore.getState().masterMuted,
    };
  }

  /** Transport plus what the engine renders, and for how long that has been silence. */
  async read(): Promise<TransportReading & EngineRender & { silentForSec: number }> {
    const render = await readEngineRender();
    const transport = this.readTransport();
    // Without an answer there is nothing to judge: treat it as audible rather
    // than invent a fault out of a missing measurement.
    const silentNow = render.diagAvailable && transport.isPlaying && render.lastRenderRms <= 0;
    return { ...transport, ...render, silentForSec: this.clock.observe(Date.now(), silentNow) };
  }
}
