/**
 * GTSoundDesigner - visual SID instrument editor (default GoatTracker instrument view).
 *
 * Reads and writes through a SidDesignerAdapter, so table programs land in free rows
 * that no other instrument uses, and blank instruments get rows automatically.
 * Raw bytes stay hidden unless "Show bytes" is on.
 */

import { TutorialHelpButton } from '@components/tour/TutorialHelpButton';
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { resolveColor } from '@components/ui/controlColor';
import { clearPlot, plotGrid, plotInk } from '@components/visualization/plotDisplay';
import { useThemeRevision } from '@hooks/useThemeRevision';
import { useHiDpiCanvas, prepareHiDpiCanvas } from '@/hooks/useHiDpiCanvas';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { createGoatTrackerAdapter } from '@/lib/gtultra/gtDesignerAdapter';
import type { SidDesignerAdapter, SidTableKind } from '@/lib/sid/SidDesignerAdapter';
import {
  getPresetCategories,
  getPresetsByCategory,
  presetTablePrograms,
  type GTSIDPreset,
} from '@/constants/gtultraPresets';
import {
  ATTACK_MS, DECAY_MS, WAVEFORMS, getCommandInfo, noteToString,
  GT_GATETIMER_NO_GATEOFF, GT_GATETIMER_NO_HARDRESTART,
} from '@/lib/gtultra/GTVisualMapping';
import {
  decodeWaveProgram, encodeWaveSequence,
  decodePulseSequence, encodePulseSequence,
  decodeFilterSequence, encodeFilterSequence,
  type WaveStep, type PulseStep, type FilterStep,
} from '@/lib/gtultra/GTTableCodec';

const CATEGORY_LABELS: Record<string, string> = {
  bass: 'Bass', lead: 'Lead', pad: 'Pad', arp: 'Arpeggio',
  drum: 'Drum', fx: 'Effects', classic: 'Classic', template: 'Template',
};

const CHORDS: { label: string; semitones: number[] }[] = [
  { label: 'Major', semitones: [0, 4, 7] },
  { label: 'Minor', semitones: [0, 3, 7] },
  { label: 'Octave', semitones: [0, 12] },
  { label: 'Power', semitones: [0, 7] },
  { label: 'Diminished', semitones: [0, 3, 6] },
  { label: 'Seventh', semitones: [0, 4, 7, 10] },
  { label: 'Suspended Fourth', semitones: [0, 5, 7] },
];

const FILTER_MODES = [
  { value: 0x10, label: 'Low Pass' },
  { value: 0x20, label: 'Band Pass' },
  { value: 0x40, label: 'High Pass' },
  { value: 0x50, label: 'Notch' },
];

const AUDITION_NOTE = 37; // C-3 in GoatTracker note numbering

/** Full waveform name from SID waveform bits, e.g. "Triangle + Pulse". */
function waveformLabel(bits: number): string {
  const names = WAVEFORMS.filter(w => bits & w.bit).map(w => w.name);
  return names.length ? names.join(' + ') : 'Silent';
}

const WAVE_OPTIONS = [0x00, 0x10, 0x20, 0x40, 0x80, 0x30, 0x50, 0x60, 0x70]
  .map(b => ({ value: String(b), label: waveformLabel(b) }));

/** Wave right byte: 0x80 = no change, 0x00-0x5F up, 0x60-0x7F down, above 0x80 fixed note. */
function noteLabel(r: number): string {
  if (r === 0x80) return 'No note change';
  if (r > 0x80) return `Fixed note ${noteToString(r - 0x80 + 1)}`;
  const semis = r < 0x60 ? r : r - 0x80;
  return `${semis >= 0 ? '+' : ''}${semis} semitones`;
}

function noteOptions(current: number) {
  const vals = [0x80];
  for (let s = -12; s <= 24; s++) vals.push(s < 0 ? s + 0x80 : s);
  if (!vals.includes(current)) vals.push(current);
  return vals.map(v => ({ value: String(v), label: noteLabel(v) }));
}

