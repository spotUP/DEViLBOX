// The app's own start-up order (src/main.tsx): feeders first, then the synth and effect registries, which hold each
// synth's level trim. Without them a song renders too quiet.
import '@engine/audio/destinationFeeders';
import { enableMapSet } from 'immer';
import '@engine/registry/builtin';
import '@engine/registry/sdk';
import '@engine/registry/effects';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import * as Tone from 'tone';
import { SYNTH_REGISTRY } from '@engine/vstbridge/synth-registry';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import { getToneEngine } from '@engine/ToneEngine';
import { renderOffline } from '@engine/tone/lateSynths';
import { getTrackerReplayer } from '@engine/TrackerReplayer';
import { usePatternPlayback } from '@/hooks/audio/usePatternPlayback';
import { getSynthInfo } from '@/constants/synthCategories';
import { decompressProject } from '@/lib/projectCompression';
import { applySong } from '@/lib/song/applySong';
import { instrumentChannelUsage } from '@/lib/song/instrumentChannelUsage';
import { reopenSavedSong } from '@/lib/song/savedSong';
import { useAudioStore } from '@/stores/useAudioStore';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import type { SongRenderAsExport } from '@engine/dj/DJSongRender';
import type { OfflinePage } from './offlinePage';

enableMapSet();

const Playback = (): null => { usePatternPlayback(); return null; };

export async function renderSong(
  page: OfflinePage, file: File, seconds: number,
  { onProgress, onChunk, asExport }: {
    onProgress: (progress: number) => void; onChunk: (at: number, left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>) => void;
    asExport?: SongRenderAsExport;
  },
): Promise<{ left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> }> {
  renderOffline();
  const engine = getToneEngine();
  await engine.init();
  // Before the song, as in the app: its mixer levels land after the ones this hook derives from the patterns.
  createRoot(document.getElementById('root')!).render(createElement(Playback));
  const song = await reopenSavedSong(JSON.parse(decompressProject(await file.arrayBuffer())));
  const usage = instrumentChannelUsage(song.patterns);
  const played = song.instruments.filter((i) => usage.has(i.id));
  for (const { synthType } of played) {
    // An unknown synth would play as a plain sine-like one: refuse it by name.
    if (getSynthInfo(synthType).name === 'Unknown' && !(await SynthRegistry.ensure(synthType)) && !SYNTH_REGISTRY.has(synthType)) {
      throw new Error(`The synth "${synthType}" is missing`);
    }
  }
  // What the tracker would tell its user (a synth that did not start) refuses the render.
  let refusal: string | null = null;
  useNotificationStore.subscribe((state) => { refusal ??= state.notifications.find((n) => n.type === 'error')?.message ?? null; });
  await applySong({ ...song, engine: { ...song.engine, projectDocument: true } }, 'project');
  // The listener's own fader, mute and Master FX switch belong to the tracker, not to the record.
  // An export keeps the Master FX switch as its owner has it, and plays every channel when asked to.
  useAudioStore.setState({ masterEffectsBypassed: asExport?.masterEffectsBypassed ?? false });
  const solo = asExport?.soloChannel;
  if (asExport?.unmuteAll || solo !== undefined) {
    useMixerStore.getState().channels.forEach((channel, i) => {
      if (channel.muted) useMixerStore.getState().setChannelMute(i, false);
      if (channel.soloed) useMixerStore.getState().setChannelSolo(i, false);
    });
    if (solo !== undefined) useMixerStore.getState().setChannelSolo(solo, true);
  }
  if (asExport?.patternIndex !== undefined) useTrackerStore.getState().setPatternOrder([asExport.patternIndex]);
  engine.setMasterVolume(0);
  engine.setMasterMute(false);

  const transport = useTransportStore.getState();
  transport.setIsLooping(false);
  await transport.play({ countIn: false });
  const replayer = getTrackerReplayer();
  for (let waited = 0; !replayer.isPlaying(); waited += 20) {
    if (waited > 200000) throw new Error('The song did not start');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  if (refusal) throw new Error(refusal);
  if (!replayer.isSuppressNotes) {
    const silent = played.find((i) => i.synthType === 'Sampler' && !i.sample?.audioBuffer
      && (i.parameters?.sampleUrl || i.sample?.url) && !engine.getDecodedBuffer(i.id));
    if (silent) throw new Error(`The sample "${silent.name}" is missing`);
  }
  const tone = Tone.getContext() as Tone.Context;
  tone.clockSource = 'offline';
  const first = replayer.getStateAtTime(tone.now() + 0.1, true) as { time?: number } | null;
  const start = first?.time ?? tone.now() + 0.02;

  const rate = page.context.sampleRate;
  const from = Math.round(start * rate);
  const to = from + Math.round(seconds * rate);
  const total = page.context.length / rate;
  let reported = 0;
  // About a second of the song per message, from its first row on.
  let left = new Float32Array(rate + rate / 10);
  let right = new Float32Array(left.length);
  let sent = 0;
  let held = 0;
  let heard = 0;
  const buffer = await page.render((t, l, r) => {
    const skip = Math.min(l.length, Math.max(0, from - heard));
    heard += l.length;
    left.set(l.subarray(skip), held);
    right.set(r.subarray(skip), held);
    held += l.length - skip;
    if (held >= rate) {
      onChunk(sent, left.slice(0, held), right.slice(0, held));
      sent += held;
      held = 0;
    }
    tone.emit('tick');
    if (refusal) throw new Error(refusal);
    if (t - reported >= total / 50) { reported = t; onProgress(t / total); }
  });
  left = buffer.getChannelData(0).slice(from, to);
  right = buffer.getChannelData(1).slice(from, to);
  // A channel without notes is a silent stem, not a fault.
  if (solo === undefined && !left.some(Boolean) && !right.some(Boolean)) throw new Error('The song rendered silent');
  return { left, right };
}
