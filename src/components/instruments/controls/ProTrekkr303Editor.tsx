/**
 * ProTrekkr303Editor - the original 303 editor (hitchhikr/protrekkr src/editors/editor_303.cpp), maximized:
 * two units, 4 banks of 8 patterns of up to 16 steps, the knobs, scale and pattern length, and the step
 * controls of the original screen (13-key keyboard, Step Back / Forward, Note, Slide, Accent, Transpose
 * Up / Down, All Notes Up / Down, copy buffers, random, clear, reset). The original editor is mouse only.
 * Shown as the editor of a "303 Unit" instrument slot: the full DB303 panel (fields ProTrekkr lacks render
 * disabled) above the pattern sequencer of that unit.
 * Edits are song-field edits (protrekkr303Editor.ts): the grid's 303 channels show them, the replayer plays them.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { TB303Config } from '@typedefs/instrument';
import { Button } from '@components/ui/Button';
import { DB303ResponsivePanel } from '@components/instruments/controls/DB303ResponsivePanel';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { ParamSection, PARAM_LABEL as LABEL } from '@components/instruments/shared';
import { useFormatStore } from '@stores/useFormatStore';
import { openProTrekkrSong, readProTrekkrField } from '@/engine/protrekkr/protrekkrGridWasm';
import { protrekkrFieldValue } from '@/engine/protrekkr/protrekkrFieldEdits';
import {
  PTK303_ACCENT, PTK303_DOWN, PTK303_NOTE, PTK303_SLIDE, PTK303_UP, ptk303PatternIndex, ptk303PatternOp,
  ptk303ShiftTones, ptk303StepIndex, ptk303WrapStep, setPtk303Field, setPtk303Step, type Ptk303PatternData,
} from '@/engine/protrekkr/protrekkr303Editor';
import { PTK303_KNOB_FIELDS, PTK303_PANEL_PARAMS, applyPtk303PanelChange, ptk303PanelConfig } from '@/engine/protrekkr/protrekkr303KnobAdapter';

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C (upper)'];
const BANKS = ['A', 'B', 'C', 'D'];
const UNIT_FIELDS = [...Object.values(PTK303_KNOB_FIELDS), '303.waveform', '303.scale', '303.selectedpattern', '303.volume'];
const STEP_FLAGS = [
  { bit: PTK303_NOTE, label: 'Note (off = Rest)' }, { bit: PTK303_SLIDE, label: 'Slide' }, { bit: PTK303_ACCENT, label: 'Accent' },
  { bit: PTK303_UP, label: 'Transpose Up' }, { bit: PTK303_DOWN, label: 'Transpose Down' },
];
const COPY_BUFFERS = [0, 1, 2, 3].map((b) => ({ value: String(b), label: `Copy Buffer ${b + 1}` }));

type FileFields = Record<string, number[]>;

export interface ProTrekkr303EditorProps {
  /** 0 = 303 Unit 1, 1 = 303 Unit 2. */
  unit: number;
}

