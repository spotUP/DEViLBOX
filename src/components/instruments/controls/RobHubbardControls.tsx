/**
 * RobHubbardControls.tsx — Rob Hubbard instrument editor
 *
 * Exposes all RobHubbardConfig parameters: sample volume, loop, vibrato
 * table, wobble bounds, tuning, and read-only waveform/vibrato preview.
 */

import { Button } from '@components/ui/Button';
import React, { useRef, useEffect, useCallback, useState } from 'react';
import type { RobHubbardConfig, UADEChipRamInfo } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { SectionLabel, SequenceEditor, WaveformThumbnail } from '@components/instruments/shared';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { UADEChipEditor } from '@/engine/uade/UADEChipEditor';
import { UADEEngine } from '@/engine/uade/UADEEngine';
import { RH_RECORD, RH_VIBRATO_RESTART } from '@/lib/import/formats/rhWalk';

interface RobHubbardControlsProps {
  config: RobHubbardConfig;
  onChange: (updates: Partial<RobHubbardConfig>) => void;
  /** Present when this instrument was loaded via UADE's native RobHubbard parser. */
  uadeChipRam?: UADEChipRamInfo;
}

/** The word of the player's instrument record each knob sets. */
const RECORD_WORD: Partial<Record<keyof RobHubbardConfig, number>> = {
  sampleVolume: RH_RECORD.volume, divider: RH_RECORD.vibratoDivisor, vibratoIdx: RH_RECORD.wave, hiPos: RH_RECORD.wobbleMax, loPos: RH_RECORD.wobbleMin,
};

type RHTab = 'main' | 'vibwave' | 'sample';

