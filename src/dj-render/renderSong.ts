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
import { getTrackerReplayer } from '@engine/TrackerReplayer';
import { usePatternPlayback } from '@/hooks/audio/usePatternPlayback';
import { getSynthInfo } from '@/constants/synthCategories';
import { decompressProject } from '@/lib/projectCompression';
import { applySong } from '@/lib/song/applySong';
import { instrumentChannelUsage } from '@/lib/song/instrumentChannelUsage';
import { savedSongToApply } from '@/lib/song/savedSong';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { useTransportStore } from '@/stores/useTransportStore';
import type { OfflinePage } from './offlinePage';

enableMapSet();

const Playback = (): null => { usePatternPlayback(); return null; };

export async function renderSong(
  page: OfflinePage, file: File, seconds: number, onProgress: (progress: number) => void,
): Promise<{ left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> }> {
  const engine = getToneEngine();
  await engine.init();
  // Before the song, as in the app: its mixer levels land after the ones this hook derives from the patterns.
  createRoot(document.getElementById('root')!).render(createElement(Playback));
  const song = savedSongToApply(JSON.parse(decompressProject(await file.arrayBuffer())));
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
  // The listener's own fader and mute belong to the tracker, not to the record.
  engine.setMasterVolume(0);
  engine.setMasterMute(false);

  const transport = useTransportStore.getState();
  transport.setIsLooping(false);
  await transport.play({ countIn: false });
  const replayer = getTrackerReplayer();
  for (let waited = 0; !replayer.isPlaying(); waited += 20) {
    if (waited > 30000) throw new Error('The song did not start');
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

  const total = page.context.length / page.context.sampleRate;
  let reported = 0;
  const buffer = await page.render((t) => {
    tone.emit('tick');
    if (refusal) throw new Error(refusal);
    if (t - reported >= total / 50) { reported = t; onProgress(t / total); }
  });
  const from = Math.round(start * buffer.sampleRate);
  const to = from + Math.round(seconds * buffer.sampleRate);
  const left = buffer.getChannelData(0).slice(from, to);
  const right = buffer.getChannelData(1).slice(from, to);
  if (!left.some(Boolean) && !right.some(Boolean)) throw new Error('The song rendered silent');
  return { left, right };
}
