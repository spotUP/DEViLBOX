/**
 * Draft GF-2: send and pan columns in the pattern.
 * A mock grid built from the tracker cell colour tokens. The real grid is a WebGL worker
 * renderer that needs a loaded song.
 */
import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { Toggle } from '@components/controls/Toggle';
import { DraftNotes, DraftSection, noise } from './draftParts';

type ExtraColumn = 'pan' | 'sendA' | 'sendB';
const EXTRA: { id: ExtraColumn; label: string; short: string }[] = [
  { id: 'pan', label: 'Pan', short: 'Pan' },
  { id: 'sendA', label: 'Send A', short: 'Send A' },
  { id: 'sendB', label: 'Send B', short: 'Send B' },
];
type ValueFormat = 'hex' | 'readable';

const NOTES = ['C-4', '---', '---', 'D#4', '---', 'G-4', '---', '===', 'C-4', '---', 'A#3', '---', '---', 'G-3', '---', '---'];
const ROWS = 16;
const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

function extraText(col: ExtraColumn, row: number, channel: number, format: ValueFormat): string {
  const seed = row * 7 + channel * 31 + col.length;
  if (noise(seed) > 0.4) return format === 'hex' ? '..' : '...';
  const value = Math.floor(noise(seed + 3) * 256);
  if (format === 'hex') return hex2(value);
  if (col !== 'pan') return `${Math.round((value / 255) * 100)}`.padStart(3, ' ');
  const amount = Math.round(((value - 128) / 128) * 100);
  return amount === 0 ? ' C ' : `${amount < 0 ? 'L' : 'R'}${String(Math.abs(amount)).padStart(2, '0')}`;
}

const cellStyle = (token: string, empty: boolean): React.CSSProperties => ({ color: `var(--color-cell-${empty ? 'empty' : token})` });

interface GridProps {
  /** Extra columns per channel. */
  columns: ExtraColumn[][];
  format: ValueFormat;
  /** Draw the per-channel "Columns" menu in the header, open on the first channel. */
  headerMenu?: boolean;
}

const Grid: React.FC<GridProps> = ({ columns, format, headerMenu }) => (
  <div className="inline-flex rounded border border-dark-border overflow-hidden font-mono text-xs leading-5 bg-dark-bg">
    <div className="text-right text-text-muted border-r border-dark-border">
      <div className="h-6 bg-dark-bgSecondary border-b border-dark-border" />
      <div className="h-5 bg-dark-bgSecondary border-b border-dark-border" />
      {Array.from({ length: ROWS }, (_, r) => <div key={r} className="px-1.5 h-5">{hex2(r)}</div>)}
    </div>
    {columns.map((extra, ch) => (
      <div key={ch} className="relative border-r border-dark-border last:border-r-0">
        <div className="h-6 px-2 flex items-center gap-2 bg-dark-bgSecondary border-b border-dark-border font-sans">
          <span className="text-[11px] font-medium text-text-primary">{ch === 0 ? 'Bass' : 'Lead'}</span>
          {headerMenu && <Button variant="ghost" size="sm" className="ml-auto !h-5 !px-1 font-normal text-[10px]" icon={<ChevronDown size={10} />} iconPosition="right">Columns</Button>}
        </div>
        <div className="h-5 px-2 flex gap-2 bg-dark-bgSecondary border-b border-dark-border font-sans text-[10px] text-text-secondary items-center">
          <span className="w-[10ch] mr-4 font-mono text-xs" />
          {extra.map((c) => <span key={c} className="w-[6ch] text-xs font-mono"><span className="font-sans text-[10px] text-accent-primary">{EXTRA.find((e) => e.id === c)?.short}</span></span>)}
        </div>
        {Array.from({ length: ROWS }, (_, r) => {
          const note = NOTES[(r + ch * 3) % NOTES.length];
          const has = note !== '---' && note !== '===';
          const fx = noise(r * 13 + ch) > 0.75;
          return (
            <div key={r} className="h-5 px-2 flex gap-2 whitespace-pre" style={{ background: `var(--color-tracker-row-${r === 4 ? 'current' : r % 4 === 0 ? 'highlight' : r % 2 ? 'odd' : 'even'})` }}>
              <span className="w-[3ch]" style={cellStyle('note', note === '---')}>{note}</span>
              <span className="w-[2ch]" style={cellStyle('instrument', !has)}>{has ? hex2(ch + 1) : '..'}</span>
              <span className="w-[2ch]" style={cellStyle('volume', !has)}>{has ? hex2(32 + Math.floor(noise(r + ch) * 32)) : '..'}</span>
              <span className="w-[3ch]" style={cellStyle('effect', !fx)}>{fx ? 'A04' : '...'}</span>
              {extra.map((c) => {
                const text = extraText(c, r, ch, format);
                return <span key={c} className="w-[6ch] text-center" style={cellStyle(c === 'pan' ? 'accent' : 'slide', text.includes('.'))}>{text}</span>;
              })}
            </div>
          );
        })}
        {headerMenu && ch === 0 && (
          <div className="absolute top-6 right-1 z-10 w-36 p-2 flex flex-col gap-1.5 rounded border border-dark-borderLight bg-dark-bgTertiary font-sans shadow-lg">
            {['Pan', 'Send A', 'Send B', 'Send C', 'Send D'].map((label, i) => (
              <div key={label} className="flex items-center justify-between text-[11px] text-text-primary">
                {label}
                <Toggle label={label} hideLabel size="sm" value={i < 2} onChange={() => {}} />
              </div>
            ))}
          </div>
        )}
      </div>
    ))}
  </div>
);