export const RobHubbardControls: React.FC<RobHubbardControlsProps> = ({ config, onChange, uadeChipRam }) => {
  const [activeTab, setActiveTab] = useState<RHTab>('main');

  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const chipEditorRef = useRef<UADEChipEditor | null>(null);
  const getEditor = useCallback(() => {
    if (!chipEditorRef.current) {
      chipEditorRef.current = new UADEChipEditor(UADEEngine.getInstance());
    }
    return chipEditorRef.current;
  }, []);

  const { accent, knob, dim, panelBg, panelStyle } = useInstrumentColors('#44aaff', { knob: '#66bbff', dim: '#001833' });

  const upd = useCallback(<K extends keyof RobHubbardConfig>(key: K, value: RobHubbardConfig[K]) => {
    onChange({ [key]: value } as Partial<RobHubbardConfig>);
    const { instrumentRecord, vibratoWaves, vibratoWavesEnd } = uadeChipRam?.sections ?? {};
    if (!uadeChipRam || !instrumentRecord || !vibratoWaves) return;
    const write = async (address: number, bytes: Uint8Array): Promise<void> => {
      const base = await getEditor().getModuleBase();
      const inFile = address - uadeChipRam.moduleBase;
      if (base) await getEditor().writeBytes(base + inFile, bytes, inFile);
    };
    const word = RECORD_WORD[key];
    if (key === 'vibTable') {
      // Other data follows the waves, and the last wave must end inside them
      const room = vibratoWavesEnd - vibratoWaves;
      const waves = Uint8Array.from((value as number[]).slice(0, room), (v) => v & 0xff);
      if (waves.length === room) waves[room - 1] = RH_VIBRATO_RESTART;
      void write(vibratoWaves, waves);
    } else if (word !== undefined) {
      const { vibTable, sampleData } = configRef.current;
      let number = value as number;
      // The player checks neither: a start on or past the last restart byte has no end, and the wobble writes into the sample
      if (key === 'vibratoIdx' && (vibTable[number] === undefined || (vibTable[number] & 0xff) === RH_VIBRATO_RESTART)) number = 0;
      if (key === 'hiPos' || key === 'loPos') number = Math.min(number, Math.max(0, sampleData.length - 1));
      void write(instrumentRecord + word, new Uint8Array([(number >> 8) & 0xff, number & 0xff]));
    }
  }, [onChange, uadeChipRam, getEditor]);

  const InfoValue: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <div className="flex flex-col gap-0.5">
      <span className="text-[9px] font-bold uppercase tracking-wider" style={{ color: accent, opacity: 0.5 }}>
        {label}
      </span>
      <span className="text-[11px] font-mono" style={{ color: accent }}>
        {value}
      </span>
    </div>
  );

  // ── MAIN TAB ──
  const renderMain = () => (
    <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>

      {/* Sample */}
      <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
        <SectionLabel color={accent} label="Sample" />
        <div className="flex gap-3 items-start flex-wrap">
          <Knob modulationLane="robHubbard.sampleVolume" value={config.sampleVolume} min={0} max={64} step={1}
            onChange={(v) => upd('sampleVolume', Math.round(v))}
            label="Volume" color={knob}
            formatValue={(v) => Math.round(v).toString()} />
          <div className="flex flex-col gap-2">
            <InfoValue
              label="Loop Offset"
              value={config.loopOffset < 0 ? 'No loop' : config.loopOffset.toString()}
            />
            <InfoValue
              label="Sample Length"
              value={`${config.sampleLen} bytes`}
            />
          </div>
        </div>
      </div>

      {/* Vibrato */}
      <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
        <SectionLabel color={accent} label="Vibrato" />
        <div className="flex gap-4 items-center">
          <Knob paramKey="robhubbard.divider" value={config.divider} min={0} max={255} step={1}
            onChange={(v) => upd('divider', Math.round(v))}
            label="Depth Divisor" color={knob}
            formatValue={(v) => Math.round(v).toString()} />
          <Knob modulationLane="robHubbard.vibratoIdx" value={config.vibratoIdx} min={0} max={255} step={1}
            onChange={(v) => upd('vibratoIdx', Math.round(v))}
            label="Start Index" color={knob}
            formatValue={(v) => Math.round(v).toString()} />
          <span className="text-[10px] text-text-muted">Divisor 0 = disabled</span>
        </div>
      </div>

      {/* Wobble */}
      <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
        <SectionLabel color={accent} label="Wobble" />
        <div className="flex gap-4 items-center">
          <Knob value={config.hiPos} min={0} max={255} step={1}
            onChange={(v) => upd('hiPos', Math.round(v))}
            label="Upper Bound" color={knob}
            formatValue={(v) => Math.round(v).toString()} />
          <Knob value={config.loPos} min={0} max={255} step={1}
            onChange={(v) => upd('loPos', Math.round(v))}
            label="Lower Bound" color={knob}
            formatValue={(v) => Math.round(v).toString()} />
          <span className="text-[10px] text-text-muted">Upper 0 = disabled</span>
        </div>
      </div>

      {/* Tuning */}
      <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
        <SectionLabel color={accent} label="Tuning" />
        <div className="flex gap-4 items-center flex-wrap">
          <div className="flex flex-col gap-1">
            <span className="text-[9px] font-bold uppercase tracking-wider" style={{ color: accent, opacity: 0.5 }}>
              Relative
            </span>
            <input
              type="number"
              value={config.relative}
              min={256}
              max={16383}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                if (!isNaN(val)) {
                  upd('relative', Math.max(256, Math.min(16383, val)));
                }
              }}
              className="text-[11px] font-mono text-center border rounded py-1 px-2"
              style={{
                width: '72px',
                background: 'var(--color-bg-tertiary)',
                borderColor: dim,
                color: accent,
              }}
            />
          </div>
          <span className="text-[10px] font-mono" style={{ color: accent, opacity: 0.6 }}>
            3579545 / {config.relative} ≈ {Math.round(3579545 / Math.max(1, config.relative))} Hz
          </span>
        </div>
      </div>
    </div>
  );

  // ── VIBWAVE TAB ──
  const renderVibwave = () => {
    const vib = config.vibTable ?? [];
    const hasData = vib.length > 0;

    return (
      <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>
        <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
          <SectionLabel color={accent} label="Vibrato Wave Table" />
          {hasData ? (
            <>
              <SequenceEditor
                label="Vibrato Wave"
                data={vib}
                onChange={(d) => upd('vibTable', d)}
                min={-128} max={127}
                bipolar
                fixedLength
                color={accent}
                height={72}
              />
              <div className="text-[10px] font-mono mt-1" style={{ color: accent, opacity: 0.5 }}>
                {vib.length} entries · starting index: {config.vibratoIdx}
              </div>
            </>
          ) : (
            <div className="text-[11px] font-mono" style={{ color: 'var(--color-text-muted)' }}>
              No vibrato table data
            </div>
          )}
        </div>
      </div>
    );
  };

  // ── SAMPLE TAB ──
  const renderSample = () => {
    const raw = config.sampleData ?? [];
    const hasData = raw.length > 0;

    // Subsample to max 512 points for WaveformThumbnail display
    const MAX_POINTS = 512;
    const stride = Math.max(1, Math.ceil(raw.length / MAX_POINTS));
    const samples: number[] = [];
    for (let i = 0; i < raw.length; i += stride) {
      // Convert signed byte (-128..127) to 0..255 for WaveformThumbnail
      samples.push((raw[i] & 0xff));
    }

    return (
      <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>
        <div className={`rounded-lg border p-3 ${panelBg} break-inside-avoid`} style={panelStyle}>
          <SectionLabel color={accent} label="Sample Waveform" />
          {hasData ? (
            <>
              <div className="mb-2 rounded overflow-hidden">
                <WaveformThumbnail
                  data={samples}
                  maxValue={255}
                  width={320} height={64}
                  color={knob}
                  style="line"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-mono" style={{ color: accent, opacity: 0.6 }}>
                  {config.sampleLen} bytes total
                </span>
                <span className="text-[10px] text-text-muted">
                  (read-only — from parsed binary)
                </span>
              </div>
            </>
          ) : (
            <div className="text-[11px] font-mono" style={{ color: 'var(--color-text-muted)' }}>
              No sample data
            </div>
          )}
        </div>
      </div>
    );
  };

  const TABS: Array<[RHTab, string]> = [
    ['main',    'Parameters'],
    ['vibwave', 'Vib Wave'],
    ['sample',  'Sample'],
  ];

  return (
    <div className="flex flex-col h-full">
      <div className="flex border-b" style={{ borderColor: dim }}>
        {TABS.map(([id, label]) => (
          <Button variant="default" size="sm" role="tab" aria-selected={activeTab === id} key={id}
            onClick={() => setActiveTab(id)}
            className={`px-4 py-2 text-xs uppercase tracking-wider transition-colors border-b-2 ${activeTab === id ? 'border-accent-primary text-accent-primary bg-dark-bgSecondary' : 'border-transparent text-text-muted'}`}>
            {label}
          </Button>
        ))}
      </div>
      {activeTab === 'main'    && renderMain()}
      {activeTab === 'vibwave' && renderVibwave()}
      {activeTab === 'sample'  && renderSample()}
    </div>
  );
};