/** Expand runs of equal drawn values into set + hold rows (one table row = one frame). */
function runs(values: number[]): Array<{ v: number; frames: number }> {
  const out: Array<{ v: number; frames: number }> = [];
  for (const v of values) {
    const last = out[out.length - 1];
    if (last && last.v === v) last.frames++;
    else out.push({ v, frames: 1 });
  }
  return out;
}

function holdRows(frames: number): Array<{ time: number }> {
  const out: Array<{ time: number }> = [];
  for (let f = frames - 1; f > 0; f -= 0x7F) out.push({ time: Math.min(f, 0x7F) });
  return out;
}

// ── Draw Canvas — shared drag-to-draw pattern ──────────────────────────────

const DRAW_H = 56;
const DRAW_STEPS = 32;

interface DrawCanvasProps {
  values: number[]; // 0-1 normalized, length = DRAW_STEPS
  color: string;
  label?: string;
  onDraw: (values: number[]) => void;
}

const DrawCanvas: React.FC<DrawCanvasProps> = ({ values, color, label, onDraw }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useHiDpiCanvas(canvasRef, 280, DRAW_H);
  const themeRevision = useThemeRevision(); // re-draw on a theme or mode switch
  const isDragging = useRef(false);
  const localValues = useRef<number[]>([...values]);

  useEffect(() => { localValues.current = [...values]; }, [values]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = prepareHiDpiCanvas(canvas, size);
    if (!ctx) return;
    const { width: w, height: h } = size;
    clearPlot(ctx, w, h, 'var(--color-bg)');

    // Background grid
    ctx.strokeStyle = plotGrid('var(--color-bg-secondary)');
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = (i / 4) * h;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // Bars
    const vals = localValues.current;
    const barW = w / DRAW_STEPS;
    for (let i = 0; i < DRAW_STEPS; i++) {
      const v = vals[i] ?? 0;
      const barH = v * h;
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = plotInk(color);
      ctx.fillRect(i * barW + 1, h - barH, barW - 2, barH);
      ctx.globalAlpha = 1;
    }

    // Line
    ctx.beginPath();
    ctx.strokeStyle = plotInk(color);
    ctx.lineWidth = 1.5;
    for (let i = 0; i < DRAW_STEPS; i++) {
      const x = (i + 0.5) * barW;
      const y = h - (vals[i] ?? 0) * h;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Label
    if (label) {
      ctx.font = '9px monospace';
      ctx.fillStyle = plotInk('var(--color-text-muted)');
      ctx.fillText(label, 4, 10);
    }
  }, [color, label, size]);

  useEffect(() => { draw(); }, [draw, values, themeRevision]);

  const getStep = useCallback((e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = 1 - (e.clientY - rect.top) / rect.height;
    const step = Math.floor(x * DRAW_STEPS);
    return { step: Math.max(0, Math.min(DRAW_STEPS - 1, step)), value: Math.max(0, Math.min(1, y)) };
  }, []);

  const handlePointerDown = useCallback((e: React.MouseEvent) => {
    isDragging.current = true;
    const pt = getStep(e);
    if (pt) { localValues.current[pt.step] = pt.value; draw(); }
    (e.target as HTMLElement).setPointerCapture((e as unknown as PointerEvent).pointerId);
  }, [getStep, draw]);

  const handlePointerMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging.current) return;
    const pt = getStep(e);
    if (pt) { localValues.current[pt.step] = pt.value; draw(); }
  }, [getStep, draw]);

  const handlePointerUp = useCallback(() => {
    if (!isDragging.current) return;
    isDragging.current = false;
    onDraw([...localValues.current]);
  }, [onDraw]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: '100%', height: DRAW_H, borderRadius: 4, background: resolveColor('var(--color-bg)'), border: `1px solid ${resolveColor('var(--color-border)')}`, cursor: 'crosshair' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    />
  );
};

// ── Pulse / filter curve conversion ────────────────────────────────────────

