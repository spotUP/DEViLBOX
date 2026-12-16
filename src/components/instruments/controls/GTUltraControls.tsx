/**
 * GTUltraControls.tsx — GoatTracker Ultra instrument editor
 *
 * Three tabs:
 *   1. Instrument — ADSR, waveform (+ sync/ring/test), gate, hard-restart,
 *      panning, vibrato, table pointers, effect cheatsheet
 *   2. Tables — Wave/Pulse/Filter/Speed table editors (PatternEditorCanvas)
 *   3. SID Monitor — Live register display from the running SID emulation
 */

import { Toggle } from '@components/controls/Toggle';
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import type { GTUltraConfig } from '@typedefs/instrument/exotic';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { EnvelopeVisualization, SectionLabel, NumBox } from '@components/instruments/shared';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { GTSoundDesigner } from '@/components/gtultra/GTSoundDesigner';
import { Sid303Panel } from '@/components/gtultra/Sid303Panel';
import { Sid303VoicePanel } from '@/components/gtultra/Sid303VoicePanel';
import { GTUltraTableStudioModal } from '@/components/gtultra/GTUltraTableStudioModal';
import { Button } from '@components/ui/Button';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';

// ── Types ──

interface GTUltraControlsProps {
  config: GTUltraConfig;
  instrumentId: number;
  onChange: (updates: Partial<GTUltraConfig>) => void;
}

type GTTab = 'designer' | 'sid303' | 'tables' | 'monitor';

// ── Constants ──

import { ATTACK_MS, DECAY_MS, GT_GATETIMER_NO_GATEOFF, GT_GATETIMER_NO_HARDRESTART } from '@/lib/gtultra/GTVisualMapping';
import { Knob } from '@components/controls/Knob';
const RELEASE_MS = DECAY_MS;

const SID_VOICE_REGS = [
  { offset: 0, label: 'Freq Lo' }, { offset: 1, label: 'Freq Hi' },
  { offset: 2, label: 'PW Lo' }, { offset: 3, label: 'PW Hi' },
  { offset: 4, label: 'Control' }, { offset: 5, label: 'AD' }, { offset: 6, label: 'SR' },
] as const;

const SID_GLOBAL_REGS = [
  { offset: 21, label: 'FC Lo' }, { offset: 22, label: 'FC Hi' },
  { offset: 23, label: 'Res/Filt' }, { offset: 24, label: 'Mode/Vol' },
] as const;

const WAVEFORM_BITS = [
  { bit: 4, label: 'TRI', name: 'Triangle' },
  { bit: 5, label: 'SAW', name: 'Sawtooth' },
  { bit: 6, label: 'PUL', name: 'Pulse' },
  { bit: 7, label: 'NOI', name: 'Noise' },
] as const;

const WAVEFORM_EXTRAS = [
  { bit: 1, label: 'SYNC', name: 'Sync' },
  { bit: 2, label: 'RING', name: 'Ring Mod' },
  { bit: 3, label: 'TEST', name: 'Test Bit' },
] as const;

const hex2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');

// Table column definitions — each table has L/R hex columns
const makeTableCol = (color: string) => [
  { key: 'left', label: 'L', charWidth: 2, type: 'hex' as const, hexDigits: 2 as const, color, emptyColor: '#334', emptyValue: 0, formatter: hex2 },
  { key: 'right', label: 'R', charWidth: 2, type: 'hex' as const, hexDigits: 2 as const, color, emptyColor: '#334', emptyValue: 0, formatter: hex2 },
];

const TABLE_DEFS = [
  { key: 'wave' as const, label: 'Wave', color: 'var(--color-success)', ptrKey: 'wavePtr' as const, cols: makeTableCol('#60e060') },
  { key: 'pulse' as const, label: 'Pulse', color: 'var(--color-error)', ptrKey: 'pulsePtr' as const, cols: makeTableCol('#ff8866') },
  { key: 'filter' as const, label: 'Filter', color: 'var(--color-warning)', ptrKey: 'filterPtr' as const, cols: makeTableCol('#ffcc00') },
  { key: 'speed' as const, label: 'Speed', color: 'var(--color-accent)', ptrKey: 'speedPtr' as const, cols: makeTableCol('#6699ff') },
];

