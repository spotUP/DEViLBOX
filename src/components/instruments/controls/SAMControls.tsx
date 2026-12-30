import { Toggle } from '@components/controls/Toggle';
import { panelCols } from '../shared/panelGrid';
import React, { useState, useRef, useEffect } from 'react';
import type { SamConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { MessageSquare, Zap, Activity, Book, ChevronDown, ChevronUp, Wand2 } from 'lucide-react';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from '@engine/sam/samjs';
import { VowelEditor } from './VowelEditor';
import { ScrollLockContainer } from '@components/ui/ScrollLockContainer';

import { Button } from '../../ui/Button';
interface SAMControlsProps {
  config: SamConfig;
  onChange: (updates: Partial<SamConfig>) => void;
}

export const SAMControls: React.FC<SAMControlsProps> = ({
  config,
  onChange,
}) => {
  const [showPhonemes, setShowPhonemes] = useState(false);

  // Use ref to prevent stale closures in callbacks
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  // Theme-aware styling
  const { knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#ffcc33');

  const handleConvertToPhonemes = () => {
    try {
      const phonetic = SamJs.convert(configRef.current.text);
      if (phonetic) {
        onChange({ 
          text: phonetic,
          phonetic: true 
        });
      }
    } catch (e) {
      console.error('[SAM] Phonetic conversion failed:', e);
    }
  };

  const PHONEMES = [
    { code: 'IY', example: 'beet' }, { code: 'IH', example: 'bit' },
    { code: 'EH', example: 'bet' }, { code: 'AE', example: 'bat' },
    { code: 'AA', example: 'hot' }, { code: 'AH', example: 'but' },
    { code: 'AO', example: 'bought' }, { code: 'OH', example: 'bone' },
    { code: 'UH', example: 'book' }, { code: 'UW', example: 'boot' },
    { code: 'RR', example: 'bird' }, { code: 'LL', example: 'lull' },
    { code: 'WW', example: 'we' }, { code: 'YY', example: 'yes' },
  ];

  const handleTextChange = (text: string) => {
    // If we're not in phonetic mode, we just update the text
    // We don't auto-convert while typing as it's destructive/confusing
    onChange({ text });
  };

  return (
    <ScrollLockContainer>
      <div className="synth-controls-flow grid grid-cols-4 gap-2 p-2 h-full overflow-y-auto scrollbar-modern">
      {/* Speech Text Section */}
      <div className={`p-2 rounded-lg border ${panelBg} break-inside-avoid`} style={panelStyle}>
        {/* Wraps: at 390 px the three switches did not fit beside the title and the last one was cut off. */}
        <div className="flex flex-wrap items-center justify-between gap-y-1 mb-2">
          <div className="flex items-center gap-2">
            <MessageSquare size={16} className="text-accent-warning" />
            <h3 className="font-bold text-accent-warning uppercase tracking-tight whitespace-nowrap">SAM TEXT</h3>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <Toggle label="Phonetic" value={config.phonetic} onChange={(v) => onChange({ phonetic: v })} size="sm" hideLabel />
              <span className="text-[10px] text-text-muted uppercase font-bold">Phonetic</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <Toggle label="Sing" value={config.singmode} onChange={(v) => onChange({ singmode: v })} size="sm" hideLabel />
              <span className="text-[10px] text-text-muted uppercase font-bold" title="Adjusts pitch based on MIDI notes">Sing</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <Toggle label="One Syllable a Note" value={config.syllableMode ?? false} onChange={(v) => onChange({ syllableMode: v })} size="sm" hideLabel />
              <span className="text-[10px] text-text-muted" title="With Sing on: each note sings the next syllable, '_' holds it for one more note">One Syllable a Note</span>
            </label>
          </div>
        </div>
        
        <div className="flex gap-2">
          <input
            type="text"
            value={config.text}
            onChange={(e) => handleTextChange(e.target.value)}
            className="flex-1 bg-dark-bg/40 borderLight rounded-lg px-4 py-3 font-mono text-accent-warning focus:border-accent-warning/50 outline-none"
            placeholder="COMMODORE SIXTY FOUR"
          />
          <Button variant="ghost" size="sm"
            onClick={handleConvertToPhonemes}
            className="px-4 py-2 rounded-lg bg-accent-warning/10 border border-accent-warning/20 text-accent-warning hover:bg-accent-warning/20 transition-all flex flex-col items-center justify-center min-w-[80px]"
            title="Convert plain text to SAM phonemes"
          >
            <Wand2 size={16} className="mb-1" />
            <span className="text-[8px] font-black uppercase tracking-tighter">Convert</span>
          </Button>
        </div>
      </div>

      {/* Vowel Editor (when sing mode enabled) */}
      {config.singmode && (
        <VowelEditor
          vowelSequence={config.vowelSequence ?? []}
          loopSingle={config.vowelLoopSingle ?? true}
          onChange={(seq) => onChange({ vowelSequence: seq })}
          onLoopToggle={(loop) => onChange({ vowelLoopSingle: loop })}
          accentColor={knobColor}
        />
      )}

      {/* Main Parameters Grid */}
      <div className="grid gap-4" style={panelCols(2, 16, 1)}>
        {/* XY Pad for Mouth/Throat */}
        <div className={`p-2 rounded-lg border ${panelBg} flex flex-col items-center break-inside-avoid`} style={panelStyle}>
          <div className="flex items-center gap-2 mb-2 w-full">
            <Activity size={16} className="text-accent-warning" />
            <h3 className="font-bold text-accent-warning uppercase tracking-tight">VOCAL CHARACTER</h3>
          </div>
          
          <div
            className="w-full max-w-[200px] aspect-square bg-dark-bg/60 rounded-lg borderLight relative cursor-crosshair overflow-hidden touch-none"
            data-prevent-scroll
            onMouseMove={(e) => {
              if (e.buttons === 1) {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Math.max(0, Math.min(255, ((e.clientX - rect.left) / rect.width) * 255));
                const y = Math.max(0, Math.min(255, (1 - (e.clientY - rect.top) / rect.height) * 255));
                onChange({ ...configRef.current, mouth: Math.round(x), throat: Math.round(y) });
              }
            }}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const x = Math.max(0, Math.min(255, ((e.clientX - rect.left) / rect.width) * 255));
              const y = Math.max(0, Math.min(255, (1 - (e.clientY - rect.top) / rect.height) * 255));
              onChange({ ...configRef.current, mouth: Math.round(x), throat: Math.round(y) });
            }}
            onTouchMove={(e) => {
              if (e.touches.length === 1) {
                const touch = e.touches[0];
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Math.max(0, Math.min(255, ((touch.clientX - rect.left) / rect.width) * 255));
                const y = Math.max(0, Math.min(255, (1 - (touch.clientY - rect.top) / rect.height) * 255));
                onChange({ ...configRef.current, mouth: Math.round(x), throat: Math.round(y) });
              }
            }}
            onTouchStart={(e) => {
              if (e.touches.length === 1) {
                const touch = e.touches[0];
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Math.max(0, Math.min(255, ((touch.clientX - rect.left) / rect.width) * 255));
                const y = Math.max(0, Math.min(255, (1 - (touch.clientY - rect.top) / rect.height) * 255));
                onChange({ ...configRef.current, mouth: Math.round(x), throat: Math.round(y) });
              }
            }}
          >
            {/* Grid lines */}
            <div className="absolute inset-0 flex items-center justify-center opacity-10 pointer-events-none">
              <div className="w-full h-[1px] bg-accent-warning" />
              <div className="h-full w-[1px] bg-accent-warning" />
            </div>
            
            {/* Point */}
            <div 
              className="absolute w-3 h-3 bg-accent-warning rounded-full shadow-[0_0_10px_rgba(245,158,11,0.8)] -translate-x-1/2 translate-y-1/2"
              style={{ 
                left: `${(config.mouth / 255) * 100}%`, 
                bottom: `${(config.throat / 255) * 100}%` 
              }}
            />
            
            {/* Labels */}
            <div className="absolute bottom-1 left-2 text-[8px] text-text-muted uppercase font-bold">Mouth (X)</div>
            <div className="absolute top-2 left-1 text-[8px] text-text-muted uppercase font-bold origin-left rotate-90">Throat (Y)</div>
          </div>
          
          <div className="flex flex-wrap gap-4 mt-4">
            <div className="text-center">
              <div className="text-[10px] text-text-muted uppercase font-bold">Mouth</div>
              <div className="text-xs text-accent-warning font-mono font-bold">{config.mouth}</div>
            </div>
            <div className="text-center">
              <div className="text-[10px] text-text-muted uppercase font-bold">Throat</div>
              <div className="text-xs text-accent-warning font-mono font-bold">{config.throat}</div>
            </div>
          </div>
        </div>

        {/* Knobs for Speed/Pitch */}
        <div className={`p-2 rounded-lg border ${panelBg} break-inside-avoid`} style={panelStyle}>
          <div className="flex items-center gap-2 mb-2">
            <Zap size={16} className="text-accent-warning" />
            <h3 className="font-bold text-accent-warning uppercase tracking-tight">PERFORMANCE</h3>
          </div>
          <div className="grid grid-cols-4 gap-3 items-center justify-center h-40">
            <Knob
              modulationLane="sam.pitch"
              value={config.pitch}
              min={0}
              max={255}
              onChange={(v) => onChange({ ...configRef.current, pitch: v })}
              label="Pitch"
              color={knobColor}
            />
            <Knob
              modulationLane="sam.speed"
              value={config.speed}
              min={0}
              max={255}
              onChange={(v) => onChange({ ...configRef.current, speed: v })}
              label="Speed"
              color={knobColor}
            />
          </div>
        </div>
      </div>

      {/* Phoneme Cheat Sheet */}
      <div className={`rounded-xl border ${panelBg} overflow-hidden transition-all break-inside-avoid`} style={panelStyle}>
        <Button variant="default" size="sm" 
          onClick={() => setShowPhonemes(!showPhonemes)}
          className="w-full p-3 flex items-center justify-between hover:bg-dark-bgHover transition-colors"
        >
          <div className="flex items-center gap-2">
            <Book size={14} className="text-accent-warning" />
            <span className="text-[10px] font-bold text-text-secondary uppercase tracking-widest">Phoneme Reference</span>
          </div>
          {showPhonemes ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </Button>
        
        {showPhonemes && (
          <div className="p-4 grid gap-2 border-t border-dark-border bg-dark-bg/20" style={panelCols(4, 6, 0.5)}>
            {PHONEMES.map(p => (
              <div key={p.code} className="flex flex-col p-1.5 rounded bg-dark-bgSecondary/50 border">
                <span className="text-[10px] font-bold text-accent-warning font-mono">{p.code}</span>
                <span className="text-[8px] text-text-muted uppercase">{p.example}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-accent-warning/5 border border-accent-warning/10 rounded-lg p-3">
        <div className="flex items-start gap-2">
          <Zap size={14} className="text-accent-warning mt-0.5" />
          <p className="text-[10px] text-accent-warning/70 leading-relaxed uppercase">
            SAM renders a new buffer on every change. Sing mode allows melodic playback via keyboard.
          </p>
        </div>
      </div>
      </div>
    </ScrollLockContainer>
  );
};
