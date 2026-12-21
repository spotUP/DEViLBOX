/**
 * MaxTraxControls.tsx — Maximized instrument editor for MaxTrax (MXTX) sample patches.
 *
 * Exposes EVERY DiskSample field (from driver.i:329) and maps to PatchData fields (driver.i:87):
 *
 *   DiskSample +0  u16 Number         → patch_Number (self-identifying patch number)
 *   DiskSample +2  i16 Tune           → patch_Tune   (sample tuning, signed)
 *   DiskSample +4  u16 Volume         → patch_Volume (sample volume 0-64)
 *   DiskSample +6  u16 Octaves        (number of octave levels stored in PCM bank)
 *   DiskSample +8  u32 AttackLength   → samp_AttackSize (first-octave attack PCM bytes)
 *   DiskSample +12 u32 SustainLength  → samp_SustainSize (first-octave sustain PCM bytes)
 *   DiskSample +16 u16 AttackCount    → patch_AttackCount (number of attack envelope segments)
 *   DiskSample +18 u16 ReleaseCount   → patch_ReleaseCount (number of release envelope segments)
 *   Then: (AttackCount + ReleaseCount) × EnvelopeData { u16 Duration, u16 Volume }
 *
 * Live-audio: edits are store-authoritative AND hot-update the running WASM
 * replayer in place. Scalars (Tune/Volume) write directly into the _patch
 * struct (Tune is live on sustained notes); structural edits (Number, Octaves,
 * Attack/Sustain lengths, envelope add/remove/edit) rebuild the patch's
 * in-memory buffers from the fresh tailRaw slice, taking effect on the next
 * note-on. No reload.
 *
 * configRef pattern: sampleRef mirrors the decoded sample and is read inside callbacks.
 */

import React, { useRef, useEffect, useMemo } from 'react';
import { useFormatStore } from '@/stores/useFormatStore';
import {
  decodeMaxTraxSamples,
  extractSampleDsampleSlice,
} from '@/lib/import/formats/maxtrax/maxtraxFormat';
import { MaxTraxEngine } from '@/engine/maxtrax/MaxTraxEngine';
import { Button } from '@/components/ui/Button';

import { clearPlot, plotGrid, plotInk } from '@components/visualization/plotDisplay';
// ─── Waveform canvas ──────────────────────────────────────────────────────────

const WAVEFORM_HEIGHT = 72;
const WAVEFORM_COLOR = '#4fc3f7'; // decorative accent — light-blue trace like oscilloscope

const WaveformCanvas: React.FC<{ pcm: Uint8Array }> = ({ pcm }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cvs = ref.current;
    if (!cvs) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cvs.clientWidth || 208;
    const h = WAVEFORM_HEIGHT;
    cvs.width = Math.round(w * dpr);
    cvs.height = Math.round(h * dpr);
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    clearPlot(ctx, w, h, 'transparent'); // marks the canvas as a display window under a 303 look
    // Zero line
    ctx.strokeStyle = plotGrid('rgba(128,128,160,0.22)');
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    if (pcm.length > 1) {
      ctx.strokeStyle = plotInk(WAVEFORM_COLOR);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i < Math.min(pcm.length, w * 2); i++) {
        // pcm is raw signed 8-bit stored as unsigned byte
        const sample = (pcm[i] > 127 ? pcm[i] - 256 : pcm[i]) / 128;
        const x = (i / (pcm.length - 1)) * w;
        const y = (1 - (sample + 1) / 2) * (h - 2) + 1;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }, [pcm]);

  return (
    <canvas
      ref={ref}
      className="w-full"
      style={{ height: WAVEFORM_HEIGHT, display: 'block' }}
    />
  );
};

// ─── Props ────────────────────────────────────────────────────────────────────

export interface MaxTraxControlsProps {
  sampleIndex: number;
}

// ─── Component ────────────────────────────────────────────────────────────────