const EFFECT_REF = [
  '0=NOP', '1=PortaUp', '2=PortaDn', '3=TonePorta',
  '4=Vibrato', '5=SetAD', '6=SetSR', '7=SetWave',
  '8=WavPtr', '9=PulPtr', 'A=FilPtr', 'B=FilCtrl',
  'C=Cutoff', 'D=MasVol', 'E=FunkTmp', 'F=Tempo',
];

const WAVE_CMD_REF = [
  '01-0F=Delay', '10-DF=Waveform', 'E0-EF=Silent',
  'F0=NOP', 'F1=PortaUp', 'F2=PortaDn', 'F3=TonePorta',
  'F4=Vibrato', 'F5=SetAD', 'F6=SetSR', 'F7=SetWave',
  'F9=PulPtr', 'FA=FilPtr', 'FB=FilCtrl',
  'FC=Cutoff', 'FD=MasVol', 'FF=Jump',
];

// ── Component ──

export const GTUltraControls: React.FC<GTUltraControlsProps> = ({
  config: _config,
  instrumentId: _instrumentId,
  onChange,
}) => {
  const [activeTab, setActiveTab] = useState<GTTab>('designer');
  const sid303Slot = useGTUltraStore((s) => s.currentInstrument);
  const [showEffectRef, setShowEffectRef] = useState(false);
  const [showTableRef, setShowTableRef] = useState(false);
  const [studioTable, setStudioTable] = useState<typeof TABLE_DEFS[number]['key'] | null>(null);

  const { accent: accentColor, dim: dimColor, panelBg, panelStyle } = useInstrumentColors('#44ff88', { dim: '#1a3328' });

  // Read live instrument data from GT store (updates when switching instruments)
  const currentInstrument = useGTUltraStore((s) => s.currentInstrument);
  const instrumentData = useGTUltraStore((s) => s.instrumentData);
  const inst = instrumentData[currentInstrument];

  // Build a live config from GT store instrument data
  const config = useMemo(() => ({
    ..._config,
    ad: inst?.ad ?? _config.ad,
    sr: inst?.sr ?? _config.sr,
    firstwave: inst?.firstwave ?? _config.firstwave,
    gatetimer: inst?.gatetimer ?? _config.gatetimer,
    vibdelay: inst?.vibdelay ?? _config.vibdelay,
    wavePtr: inst?.wavePtr ?? _config.wavePtr,
    pulsePtr: inst?.pulsePtr ?? _config.pulsePtr,
    filterPtr: inst?.filterPtr ?? _config.filterPtr,
    speedPtr: inst?.speedPtr ?? _config.speedPtr,
  }), [_config, inst]);

  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  // Store data
  const sidRegisters = useGTUltraStore((s) => s.sidRegisters);
  const sidCount = useGTUltraStore((s) => s.sidCount);
  const tableData = useGTUltraStore((s) => s.tableData);
  const playbackPos = useGTUltraStore((s) => s.playbackPos);
  const isPlaying = useGTUltraStore((s) => s.playing);

  // ADSR
  const attack  = (config.ad >> 4) & 0xF;
  const decay   = config.ad & 0xF;
  const sustain = (config.sr >> 4) & 0xF;
  const release = config.sr & 0xF;
  const gate = !!(config.firstwave & 0x01);

  // Gatetimer bits 6-7 disable behaviour (gplay.c): $40 skips the gate off, $80 skips the hard restart
  const gateTimerValue = config.gatetimer & 0x3F;
  const hardRestartEnabled = !(config.gatetimer & GT_GATETIMER_NO_HARDRESTART);
  const gateOffEnabled = !(config.gatetimer & GT_GATETIMER_NO_GATEOFF);

  // Panning (upper nibble = min, lower = max)
  const panVal = (config as unknown as Record<string, number>).pan ?? 0x88;
  const panMin = (panVal >> 4) & 0xF;
  const panMax = panVal & 0xF;

  // ADSR callbacks
  const setAttack = useCallback((v: number) => {
    const c = configRef.current; onChange({ ad: (v << 4) | (c.ad & 0xF) });
  }, [onChange]);
  const setDecay = useCallback((v: number) => {
    const c = configRef.current; onChange({ ad: (c.ad & 0xF0) | v });
  }, [onChange]);
  const setSustain = useCallback((v: number) => {
    const c = configRef.current; onChange({ sr: (v << 4) | (c.sr & 0xF) });
  }, [onChange]);
  const setRelease = useCallback((v: number) => {
    const c = configRef.current; onChange({ sr: (c.sr & 0xF0) | v });
  }, [onChange]);

  const toggleWaveBit = useCallback((bit: number) => {
    onChange({ firstwave: configRef.current.firstwave ^ (1 << bit) });
  }, [onChange]);
  const toggleGate = useCallback(() => {
    onChange({ firstwave: configRef.current.firstwave ^ 0x01 });
  }, [onChange]);

  // ── Helpers ──

  const AdsrSlider = ({ label, value, timeMs, onValueChange }: {
    label: string; value: number; timeMs: number; onValueChange: (v: number) => void;
  }) => (
    <div className="flex flex-col items-center gap-0.5" style={{ width: 36 }}>
      <span className="text-[9px] font-mono" style={{ color: accentColor }}>{value.toString(16).toUpperCase()}</span>
      <Knob value={value} min={0} max={15} step={1} onChange={(v) => onValueChange(Math.round(v))} size="sm" hideValue />
      <span className="text-[9px] font-bold text-text-secondary">{label}</span>
      <span className="text-[8px] text-text-secondary font-mono">
        {timeMs >= 1000 ? `${(timeMs / 1000).toFixed(1)}s` : `${timeMs}ms`}
      </span>
    </div>
  );


  // ══════════════════════════════════════════════════════════════════
  //  TAB 1: Instrument
  // ══════════════════════════════════════════════════════════════════
  const renderInstrumentTab = () => (
    <div className="grid gap-3 p-3 overflow-y-auto synth-controls-flow"
      style={{ maxHeight: 'calc(var(--app-vh) - 280px)', gridTemplateColumns: 'repeat(3, 1fr)' }}>

      {/* ADSR */}
      <div className={`rounded-lg border p-3 ${panelBg}`} style={panelStyle}>
        <SectionLabel color={accentColor} label="ADSR Envelope" />
        <EnvelopeVisualization
          mode="sid"
          attack={attack}
          decay={decay}
          sustain={sustain}
          release={release}
          width="auto"
          height={72}
          color={accentColor}
          backgroundColor="#060a08"
          border="none"
        />
        <div className="flex justify-center gap-2">
          <AdsrSlider label="A" value={attack} timeMs={ATTACK_MS[attack]} onValueChange={setAttack} />
          <AdsrSlider label="D" value={decay} timeMs={DECAY_MS[decay]} onValueChange={setDecay} />
          <AdsrSlider label="S" value={sustain} timeMs={0} onValueChange={setSustain} />
          <AdsrSlider label="R" value={release} timeMs={RELEASE_MS[release]} onValueChange={setRelease} />
        </div>
        <div className="text-[9px] text-text-secondary text-center mt-1 font-mono">
          AD=${hex2(config.ad)} SR=${hex2(config.sr)}
        </div>
      </div>

      {/* Column 1: Waveform */}
      <div className={`rounded-lg border p-3 ${panelBg}`} style={panelStyle}>
        <SectionLabel color={accentColor} label="Waveform" />
        <div className="flex flex-wrap gap-1.5 mb-2">
          {WAVEFORM_BITS.map(({ bit, label }) => {
            const active = !!(config.firstwave & (1 << bit));
            return (
              <Button variant="compact" aria-pressed={!!active} key={bit} onClick={() => toggleWaveBit(bit)}
                className={`px-2.5 py-1 text-xs font-mono rounded transition-colors ${active ? 'bg-accent-primary text-text-inverse border-accent-primary' : ''}`}>
                {label}
              </Button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <Toggle label="Gate on" value={gate} onChange={toggleGate} size="sm" hideLabel />
            <span className="text-[10px] text-text-secondary">Gate on</span>
          </label>
          <span className="text-[9px] font-mono text-text-secondary ml-auto">${hex2(config.firstwave)}</span>
        </div>
        <div className="flex gap-3 mt-2">
          {WAVEFORM_EXTRAS.map(({ bit, label, name }) => (
            <label key={bit} className="flex items-center gap-1 cursor-pointer">
              <Toggle label={name} value={!!(config.firstwave & (1 << bit))} onChange={() => toggleWaveBit(bit)} size="sm" hideLabel />
              <span className="text-[9px] text-text-secondary" title={name}>{label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Column 2: Timing + Panning */}
      <div className="flex flex-col gap-3">
        <div className={`rounded-lg border p-3 ${panelBg}`} style={panelStyle}>
          <SectionLabel color={accentColor} label="Timing" />
          <div className="flex flex-col gap-2">
            <NumBox label="Gate Timer" value={gateTimerValue} min={0} max={63} hex
              color={accentColor} borderColor={dimColor} background="#0a0f0c"
              onValueChange={(v) => onChange({ gatetimer: (configRef.current.gatetimer & 0xC0) | (v & 0x3F) })} />
            <div className="flex gap-4 ml-[84px]">
              <label className="flex items-center gap-1 cursor-pointer">
                <Toggle label="Hard Restart" value={hardRestartEnabled} onChange={() => onChange({ gatetimer: configRef.current.gatetimer ^ GT_GATETIMER_NO_HARDRESTART })} size="sm" hideLabel />
                <span className="text-[9px] text-text-secondary">Hard Restart</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <Toggle label="Gate Off Before Note" value={gateOffEnabled} onChange={() => onChange({ gatetimer: configRef.current.gatetimer ^ GT_GATETIMER_NO_GATEOFF })} size="sm" hideLabel />
                <span className="text-[9px] text-text-secondary">Gate Off Before Note</span>
              </label>
            </div>
            <NumBox label="Vibrato Delay" value={config.vibdelay} min={0} max={255} hex
              color={accentColor} borderColor={dimColor} background="#0a0f0c"
              onValueChange={(v) => onChange({ vibdelay: v })} />
          </div>
        </div>

        <div className={`rounded-lg border p-3 ${panelBg}`} style={panelStyle}>
          <SectionLabel color={accentColor} label="Panning" />
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-text-secondary w-12 text-right">Min</span>
              <Knob value={panMin} min={0} max={15} step={1} onChange={(v) => onChange({ pan: (Math.round(v) << 4) | panMax } as Partial<GTUltraConfig>)} size="sm" hideValue />
              <span className="text-[9px] font-mono w-4" style={{ color: accentColor }}>{panMin.toString(16).toUpperCase()}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-text-secondary w-12 text-right">Max</span>
              <Knob value={panMax} min={0} max={15} step={1} onChange={(v) => onChange({ pan: (panMin << 4) | Math.round(v) } as Partial<GTUltraConfig>)} size="sm" hideValue />
              <span className="text-[9px] font-mono w-4" style={{ color: accentColor }}>{panMax.toString(16).toUpperCase()}</span>
            </div>
            <div className="text-[8px] text-text-secondary opacity-60 ml-14">0=Left 8=Center F=Right</div>
          </div>
        </div>
      </div>

      {/* Column 3: Table Pointers + Effects */}
      <div className="flex flex-col gap-3">
        <div className={`rounded-lg border p-3 ${panelBg}`} style={panelStyle}>
          <SectionLabel color={accentColor} label="Table Pointers" />
          <div className="flex flex-col gap-2">
            <NumBox label="Wave Table" value={config.wavePtr} min={0} max={255} hex color={accentColor} borderColor={dimColor} background="#0a0f0c" onValueChange={(v) => onChange({ wavePtr: v })} />
            <NumBox label="Pulse Table" value={config.pulsePtr} min={0} max={255} hex color={accentColor} borderColor={dimColor} background="#0a0f0c" onValueChange={(v) => onChange({ pulsePtr: v })} />
            <NumBox label="Filter Table" value={config.filterPtr} min={0} max={255} hex color={accentColor} borderColor={dimColor} background="#0a0f0c" onValueChange={(v) => onChange({ filterPtr: v })} />
            <NumBox label="Speed Table" value={config.speedPtr} min={0} max={255} hex color={accentColor} borderColor={dimColor} background="#0a0f0c" onValueChange={(v) => onChange({ speedPtr: v })} />
          </div>
          <div className="text-[8px] text-text-secondary mt-1.5 opacity-60">0 = disabled. Edit in Tables tab.</div>
        </div>

        <div className={`rounded-lg border p-3 ${panelBg}`} style={panelStyle}>
          <Button variant="ghost" size="sm" className="text-[10px] uppercase tracking-widest w-full text-left text-accent-primary" style={{ opacity: 0.7 }} onClick={() => setShowEffectRef(!showEffectRef)}>
            {showEffectRef ? '[-]' : '[+]'} Pattern Effects
          </Button>
          {showEffectRef && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 mt-2 font-mono text-[9px]">
              {EFFECT_REF.map((r) => <span key={r} style={{ color: 'var(--color-text-secondary)' }}>{r}</span>)}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  // ══════════════════════════════════════════════════════════════════
  //  TAB 2: Tables — All 4 stacked vertically
  // ══════════════════════════════════════════════════════════════════
  const allTableChannels = useMemo(() => {
    return TABLE_DEFS.map((td) => {
      const tbl = tableData?.[td.key];
      const rows: Record<string, number>[] = [];
      for (let i = 0; i < 255; i++) {
        rows.push({ left: tbl?.left[i] ?? 0, right: tbl?.right[i] ?? 0 });
      }
      return { label: td.label, patternLength: 255, rows, isPatternChannel: false };
    });
  }, [tableData]);

  const makeTableCellChange = useCallback((tableIdx: number) => {
    return (_ch: number, row: number, colKey: string, value: number) => {
      const engine = useGTUltraStore.getState().engine;
      if (!engine) return;
      const side = colKey === 'left' ? 0 : 1;
      engine.setTableEntry(tableIdx, side, row, value);
      const refresh = useGTUltraStore.getState().refreshAllTables;
      if (refresh) refresh();
    };
  }, []);

  // Get live table execution position from playback state
  // tablePositions is packed: wave | (pulse << 8) | (filter << 16) per voice
  // Use voice 0 as the display source (most common single-voice editing)
  const liveTablePos = useMemo(() => {
    const packed = playbackPos.tablePositions?.[0] ?? 0;
    return {
      wave: packed & 0xFF,
      pulse: (packed >> 8) & 0xFF,
      filter: (packed >> 16) & 0xFF,
      speed: 0, // speed table has no position tracker
    };
  }, [playbackPos.tablePositions]);

  const renderTablesTab = () => (
    <div className="flex flex-col h-full">
      {/* 4 tables side by side */}
      <div className="flex flex-1 min-h-0 gap-px" style={{ background: 'var(--color-bg-tertiary)' }}>
        {TABLE_DEFS.map((td, i) => {
          const ptr = config[td.ptrKey] ?? 0;
          // During playback, follow live execution position; otherwise don't auto-scroll
          // (the tables are global — scrolling to the instrument pointer is misleading)
          const livePos = isPlaying ? (liveTablePos as Record<string, number>)[td.key] ?? 0 : 0;
          const currentRow = isPlaying && livePos > 0 ? livePos : 0;
          return (
            <div key={td.key} className="flex flex-col flex-1 min-w-0">
              <div className="flex items-center gap-1 px-1 py-0.5" style={{ background: 'var(--color-bg-tertiary)' }}>
                <span className="text-[9px] font-bold uppercase" style={{ color: td.color }}>{td.label}</span>
                <span className="text-[8px] font-mono" style={{ color: td.color, opacity: 0.6 }}>
                  ${hex2(ptr)}{isPlaying && livePos > 0 ? ` @${hex2(livePos)}` : ''}
                </span>
                <Button variant="ghost" size="sm" className="ml-auto"
                  onClick={() => setStudioTable(td.key)}
                  title={`Open Waveform Studio for the ${td.label} table (draw, harmonic, math, presets)`}>
                  Studio
                </Button>
              </div>
              <div style={{ flex: 1, minHeight: 0 }}>
                <PatternEditorCanvas
                  formatColumns={td.cols}
                  formatChannels={[allTableChannels[i]]}
                  formatCurrentRow={currentRow}
                  formatIsPlaying={isPlaying}
                  onFormatCellChange={makeTableCellChange(i)}
                  hideVUMeters={true}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Command reference */}
      <div className="px-2 py-1 border-t" style={{ borderColor: dimColor }}>
        <Button variant="ghost" size="sm" className="text-[9px] font-mono w-full text-left text-text-muted"
          onClick={() => setShowTableRef(!showTableRef)}>
          {showTableRef ? '[-]' : '[+]'} Wave Table Commands
        </Button>
        {showTableRef && (
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 mt-1 font-mono text-[8px]">
            {WAVE_CMD_REF.map((r) => <span key={r} style={{ color: 'var(--color-text-secondary)' }}>{r}</span>)}
          </div>
        )}
      </div>

      {studioTable && (
        <GTUltraTableStudioModal
          isOpen
          onClose={() => setStudioTable(null)}
          tableType={studioTable}
        />
      )}
    </div>
  );

  // Poll SID registers when monitor tab is visible
  useEffect(() => {
    if (activeTab !== 'monitor') return;
    // Immediate refresh
    useGTUltraStore.getState().refreshSidRegisters();
    // Poll at ~15 Hz (every 66ms)
    const id = setInterval(() => {
      if (document.hidden) return; // skip register reads + store writes in a hidden tab
      useGTUltraStore.getState().refreshSidRegisters();
    }, 66);
    return () => clearInterval(id);
  }, [activeTab]);

  // ══════════════════════════════════════════════════════════════════
  //  TAB 3: SID Monitor
  // ══════════════════════════════════════════════════════════════════
  const renderMonitorTab = () => {
    const chipCount = sidCount ?? 1;
    return (
      <div className="flex flex-col gap-3 p-3 overflow-y-auto synth-controls-flow" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>
        {Array.from({ length: chipCount }, (_, chipIdx) => (
          <div key={chipIdx} className={`rounded-lg border p-3 ${panelBg}`} style={panelStyle}>
            {chipCount > 1 && <SectionLabel color={accentColor} label={`SID ${chipIdx + 1}`} />}
            <div className="font-mono text-xs" style={{ lineHeight: '1.6' }}>
              {/* Voices + Filter side by side */}
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
                {[0, 1, 2].map((voice) => {
                  const base = voice * 7;
                  return (
                    <div key={voice}>
                      <div className="text-xs font-bold mb-1" style={{ color: accentColor, opacity: 0.6 }}>Voice {voice + 1}</div>
                      <div className="grid gap-x-2" style={{ gridTemplateColumns: 'auto 1fr' }}>
                        {SID_VOICE_REGS.map(({ offset, label }) => {
                          const reg = base + offset, val = sidRegisters[chipIdx]?.[reg] ?? 0;
                          return (<React.Fragment key={reg}>
                            <span className="text-text-secondary text-right">{label}</span>
                            <span style={{ color: val > 0 ? accentColor : 'var(--color-text-muted)' }}>{hex2(val)}</span>
                          </React.Fragment>);
                        })}
                      </div>
                    </div>
                  );
                })}
                <div>
                  <div className="text-xs font-bold mb-1" style={{ color: accentColor, opacity: 0.6 }}>Filter</div>
                  <div className="grid gap-x-2" style={{ gridTemplateColumns: 'auto 1fr' }}>
                    {SID_GLOBAL_REGS.map(({ offset, label }) => {
                      const val = sidRegisters[chipIdx]?.[offset] ?? 0;
                      return (<React.Fragment key={offset}>
                        <span className="text-text-secondary text-right">{label}</span>
                        <span style={{ color: val > 0 ? accentColor : 'var(--color-text-muted)' }}>{hex2(val)}</span>
                      </React.Fragment>);
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  // ══════════════════════════════════════════════════════════════════
  //  Root
  // ══════════════════════════════════════════════════════════════════
  return (
    <div className="flex flex-col h-full">
      <div className="flex border-b" style={{ borderColor: dimColor }}>
        {([['designer', 'Instrument'], ['sid303', 'SID 303'], ['tables', 'Tables'], ['monitor', 'SID Monitor']] as const).map(([id, label]) => (
          <Button variant="default" size="sm" role="tab" aria-selected={activeTab === id} key={id} onClick={() => setActiveTab(id)}
            className={`px-4 py-2 text-xs uppercase tracking-wider transition-colors border-b-2 ${activeTab === id ? 'border-accent-primary text-accent-primary bg-dark-bgSecondary' : 'border-transparent text-text-muted'}`}>
            {label}
          </Button>
        ))}
      </div>
      {activeTab === 'designer' && <GTSoundDesigner bytesPanel={renderInstrumentTab()} />}
      {activeTab === 'sid303' && <><Sid303VoicePanel /><Sid303Panel key={sid303Slot} slot={sid303Slot} /></>}
      {activeTab === 'tables' && renderTablesTab()}
      {activeTab === 'monitor' && renderMonitorTab()}
    </div>
  );
};
