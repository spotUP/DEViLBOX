/**
 * Typed text for the Plaits Speech model: it replaces the factory word banks
 * (src/engine/plaits/plaitsSpeechText.ts). Commits on Enter or blur, not per keystroke,
 * because every commit rebuilds the word bank in the engine.
 */
import React, { useEffect, useState } from 'react';

export interface PlaitsSpeechTextInputProps {
  value: string;
  onCommit: (text: string) => void;
  className?: string;
}

export const PlaitsSpeechTextInput: React.FC<PlaitsSpeechTextInputProps> = ({ value, onCommit, className }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);

  const commit = () => { if (draft !== value) onCommit(draft); };

  return (
    <label className={`flex flex-col gap-1 text-[10px] font-mono text-text-secondary ${className ?? ''}`}>
      Typed Text (word bank, Morph picks the phrase)
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation(); // keep tracker note keys out of the text field
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(value);
        }}
        placeholder="Hello world, how are you?"
        className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1 focus:outline-none focus:ring-1 focus:ring-accent-primary"
      />
      <span className="text-[9px] text-text-muted">
        Harmonics in the word bank zone plays it; empty text restores the factory words.
      </span>
    </label>
  );
};