function pulseStepsToValues(steps: PulseStep[]): number[] {
  const vals: number[] = [];
  let pw = 2048;
  for (const step of steps) {
    if (vals.length >= DRAW_STEPS) break;
    if (step.type === 'set') { pw = step.value; vals.push(pw / 4095); continue; }
    const speed = step.speed < 0x80 ? step.speed : step.speed - 256;
    for (let f = 0; f < step.value && vals.length < DRAW_STEPS; f++) {
      pw = Math.max(0, Math.min(4095, pw + speed));
      vals.push(pw / 4095);
    }
  }
  while (vals.length < DRAW_STEPS) vals.push(pw / 4095);
  return vals;
}

function valuesToPulseSteps(values: number[]): PulseStep[] {
  const steps: PulseStep[] = [];
  for (const run of runs(values.map(v => Math.round(v * 4095)))) {
    steps.push({ type: 'set', value: run.v, speed: 0 });
    for (const h of holdRows(run.frames)) steps.push({ type: 'mod', value: h.time, speed: 0 });
  }
  return steps;
}

interface FilterProgram { mode: number; resonance: number; voices: number; cutoff: number[] }

/** Filter table: 0x80-0xF0 = mode (bits 4-6) + right resonance/voice mask, 0x00 = set cutoff, 0x01-0x7F = modulate. */
function decodeFilterProgram(steps: FilterStep[]): FilterProgram {
  const prog: FilterProgram = { mode: 0x10, resonance: 8, voices: 0x01, cutoff: [] };
  let cut = 128;
  for (const step of steps) {
    if (prog.cutoff.length >= DRAW_STEPS) break;
    if (step.type === 'set' && step.value >= 0x80) {
      prog.mode = step.value & 0x70;
      prog.resonance = step.param >> 4;
      prog.voices = step.param & 0x0F;
    } else if (step.type === 'set') {
      cut = step.param;
      prog.cutoff.push(cut / 255);
    } else {
      const speed = step.param < 0x80 ? step.param : step.param - 256;
      for (let f = 0; f < step.value && prog.cutoff.length < DRAW_STEPS; f++) {
        cut = Math.max(0, Math.min(255, cut + speed));
        prog.cutoff.push(cut / 255);
      }
    }
  }
  while (prog.cutoff.length < DRAW_STEPS) prog.cutoff.push(cut / 255);
  return prog;
}

function encodeFilterProgram(prog: FilterProgram): FilterStep[] {
  const steps: FilterStep[] = [
    { type: 'set', value: 0x80 | (prog.mode & 0x70), param: ((prog.resonance & 0x0F) << 4) | (prog.voices & 0x0F) },
  ];
  for (const run of runs(prog.cutoff.map(v => Math.round(v * 255)))) {
    steps.push({ type: 'set', value: 0x00, param: run.v });
    for (const h of holdRows(run.frames)) steps.push({ type: 'mod', value: h.time, param: 0 });
  }
  return steps;
}

function sweep(from: number, to: number): number[] {
  return Array.from({ length: DRAW_STEPS }, (_, i) => from + (to - from) * (i / (DRAW_STEPS - 1)));
}
function wobble(center: number, depth: number): number[] {
  return Array.from({ length: DRAW_STEPS }, (_, i) => center + depth * Math.sin((i / DRAW_STEPS) * Math.PI * 4));
}

// ── Byte view (only with "Show bytes") ─────────────────────────────────────

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

const ByteCell: React.FC<{ value: number; onCommit: (v: number) => void }> = ({ value, onCommit }) => {
  // Parent keys this cell by value, so an outside change remounts it with fresh text.
  const [text, setText] = useState(hex2(value));
  const commit = () => {
    const v = parseInt(text, 16);
    if (Number.isFinite(v) && v >= 0 && v <= 0xFF && v !== value) onCommit(v);
    else setText(hex2(value));
  };
  return (
    <input
      className="w-7 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-[10px] text-center focus:ring-1 focus:ring-accent-primary"
      value={text}
      maxLength={2}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
    />
  );
};

