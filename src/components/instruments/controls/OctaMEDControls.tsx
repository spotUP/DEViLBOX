/**
 * OctaMEDControls.tsx — OctaMED SynthInstr editor
 *
 * Exposes all OctaMEDConfig parameters: playback knobs (volume, table speeds,
 * vibrato), vol command table, wf command table, and waveform preview.
 */

import { withAlpha } from '@components/ui/controlColor';
import { Button } from '@components/ui/Button';
import React, { useRef, useEffect, useCallback, useState } from 'react';
import type { OctaMEDConfig, UADEChipRamInfo } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { SectionLabel, SequenceEditor } from '@components/instruments/shared';
import { UADEChipEditor } from '@engine/uade/UADEChipEditor';
import { UADEEngine } from '@engine/uade/UADEEngine';

interface OctaMEDControlsProps {
  config: OctaMEDConfig;
  onChange: (updates: Partial<OctaMEDConfig>) => void;
  uadeChipRam?: UADEChipRamInfo;
}

type OMTab = 'params' | 'voltbl' | 'wftbl' | 'waveform';

type OMCell = 'hold' | 'jump' | 'command' | 'value' | 'other';

// What each table byte is, by the OctaMED player (octamed_synth.c): a command takes the byte after it as its
// argument, and that byte is no volume or waveform of its own.
const TABLE_ARGUMENT = {
  vol: new Set([0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xfa, 0xfe]),
  wave: new Set([0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf7, 0xfa, 0xfe]),
};
// eslint-disable-next-line react-refresh/only-export-components
export function tableCellClasses(table: ArrayLike<number>, kind: 'vol' | 'wave'): OMCell[] {
  let argument = false;
  let arpeggio = false; // the notes of FC ... FD, in the waveform table only
  return Array.from(table, (v) => {
    if (argument) { argument = false; return 'command'; }
    if (arpeggio || (kind === 'wave' && v === 0xfc)) { arpeggio = v !== 0xfd; return 'command'; }
    argument = TABLE_ARGUMENT[kind].has(v);
    if (v === 0xff || v === 0xfb) return 'hold';
    if (v === 0xfe || v === 0xfa) return 'jump';
    if (v >= 0xf0) return 'command';
    return v <= (kind === 'vol' ? 0x40 : 0x7f) ? 'value' : 'other';
  });
}

