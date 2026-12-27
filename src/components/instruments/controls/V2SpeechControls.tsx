import { Toggle } from '@components/controls/Toggle';
import { panelCols } from '../shared/panelGrid';
import React, { useState, useRef, useEffect } from 'react';
import type { V2SpeechConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { MessageSquare, Zap, Activity, Book, ChevronDown, ChevronUp, Wand2 } from 'lucide-react';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from '@engine/sam/samjs';
import { VowelEditor } from './VowelEditor';
import { ScrollLockContainer } from '@components/ui/ScrollLockContainer';

import { Button } from '../../ui/Button';
interface V2SpeechControlsProps {
  config: V2SpeechConfig;
  onChange: (updates: Partial<V2SpeechConfig>) => void;
}

export const V2SpeechControls: React.FC<V2SpeechControlsProps> = ({
  config,
  onChange,
}) => {
  const [showPhonemes, setShowPhonemes] = useState(false);

  // Use ref to prevent stale closures in callbacks
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  // Theme-aware styling
  const { knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#ffcc33');

  // Convert plain text to SAM phonemes
  const handleConvertToPhonemes = () => {
    try {
      const phonetic = SamJs.convert(configRef.current.text);
      if (phonetic) {
        onChange({ text: phonetic });
      }
    } catch (e) {
      console.error('[V2Speech] Phonetic conversion failed:', e);
    }
  };

  // Common phonemes reference (same as SAM)
  const PHONEMES = [
    { code: 'IY', example: 'beet' }, { code: 'IH', example: 'bit' },
    { code: 'EH', example: 'bet' }, { code: 'AE', example: 'bat' },
    { code: 'AA', example: 'hot' }, { code: 'AH', example: 'but' },
    { code: 'AO', example: 'bought' }, { code: 'OH', example: 'bone' },
    { code: 'UH', example: 'book' }, { code: 'UW', example: 'boot' },
    { code: 'RR', example: 'bird' }, { code: 'LL', example: 'lull' },
    { code: 'WW', example: 'we' }, { code: 'YY', example: 'yes' },
  ];

  return (
    <ScrollLockContainer>
      <div className="synth-controls-flow grid grid-cols-4 gap-2 p-2 h-full overflow-y-auto scrollbar-modern">
      {/* Speech Text Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <MessageSquare size={16} className="text-accent-warning" />
            <h3 className="font-bold text-accent-warning uppercase tracking-tight">V2 SPEECH TEXT</h3>
          </div>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <Toggle label="Sing Mode" value={config.singMode} onChange={(v) => onChange({ singMode: v })} size="sm" hideLabel />
            <span className="text-[10px] text-text-muted uppercase font-bold" title="Enables MIDI note-to-pitch tracking">Sing Mode</span>
          </label>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={config.text}
            onChange={(e) => onChange({ text: e.target.value })}
            className="flex-1 bg-dark-bg/40 borderLight rounded-lg px-4 py-3 font-mono text-accent-warning focus:border-accent-warning/50 outline-none"
            placeholder="HELLO WORLD"
          />
          <Button variant="ghost" size="sm"
            onClick={handleConvertToPhonemes}
            className="px-4 py-2 rounded-lg bg-accent-warning/10 border border-accent-warning/20 text-accent-warning hover:bg-accent-warning/20 transition-all flex flex-col items-center justify-center min-w-[80px]"
            title="Convert plain text to phonemes"
          >
            <Wand2 size={16} className="mb-1" />
            <span className="text-[8px] font-black uppercase tracking-tighter">Convert</span>
          </Button>
        </div>
        <p className="text-[10px] text-text-muted mt-2 uppercase">
          Type plain text and click Convert, or enter phonemes directly (e.g., DHAX KWIHK BRAUN FAHKS)
        </p>
      </div>

      {/* Vowel Editor (when sing mode enabled) */}
      {config.singMode && (
        <VowelEditor
          vowelSequence={config.vowelSequence ?? []}
          loopSingle={config.vowelLoopSingle ?? true}
          onChange={(seq) => onChange({ vowelSequence: seq })}
          onLoopToggle={(loop) => onChange({ vowelLoopSingle: loop })}
          accentColor={knobColor}
        />
      )}

      {/* Voice Parameters */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Activity size={16} className="text-accent-warning" />
          <h3 className="font-bold text-accent-warning uppercase tracking-tight">VOICE PARAMETERS</h3>
        </div>

        <div className="grid gap-3" style={panelCols(3, 4.5, 0.75)}>
          <Knob
            modulationLane="v2Speech.speed"
            value={config.speed}
            min={0}
            max={127}
            onChange={(v) => onChange({ speed: v })}
            label="Speed"
            color={knobColor}
          />
          <Knob
            modulationLane="v2Speech.pitch"
            value={config.pitch}
            min={0}
            max={127}
            onChange={(v) => onChange({ pitch: v })}
            label="Pitch"
            color={knobColor}
          />
          <Knob
            modulationLane="v2Speech.formantShift"
            value={config.formantShift}
            min={0}
            max={127}
            onChange={(v) => onChange({ formantShift: v })}
            label="Formant"
            color={knobColor}
          />
        </div>
      </div>

      {/* Phoneme Cheat Sheet */}
      <div className={`rounded-xl border ${panelBg} overflow-hidden transition-all`} style={panelStyle}>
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
            V2 Speech uses the SAM engine. Sing Mode tracks keyboard notes to change pitch. Formant shift adjusts voice character from male to female.
          </p>
        </div>
      </div>
      </div>
    </ScrollLockContainer>
  );
};
