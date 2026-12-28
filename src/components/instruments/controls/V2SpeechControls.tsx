/**
 * V2SpeechControls — the instrument editor of V2 Speech: the text, the vowel sequence and the voice controls.
 * The voice controls are the one copy shared with the drum pad editor (V2SpeechVoiceControls).
 * Control inventory: thoughts/shared/research/v2-ronan-parameter-audit-2026-12-28.md
 */
import { panelCols } from '../shared/panelGrid';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import type { V2SpeechConfig } from '@/types/instrument';
import { MessageSquare, Activity, Book, ChevronDown, ChevronUp, Wand2 } from 'lucide-react';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from '@engine/sam/samjs';
import { VowelEditor } from './VowelEditor';
import { ScrollLockContainer } from '@components/ui/ScrollLockContainer';
import { V2SpeechVoiceControls } from '@components/drumpad/synth-controls/V2SpeechUI';

import { Button } from '../../ui/Button';
interface V2SpeechControlsProps {
  config: V2SpeechConfig;
  onChange: (updates: Partial<V2SpeechConfig>) => void;
}

// SAM phoneme codes (the SAM voice only; the V2 voice has its own names in the hover text of the voice controls)
const PHONEMES = [
  { code: 'IY', example: 'beet' }, { code: 'IH', example: 'bit' },
  { code: 'EH', example: 'bet' }, { code: 'AE', example: 'bat' },
  { code: 'AA', example: 'hot' }, { code: 'AH', example: 'but' },
  { code: 'AO', example: 'bought' }, { code: 'OH', example: 'bone' },
  { code: 'UH', example: 'book' }, { code: 'UW', example: 'boot' },
  { code: 'RR', example: 'bird' }, { code: 'LL', example: 'lull' },
  { code: 'WW', example: 'we' }, { code: 'YY', example: 'yes' },
];

const TITLE = 'text-[11px] font-medium text-accent-warning';
const TEXT_BOX = 'flex-1 bg-dark-bgTertiary border border-dark-borderLight rounded px-3 py-2 font-mono text-xs text-text-primary focus:ring-1 focus:ring-accent-primary outline-none';

export const V2SpeechControls: React.FC<V2SpeechControlsProps> = ({
  config,
  onChange,
}) => {
  const [showPhonemes, setShowPhonemes] = useState(false);
  const isV2Voice = config.engine === 'ronan';

  // Use ref to prevent stale closures in callbacks
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  // Theme-aware styling
  const { knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#ffcc33');

  const setText = useCallback((e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ text: e.target.value }), [onChange]);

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

  return (
    <ScrollLockContainer>
      <div className="synth-controls-flow grid grid-cols-4 gap-2 p-2 h-full overflow-y-auto scrollbar-modern">
      {/* Speech Text Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <MessageSquare size={16} className="text-accent-warning" />
          <h3 className={TITLE}>Speech Text</h3>
        </div>

        {isV2Voice ? (
          // The V2 voice: one text a line, the Text Line knob chooses the line; plain English is translated by the engine
          <textarea aria-label="Speech Text" rows={4} value={config.text} onChange={setText} className={`w-full ${TEXT_BOX}`} placeholder="hello world" />
        ) : (
          <div className="flex gap-2">
            <input type="text" aria-label="Speech Text" value={config.text} onChange={setText} className={TEXT_BOX} placeholder="HELLO WORLD" />
            <Button variant="default" size="sm" onClick={handleConvertToPhonemes} title="Convert plain text to phonemes" className="flex items-center gap-1">
              <Wand2 size={14} />
              <span>Convert</span>
            </Button>
          </div>
        )}
        <p className="text-[10px] text-text-muted mt-2">
          {isV2Voice
            ? 'Type plain English or phoneme text, one text a line.'
            : 'Type plain text and click Convert, or enter phonemes directly (for example DHAX KWIHK BRAUN FAHKS).'}
        </p>
      </div>

      {/* Vowel Editor (when sing mode enabled); its loop switch is the Loop Single Vowel toggle of the voice controls */}
      {config.singMode && (
        <VowelEditor
          vowelSequence={config.vowelSequence ?? []}
          loopSingle={config.vowelLoopSingle ?? true}
          onChange={(seq) => onChange({ vowelSequence: seq })}
          accentColor={knobColor}
        />
      )}

      {/* Voice: the same controls as the drum pad editor */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Activity size={16} className="text-accent-warning" />
          <h3 className={TITLE}>Voice</h3>
        </div>
        <V2SpeechVoiceControls settings={config} onChange={onChange} knobColor={knobColor} />
      </div>

      {/* Phoneme reference of the SAM voice */}
      {!isV2Voice && (
        <div className={`rounded-lg border ${panelBg} overflow-hidden`} style={panelStyle}>
          <Button variant="ghost" size="sm"
            onClick={() => setShowPhonemes(!showPhonemes)}
            className="w-full flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              <Book size={14} className="text-accent-warning" />
              <span>Phoneme Reference</span>
            </span>
            {showPhonemes ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </Button>

          {showPhonemes && (
            <div className="p-2 grid gap-2 border-t border-dark-border" style={panelCols(4, 6, 0.5)}>
              {PHONEMES.map(p => (
                <div key={p.code} className="flex flex-col p-1.5 rounded bg-dark-bgSecondary border border-dark-borderLight">
                  <span className="text-[10px] text-accent-warning font-mono">{p.code}</span>
                  <span className="text-[9px] text-text-muted">{p.example}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      </div>
    </ScrollLockContainer>
  );
};
