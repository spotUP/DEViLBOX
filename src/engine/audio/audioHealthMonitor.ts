/**
 * The app notices its own silence and its own overload, and says so.
 *
 * Until 2026-12-21 both faults were visible only to someone who ran an MCP read
 * at the right moment. This asks once per second, for the whole session:
 *
 *  - were audible notes sent, and did no sound follow (playbackSilenceWatchdog)?
 *  - does the audio thread fail to render in real time (audioOverload)?
 *
 * It reports and never repairs. Sound is judged by the signalPresence tap on
 * Tone's output. That tap cannot see a node connected straight to a destination
 * or a second AudioContext, so before a fault is called every destination
 * feeder is measured with a temporary probe.
 */
import { useAudioStore } from '@stores/useAudioStore';
import { useDJStore } from '@stores/useDJStore';
import { useEditorStore } from '@stores/useEditorStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useMixerStore } from '@stores/useMixerStore';
import { notify, useNotificationStore } from '@stores/useNotificationStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import type { TrackerCell } from '@typedefs/tracker';
import { OverloadWindow } from '@/lib/audio/audioOverload';
import { SILENCE_GRACE_SEC, SilenceClock, judgeUnansweredNotes } from '@/lib/audio/playbackSilenceWatchdog';
import { isChannelSilenced } from '@/lib/tracker/channelDim';
import { withGroupMutes } from '@/lib/mixer/mixerRouting';
import { getNoteTriggerLog } from '../debug/noteTriggerLog';
import { createFinalOutputProbe, destinationFeeders, type FinalOutputProbe } from './destinationFeeders';
import { PlaybackSilenceReader, playbackStatsOf, readEngineRender, type TransportReading } from './playbackSilenceReader';
import { isSignalWatched, isSounding } from './signalPresence';

const TICK_MS = 1000;
/** A longer gap is a sleeping machine or a throttled tab: nothing was observed in it. */
const MAX_TICK_GAP_MS = 3000;
/** Lowest setting of the master and instrument volume controls, in dB. */
const VOLUME_OFF_DB = -60;
/** -80 dBFS, the level at which signalPresence calls the output sounding. */
const FEEDER_SOUND_RMS = 1e-4;
/** Longest analyser window, so the once-per-second read covers most of the second. */
const FEEDER_FFT_SIZE = 32768;

type Incident = 'suspended' | 'overload' | 'playback' | 'keyboard';

const MESSAGES: Record<Exclude<Incident, 'playback'>, string> = {
  suspended: 'No sound: the browser has paused audio. Click anywhere in the page, then play again.',
  overload: 'The sound may break up: the computer cannot calculate the audio in time. Stop some instruments or effects, or close other heavy programs and tabs.',
  keyboard: 'No sound: you played a note, but nothing reached the output. Check the volume and effects of the instrument, or select another instrument.',
};

async function playbackMessage(): Promise<string> {
  const render = await readEngineRender();
  let cause = 'no sound reaches the output';
  if (render.source === 'libopenmpt-worklet') {
    cause = render.lastRenderRms > 0
      ? 'the sound is lost between the song engine and the output'
      : 'the song engine produces no sound';
  }
  return `No sound: the song sends notes, but ${cause}. Stop, then play again.`;
}

function instrumentCanSound(id: number): boolean {
  const inst = useInstrumentStore.getState().instruments.find((i) => i.id === id);
  if (!inst || inst.volume <= VOLUME_OFF_DB) return false;
  // These sound in a separate program, which no node in this page can hear.
  if (inst.synthType === 'Kontakt' || inst.synthType === 'AUPlugin') return false;
  if (inst.synthType === 'Sampler' || inst.synthType === 'Player') {
    return Boolean(inst.sample?.url || inst.sample?.multiMap);
  }
  return true;
}

function channelCanSound(index: number): boolean {
  const { channels, groups, isSoloing } = useMixerStore.getState();
  const ch = withGroupMutes(channels, groups)[index];
  return !ch || (ch.volume > 0 && !isChannelSilenced(ch.muted, ch.soloed, isSoloing));
}