// The existing bottom-bar column switches, with full words.
const BASE_COLUMNS = ['Note', 'Instrument', 'Volume', 'Effect 1', 'Effect 2', 'Probability'];

const SendPanColumnsDraft: React.FC = () => {
  const [format, setFormat] = useState<ValueFormat>('hex');
  const [shown, setShown] = useState<ExtraColumn[]>(['pan', 'sendA']);
  const toggle = (id: ExtraColumn) => setShown((s) => (s.includes(id) ? s.filter((c) => c !== id) : EXTRA.map((e) => e.id).filter((c) => c === id || s.includes(c))));
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-text-secondary">Values shown as</span>
        <TabStrip
          tabs={[{ id: 'hex', label: 'Hexadecimal 00 to FF' }, { id: 'readable', label: 'Readable (L50, C, R25, percent)' }]}
          active={format} onChange={setFormat} ariaLabel="Value format" className="w-[440px]"
        />
      </div>
      <div className="flex flex-wrap gap-3 items-start">
        <DraftSection title="A. Switched for the whole pattern, in the bottom bar" recommended tradeOff="One place, same as the columns today. Every channel gets the same columns.">
          <div className="flex flex-col gap-2">
            <Grid columns={[shown, shown]} format={format} />
            <div className="h-8 px-2 flex items-center gap-1 rounded border border-dark-border bg-dark-bgSecondary">
              <span className="text-[11px] text-text-secondary mr-1">Columns</span>
              {BASE_COLUMNS.map((label, i) => <Button key={label} size="sm" variant={i < 4 ? 'primary' : 'default'} className="font-normal">{label}</Button>)}
              {EXTRA.map((e) => (
                <Button key={e.id} size="sm" variant={shown.includes(e.id) ? 'primary' : 'default'} className="font-normal" onClick={() => toggle(e.id)}>{e.label}</Button>
              ))}
            </div>
          </div>
        </DraftSection>
        <DraftSection title="B. Switched per channel, in the channel header" tradeOff="Only the channels that use a send get wider. Channels then differ in width.">
          <Grid columns={[['pan', 'sendA'], []]} format={format} headerMenu />
        </DraftSection>
      </div>
      <DraftNotes
        exists={[
          'A pan column exists in the data and the renderer (ColumnVisibility.pan, cell.pan), off by default. The bottom bar has no switch for it.',
          'Pan effect commands exist. There is no send column and no send effect command.',
          'The bottom bar switches today read Not, Ins, Vol, Fx1, Fx2, Prb. This draft spells them out.',
        ]}
        questions={[
          'A or B?',
          'Hexadecimal or readable values?',
          'How many send columns: one per send bus on demand, or a fixed Send A and Send B?',
          'Is a send cell a new level until the next cell, or only for that note?',
        ]}
      />
    </>
  );
};

export default SendPanColumnsDraft;