const TableBytes: React.FC<{ adapter: SidDesignerAdapter; kind: SidTableKind; ptr: number }> = ({ adapter, kind, ptr }) => {
  const t = useGTUltraStore((s) => s.tableData[kind]);
  if (!t || ptr <= 0) return <div className="text-[10px] font-mono text-text-muted">{kind}: no rows</div>;
  const rows: number[] = [];
  for (let r = ptr - 1; r < 255 && rows.length < 64; r++) { rows.push(r); if (t.left[r] === 0xFF) break; }
  return (
    <div className="flex flex-col gap-0.5">
      <div className="text-[10px] font-mono text-text-secondary">{kind} table, pointer {hex2(ptr)}</div>
      {rows.map(r => (
        <div key={r} className="flex items-center gap-1">
          <span className="w-6 text-[10px] font-mono text-text-muted">{hex2(r + 1)}</span>
          <ByteCell key={`l${t.left[r]}`} value={t.left[r]} onCommit={(v) => adapter.writeTableByte(kind, 'left', r, v)} />
          <ByteCell key={`r${t.right[r]}`} value={t.right[r]} onCommit={(v) => adapter.writeTableByte(kind, 'right', r, v)} />
        </div>
      ))}
    </div>
  );
};

// ── Section frame ───────────────────────────────────────────────────────────

const Section: React.FC<{ title: string; children: React.ReactNode; actions?: React.ReactNode }> = ({ title, children, actions }) => (
  <div data-tutorial-target={`gt-section-${title}`} className="flex flex-col gap-1 p-1 bg-dark-bgSecondary border border-dark-border rounded">
    <div className="flex items-center justify-between gap-2">
      <span className="text-[10px] font-mono text-text-secondary uppercase">{title}</span>
      {actions && <div className="flex flex-wrap gap-1">{actions}</div>}
    </div>
    {children}
  </div>
);

// A long label stacked over a switch wraps or spills onto its neighbour; beside it, it stays one line.
const InlineToggle: React.FC<{ label: string; value: boolean; onChange: (on: boolean) => void }> = ({ label, value, onChange }) => (
  <label className="flex items-center gap-1 whitespace-nowrap text-text-secondary">
    <Toggle label={label} hideLabel value={value} onChange={onChange} size="sm" />
    {label}
  </label>
);

// ── Main component ─────────────────────────────────────────────────────────

export interface GTSoundDesignerProps {
  /** Engine-specific raw instrument byte editor shown under "Show bytes". */
  bytesPanel?: React.ReactNode;
}

