/** Shared pieces of the visual drafts page. Draft code: demo state only, nothing is wired. */
import React, { useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { Fader } from '@components/controls/Fader';

export const SolidBadge: React.FC<{ tone?: 'warning' | 'success' | 'primary'; children: React.ReactNode }> = ({ tone = 'warning', children }) => (
  <span className={`inline-flex items-center h-4 px-1.5 rounded-sm text-[9px] text-text-inverse whitespace-nowrap ${
    tone === 'success' ? 'bg-accent-success' : tone === 'primary' ? 'bg-accent-primary' : 'bg-accent-warning'
  }`}>{children}</span>
);

export interface DraftSectionProps {
  title: string;
  /** One line on what this layout costs and gives. */
  tradeOff?: string;
  recommended?: boolean;
  children: React.ReactNode;
}

export const DraftSection: React.FC<DraftSectionProps> = ({ title, tradeOff, recommended, children }) => (
  <section className="rounded border border-dark-border bg-dark-bgSecondary">
    <header className="min-h-[28px] px-2.5 flex items-center gap-2 border-b border-dark-border">
      <h3 className="text-[11px] font-medium text-text-primary">{title}</h3>
      {recommended && <SolidBadge tone="success">Recommended</SolidBadge>}
      {tradeOff && <span className="text-[11px] text-text-secondary">{tradeOff}</span>}
    </header>
    <div className="p-3 overflow-x-auto">{children}</div>
  </section>
);

const NoteList: React.FC<{ title: string; items: string[] }> = ({ title, items }) => (
  <div className="flex-1 min-w-0 rounded bg-dark-bgTertiary px-2.5 py-2">
    <div className="text-[11px] font-medium text-text-primary mb-1">{title}</div>
    <ul className="list-disc pl-4 text-[11px] text-text-secondary space-y-0.5">
      {items.map((t) => <li key={t}>{t}</li>)}
    </ul>
  </div>
);

export const DraftNotes: React.FC<{ exists: string[]; questions: string[] }> = ({ exists, questions }) => (
  <div className="flex gap-2">
    <NoteList title="Already in the app" items={exists} />
    <NoteList title="Questions for you" items={questions} />
  </div>
);

/** Deterministic 0..1 noise for fake demo data. */
// eslint-disable-next-line react-refresh/only-export-components -- one tiny helper shared by the draft files
export const noise = (i: number): number => {
  const x = Math.sin(i * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

type KnobProps = React.ComponentProps<typeof Knob>;
/** A real Knob holding its own demo value. */
export const DemoKnob: React.FC<Omit<KnobProps, 'value' | 'onChange'> & { initial: number; onValue?: (v: number) => void }> = ({ initial, onValue, ...rest }) => {
  const [value, setValue] = useState(initial);
  return <Knob {...rest} value={value} onChange={(v) => { setValue(v); onValue?.(v); }} />;
};

type FaderProps = React.ComponentProps<typeof Fader>;
/** A real Fader holding its own demo value. */
export const DemoFader: React.FC<Omit<FaderProps, 'value' | 'onChange'> & { initial: number }> = ({ initial, ...rest }) => {
  const [value, setValue] = useState(initial);
  return <Fader {...rest} value={value} onChange={setValue} />;
};
