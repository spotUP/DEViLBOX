/**
 * SampleMilkySynth - MilkyTracker's MilkySynth: four small synths (FM, Cycle, Sonant, UNZ) that render
 * into the sample slot. The button opens the dialog; every slider of the original is a knob or a list here.
 * Inventory: thoughts/shared/research/milkysynth-parameter-audit-2026-12-26.md
 */
import React, { useEffect, useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { CurveCanvas } from './curves/CurveCanvas';
import type { SampleLoopView } from '@/utils/audio/sampleLoopView';
import {
  MILKY_SYNTHS, MILKY_PRESETS, MILKY_SAMPLE_RATE, defaultMilkyPatch, exportMilkyPatch, importMilkyPatch, renderMilkySynth,
  type MilkyPatch, type MilkyParam, type MilkyRender,
} from '@lib/audio/milkySynth';

export interface SampleMilkySynthProps {
  /** The instrument name: a MilkySynth preset text there ("M1...") is loaded when the dialog opens. */
  name: string;
  /** Receives the render; `presetName` is the preset text when the name is to be written, else null. */
  onRender: (pcm: Float32Array, sampleRate: number, loop: Partial<SampleLoopView>, presetName: string | null) => void;
}

const PLOT = { label: 'Rendered Waveform', height: 96, xDomain: [0, 1] as const, yDomain: [-1, 1] as const, series: () => [] };
const PLOT_POINTS = 600;
const noValue = () => 0;

/** The loop MilkySynth sets: over the whole sample. */
export const milkyLoopView = (render: MilkyRender): Partial<SampleLoopView> =>
  render.loop === 'off'
    ? { loopEnabled: false, loopType: 'off' }
    : { loopEnabled: true, loopType: render.loop, loopStart: 0, loopEnd: 1 };

/** Peak per column, signed, so short clicks stay visible in a long sample. */
export function milkyPlotPoints(pcm: Float32Array): [number, number][] {
  const count = Math.min(PLOT_POINTS, pcm.length);
  const points: [number, number][] = [];
  for (let c = 0; c < count; c++) {
    const from = Math.floor((c * pcm.length) / count), to = Math.max(from + 1, Math.floor(((c + 1) * pcm.length) / count));
    let peak = 0;
    for (let i = from; i < to; i++) if (Math.abs(pcm[i]) > Math.abs(peak)) peak = pcm[i];
    points.push([count > 1 ? c / (count - 1) : 0, peak]);
  }
  return points;
}

const groupsOf = (params: MilkyParam[]) => [...new Set(params.map((q) => q.group))];

export const SampleMilkySynth: React.FC<SampleMilkySynthProps> = ({ name, onRender }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [patch, setPatch] = useState<MilkyPatch>(() => defaultMilkyPatch(0));
  const [preset, setPreset] = useState(-1);
  const [writeName, setWriteName] = useState(false);
  const [seed, setSeed] = useState(1);
  const [render, setRender] = useState<MilkyRender | null>(null);

  const open = () => {
    const fromName = importMilkyPatch(name);
    if (fromName) setPatch(fromName);
    setSeed(Date.now()); // MilkyTracker seeds its noise from the clock
    setIsOpen(true);
  };
  const close = () => setIsOpen(false);

  // The preview is the same render that goes into the sample (same seed), a moment after the last change.
  useEffect(() => {
    if (!isOpen) return undefined;
    const timer = setTimeout(() => setRender(renderMilkySynth(patch, seed)), 120);
    return () => clearTimeout(timer);
  }, [isOpen, patch, seed]);

  const def = MILKY_SYNTHS[patch.synth];
  const text = exportMilkyPatch(patch);
  const setValue = (i: number) => (v: number) => {
    setPreset(-1);
    setPatch((old) => ({ ...old, values: old.values.map((x, j) => (j === i ? Math.round(v) : x)) }));
  };
  const loadPreset = (index: number) => {
    const count = MILKY_PRESETS.length;
    const wrapped = ((index % count) + count) % count;
    const loaded = importMilkyPatch(MILKY_PRESETS[wrapped].text);
    if (!loaded) return;
    setPreset(wrapped);
    setPatch(loaded);
  };
  const apply = () => {
    const out = renderMilkySynth(patch, seed);
    if (!out) return;
    close();
    onRender(out.pcm, MILKY_SAMPLE_RATE, milkyLoopView(out), writeName ? text : null);
  };

  return (
    <>
      <Button variant="ghost" size="sm" onClick={open} title="Replace the sample with a MilkySynth render: FM, Cycle, Sonant or UNZ drum synth">MilkySynth</Button>
      <Modal isOpen={isOpen} onClose={close} onConfirm={apply} size="2xl">
        <ModalHeader title="MilkySynth" onClose={close} />
        <div className="p-4 flex flex-col gap-3 overflow-y-auto" style={{ maxHeight: '70vh' }}>
          <div className="flex flex-wrap items-center gap-2">
            <CustomSelect prefix="Synth" title="Which synth renders the sample" value={String(patch.synth)}
              options={MILKY_SYNTHS.map((s) => ({ value: String(s.id), label: s.name }))}
              onChange={(v) => { setPreset(-1); setPatch(defaultMilkyPatch(Number(v))); }} />
            <CustomSelect prefix="Preset" title="Factory presets of MilkyTracker" placeholder="None" value={String(preset)}
              options={MILKY_PRESETS.map((q, i) => ({ value: String(i), label: `${i + 1}  ${q.name}` }))}
              onChange={(v) => loadPreset(Number(v))} />
            <Button variant="default" size="sm" onClick={() => loadPreset(preset - 1)} title="Load the preset before this one">Previous Preset</Button>
            <Button variant="default" size="sm" onClick={() => loadPreset(preset + 1)} title="Load the preset after this one">Next Preset</Button>
          </div>
          <label className="flex items-center gap-2 text-[10px] text-text-muted">
            Preset Text
            <input
              className="flex-1 px-2 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
              value={text} spellCheck={false} title="The patch as MilkyTracker text; paste a preset text here to load it"
              onChange={(e) => { const loaded = importMilkyPatch(e.target.value); if (loaded) { setPreset(-1); setPatch(loaded); } }}
            />
          </label>
          <CurveCanvas curve={PLOT} series={render ? [{ points: milkyPlotPoints(render.pcm) }] : []} accent="var(--color-accent)" get={noValue}
            readout={render ? `${render.pcm.length} frames  ${(render.pcm.length / MILKY_SAMPLE_RATE).toFixed(3)} s  Loop ${render.loop === 'pingpong' ? 'Ping-Pong' : render.loop === 'forward' ? 'Forward' : 'Off'}` : 'No output'} />
          {groupsOf(def.params).map((group) => (
            <div key={group} className="flex flex-col gap-1">
              <div className="text-[11px] text-text-secondary">{group}</div>
              <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                {def.params.map((q, i) => (q.group !== group ? null : q.options ? (
                  <CustomSelect key={q.label} prefix={q.label} title={q.title} value={String(patch.values[i])}
                    options={q.options.map((label, j) => ({ value: String(q.min + j), label }))}
                    onChange={(v) => setValue(i)(Number(v))} />
                ) : (
                  <Knob key={q.label} label={q.label} title={q.title} value={Math.min(q.max, patch.values[i])} min={q.min} max={q.max} step={1}
                    defaultValue={Math.min(q.max, q.def)} onChange={setValue(i)} formatValue={(v) => `${Math.round(v)}`} />
                )))}
              </div>
            </div>
          ))}
        </div>
        <ModalFooter>
          <Toggle label="Write Preset Text to Instrument Name" value={writeName} onChange={setWriteName}
            title="MilkyTracker keeps the patch in the sample name; with this on, the dialog reloads the patch from the name next time" />
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={apply}>Render into Sample</Button>
        </ModalFooter>
      </Modal>
    </>
  );
};