export const OctaMEDControls: React.FC<OctaMEDControlsProps> = ({ config, onChange, uadeChipRam }) => {
  const [activeTab, setActiveTab] = useState<OMTab>('params');
  const volCells = tableCellClasses(config.voltbl, 'vol');
  const waveCells = tableCellClasses(config.wftbl, 'wave');

  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  // Lazy chip editor singleton — only created when uadeChipRam is present
  const chipEditorRef = useRef<UADEChipEditor | null>(null);
  function getEditor(): UADEChipEditor | null {
    if (!uadeChipRam) return null;
    if (!chipEditorRef.current) {
      chipEditorRef.current = new UADEChipEditor(UADEEngine.getInstance());
    }
    return chipEditorRef.current;
  }

  const { accent, knob, dim, panelBg, panelStyle } = useInstrumentColors('#44aaff', { knob: '#66bbff', dim: '#001833' });

  const upd = useCallback(<K extends keyof OctaMEDConfig>(key: K, value: OctaMEDConfig[K]) => {
    onChange({ [key]: value } as Partial<OctaMEDConfig>);

    // Write-back to chip RAM so edits take effect in the running UADE player
    const editor = getEditor();
    if (!editor || !uadeChipRam) return;
    const base = uadeChipRam.instrBase;

    if (key === 'voltblSpeed') {
      void editor.writeU8(base + 18, value as number);
    } else if (key === 'wfSpeed') {
      void editor.writeU8(base + 19, value as number);
    } else if (key === 'loopStart') {
      // loopStart stored as bytes in config; chip RAM stores words
      void editor.writeU16(base + 10, Math.floor((value as number) / 2));
    } else if (key === 'loopLen') {
      // loopLen stored as bytes in config; chip RAM stores words
      void editor.writeU16(base + 12, Math.floor((value as number) / 2));
    } else if (key === 'voltbl') {
      void editor.writeBlock(base + 22, Array.from(value as Uint8Array));
    } else if (key === 'wftbl') {
      void editor.writeBlock(base + 150, Array.from(value as Uint8Array));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onChange, uadeChipRam]);

  // ── PARAMS TAB ──
  const renderParams = () => (
    <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>
      {/* Playback section */}
      <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
        <SectionLabel color={accent} label="Playback" />
        <div className="flex flex-wrap gap-4">
          <Knob
            value={config.volume}
            min={0}
            max={64}
            step={1}
            onChange={(v) => upd('volume', Math.round(v))}
            label="Volume"
            color={knob}
            size="md"
            formatValue={(v) => Math.round(v).toString()}
          />
          <Knob
            value={config.voltblSpeed}
            min={0}
            max={15}
            step={1}
            onChange={(v) => upd('voltblSpeed', Math.round(v))}
            label="Vol Tbl Speed"
            color={knob}
            formatValue={(v) => Math.round(v).toString()}
          />
          <Knob
            value={config.wfSpeed}
            min={0}
            max={15}
            step={1}
            onChange={(v) => upd('wfSpeed', Math.round(v))}
            label="WF Speed"
            color={knob}
            formatValue={(v) => Math.round(v).toString()}
          />
          <Knob
            value={config.vibratoSpeed}
            min={0}
            max={255}
            step={1}
            onChange={(v) => upd('vibratoSpeed', Math.round(v))}
            label="Vibrato Speed"
            color={knob}
            formatValue={(v) => Math.round(v).toString()}
          />
        </div>
        <div className="mt-2 text-[10px] text-text-muted">
          Vol Tbl Speed / WF Speed: ticks per table step (0 plays as 1)
        </div>
      </div>

      {/* Loop section — editable, writes through to chip RAM via upd() */}
      <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
        <SectionLabel color={accent} label="Loop" />
        <div className="flex gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider" style={{ color: accent, opacity: 0.5 }}>
              Loop Start (bytes)
            </span>
            <input
              type="number"
              min={0}
              step={2}
              value={config.loopStart}
              onChange={(e) => upd('loopStart', Math.max(0, parseInt(e.target.value) || 0))}
              className="w-24 text-sm font-mono border rounded px-2 py-1"
              style={{ background: 'var(--color-bg-tertiary)', borderColor: dim, color: accent }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider" style={{ color: accent, opacity: 0.5 }}>
              Loop Length (bytes)
            </span>
            <input
              type="number"
              min={0}
              step={2}
              value={config.loopLen}
              onChange={(e) => upd('loopLen', Math.max(0, parseInt(e.target.value) || 0))}
              className="w-24 text-sm font-mono border rounded px-2 py-1"
              style={{ background: 'var(--color-bg-tertiary)', borderColor: dim, color: accent }}
            />
          </div>
        </div>
      </div>
    </div>
  );

  // ── VOL TABLE TAB ──
  const renderVoltbl = () => (
    <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>
      <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
        <SectionLabel color={accent} label="Vol Command Table (128 bytes)" />

        {/* Legend */}
        <div className="flex flex-wrap gap-3 mb-3 text-[10px] font-mono">
          <span style={{ color: accent }}>FF, FB = end, hold the volume</span>
          <span style={{ color: 'var(--color-error)' }}>FE n = jump to step n, FA n = move the other table to step n</span>
          <span style={{ color: 'var(--color-text-muted)' }}>00–40 = set volume (0–64)</span>
          <span style={{ color: 'var(--color-text-secondary)' }}>F0 n = speed, F1 n = wait n steps, F2 / F3 n = slide down / up, F4 / F5 n = waveform n as envelope, once / looped, F6 = envelope off</span>
        </div>

        <div className="grid gap-0.5" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
          {Array.from(config.voltbl).map((v, i) => {
            const cls = volCells[i];
            let bg = 'var(--color-bg)';
            let color = 'var(--color-text-muted)';
            if (cls === 'hold')  { bg = withAlpha(accent, 0.1); color = accent; }
            if (cls === 'jump')  { bg = withAlpha('var(--color-error)', 0.1); color = 'var(--color-error)'; }
            if (cls === 'command')  { bg = 'var(--color-bg-secondary)'; color = 'var(--color-text-secondary)'; }
            if (cls === 'value' && v > 0) { bg = withAlpha('#3399cc', 0.1); color = '#3399cc'; }

            return (
              <div key={i} className="flex flex-col items-center">
                <span className="text-[8px] font-mono mb-0.5" style={{ color: 'var(--color-border-light)' }}>
                  {i.toString(16).padStart(2, '0').toUpperCase()}
                </span>
                <input
                  type="number"
                  value={v}
                  min={0}
                  max={255}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!isNaN(val)) {
                      const newArr = new Uint8Array(configRef.current.voltbl);
                      newArr[i] = Math.max(0, Math.min(255, val));
                      upd('voltbl', newArr);
                    }
                  }}
                  className="text-[9px] font-mono text-center border rounded py-0.5"
                  style={{
                    width: '100%',
                    background: bg,
                    borderColor: cls !== 'value' || v > 0 ? dim : 'var(--color-bg-tertiary)',
                    color,
                    minWidth: 0,
                    padding: '2px 1px',
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  // ── WF TABLE TAB ──
  const renderWftbl = () => (
    <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>
      <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
        <SectionLabel color={accent} label="WF Command Table (128 bytes)" />

        {/* Legend */}
        <div className="flex flex-wrap gap-3 mb-3 text-[10px] font-mono">
          <span style={{ color: accent }}>FF, FB = end, hold</span>
          <span style={{ color: 'var(--color-error)' }}>FE n = jump to step n, FA n = move the other table to step n</span>
          <span style={{ color: 'var(--color-success)' }}>00–7F = select waveform</span>
          <span style={{ color: 'var(--color-text-secondary)' }}>F0 n = speed, F1 n = wait n steps, F2 / F3 n = period slide, F4 n = vibrato depth, F5 n = vibrato speed, F6 = reset, F7 n = vibrato waveform, FC ... FD = arpeggio</span>
        </div>

        <div className="grid gap-0.5" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
          {Array.from(config.wftbl).map((v, i) => {
            const cls = waveCells[i];
            let bg = 'var(--color-bg)';
            let color = 'var(--color-text-muted)';
            if (cls === 'hold')    { bg = withAlpha(accent, 0.1); color = accent; }
            if (cls === 'jump')    { bg = withAlpha('var(--color-error)', 0.1); color = 'var(--color-error)'; }
            if (cls === 'command')    { bg = 'var(--color-bg-secondary)'; color = 'var(--color-text-secondary)'; }
            if (cls === 'value') { bg = withAlpha('#44cc88', 0.1); color = '#44cc88'; }

            return (
              <div key={i} className="flex flex-col items-center">
                <span className="text-[8px] font-mono mb-0.5" style={{ color: 'var(--color-border-light)' }}>
                  {i.toString(16).padStart(2, '0').toUpperCase()}
                </span>
                <input
                  type="number"
                  value={v}
                  min={0}
                  max={255}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!isNaN(val)) {
                      const newArr = new Uint8Array(configRef.current.wftbl);
                      newArr[i] = Math.max(0, Math.min(255, val));
                      upd('wftbl', newArr);
                    }
                  }}
                  className="text-[9px] font-mono text-center border rounded py-0.5"
                  style={{
                    width: '100%',
                    background: bg,
                    borderColor: cls !== 'other' ? dim : 'var(--color-bg-tertiary)',
                    color,
                    minWidth: 0,
                    padding: '2px 1px',
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  // ── WAVEFORM TAB ── editable waveform data with SequenceEditor
  const renderWaveform = () => (
    <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>
      {config.waveforms.map((wf, idx) => (
        <div key={idx} className={`rounded-lg border p-3 ${panelBg}`} style={panelStyle}>
          <SectionLabel color={accent} label={`Wave ${idx + 1}`} />
          <SequenceEditor
            label={`Wave ${idx + 1}`}
            data={Array.from(wf)}
            onChange={(d) => {
              const newWaveforms = configRef.current.waveforms.map((w, i) =>
                i === idx ? new Int8Array(d) : w
              );
              onChange({ waveforms: newWaveforms });
            }}
            min={-128} max={127}
            bipolar
            fixedLength
            color={knob}
            height={72}
          />
        </div>
      ))}

      {config.waveforms.length === 0 && (
        <div className="text-xs text-text-muted p-3">No waveforms defined.</div>
      )}
    </div>
  );

  const TAB_LABELS: [OMTab, string][] = [
    ['params',   'Parameters'],
    ['voltbl',   'Vol Table'],
    ['wftbl',    'WF Table'],
    ['waveform', 'Waveforms'],
  ];

  return (
    <div className="flex flex-col h-full">
      {/* Tab bar */}
      <div className="flex border-b items-center" style={{ borderColor: dim }}>
        {TAB_LABELS.map(([id, label]) => (
          <Button variant="default" size="sm" role="tab" aria-selected={activeTab === id}
            key={id}
            onClick={() => setActiveTab(id)}
            className={`px-3 py-2 text-xs uppercase tracking-wider transition-colors border-b-2 ${activeTab === id ? 'border-accent-primary text-accent-primary bg-dark-bgSecondary' : 'border-transparent text-text-muted'}`}
          >
            {label}
          </Button>
        ))}
      </div>

      {activeTab === 'params'   && renderParams()}
      {activeTab === 'voltbl'   && renderVoltbl()}
      {activeTab === 'wftbl'    && renderWftbl()}
      {activeTab === 'waveform' && renderWaveform()}
    </div>
  );
};
