/**
 * CMIControls — DOM/React renderer for the Fairlight CMI panel.
 *
 * ALL logic lives in useCMIPanel (shared hook). This file is ONLY rendering.
 * All of its state and callbacks come from that hook — zero duplication.
 */

import { Button } from '@components/ui/Button';
import React, { useCallback, useRef, useEffect } from 'react';
import { prepareHiDpiCanvas, useHiDpiCanvas } from '@hooks/useHiDpiCanvas';
import { Knob } from '@components/controls/Knob';
import { ScrollLockContainer } from '@components/ui/ScrollLockContainer';
import { HarmonicBarsCanvas } from '@components/instruments/shared';
import type { SynthType } from '@typedefs/instrument';
import {
  useCMIPanel,
  CMI_TAB_DEFS,
  NUM_HARMONICS, WAVE_SAMPLES, WAVE_NAMES,
  cutoffToHz, filterResponseDb, formatCutoffHz,
  fmtInt, fmtWave, fmtCutoff, fmtTrack,
} from '@engine/cmi/useCMIPanel';
import { CustomSelect } from '@components/common/CustomSelect';
import { usePatchPicker } from '@components/instruments/controls/usePatchPicker';

// ── Colors ───────────────────────────────────────────────────────────────────

const CMI_GREEN = '#22c55e';
const CMI_GREEN_DIM = '#166534';
const CMI_GREEN_BRIGHT = '#4ade80';
const CMI_GREEN_FAINT = '#0d3320';
const CMI_GREEN_GLOW = 'rgba(34, 197, 94, 0.15)';

const ENV_MODE_OPTIONS = [
  { value: '0', label: 'Gate' },
  { value: '1', label: 'Trigger' },
  { value: '2', label: 'Loop' },
];

// ── Props ────────────────────────────────────────────────────────────────────

interface CMIControlsProps {
  synthType: SynthType;
  parameters: Record<string, number | string>;
  instrumentId: number;
  onParamChange: (key: string, value: number) => void;
  onTextChange?: (key: string, value: string) => void;
  onLoadPreset?: (program: number) => void;
}

// ── Canvas: Waveform Display ─────────────────────────────────────────────────

const WaveformCanvas: React.FC<{
  waveform: Float32Array;
  width: number;
  height: number;
}> = ({ waveform, width, height }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useHiDpiCanvas(canvasRef, width, height);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = prepareHiDpiCanvas(canvas, size);
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, width, height);

    // Center line + grid
    const mid = height / 2;
    ctx.strokeStyle = CMI_GREEN_FAINT;
    ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(width, mid); ctx.stroke();
    for (let q = 1; q < 4; q++) {
      ctx.beginPath(); ctx.moveTo((q / 4) * width, 0); ctx.lineTo((q / 4) * width, height); ctx.stroke();
    }

    // Waveform
    if (waveform.length > 0) {
      const amp = mid - 6;
      ctx.strokeStyle = CMI_GREEN;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, mid - waveform[0] * amp);
      for (let i = 1; i < waveform.length; i++) {
        ctx.lineTo((i / (waveform.length - 1)) * width, mid - waveform[i] * amp);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = CMI_GREEN_DIM;
    ctx.lineWidth = 1;
    ctx.strokeRect(0, 0, width, height);
  }, [waveform, width, height, size]);

  return <canvas ref={canvasRef} style={{ width, height, borderRadius: 4 }} />;
};

// ── Canvas: Filter Response ──────────────────────────────────────────────────

const FilterCanvas: React.FC<{
  cutoff: number;
  width: number;
  height: number;
}> = ({ cutoff, width, height }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useHiDpiCanvas(canvasRef, width, height);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = prepareHiDpiCanvas(canvas, size);
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, width, height);

    const fc = cutoffToHz(cutoff);
    const logMin = Math.log10(20), logMax = Math.log10(20000);
    const dbRange = 60;

    // Grid
    ctx.strokeStyle = CMI_GREEN_FAINT;
    ctx.lineWidth = 0.5;
    for (const f of [100, 1000, 10000]) {
      const x = ((Math.log10(f) - logMin) / (logMax - logMin)) * width;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
    }
    for (const db of [-6, -12, -24, -48]) {
      const y = (-db / dbRange) * height;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
    }

    // Curve
    ctx.strokeStyle = CMI_GREEN;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let px = 0; px < width; px++) {
      const f = Math.pow(10, logMin + (px / width) * (logMax - logMin));
      const y = Math.min(height, (-filterResponseDb(f, fc) / dbRange) * height);
      if (px === 0) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
    ctx.stroke();

    // Cutoff marker
    const cx = ((Math.log10(Math.max(20, fc)) - logMin) / (logMax - logMin)) * width;
    ctx.strokeStyle = CMI_GREEN_BRIGHT;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, height); ctx.stroke();

    ctx.strokeStyle = CMI_GREEN_DIM;
    ctx.lineWidth = 1;
    ctx.strokeRect(0, 0, width, height);
  }, [cutoff, width, height, size]);

  return <canvas ref={canvasRef} style={{ width, height, borderRadius: 4 }} />;
};