export const ProTrekkr303Editor: React.FC<ProTrekkr303EditorProps> = ({ unit }) => {
  const fileData = useFormatStore((s) => s.protrekkrFileData);
  const edits = useFormatStore((s) => s.protrekkrFieldEdits);
  const [file, setFile] = useState<FileFields | null>(null);
  const [editSteps, setEditSteps] = useState<number[][]>(() => [0, 1].map(() => Array(32).fill(0)));
  const [copyBuffer, setCopyBuffer] = useState(0);
  const [buffers, setBuffers] = useState<(Ptk303PatternData | null)[]>([null, null, null, null]);

  useEffect(() => {
    if (!fileData) return;
    let live = true;
    void openProTrekkrSong(new Uint8Array(fileData)).then((m) => {
      const read = (name: string, n: number) => Array.from({ length: n }, (_, i) => readProTrekkrField(m, name, i));
      const f: FileFields = { '303.tone': read('303.tone', 1024), '303.flags': read('303.flags', 1024), '303.length': read('303.length', 64) };
      for (const name of UNIT_FIELDS) f[name] = read(name, 2);
      if (live) setFile(f);
    }).catch((err) => console.warn('[ProTrekkr303Editor] could not read the 303 data:', err));
    return () => { live = false; };
  }, [fileData]);

  const panelConfigRef = useRef<TB303Config | null>(null);
  const onPanelChange = useCallback((updates: Partial<TB303Config>) => {
    if (panelConfigRef.current) applyPtk303PanelChange(updates, panelConfigRef.current, unit);
  }, [unit]);

  if (!fileData || !file) {
    return <div className="p-4 text-text-muted font-mono text-xs">{fileData ? 'Reading the 303 data...' : 'Load a ProTrekkr song to edit its 303 units.'}</div>;
  }

  const val = (name: string, index: number) => protrekkrFieldValue(edits, file[name], name, index);
  const panelConfig = ptk303PanelConfig((f) => val(f, unit));
  panelConfigRef.current = panelConfig;
  const pattern = val('303.selectedpattern', unit);
  const length = Math.min(16, Math.max(1, val('303.length', ptk303PatternIndex(unit, pattern))));
  const step = Math.min(editSteps[unit][pattern], length - 1);
  const stepTone = (s: number) => val('303.tone', ptk303StepIndex(unit, pattern, s));
  const stepFlags = (s: number) => val('303.flags', ptk303StepIndex(unit, pattern, s)) >>> 0;
  const patternData = (): Ptk303PatternData => ({
    tone: Array.from({ length: 16 }, (_, s) => stepTone(s)), flags: Array.from({ length: 16 }, (_, s) => stepFlags(s)),
  });
  const writePattern = (p: Ptk303PatternData) => p.tone.forEach((t, s) => setPtk303Step(unit, pattern, s, t, p.flags[s]));
  const setStep = (s: number) => setEditSteps((all) => all.map((u, k) => (k === unit ? u.map((v, p) => (p === pattern ? s : v)) : u)));
  const setLength = (n: number) => {
    const next = Math.min(16, Math.max(1, n));
    setPtk303Field('303.length', ptk303PatternIndex(unit, pattern), next);
    if (step >= next) setStep(next - 1);
  };
  const scale = val('303.scale', unit);
  const setScale = (n: number) => setPtk303Field('303.scale', unit, Math.min(16, Math.max(1, n)));
  const bank = Math.floor(pattern / 8);
  const toneName = (s: number) => ((stepFlags(s) & PTK303_NOTE) ? KEYS[stepTone(s)]?.replace(' (upper)', "'") ?? String(stepTone(s)) : 'Rest');

  return (
      <div className="flex flex-col gap-2 p-3 overflow-auto bg-dark-bg text-text-primary">
        {/* Full DB303 panel; key remounts its live-subscribed knobs per unit. */}
        <DB303ResponsivePanel key={unit} config={panelConfig} onChange={onPanelChange} enabledParams={PTK303_PANEL_PARAMS}
          headerActions={<Button size="sm" title="Copy the tune knob of the other unit"
            onClick={() => setPtk303Field('303.tune', unit, val('303.tune', 1 - unit))}>Tune To Other Unit</Button>} />
        <ParamSection className="!flex-row flex-wrap items-center !gap-4">
          <span className={LABEL}>{`303 Unit ${unit + 1}, Bank ${BANKS[bank]}, Pattern ${(pattern % 8) + 1}`}</span>
          <div className="flex flex-wrap items-center gap-1">
            <span className={LABEL}>Bank</span>
            {BANKS.map((b, i) => (
              <Button key={b} size="sm" variant={i === bank ? 'primary' : 'default'}
                onClick={() => setPtk303Field('303.selectedpattern', unit, i * 8 + (pattern % 8))}>{b}</Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className={LABEL}>Pattern</span>
            {Array.from({ length: 8 }, (_, n) => (
              <Button key={n} size="sm" variant={n === pattern % 8 ? 'primary' : 'default'}
                onClick={() => setPtk303Field('303.selectedpattern', unit, bank * 8 + n)}>{n + 1}</Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className={LABEL}>Pattern Steps</span>
            <Button size="sm" onClick={() => setLength(length - 1)}>-</Button>
            <span className="font-mono text-xs w-6 text-center">{length}</span>
            <Button size="sm" onClick={() => setLength(length + 1)}>+</Button>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className={LABEL}>Scale</span>
            <Button size="sm" onClick={() => setScale(scale - 1)}>-</Button>
            <span className="font-mono text-xs w-6 text-center">{scale}</span>
            <Button size="sm" onClick={() => setScale(scale + 1)}>+</Button>
          </div>
        </ParamSection>

        <ParamSection>
          <div className="flex items-center gap-1 flex-wrap">
            <Button size="sm" onClick={() => setStep(ptk303WrapStep(step, -1, length))}>Step Back</Button>
            {Array.from({ length: 16 }, (_, s) => (
              <Button key={s} size="sm" disabled={s >= length} variant={s === step ? 'primary' : 'default'}
                className="w-12 font-mono" title={`Step ${s + 1}`} onClick={() => setStep(s)}>{toneName(s)}</Button>
            ))}
            <Button size="sm" onClick={() => setStep(ptk303WrapStep(step, 1, length))}>Step Forward</Button>
          </div>
          <div className="flex items-center gap-1 flex-wrap mt-2">
            <span className={LABEL}>Note</span>
            {KEYS.map((k, tone) => (
              <Button key={k} size="sm" variant={stepTone(step) === tone ? 'primary' : 'default'}
                onClick={() => setPtk303Step(unit, pattern, step, tone, stepFlags(step))}>{k}</Button>
            ))}
          </div>
          <div className="flex items-center gap-4 flex-wrap mt-2">
            {STEP_FLAGS.map((f) => (
              <Toggle key={f.bit} label={f.label} size="sm" tone="primary" value={(stepFlags(step) & f.bit) !== 0}
                onChange={(on) => setPtk303Step(unit, pattern, step, stepTone(step), on ? stepFlags(step) | f.bit : stepFlags(step) & ~f.bit)} />
            ))}
          </div>
        </ParamSection>

        <ParamSection className="!flex-row flex-wrap items-center !gap-2">
          <Button size="sm" onClick={() => writePattern({ ...patternData(), tone: ptk303ShiftTones(patternData().tone, 1) })}>All Notes Up</Button>
          <Button size="sm" onClick={() => writePattern({ ...patternData(), tone: ptk303ShiftTones(patternData().tone, -1) })}>All Notes Down</Button>
          <CustomSelect value={String(copyBuffer)} onChange={(v) => setCopyBuffer(Number(v))} options={COPY_BUFFERS}
            className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs" />
          <Button size="sm" onClick={() => { const p = patternData(); setBuffers((all) => all.map((b, i) => (i === copyBuffer ? p : b))); }}>Copy Pattern</Button>
          <Button size="sm" disabled={!buffers[copyBuffer]}
            onClick={() => { const b = buffers[copyBuffer]; if (b) writePattern(b); }}>Paste Pattern</Button>
          <Button size="sm" onClick={() => writePattern(ptk303PatternOp(patternData(), 'randomTones'))}>Random Tones</Button>
          <Button size="sm" onClick={() => writePattern(ptk303PatternOp(patternData(), 'randomFlags'))}>Random Flags</Button>
          <Button size="sm" onClick={() => writePattern(ptk303PatternOp(patternData(), 'randomNotes'))}>Random Notes</Button>
          <Button size="sm" variant="danger" onClick={() => writePattern(ptk303PatternOp(patternData(), 'clear'))}>Clear Pattern</Button>
          <Button size="sm" onClick={() => writePattern(ptk303PatternOp(patternData(), 'reset'))}>Reset Pattern</Button>
        </ParamSection>
      </div>
  );
};

export default ProTrekkr303Editor;