export const GTSoundDesigner: React.FC<GTSoundDesignerProps> = ({ bytesPanel }) => {
  // One adapter per mount; it reads the store on every call, so callbacks never go stale.
  const [adapter] = useState(createGoatTrackerAdapter);

  const currentInstrument = useGTUltraStore((s) => s.currentInstrument);
  const inst = useGTUltraStore((s) => s.instrumentData[s.currentInstrument]);
  const tableData = useGTUltraStore((s) => s.tableData);
  const showBytes = useGTUltraStore((s) => s.designerShowBytes);
  const setShowBytes = useGTUltraStore((s) => s.setDesignerShowBytes);

  const [category, setCategory] = useState<string>(getPresetCategories()[0] ?? 'bass');
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  useEffect(() => () => { if (playingRef.current) adapter.noteOff(); }, [adapter]);

  const ad = inst?.ad ?? 0;
  const sr = inst?.sr ?? 0;
  const firstwave = inst?.firstwave ?? 0;
  const gatetimer = inst?.gatetimer ?? 0;
  const wavePtr = inst?.wavePtr ?? 0;
  const pulsePtr = inst?.pulsePtr ?? 0;
  const filterPtr = inst?.filterPtr ?? 0;

  // Fresh-state writers: read the instrument at call time, never from render closures.
  const writeNibble = useCallback((field: 'ad' | 'sr', high: boolean, v: number) => {
    const cur = adapter.readInstrument();
    if (!cur) return;
    const old = cur[field];
    const next = high ? ((v & 0x0F) << 4) | (old & 0x0F) : (old & 0xF0) | (v & 0x0F);
    adapter.writeInstrument({ [field]: next });
  }, [adapter]);

  const writeWaveBit = useCallback((bit: number, on: boolean) => {
    const cur = adapter.readInstrument();
    if (!cur) return;
    adapter.writeInstrument({ firstwave: on ? cur.firstwave | bit : cur.firstwave & ~bit & 0xFF });
  }, [adapter]);

  const writeGateTimer = useCallback((mask: number, value: number) => {
    const cur = adapter.readInstrument();
    if (!cur) return;
    adapter.writeInstrument({ gatetimer: (cur.gatetimer & ~mask & 0xFF) | (value & mask) });
  }, [adapter]);

  // ── Wave program ──
  const waveProg = useMemo(() => {
    const t = tableData.wave;
    if (!t || !wavePtr) return { steps: [] as WaveStep[], loopStep: null as number | null };
    return decodeWaveProgram(t.left, t.right, wavePtr);
  }, [tableData.wave, wavePtr]);

  const writeWave = useCallback((steps: WaveStep[], loopStep: number | null) => {
    if (steps.length === 0) { adapter.setTablePointer('wave', 0); return; }
    const loop = loopStep !== null && loopStep < steps.length ? loopStep : null;
    const rows = encodeWaveSequence(steps, loop, 0).left.length;
    adapter.writeProgram('wave', rows, (ptr) => encodeWaveSequence(steps, loop, ptr));
  }, [adapter]);

  const editStep = (i: number, patch: Partial<WaveStep>) => {
    const steps = waveProg.steps.map((s, n) => (n === i ? { ...s, ...patch } : s));
    writeWave(steps, waveProg.loopStep);
  };

  const addStep = () => {
    const last = waveProg.steps[waveProg.steps.length - 1];
    const step: WaveStep = { waveform: (last?.waveform || firstwave & 0xF0) || 0x40, gate: true, sync: false, ring: false, delay: 0, noteOffset: 0x80 };
    writeWave([...waveProg.steps, step], waveProg.loopStep);
  };

  const applyChord = (semitones: number[]) => {
    const wave = (firstwave & 0xF0) || 0x40;
    const steps: WaveStep[] = semitones.map(s => ({ waveform: wave, gate: true, sync: false, ring: false, delay: 0, noteOffset: s }));
    writeWave(steps, 0);
  };

  // ── Pulse program ──
  const pulseValues = useMemo(() => {
    const t = tableData.pulse;
    if (!t || !pulsePtr) return new Array(DRAW_STEPS).fill(0.5);
    return pulseStepsToValues(decodePulseSequence(t.left, t.right, pulsePtr));
  }, [tableData.pulse, pulsePtr]);

  const writePulse = useCallback((values: number[]) => {
    const enc = encodePulseSequence(valuesToPulseSteps(values.map(v => Math.max(0, Math.min(1, v)))));
    adapter.writeProgram('pulse', enc.left.length, () => enc);
  }, [adapter]);

  // ── Filter program ──
  const filterProg = useMemo(() => {
    const t = tableData.filter;
    const steps = t && filterPtr ? decodeFilterSequence(t.left, t.right, filterPtr) : [];
    return decodeFilterProgram(steps);
  }, [tableData.filter, filterPtr]);
  const writeFilter = useCallback((patch: Partial<FilterProgram>) => {
    // Read the current program at call time so rapid knob moves never merge stale state.
    const ptr = adapter.readInstrument()?.ptr.filter ?? 0;
    const t = adapter.readTable('filter');
    const prog = { ...decodeFilterProgram(ptr ? decodeFilterSequence(t.left, t.right, ptr) : []), ...patch };
    prog.cutoff = prog.cutoff.map(v => Math.max(0, Math.min(1, v)));
    const enc = encodeFilterSequence(encodeFilterProgram(prog));
    adapter.writeProgram('filter', enc.left.length, () => enc);
  }, [adapter]);

  // ── Presets ──
  const applyPreset = (preset: GTSIDPreset) => {
    adapter.writeInstrument({ ad: preset.ad, sr: preset.sr, firstwave: preset.waveform });
    for (const prog of presetTablePrograms(preset)) {
      adapter.writeProgram(prog.kind, prog.left.length, () => prog);
    }
  };

  const togglePlay = () => {
    if (playingRef.current) adapter.noteOff();
    else adapter.noteOn(AUDITION_NOTE);
    playingRef.current = !playingRef.current;
    setPlaying(playingRef.current);
  };

  if (!inst) {
    return <div className="p-2 text-[10px] font-mono text-text-muted">No instrument selected.</div>;
  }

  const accent = resolveColor('var(--color-accent)');
  const highlight = resolveColor('var(--color-accent-highlight)');
  const env = [
    [0, 40], [8 + ad / 16 * 2, 2], [16 + ad / 16 * 2 + (ad & 15) * 2, 40 - (sr >> 4) * 2.5],
    [100 - (sr & 15) * 2, 40 - (sr >> 4) * 2.5], [100, 40],
  ].map(p => p.join(',')).join(' ');

  return (
    <div className="flex flex-col gap-1.5 p-1.5 text-[10px] font-mono text-text-primary h-full">
      <div className="flex items-center gap-2">
        <span data-tutorial-target="gt-instrument" className="text-text-secondary">Instrument {currentInstrument}{inst.name ? `: ${inst.name}` : ''}</span>
        <Button size="sm" variant={playing ? 'primary' : 'default'} onClick={togglePlay}>{playing ? 'Stop' : 'Play'}</Button>
        <div className="ml-auto flex items-center gap-2">
          <InlineToggle label="Show bytes" value={showBytes} onChange={setShowBytes} />
          <TutorialHelpButton tutorialId="gt-ultra" panel="instrument" label="instrument editor" />
        </div>
      </div>

      {/* Three columns so the whole designer fits the Studio box without scrolling */}
      {/* Each column scrolls its own content (a long wave program, the bytes). */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-1.5 flex-1 min-h-0 overflow-y-auto">
      <div className="flex flex-col gap-1 min-w-0 min-h-0 overflow-y-auto">
      <Section
        title="Presets"
        actions={(
          <div className="w-32">
            <CustomSelect
              value={category}
              onChange={setCategory}
              options={getPresetCategories().map(c => ({ value: c, label: CATEGORY_LABELS[c] ?? c }))}
            />
          </div>
        )}
      >
        <div className="flex flex-wrap gap-1">
          {getPresetsByCategory(category as GTSIDPreset['category']).map(p => (
            <Button key={p.name} size="sm" variant="ghost" title={p.description} onClick={() => applyPreset(p)}>{p.name}</Button>
          ))}
        </div>
      </Section>

      <Section title="Envelope">
        <div className="flex items-center gap-2">
          <Knob label="Attack" value={ad >> 4} min={0} max={15} step={1} size="xs"
            formatValue={(v) => `${ATTACK_MS[Math.round(v)]} ms`} onChange={(v) => writeNibble('ad', true, Math.round(v))} />
          <Knob label="Decay" value={ad & 15} min={0} max={15} step={1} size="xs"
            formatValue={(v) => `${DECAY_MS[Math.round(v)]} ms`} onChange={(v) => writeNibble('ad', false, Math.round(v))} />
          <Knob label="Sustain" value={sr >> 4} min={0} max={15} step={1} size="xs"
            formatValue={(v) => `${Math.round(v * 100 / 15)} %`} onChange={(v) => writeNibble('sr', true, Math.round(v))} />
          <Knob label="Release" value={sr & 15} min={0} max={15} step={1} size="xs"
            formatValue={(v) => `${DECAY_MS[Math.round(v)]} ms`} onChange={(v) => writeNibble('sr', false, Math.round(v))} />
          <svg data-lcd viewBox="0 0 100 42" className="flex-1 min-w-16 h-10 bg-dark-bg border border-dark-border rounded">
            <polyline points={env} fill="none" stroke={plotInk('var(--color-accent)')} strokeWidth={1.5} />
          </svg>
        </div>
      </Section>

      <Section title="Start Waveform">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {WAVEFORMS.map(w => (
            <InlineToggle key={w.bit} label={w.name} value={(firstwave & w.bit) !== 0} onChange={(on) => writeWaveBit(w.bit, on)} />
          ))}
          <InlineToggle label="Gate" value={(firstwave & 0x01) !== 0} onChange={(on) => writeWaveBit(0x01, on)} />
          <InlineToggle label="Sync" value={(firstwave & 0x02) !== 0} onChange={(on) => writeWaveBit(0x02, on)} />
          <InlineToggle label="Ring Modulation" value={(firstwave & 0x04) !== 0} onChange={(on) => writeWaveBit(0x04, on)} />
        </div>
      </Section>

      {/* In the first column, which has room: the column scrolls it, so it never runs under the table editor below. */}
      {showBytes && (
        <Section title="Bytes">
          {bytesPanel}
          <div className="flex flex-wrap gap-4">
            <TableBytes adapter={adapter} kind="wave" ptr={inst.wavePtr} />
            <TableBytes adapter={adapter} kind="pulse" ptr={inst.pulsePtr} />
            <TableBytes adapter={adapter} kind="filter" ptr={inst.filterPtr} />
            <TableBytes adapter={adapter} kind="speed" ptr={inst.speedPtr} />
          </div>
        </Section>
      )}

      </div>

      <div className="flex flex-col gap-1 min-w-0 min-h-0 overflow-y-auto">
      <Section
        title="Wave Program"
        actions={(
          <>
            {CHORDS.map(c => <Button key={c.label} size="sm" variant="ghost" onClick={() => applyChord(c.semitones)}>{c.label}</Button>)}
            <Button size="sm" onClick={addStep}>Add Step</Button>
          </>
        )}
      >
        {waveProg.steps.length === 0 && <div className="text-text-muted">No wave program. Add a step or pick a chord.</div>}
        {waveProg.steps.map((step, i) => (
          <div key={i} className="flex flex-wrap items-center gap-1 px-1 py-0.5 bg-dark-bgTertiary rounded">
            <span className="w-8 text-text-muted">Step {i + 1}</span>
            {step.isCommand ? (
              <span className="w-48 text-accent-highlight">
                {getCommandInfo((step.cmdByte ?? 0) & 0x0F).name}, value {step.cmdParam ?? 0}
              </span>
            ) : step.keepWaveform ? (
              <span className="w-48 text-text-secondary">Keep waveform</span>
            ) : (
              <>
                <div className="min-w-32">
                  <CustomSelect value={String(step.waveform & 0xF0)} options={WAVE_OPTIONS}
                    onChange={(v) => editStep(i, { waveform: Number(v) })} />
                </div>
                <InlineToggle label="Gate" value={step.gate} onChange={(on) => editStep(i, { gate: on })} />
              </>
            )}
            {!step.isCommand && (
              <div className="min-w-28">
                <CustomSelect value={String(step.noteOffset)} options={noteOptions(step.noteOffset)}
                  onChange={(v) => editStep(i, { noteOffset: Number(v) })} />
              </div>
            )}
            {/* The knob box is as wide as its label; "Wait" alone clipped the "15 frames" readout. */}
            <Knob label="Wait Time" value={step.delay} min={0} max={step.keepWaveform ? 60 : 15} step={1} size="xs"
              formatValue={(v) => `${Math.round(v)} frames`} onChange={(v) => editStep(i, { delay: Math.round(v) })} />
            <Button size="sm" variant="ghost" onClick={() => writeWave(waveProg.steps.filter((_, n) => n !== i), waveProg.loopStep)}>Remove</Button>
          </div>
        ))}
        {waveProg.steps.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-text-secondary">At the end</span>
            <div className="w-40">
              <CustomSelect
                value={waveProg.loopStep === null ? 'stop' : String(waveProg.loopStep)}
                options={[{ value: 'stop', label: 'Stop' }, ...waveProg.steps.map((_, n) => ({ value: String(n), label: `Loop to step ${n + 1}` }))]}
                onChange={(v) => writeWave(waveProg.steps, v === 'stop' ? null : Number(v))}
              />
            </div>
          </div>
        )}
      </Section>

      </div>

      <div className="flex flex-col gap-1 min-w-0 min-h-0 overflow-y-auto">
      <Section
        title="Pulse Width"
        actions={(
          <>
            <Button size="sm" variant="ghost" onClick={() => writePulse(sweep(0.1, 0.9))}>Sweep Up</Button>
            <Button size="sm" variant="ghost" onClick={() => writePulse(sweep(0.9, 0.1))}>Sweep Down</Button>
            <Button size="sm" variant="ghost" onClick={() => writePulse(wobble(0.5, 0.35))}>Wobble</Button>
            <Button size="sm" variant="ghost" onClick={() => adapter.setTablePointer('pulse', 0)}>Clear</Button>
          </>
        )}
      >
        <DrawCanvas values={pulseValues} color={accent} label="Pulse Width" onDraw={writePulse} />
      </Section>

      <Section
        title="Filter"
        actions={(
          <>
            <Button size="sm" variant="ghost" onClick={() => writeFilter({ cutoff: sweep(0.9, 0.1) })}>Sweep Down</Button>
            <Button size="sm" variant="ghost" onClick={() => writeFilter({ cutoff: sweep(0.1, 0.9) })}>Sweep Up</Button>
            <Button size="sm" variant="ghost" onClick={() => writeFilter({ cutoff: wobble(0.5, 0.4) })}>Wah</Button>
            <Button size="sm" variant="ghost" onClick={() => adapter.setTablePointer('filter', 0)}>Clear</Button>
          </>
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-28">
            <CustomSelect value={String(filterProg.mode)} options={FILTER_MODES.map(m => ({ value: String(m.value), label: m.label }))}
              onChange={(v) => writeFilter({ mode: Number(v) })} />
          </div>
          <Knob label="Resonance" value={filterProg.resonance} min={0} max={15} step={1} size="xs"
            onChange={(v) => writeFilter({ resonance: Math.round(v) })} />
          {[1, 2, 3].map(voice => (
            <Toggle key={voice} label={`Voice ${voice}`} size="sm" value={(filterProg.voices & (1 << (voice - 1))) !== 0}
              onChange={(on) => writeFilter({ voices: on ? filterProg.voices | (1 << (voice - 1)) : filterProg.voices & ~(1 << (voice - 1)) })} />
          ))}
        </div>
        <DrawCanvas values={filterProg.cutoff} color={highlight} label="Cutoff" onDraw={(cutoff) => writeFilter({ cutoff })} />
      </Section>

      <Section title="Timing">
        <div className="flex flex-wrap items-center gap-2">
          <Knob label="Gate Timer" value={gatetimer & 0x3F} min={1} max={63} step={1} size="xs"
            formatValue={(v) => `${Math.round(v)} frames`} onChange={(v) => writeGateTimer(0x3F, Math.round(v))} />
          <Knob label="Vibrato Delay" value={inst.vibdelay} min={0} max={255} step={1} size="xs"
            formatValue={(v) => `${Math.round(v)} frames`} onChange={(v) => adapter.writeInstrument({ vibdelay: Math.round(v) })} />
          <div className="flex flex-col gap-1">
            <InlineToggle label="Hard Restart" value={(gatetimer & GT_GATETIMER_NO_HARDRESTART) === 0}
              onChange={(on) => writeGateTimer(GT_GATETIMER_NO_HARDRESTART, on ? 0 : GT_GATETIMER_NO_HARDRESTART)} />
            <InlineToggle label="Gate Off Before Note" value={(gatetimer & GT_GATETIMER_NO_GATEOFF) === 0}
              onChange={(on) => writeGateTimer(GT_GATETIMER_NO_GATEOFF, on ? 0 : GT_GATETIMER_NO_GATEOFF)} />
          </div>
        </div>
      </Section>
      </div>
      </div>
    </div>
  );
};