// ── Canvas: Envelope ─────────────────────────────────────────────────────────

const EnvelopeCanvas: React.FC<{
  curve: { x: number; y: number }[];
  width: number;
  height: number;
}> = ({ curve, width, height }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useHiDpiCanvas(canvasRef, width, height);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = prepareHiDpiCanvas(canvas, size);
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, width, height);

    // Grid
    ctx.strokeStyle = CMI_GREEN_FAINT;
    ctx.lineWidth = 0.5;
    for (let q = 1; q <= 4; q++) {
      const y = height - (q / 4) * height;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
    }

    // Curve
    if (curve.length > 0) {
      ctx.strokeStyle = CMI_GREEN;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(curve[0].x * width, height - curve[0].y * height);
      for (let i = 1; i < curve.length; i++) {
        ctx.lineTo(curve[i].x * width, height - curve[i].y * height);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = CMI_GREEN_DIM;
    ctx.lineWidth = 1;
    ctx.strokeRect(0, 0, width, height);
  }, [curve, width, height, size]);

  return <canvas ref={canvasRef} style={{ width, height, borderRadius: 4 }} />;
};

// ── Main Component ──────────────────────────────────────────────────────────

const CMIControls: React.FC<CMIControlsProps> = ({
  parameters,
  instrumentId,
  onParamChange,
}) => {
  const cmi = useCMIPanel({
    externalParams: parameters,
    externalOnChange: onParamChange,
    instrumentId,
  });

  const envModeSelect = (
    <label className="flex flex-col gap-1 text-[10px] text-text-secondary">
      Envelope Mode
      <CustomSelect
        value={String(cmi.envMode)}
        onChange={(v) => cmi.handleParamChange('env_mode', Number(v))}
        options={ENV_MODE_OPTIONS}
        className="text-xs px-2 py-1 rounded bg-dark-bgTertiary border border-dark-borderLight text-text-primary"
      />
    </label>
  );

  const handleFileDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) cmi.loadSampleFromFile(file);
  }, [cmi]);

  const { openPicker, picker } = usePatchPicker('MAMECMI', (buffer, name) => cmi.loadSampleFromFile(new File([buffer], name)));

  const VIS_W = 420;
  const BAR_H = 140;
  const WAVE_PREVIEW_H = 60;

  return (
    <ScrollLockContainer>
      <div
        className="flex flex-col gap-2 p-3 rounded-lg select-none"
        style={{
          backgroundColor: 'var(--color-bg-tertiary)',
          border: `1px solid ${CMI_GREEN_DIM}`,
          boxShadow: `inset 0 0 30px rgba(0,0,0,0.5), 0 0 8px ${CMI_GREEN_GLOW}`,
          minHeight: 200,
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold tracking-widest" style={{ color: CMI_GREEN }}>
              FAIRLIGHT CMI IIx
            </span>
            <span className="text-[9px] font-mono" style={{ color: CMI_GREEN_DIM }}>
              16-Voice Sampling Synthesizer
            </span>
          </div>
          {/* Voice status LEDs */}
          <div className="flex items-center gap-0.5">
            {Array.from({ length: 16 }, (_, i) => {
              const active = cmi.voiceStatus[i * 4] === 1;
              const env = cmi.voiceStatus[i * 4 + 2];
              const releasing = cmi.voiceStatus[i * 4 + 3] === 1;
              const brightness = active ? Math.max(0.3, env / 255) : 0;
              return (
                <div
                  key={i}
                  title={active ? `V${i + 1}: note ${cmi.voiceStatus[i * 4 + 1]} env ${env}${releasing ? ' (rel)' : ''}` : `V${i + 1}: off`}
                  style={{
                    width: 6, height: 6, borderRadius: '50%',
                    backgroundColor: active
                      ? (releasing ? `rgba(34, 197, 94, ${brightness * 0.6})` : `rgba(34, 197, 94, ${brightness})`)
                      : 'var(--color-bg-tertiary)',
                    border: `1px solid ${active ? CMI_GREEN_DIM : 'var(--color-border)'}`,
                    boxShadow: active ? `0 0 ${Math.round(brightness * 4)}px ${CMI_GREEN}` : 'none',
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Tab bar + Preset selector */}
        <div className="flex items-center gap-2 mb-2">
          <div className="flex gap-1.5 flex-1">
            {CMI_TAB_DEFS.map((tab) => (
              <Button variant="compact" aria-pressed={cmi.activeTab === tab.id}
                key={tab.id}
                onClick={() => cmi.setActiveTab(tab.id)}
                className={`px-3 py-1 text-xs font-mono transition-all rounded-sm ${cmi.activeTab === tab.id ? 'bg-accent-primary text-text-inverse border-accent-primary' : ''}`}
              >
                <span className="opacity-60 mr-1">{tab.pageNum}</span>
                {tab.label}
              </Button>
            ))}
          </div>
          <CustomSelect
            value=""
            onChange={(v) => cmi.loadPreset(parseInt(v))}
            placeholder="PRESET"
            options={cmi.presets.map((p, i) => ({ value: String(i), label: p.name }))}
            className="text-[10px] font-mono px-2 py-1 rounded-sm"
            style={{
              backgroundColor: 'var(--color-bg-tertiary)',
              color: CMI_GREEN,
              border: `1px solid ${CMI_GREEN_DIM}`,
              outline: 'none',
            }}
          />
        </div>

        {/* ════════════ Page 7: HARMONIC ════════════ */}
        {cmi.activeTab === 'harmonic' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-3">
              <Knob modulationLane="parameters.volume" value={cmi.volume} min={0} max={255} onChange={(v) => cmi.handleParamChange('volume', v)} label="Volume" color={CMI_GREEN} formatValue={fmtInt} />
              <Knob modulationLane="parameters.wave_select" value={cmi.waveSelect} min={0} max={8} onChange={(v) => cmi.handleParamChange('wave_select', v)} label="Wave" color={CMI_GREEN} formatValue={fmtWave} />
            </div>
            <div className="flex gap-3">
              <div className="flex flex-col gap-1">
                <HarmonicBarsCanvas
                  harmonics={cmi.harmonics}
                  count={NUM_HARMONICS}
                  width={VIS_W}
                  height={BAR_H}
                  barColor={CMI_GREEN}
                  highlightColor={CMI_GREEN_BRIGHT}
                  gridColor={CMI_GREEN_FAINT}
                  borderColor={CMI_GREEN_DIM}
                  onDragStart={cmi.startHarmonicDrag}
                  onDrag={cmi.updateHarmonicAt}
                  onDragEnd={cmi.endHarmonicDrag}
                />
                <WaveformCanvas waveform={cmi.customWaveform} width={VIS_W} height={WAVE_PREVIEW_H} />
                <div className="flex items-center gap-2 mt-1">
                  <Button variant="compact"
                    onClick={cmi.syncHarmonicsToEngine}
                    className="px-3 py-1 text-[10px] font-mono rounded-sm transition-all"
                  >
                    APPLY TO ENGINE
                  </Button>
                  <span className="text-[9px] font-mono" style={{ color: CMI_GREEN_DIM }}>
                    {cmi.sampleLoaded ? `Loaded: ${cmi.sampleName}` : 'Draw harmonics then click Apply'}
                  </span>
                </div>
              </div>
              <div className="flex flex-col gap-1 pt-1">
                <div className="text-[9px] font-mono font-bold mb-1" style={{ color: CMI_GREEN_DIM }}>PRESETS</div>
                {WAVE_NAMES.map((name, i) => (
                  <Button variant="compact" aria-pressed={cmi.waveBank === i}
                    key={i}
                    onClick={() => cmi.selectWavePreset(i)}
                    className={`px-2 py-0.5 text-[10px] font-mono rounded-sm text-left transition-all ${cmi.waveBank === i ? 'bg-accent-primary text-text-inverse border-accent-primary' : ''}`}
                  >
                    {name.toUpperCase()}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ════════════ Page 5: WAVE ════════════ */}
        {cmi.activeTab === 'wave' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-3">
              <Knob modulationLane="parameters.wave_select" value={cmi.waveSelect} min={0} max={8} onChange={(v) => cmi.handleParamChange('wave_select', v)} label="Wave" color={CMI_GREEN} formatValue={fmtWave} />
              <Knob modulationLane="parameters.volume" value={cmi.volume} min={0} max={255} onChange={(v) => cmi.handleParamChange('volume', v)} label="Volume" color={CMI_GREEN} formatValue={fmtInt} />
            </div>
            {/* Waveform display */}
            <div className="flex flex-col gap-1">
              <div
                className="relative cursor-pointer rounded"
                style={{ border: `1px dashed ${CMI_GREEN_DIM}`, width: VIS_W, height: 80 }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleFileDrop}
                onClick={openPicker}
              >
                {cmi.sampleLoaded && cmi.sampleWaveform ? (
                  <WaveformCanvas waveform={cmi.sampleWaveform} width={VIS_W} height={80} />
                ) : (
                  <WaveformCanvas waveform={cmi.builtinWaveform} width={VIS_W} height={80} />
                )}
                {!cmi.sampleLoaded && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="text-[10px] font-mono opacity-50" style={{ color: CMI_GREEN }}>
                      DROP WAV/AIFF or CLICK TO BROWSE FILES
                    </span>
                  </div>
                )}
              </div>
              {picker}
              <div className="flex items-center gap-2">
                <div className="text-xs font-mono font-bold" style={{ color: CMI_GREEN }}>
                  {cmi.sampleLoaded ? cmi.sampleName : `BANK ${cmi.waveBank}: ${WAVE_NAMES[cmi.waveBank] ?? '?'}`}
                </div>
                <div className="text-[9px] font-mono" style={{ color: CMI_GREEN_DIM }}>
                  {WAVE_SAMPLES} samples | 8-bit PCM | 16KB/voice
                </div>
              </div>
            </div>
            {/* Library browser */}
            {cmi.libraryCategories.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="text-[9px] font-mono font-bold" style={{ color: CMI_GREEN_DIM }}>
                  FAIRLIGHT SAMPLE LIBRARY ({cmi.libraryCategories.length} categories)
                </div>
                <div className="flex gap-2" style={{ maxWidth: VIS_W }}>
                  {/* Category selector */}
                  <CustomSelect
                    value={String(cmi.libraryCategoryIndex)}
                    onChange={(v) => { cmi.setLibraryCategoryIndex(Number(v)); }}
                    options={cmi.libraryCategories.map((cat, i) => ({ value: String(i), label: cat.toUpperCase() }))}
                    className="text-[10px] font-mono px-2 py-1 rounded-sm"
                    style={{
                      color: CMI_GREEN, backgroundColor: 'var(--color-bg-tertiary)',
                      border: `1px solid ${CMI_GREEN_DIM}`, width: 140,
                      outline: 'none',
                    }}
                  />
                  {/* Sample selector */}
                  <CustomSelect
                    value={String(cmi.librarySampleIndex)}
                    onChange={(v) => cmi.loadLibrarySample(Number(v))}
                    placeholder="— SELECT SAMPLE —"
                    options={cmi.librarySamples.map((s, i) => ({ value: String(i), label: s.name }))}
                    className="text-[10px] font-mono px-2 py-1 rounded-sm flex-1"
                    style={{
                      color: CMI_GREEN, backgroundColor: 'var(--color-bg-tertiary)',
                      border: `1px solid ${CMI_GREEN_DIM}`,
                      outline: 'none',
                    }}
                  />
                  {/* Prev/Next + Preview buttons */}
                  <Button variant="compact" onClick={cmi.prevLibrarySample} className="px-2 py-1 text-[10px] font-mono rounded-sm">
                    PREV
                  </Button>
                  <Button variant="compact" onClick={cmi.nextLibrarySample} className="px-2 py-1 text-[10px] font-mono rounded-sm">
                    NEXT
                  </Button>
                  <Button variant="compact" aria-pressed={!!cmi.previewing}
                    onClick={() => cmi.previewing ? cmi.stopPreview() : cmi.previewLibrarySample()}
                    className={`px-2 py-1 text-[10px] font-mono rounded-sm ${cmi.previewing ? 'bg-accent-primary text-text-inverse border-accent-primary' : ''}`}
                  >
                    {cmi.previewing ? 'STOP' : 'PREVIEW'}
                  </Button>
                </div>
                {cmi.libraryLoading && (
                  <div className="text-[9px] font-mono" style={{ color: CMI_GREEN_BRIGHT }}>Loading...</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ════════════ Page 6: CONTROL ════════════ */}
        {cmi.activeTab === 'control' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-3">
              <Knob modulationLane="parameters.volume" value={cmi.volume} min={0} max={255} onChange={(v) => cmi.handleParamChange('volume', v)} label="Volume" color={CMI_GREEN} formatValue={fmtInt} />
              <Knob modulationLane="parameters.wave_select" value={cmi.waveSelect} min={0} max={8} onChange={(v) => cmi.handleParamChange('wave_select', v)} label="Wave" color={CMI_GREEN} formatValue={fmtWave} />
              <Knob modulationLane="parameters.filter_cutoff" value={cmi.cutoff} min={0} max={255} onChange={(v) => cmi.handleParamChange('filter_cutoff', v)} label="Cutoff" color={CMI_GREEN} formatValue={fmtCutoff} />
              <Knob modulationLane="parameters.filter_track" value={cmi.filterTrack} min={0} max={255} onChange={(v) => cmi.handleParamChange('filter_track', v)} label="Key Track" color={CMI_GREEN} formatValue={fmtTrack} />
              <Knob modulationLane="parameters.attack_time" value={cmi.attackTime} min={0} max={255} onChange={(v) => cmi.handleParamChange('attack_time', v)} label="Attack" color={CMI_GREEN} formatValue={fmtInt} />
              <Knob modulationLane="parameters.release_time" value={cmi.releaseTime} min={0} max={255} onChange={(v) => cmi.handleParamChange('release_time', v)} label="Release" color={CMI_GREEN} formatValue={fmtInt} />
              <Knob modulationLane="parameters.envelope_rate" value={cmi.envRate} min={0} max={255} onChange={(v) => cmi.handleParamChange('envelope_rate', v)} label="Env Rate" color={CMI_GREEN} formatValue={fmtInt} />
              {envModeSelect}
            </div>
            <div className="flex gap-3">
              <div className="flex flex-col gap-0.5">
                <div className="text-[9px] font-mono font-bold" style={{ color: CMI_GREEN_DIM }}>ENVELOPE</div>
                <EnvelopeCanvas curve={cmi.envelopeCurve} width={Math.floor(VIS_W / 2)} height={120} />
              </div>
              <div className="flex flex-col gap-0.5">
                <div className="text-[9px] font-mono font-bold" style={{ color: CMI_GREEN_DIM }}>FILTER RESPONSE</div>
                <FilterCanvas cutoff={cmi.cutoff} width={Math.floor(VIS_W / 2)} height={120} />
              </div>
            </div>
          </div>
        )}

        {/* ════════════ Page F: FILTER ════════════ */}
        {cmi.activeTab === 'filter' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-3">
              <Knob modulationLane="parameters.filter_cutoff" value={cmi.cutoff} min={0} max={255} onChange={(v) => cmi.handleParamChange('filter_cutoff', v)} label="Cutoff" color={CMI_GREEN} formatValue={fmtCutoff} />
              <Knob modulationLane="parameters.filter_track" value={cmi.filterTrack} min={0} max={255} onChange={(v) => cmi.handleParamChange('filter_track', v)} label="Key Track" color={CMI_GREEN} formatValue={fmtTrack} />
            </div>
            <div className="flex flex-col gap-1">
              <div className="text-[10px] font-mono font-bold" style={{ color: CMI_GREEN }}>
                SSM2045 x2 CASCADED LOWPASS (-24dB/oct)
              </div>
              <FilterCanvas cutoff={cmi.cutoff} width={VIS_W} height={120} />
              <div className="text-[9px] font-mono" style={{ color: CMI_GREEN_DIM }}>
                Cutoff: {formatCutoffHz(cmi.cutoff)}Hz | Max: 14kHz
              </div>
            </div>
          </div>
        )}

        {/* ════════════ Page E: ENVELOPE ════════════ */}
        {cmi.activeTab === 'envelope' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-3">
              <Knob modulationLane="parameters.attack_time" value={cmi.attackTime} min={0} max={255} onChange={(v) => cmi.handleParamChange('attack_time', v)} label="Attack" color={CMI_GREEN} formatValue={fmtInt} />
              <Knob modulationLane="parameters.release_time" value={cmi.releaseTime} min={0} max={255} onChange={(v) => cmi.handleParamChange('release_time', v)} label="Release" color={CMI_GREEN} formatValue={fmtInt} />
              <Knob modulationLane="parameters.envelope_rate" value={cmi.envRate} min={0} max={255} onChange={(v) => cmi.handleParamChange('envelope_rate', v)} label="Rate" color={CMI_GREEN} formatValue={fmtInt} />
              {envModeSelect}
            </div>
            <div className="flex flex-col gap-1">
              <div className="text-[10px] font-mono font-bold" style={{ color: CMI_GREEN }}>
                HARDWARE ENVELOPE GENERATOR
              </div>
              <EnvelopeCanvas curve={cmi.envelopeCurve} width={VIS_W} height={120} />
              <div className="text-[9px] font-mono" style={{ color: CMI_GREEN_DIM }}>
                8-bit up/down counter | 6-bit divider chain | PTM6840 timer-driven
              </div>
            </div>
          </div>
        )}
      </div>
    </ScrollLockContainer>
  );
};

export { CMIControls };
export default CMIControls;