export const MaxTraxControls: React.FC<MaxTraxControlsProps> = ({ sampleIndex }) => {
  const maxTraxData = useFormatStore(s => s.maxTraxData);
  const maxTraxRev = useFormatStore(s => s.maxTraxRev);
  const mutateMaxTraxSample = useFormatStore(s => s.mutateMaxTraxSample);

  // Re-decode only when the data or a sample mutation (rev bump) changes it — the
  // maxTraxRev dependency forces re-decode on every edit while skipping unrelated
  // re-renders (e.g. envelope-input typing that only touches local component state).
  const samples = useMemo(
    () => (maxTraxData ? decodeMaxTraxSamples(maxTraxData) : []),
    [maxTraxData, maxTraxRev],
  );
  const sample = samples[sampleIndex] ?? null;

  // configRef: callbacks read sampleRef.current, not a stale closure over `sample`.
  const sampleRef = useRef(sample);
  useEffect(() => { sampleRef.current = sample; }, [sample]);

  // Live-audio capability: the engine now exposes setSampleParam/reloadSample.
  const canLiveEdit =
    MaxTraxEngine.hasInstance() &&
    typeof (MaxTraxEngine.getInstance() as unknown as Record<string, unknown>).setSampleParam === 'function';

  // ── Field mutators ──────────────────────────────────────────────────────────

  // Tier-2: rebuild the patch in the running WASM from the fresh (post-mutation)
  // tailRaw slice. Keyed by the slice header's Number (@0) so a Number edit
  // relocates the patch to its new slot.
  const applyStructural = () => {
    if (!canLiveEdit) return;
    const data = useFormatStore.getState().maxTraxData;
    if (!data) return;
    const slice = extractSampleDsampleSlice(data, sampleIndex);
    if (!slice) return;
    const patchNumber = new DataView(slice.buffer, slice.byteOffset, slice.byteLength).getUint16(0);
    MaxTraxEngine.getInstance().reloadSample(patchNumber, slice);
  };

  const setField = (field: 'number' | 'tune' | 'volume' | 'octaves' | 'attackLen' | 'sustainLen', value: number) => {
    mutateMaxTraxSample(sampleIndex, { kind: 'field', field, value });
    if (!canLiveEdit) return;
    if (field === 'tune' || field === 'volume') {
      // Tier-1 scalar fast-path — direct WRITE16 into _patch.
      MaxTraxEngine.getInstance().setSampleParam(sampleRef.current?.number ?? 0, field, value);
    } else {
      // Number/Octaves/Attack+Sustain lengths are structural → full patch rebuild.
      applyStructural();
    }
  };

  const setEnvField = (side: 'attack' | 'release', pointIndex: number, field: 'duration' | 'volume', value: number) => {
    mutateMaxTraxSample(sampleIndex, { kind: 'envField', side, pointIndex, field, value });
    applyStructural();
  };

  const addEnvPoint = (side: 'attack' | 'release') => {
    mutateMaxTraxSample(sampleIndex, { kind: 'addEnvPoint', side, duration: 100, volume: 64 });
    applyStructural();
  };

  const removeEnvPoint = (side: 'attack' | 'release', pointIndex: number) => {
    mutateMaxTraxSample(sampleIndex, { kind: 'removeEnvPoint', side, pointIndex });
    applyStructural();
  };

  // ── Empty state ─────────────────────────────────────────────────────────────

  if (!sample) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-[10px] font-mono px-2">
        {maxTraxData ? 'No sample at this index.' : 'No MaxTrax file loaded.'}
      </div>
    );
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col gap-0 overflow-y-auto h-full bg-dark-bgSecondary">

      {/* Waveform (first octave PCM) */}
      <div className="px-2 pt-2 pb-1 border-b border-dark-border">
        <span className="text-[9px] font-mono text-text-muted uppercase tracking-wide">Waveform (First Octave)</span>
        <WaveformCanvas pcm={sample.pcm} />
      </div>

      {/* Header fields */}
      <div className="px-2 pt-2 pb-1 border-b border-dark-border">
        <span className="text-[9px] font-mono text-text-muted uppercase tracking-wide">Patch</span>

        <div className="flex flex-col gap-1 mt-1">

          {/* Number */}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-text-secondary">Number</span>
            <input
              type="number"
              min={0}
              max={63}
              value={sample.number}
              onChange={e => setField('number', Number(e.target.value))}
              className="w-14 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
            />
          </div>

          {/* Tune */}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-text-secondary">Tune</span>
            <input
              type="number"
              min={-32768}
              max={32767}
              value={sample.tune}
              onChange={e => setField('tune', Number(e.target.value))}
              className="w-14 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
            />
          </div>

          {/* Volume */}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-text-secondary">Volume</span>
            <input
              type="number"
              min={0}
              max={64}
              value={sample.volume}
              onChange={e => setField('volume', Number(e.target.value))}
              className="w-14 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
            />
          </div>

          {/* Octaves */}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-text-secondary">Octaves</span>
            <input
              type="number"
              min={0}
              max={8}
              value={sample.octaves}
              onChange={e => setField('octaves', Number(e.target.value))}
              className="w-14 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
            />
          </div>

        </div>
      </div>

      {/* PCM lengths */}
      <div className="px-2 pt-2 pb-1 border-b border-dark-border">
        <span className="text-[9px] font-mono text-text-muted uppercase tracking-wide">PCM Lengths (bytes)</span>

        <div className="flex flex-col gap-1 mt-1">

          {/* Attack Length */}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-text-secondary">Attack Length</span>
            <input
              type="number"
              min={0}
              max={0xffffffff}
              value={sample.attackLen}
              onChange={e => setField('attackLen', Math.max(0, Number(e.target.value)))}
              className="w-16 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
            />
          </div>

          {/* Sustain Length */}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-text-secondary">Sustain Length</span>
            <input
              type="number"
              min={0}
              max={0xffffffff}
              value={sample.sustainLen}
              onChange={e => setField('sustainLen', Math.max(0, Number(e.target.value)))}
              className="w-16 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
            />
          </div>

        </div>
      </div>

      {/* Attack envelope */}
      <div className="px-2 pt-2 pb-1 border-b border-dark-border">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[9px] font-mono text-text-muted uppercase tracking-wide">
            Attack Envelope
          </span>
          <Button
            variant="ghost"
            onClick={() => addEnvPoint('attack')}
            className="text-[9px] font-mono px-1 h-auto py-0"
          >
            + Add
          </Button>
        </div>
        <div className="flex items-center gap-1 mb-1">
          <span className="text-[10px] font-mono text-text-secondary">Attack Count</span>
          <span className="ml-1 text-[10px] font-mono text-text-primary">{sample.attackCount}</span>
        </div>

        {sample.attack.map((pt, i) => (
          <div key={i} className="flex items-center gap-1 mt-1">
            <span className="text-[9px] font-mono text-text-muted w-4">{i + 1}</span>
            <input
              type="number"
              min={0}
              max={65535}
              value={pt.duration}
              onChange={e => setEnvField('attack', i, 'duration', Number(e.target.value))}
              className="w-12 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
              title="Duration (ms)"
            />
            <input
              type="number"
              min={0}
              max={65535}
              value={pt.volume}
              onChange={e => setEnvField('attack', i, 'volume', Number(e.target.value))}
              className="w-12 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
              title="Volume"
            />
            <Button
              variant="danger"
              onClick={() => removeEnvPoint('attack', i)}
              className="text-[9px] font-mono px-1 h-auto py-0"
            >
              Remove
            </Button>
          </div>
        ))}
        {sample.attackCount === 0 && (
          <div className="text-[9px] font-mono text-text-muted mt-1">No attack segments.</div>
        )}
      </div>

      {/* Release envelope */}
      <div className="px-2 pt-2 pb-1">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[9px] font-mono text-text-muted uppercase tracking-wide">
            Release Envelope
          </span>
          <Button
            variant="ghost"
            onClick={() => addEnvPoint('release')}
            className="text-[9px] font-mono px-1 h-auto py-0"
          >
            + Add
          </Button>
        </div>
        <div className="flex items-center gap-1 mb-1">
          <span className="text-[10px] font-mono text-text-secondary">Release Count</span>
          <span className="ml-1 text-[10px] font-mono text-text-primary">{sample.releaseCount}</span>
        </div>

        {sample.release.map((pt, i) => (
          <div key={i} className="flex items-center gap-1 mt-1">
            <span className="text-[9px] font-mono text-text-muted w-4">{i + 1}</span>
            <input
              type="number"
              min={0}
              max={65535}
              value={pt.duration}
              onChange={e => setEnvField('release', i, 'duration', Number(e.target.value))}
              className="w-12 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
              title="Duration (ms)"
            />
            <input
              type="number"
              min={0}
              max={65535}
              value={pt.volume}
              onChange={e => setEnvField('release', i, 'volume', Number(e.target.value))}
              className="w-12 text-right bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5"
              title="Volume"
            />
            <Button
              variant="danger"
              onClick={() => removeEnvPoint('release', i)}
              className="text-[9px] font-mono px-1 h-auto py-0"
            >
              Remove
            </Button>
          </div>
        ))}
        {sample.releaseCount === 0 && (
          <div className="text-[9px] font-mono text-text-muted mt-1">No release segments.</div>
        )}
      </div>

      {/* Store-only note — shown only when no replayer is running to hot-update. */}
      {!canLiveEdit && (
        <div className="px-2 py-1 text-[9px] font-mono text-text-muted border-t border-dark-border">
          Store only — start playback to hear edits live.
        </div>
      )}

    </div>
  );
};
