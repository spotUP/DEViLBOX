/** Shared pieces of the visual drafts page. Draft code: demo state only, nothing is wired. */
import React, { useEffect, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { Fader } from '@components/controls/Fader';
import { CHANNEL_COLORS } from '@typedefs/tracker';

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

/** Ticks up while `running`; the fake clock behind the drafts that show playback. */
// eslint-disable-next-line react-refresh/only-export-components -- one tiny hook shared by the draft files
export function useDemoTick(running: boolean, ms: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setTick((t) => t + 1), ms);
    return () => window.clearInterval(id);
  }, [running, ms]);
  return tick;
}

/** Demo channels with colours from the app's channel palette. */
// eslint-disable-next-line react-refresh/only-export-components -- demo data shared by the draft files
export const DEMO_CHANNELS = [
  { name: 'Kick', color: CHANNEL_COLORS[1] }, { name: 'Snare', color: CHANNEL_COLORS[2] },
  { name: 'Hats', color: CHANNEL_COLORS[3] }, { name: 'Bass', color: CHANNEL_COLORS[4] },
  { name: 'Lead', color: CHANNEL_COLORS[7] }, { name: 'Pad', color: CHANNEL_COLORS[8] },
  { name: 'Arp', color: CHANNEL_COLORS[6] }, { name: 'Vocal', color: CHANNEL_COLORS[9] },
];

export interface DemoCell { note: string; instrument: string; volume: string }
const NOTE_NAMES = ['C-', 'D-', 'D#', 'F-', 'G-', 'G#', 'A#'];
const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
/** Fake pattern data: the same seed always gives the same pattern. */
// eslint-disable-next-line react-refresh/only-export-components -- demo data shared by the draft files
export const demoCell = (seed: number, row: number, channel: number): DemoCell => {
  const k = seed * 131 + row * 17 + channel * 53;
  const density = channel < 3 ? 0.55 : 0.72;
  if (noise(k) < density && row % 4 !== 0) return { note: '---', instrument: '..', volume: '..' };
  if (noise(k) < density - 0.25) return { note: '---', instrument: '..', volume: '..' };
  return {
    note: `${NOTE_NAMES[Math.floor(noise(k + 1) * NOTE_NAMES.length)]}${channel < 4 ? 2 + (channel % 2) : 4}`,
    instrument: hex2(channel + 1),
    volume: hex2(32 + Math.floor(noise(k + 2) * 32)),
  };
};

export interface MiniPatternProps {
  seed: number;
  /** Indexes into DEMO_CHANNELS. */
  channels: number[];
  rows?: number;
  playRow?: number;
  cursor?: { row: number; channel: number };
  /** Cells drawn as selected (copy source) or freshly pasted. */
  mark?: (row: number, channel: number) => 'selected' | 'pasted' | undefined;
  override?: (row: number, channel: number) => DemoCell | undefined;
  onCell?: (row: number, channel: number) => void;
}

/** A mock pattern grid from the tracker cell colour tokens. The real grid is a WebGL worker renderer that needs a loaded song. */
export const MiniPattern: React.FC<MiniPatternProps> = ({ seed, channels, rows = 16, playRow, cursor, mark, override, onCell }) => (
  <div className="inline-flex rounded border border-dark-border overflow-hidden font-mono text-xs leading-5 bg-dark-bg select-none">
    <div className="text-right text-text-muted border-r border-dark-border">
      <div className="h-6 bg-dark-bgSecondary border-b border-dark-border" />
      {Array.from({ length: rows }, (_, r) => <div key={r} className="px-1.5 h-5">{hex2(r)}</div>)}
    </div>
    {channels.map((ch) => (
      <div key={ch} className="border-r border-dark-border last:border-r-0">
        <div className="h-6 px-2 flex items-center gap-1.5 bg-dark-bgSecondary border-b border-dark-border font-sans">
          <span className="w-2 h-2 rounded-sm" style={{ background: DEMO_CHANNELS[ch].color ?? undefined }} />
          <span className="text-[11px] text-text-primary">{DEMO_CHANNELS[ch].name}</span>
        </div>
        {Array.from({ length: rows }, (_, r) => {
          const cell = override?.(r, ch) ?? demoCell(seed, r, ch);
          const empty = cell.note === '---';
          const state = mark?.(r, ch);
          const isCursor = cursor?.row === r && cursor.channel === ch;
          const rowKind = r === playRow ? 'current' : r % 4 === 0 ? 'highlight' : r % 2 ? 'odd' : 'even';
          return (
            <div
              key={r}
              onClick={onCell && (() => onCell(r, ch))}
              className={`h-5 px-2 flex gap-2 whitespace-pre ${onCell ? 'cursor-pointer' : ''} ${state === 'selected' ? 'bg-dark-bgActive' : state === 'pasted' ? 'bg-accent-success/20' : ''} ${isCursor ? 'outline outline-1 -outline-offset-1 outline-accent-primary' : ''}`}
              style={state ? undefined : { background: `var(--color-tracker-row-${rowKind})` }}
            >
              <span style={{ color: `var(--color-cell-${empty ? 'empty' : 'note'})` }}>{cell.note}</span>
              <span style={{ color: `var(--color-cell-${empty ? 'empty' : 'instrument'})` }}>{cell.instrument}</span>
              <span style={{ color: `var(--color-cell-${empty ? 'empty' : 'volume'})` }}>{cell.volume}</span>
            </div>
          );
        })}
      </div>
    ))}
  </div>
);

/** The app's text input classes (CLAUDE.md), in the UI font for words. */
export const INPUT_CLASS = 'h-6 px-2 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] focus:outline-none focus:ring-1 focus:ring-accent-primary';
/** The CustomSelect trigger classes the round A drafts use. */
export const SELECT_CLASS = 'h-6 bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded hover:bg-dark-bgHover';
