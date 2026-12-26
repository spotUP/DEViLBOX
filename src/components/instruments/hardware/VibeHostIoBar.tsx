/**
 * VibeHostIoBar.tsx - the VIBE FM's audio input and media, shown only when the loaded firmware asks for them
 * (design: thoughts/shared/research/vibe-host-request-design-2026-12-17.md).
 * - Audio input (vibe_host_request AUDIO_INPUT: sampler, vox, valve...): a source for IN 1 / IN 2 - Off, Microphone
 *   (getUserMedia only when picked, so the permission prompt comes on first use), an audio file looped, or a tracker
 *   channel's output. A level meter shows what reaches the firmware.
 * - Media (vibe_media_sources: player...): "Load audio files" puts files in the firmware's "files" source; the firmware
 *   reads and decodes the bytes itself. The firmware's own "add" row (vibe_media_add) opens the same picker.
 */
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as Tone from 'tone';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { getToneEngine } from '../../../engine/ToneEngine';
import { holdMasterAwake } from '@engine/audio/masterIdle';
import { getAudioInputManager } from '@/engine/AudioInputManager';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { VibeHostSynth, type VibeHostRequests } from '@/engine/vibe/VibeHostSynth';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { notify } from '@stores/useNotificationStore';

const NONE: VibeHostRequests = { audioInput: false, media: false, mediaAddSeq: 0 };
const noop = () => () => {};

/** Connects one input source to the firmware's input; returns the undo. */
async function connectSource(source: string, synth: VibeHostSynth, file: File | null): Promise<() => void> {
  if (source === 'mic') {
    const mgr = getAudioInputManager();
    if (!(await mgr.selectDevice())) throw new Error('Microphone not available');
    const node = mgr.getInputNode();
    node.connect(synth.input);
    return () => { try { node.disconnect(synth.input); } catch { /* gone */ } mgr.disconnect(); };
  }
  if (source === 'file' && file) {
    const ctx = getDevilboxAudioContext();
    const player = ctx.createBufferSource();
    player.buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    player.loop = true;
    player.connect(synth.input);
    player.start();
    return () => { player.stop(); player.disconnect(); };
  }
  if (source.startsWith('ch')) {
    const ch = getToneEngine().getChannelOutputByIndex(Number(source.slice(2)))?.channel;
    if (!ch) throw new Error('Channel output not found');
    Tone.connect(ch, synth.input);
    return () => { try { Tone.disconnect(ch, synth.input); } catch { /* gone */ } };
  }
  return () => {};
}

export const VibeHostIoBar: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const [synth, setSynth] = useState<VibeHostSynth | null>(null);
  const requests = useSyncExternalStore(
    synth ? (l) => synth.onRequestsChange(l) : noop,
    () => synth?.requests ?? NONE,
  );
  const channels = useTrackerStore((s) => s.patterns[s.currentPatternIndex]?.channels.length ?? 0);
  const [source, setSource] = useState('off');
  const [inputFile, setInputFile] = useState<File | null>(null);
  const [level, setLevel] = useState(0);
  const mediaRef = useRef<HTMLInputElement>(null);
  const inputFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument || typeof AudioContext === 'undefined') return;
    const engine = getToneEngine();
    let live = true;
    void engine.ensureInstrumentReady(instrument).then(() => {
      const s = engine.instruments.get(engine.getInstrumentKey(instrument.id, -1));
      if (live && s instanceof VibeHostSynth) setSynth(s);
    });
    return () => { live = false; };
  }, [instrumentId]);

  // the source stays connected while the bar is open and the firmware still wants input
  useEffect(() => {
    if (!synth || !requests.audioInput || source === 'off') return;
    let undo: (() => void) | null = null, live = true;
    // someone may speak into the microphone after a silence, and that calls nothing here
    const hold = `vibe-input-${instrumentId}`;
    holdMasterAwake(hold, true);
    connectSource(source, synth, inputFile).then(
      (u) => { if (live) undo = u; else u(); },
      (e: unknown) => { notify.error(e instanceof Error ? e.message : String(e)); setSource('off'); },
    );
    return () => { live = false; undo?.(); holdMasterAwake(hold, false); };
  }, [synth, requests.audioInput, source, inputFile, instrumentId]);

  // level meter on the firmware's input
  useEffect(() => {
    if (!synth || !requests.audioInput) return;
    const an = getDevilboxAudioContext().createAnalyser();
    an.fftSize = 512;
    synth.input.connect(an);
    const buf = new Float32Array(an.fftSize);
    let raf = 0;
    const tick = () => {
      an.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      setLevel((p) => (Math.abs(p - peak) > 0.01 ? peak : p));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); synth.input.disconnect(an); };
  }, [synth, requests.audioInput]);

  // the firmware's own "add" row asks for files
  useEffect(() => { if (requests.mediaAddSeq > 0) mediaRef.current?.click(); }, [requests.mediaAddSeq]);

  if (!synth || (!requests.audioInput && !requests.media)) return null;

  const loadMedia = async (files: FileList | null) => {
    if (!files?.length) return;
    synth.addMediaFiles(await Promise.all([...files].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
    notify.success(`${files.length} file${files.length > 1 ? 's' : ''} loaded into the firmware`);
  };
  const options = [
    { value: 'off', label: 'Off' },
    { value: 'mic', label: 'Microphone' },
    { value: 'file', label: inputFile ? `Audio file: ${inputFile.name}` : 'Audio file (loop)' },
    ...Array.from({ length: channels }, (_, i) => ({ value: `ch${i}`, label: `Tracker channel ${i + 1}` })),
  ];

  return (
    <div className="flex items-center gap-3 px-2 py-1.5 bg-dark-bgSecondary border border-dark-border rounded text-[11px] text-text-secondary">
      {requests.audioInput && (
        <>
          <span className="text-[10px]">Audio input</span>
          <CustomSelect
            value={source}
            options={options}
            onChange={(v) => { if (v === 'file' && !inputFile) inputFileRef.current?.click(); else setSource(v); }}
            className="min-w-[160px]"
          />
          {source === 'file' && <Button variant="ghost" size="sm" onClick={() => inputFileRef.current?.click()}>Change file</Button>}
          <div className="w-24 h-1.5 bg-dark-bgTertiary rounded overflow-hidden" title="Input level">
            <div className="h-full bg-accent-success" style={{ width: `${Math.min(100, level * 100)}%` }} />
          </div>
          <input ref={inputFileRef} type="file" accept="audio/*" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) { setInputFile(f); setSource('file'); } e.target.value = ''; }} />
        </>
      )}
      {requests.media && (
        <>
          <Button variant="default" size="sm" onClick={() => mediaRef.current?.click()}>Load audio files</Button>
          <input ref={mediaRef} type="file" accept="audio/*,.mp3,.wav" multiple className="hidden"
            onChange={(e) => { void loadMedia(e.target.files); e.target.value = ''; }} />
        </>
      )}
    </div>
  );
};