function cellCanSound(cell: TrackerCell | undefined): boolean {
  if (!cell || cell.note < 1 || cell.note > 96) return false;
  if (cell.volume === 0x10 || (cell.effTyp === 0xc && cell.eff === 0)) return false; // starts at volume 0
  return instrumentCanSound(cell.instrument);
}

/** Every connection to a live destination, whichever AudioContext it is on. */
function probeFeeders(): FinalOutputProbe[] {
  return destinationFeeders()
    .filter(({ destination }) => !('startRendering' in destination.context)) // offline renders are not heard
    .map(({ destination, nodes }) => createFinalOutputProbe(destination.context, nodes, FEEDER_FFT_SIZE));
}

export class AudioHealthMonitor {
  private readonly ctx: AudioContext;
  private readonly reader = new PlaybackSilenceReader();
  private readonly unanswered = new SilenceClock();
  private readonly overload = new OverloadWindow();
  private readonly clockLag = new OverloadWindow();
  private notePending = false;
  private wasPlaying = false;
  private lastTickMs: number;
  private lastPlayed: { pattern: number; row: number } | null = null;
  private probes: FinalOutputProbe[] | null = null;
  private incident: { kind: Incident; notificationId: string | null } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(ctx: AudioContext, nowMs = performance.now()) {
    this.ctx = ctx;
    this.lastTickMs = nowMs;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  start(): void {
    this.timer ??= setInterval(() => {
      this.tick().catch((e) => {
        console.warn('[audioHealthMonitor] stopped:', e);
        this.stop();
      });
    }, TICK_MS);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.forgetNotes();
    void this.setIncident(null);
  }

  async tick(nowMs = performance.now()): Promise<void> {
    const sinceMs = this.lastTickMs;
    this.lastTickMs = nowMs;
    const transport = this.reader.readTransport();
    const transportChanged = transport.isPlaying !== this.wasPlaying;
    this.wasPlaying = transport.isPlaying;
    const gap = nowMs - sinceMs > MAX_TICK_GAP_MS;
    if (gap) this.resetOverload();

    // Always read, so the position is current when judging resumes.
    if (transportChanged) this.lastPlayed = null;
    const noteSent = this.noteSentSince(sinceMs, transport);

    const overloaded = this.observeOverload(nowMs);
    let silence: Incident | null = null;
    // A note sent just before stop may never have been due: start over instead.
    if (gap || transportChanged) this.forgetNotes();
    else silence = this.observeNotes(nowMs, transport, noteSent);

    await this.setIncident(silence === 'suspended' ? silence : overloaded ? 'overload' : silence);
  }

  private observeOverload(nowMs: number): boolean {
    if (this.ctx.state !== 'running' || document.visibilityState !== 'visible') {
      this.resetOverload();
      return false;
    }
    const nowSec = nowMs / 1000;
    const stats = playbackStatsOf(this.ctx);
    // A render that never returns freezes the clock and the statistics with it.
    const clockBehind = this.clockLag.observe(nowSec, nowSec - this.ctx.currentTime);
    const underrun = stats !== undefined && this.overload.observe(nowSec, stats.underrunDuration);
    return clockBehind || underrun;
  }

  private resetOverload(): void {
    this.overload.reset();
    this.clockLag.reset();
  }

  /** Which silence fault holds now, if any. */
  private observeNotes(nowMs: number, transport: TransportReading, noteSent: boolean): Incident | null {
    const { masterVolume } = useAudioStore.getState();
    if (transport.masterMuted || masterVolume <= VOLUME_OFF_DB || useDJStore.getState().djModeActive) {
      this.forgetNotes();
      return null;
    }

    const suspended = this.ctx.state !== 'running';
    // Without a listening tap silence is not known, so it is not claimed.
    if (!suspended && (!isSignalWatched() || isSounding())) {
      this.forgetNotes();
      return null;
    }
    // A paused context can also hold the transport on its row: play itself asked for sound.
    if (noteSent || (suspended && transport.isPlaying)) this.notePending = true;
    if (!this.notePending) return null;

    const unansweredForSec = this.unanswered.observe(nowMs, true);
    const current = this.incident?.kind ?? null;
    if (unansweredForSec >= SILENCE_GRACE_SEC / 2 && current !== 'keyboard') {
      this.probes ??= probeFeeders();
      if (this.probes.some((p) => p.read().feederRms.some((r) => r > FEEDER_SOUND_RMS))) {
        this.forgetNotes();
        return null;
      }
    }

    const verdict = judgeUnansweredNotes({
      isPlaying: transport.isPlaying,
      rowsAdvancing: suspended || transport.rowsAdvancing,
      unansweredForSec,
      masterMuted: transport.masterMuted,
    });
    if (verdict.kind === 'stalled') {
      if (suspended) return 'suspended';
      if (transport.isPlaying) return 'playback';
      this.disposeProbes(); // the warning may stay until the next note: leave no nodes behind it
      return 'keyboard';
    }
    // One tick without a new row is a slow song: neither raise nor clear.
    return verdict.kind === 'expected' && current !== 'overload' ? current : null;
  }

  private noteSentSince(sinceMs: number, transport: TransportReading): boolean {
    const logged = getNoteTriggerLog().some((e) =>
      e.t > sinceMs && instrumentCanSound(e.instrumentId) && (e.channel === null || channelCanSound(e.channel)));
    // Replayers that play inside a worklet log no notes: read them off the grid.
    return this.gridNotePlayed(transport) || logged;
  }

  private gridNotePlayed({ isPlaying, currentRow }: TransportReading): boolean {
    // With the cursor locked to the order, the store does not name the playing pattern.
    if (!isPlaying || useEditorStore.getState().lockCursorToOrder) {
      this.lastPlayed = null;
      return false;
    }
    const { patterns, currentPatternIndex } = useTrackerStore.getState();
    const last = this.lastPlayed;
    this.lastPlayed = { pattern: currentPatternIndex, row: currentRow };
    const played = (pattern: number, from: number, to: number): boolean =>
      (patterns[pattern]?.channels ?? []).some((ch, i) =>
        channelCanSound(i) && ch.rows.slice(from, to).some(cellCanSound));

    if (!last) return played(currentPatternIndex, currentRow, currentRow + 1);
    if (last.pattern === currentPatternIndex && currentRow >= last.row) {
      return played(currentPatternIndex, last.row + 1, currentRow + 1);
    }
    return played(currentPatternIndex, 0, currentRow + 1);
  }

  private forgetNotes(): void {
    this.notePending = false;
    this.unanswered.reset();
    this.disposeProbes();
  }

  private disposeProbes(): void {
    this.probes?.forEach((p) => p.dispose());
    this.probes = null;
  }

  /** One warning per incident; it leaves the screen when the fault is over. */
  private async setIncident(kind: Incident | null): Promise<void> {
    if (kind === (this.incident?.kind ?? null)) return;
    const shown = this.incident?.notificationId;
    if (shown) useNotificationStore.getState().removeNotification(shown);
    if (!kind) {
      this.incident = null;
      return;
    }
    const incident: { kind: Incident; notificationId: string | null } = { kind, notificationId: null };
    this.incident = incident;
    const message = kind === 'playback' ? await playbackMessage() : MESSAGES[kind];
    // The fault may have ended while the engine was asked.
    if (this.incident === incident) incident.notificationId = notify.warning(message, 0);
  }
}

let monitor: AudioHealthMonitor | null = null;

/** Called once by the ToneEngine singleton; a second call replaces the first monitor. */
export function startAudioHealthMonitor(ctx: AudioContext): void {
  monitor?.stop();
  monitor = new AudioHealthMonitor(ctx);
  monitor.start();
}

export function isAudioHealthMonitorRunning(): boolean {
  return monitor?.running ?? false;
}
