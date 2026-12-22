/**
 * Draft GF-6: patterns side by side. A pattern is picked per pane, every pane is editable,
 * copy and paste goes between panes, and the play row shows in the pane whose pattern plays.
 * A mock on fake pattern data: click a cell to move the cursor, then Copy and Paste.
 */
import React, { useState } from 'react';
import { Play, Plus, Square, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { CustomSelect } from '@components/common/CustomSelect';
import { DraftNotes, DraftSection, MiniPattern, SELECT_CLASS, SolidBadge, demoCell, useDemoTick, type DemoCell } from './draftParts';

const ROWS = 16;
const CHANNELS = [0, 3, 4];
const PATTERN_NAMES = ['Intro', 'Verse', 'Verse with fill', 'Break', 'Drop'];
const PATTERN_OPTIONS = PATTERN_NAMES.map((name, i) => ({ value: String(i), label: `${String(i).padStart(2, '0')} ${name}` }));
const ORDER = [0, 1, 2, 1, 4]; // song order
const BLOCK = 4; // rows in the demo selection

interface Cursor { row: number; channel: number }
interface Pane { id: number; pattern: number; cursor: Cursor }
interface Clip { pattern: number; row: number; channel: number }
/** Pasted cells per pattern, so two panes on the same pattern show the same edit. */
type Edits = Record<string, DemoCell>;
const key = (pattern: number, row: number, channel: number) => `${pattern}:${row}:${channel}`;

const SideBySideDraft: React.FC = () => {
  const [panes, setPanes] = useState<Pane[]>([
    { id: 1, pattern: 1, cursor: { row: 4, channel: 3 } },
    { id: 2, pattern: 2, cursor: { row: 8, channel: 3 } },
  ]);
  const [focus, setFocus] = useState(1);
  const [split, setSplit] = useState<'columns' | 'rows'>('columns');
  const [clip, setClip] = useState<Clip | null>(null);
  const [edits, setEdits] = useState<Edits>({});
  const [playing, setPlaying] = useState(true);
  const tick = useDemoTick(playing, 220);

  const position = Math.floor(tick / ROWS) % ORDER.length;
  const playPattern = ORDER[position];
  const playRow = tick % ROWS;
  const focused = panes.find((p) => p.id === focus) ?? panes[0];

  const update = (id: number, change: Partial<Pane>) => setPanes((ps) => ps.map((p) => (p.id === id ? { ...p, ...change } : p)));
  const copy = () => setClip({ pattern: focused.pattern, row: focused.cursor.row, channel: focused.cursor.channel });
  const paste = () => {
    if (!clip) return;
    const next = { ...edits };
    for (let i = 0; i < BLOCK && focused.cursor.row + i < ROWS; i++) {
      next[key(focused.pattern, focused.cursor.row + i, focused.cursor.channel)] =
        edits[key(clip.pattern, clip.row + i, clip.channel)] ?? demoCell(clip.pattern, clip.row + i, clip.channel);
    }
    setEdits(next);
  };

  return (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        <Button size="sm" variant="default" className="font-normal" icon={playing ? <Square size={11} /> : <Play size={11} />} onClick={() => setPlaying((p) => !p)}>{playing ? 'Stop' : 'Play song'}</Button>
        <span className="text-[11px] text-text-secondary">Song order</span>
        <div className="flex gap-px">
          {ORDER.map((p, i) => (
            <span key={i} className={`h-6 px-2 flex items-center font-mono text-[11px] ${i === position && playing ? 'bg-accent-primary text-text-inverse' : 'bg-dark-bgTertiary text-text-secondary'}`}>{String(p).padStart(2, '0')}</span>
          ))}
        </div>
        <span className="ml-4 text-[11px] text-text-secondary">Split</span>
        <TabStrip tabs={[{ id: 'columns', label: 'Side by side' }, { id: 'rows', label: 'Stacked' }]} active={split} onChange={setSplit} ariaLabel="Split direction" className="w-48" />
        <Button size="sm" variant="default" className="font-normal" icon={<Plus size={11} />} disabled={panes.length >= 3}
          onClick={() => setPanes((ps) => [...ps, { id: Math.max(...ps.map((p) => p.id)) + 1, pattern: 4, cursor: { row: 0, channel: 0 } }])}>Add pane</Button>
      </div>

      <DraftSection title="Panes" tradeOff="Click a cell to put the cursor there. The pane with the cursor has the coloured top edge and takes the keyboard.">
        <div className={`flex gap-2 items-start ${split === 'rows' ? 'flex-col' : ''}`}>
          {panes.map((pane) => {
            const isFocus = pane.id === focused.id;
            const isPlaying = playing && pane.pattern === playPattern;
            return (
              <div key={pane.id} onPointerDown={() => setFocus(pane.id)} className={`rounded border border-dark-border border-t-2 ${isFocus ? 'border-t-accent-primary bg-dark-bgTertiary' : 'bg-dark-bgSecondary'}`}>
                <div className="h-8 px-1.5 flex items-center gap-1.5 border-b border-dark-border">
                  <CustomSelect value={String(pane.pattern)} onChange={(v) => update(pane.id, { pattern: Number(v) })} options={PATTERN_OPTIONS} className={`${SELECT_CLASS} w-40`} />
                  {isPlaying && <SolidBadge tone="success">Playing</SolidBadge>}
                  {isFocus && <span className="text-[10px] text-text-secondary">Keyboard here</span>}
                  {panes.length > 1 && (
                    <Button size="sm" variant="ghost" className="ml-auto !px-1 font-normal" aria-label="Close pane" title="Close pane" icon={<X size={12} />}
                      onClick={() => { setPanes((ps) => ps.filter((p) => p.id !== pane.id)); if (isFocus) setFocus(panes.find((p) => p.id !== pane.id)?.id ?? 1); }} />
                  )}
                </div>
                <div className="p-1.5">
                  <MiniPattern
                    seed={pane.pattern}
                    channels={CHANNELS}
                    rows={split === 'rows' ? 8 : ROWS}
                    playRow={isPlaying ? playRow : undefined}
                    cursor={isFocus ? pane.cursor : undefined}
                    override={(r, ch) => edits[key(pane.pattern, r, ch)]}
                    mark={(r, ch) => {
                      if (edits[key(pane.pattern, r, ch)]) return 'pasted';
                      const sel = ch === pane.cursor.channel && r >= pane.cursor.row && r < pane.cursor.row + BLOCK;
                      return isFocus && sel ? 'selected' : undefined;
                    }}
                    onCell={(row, channel) => { setFocus(pane.id); update(pane.id, { cursor: { row, channel } }); }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <Button size="sm" variant="default" className="font-normal" onClick={copy}>Copy</Button>
          <Button size="sm" variant="default" className="font-normal" disabled={!clip} onClick={paste}>Paste</Button>
          <span className="text-[11px] text-text-secondary">
            These two buttons stand in for the copy and paste keys in this draft; the feature adds no buttons.
            {clip ? <> Clipboard: <span className="font-mono">{BLOCK}</span> rows from pattern <span className="font-mono">{String(clip.pattern).padStart(2, '0')}</span>. Click in another pane and paste.</> : ' Nothing copied yet.'}
          </span>
        </div>
      </DraftSection>
      <DraftNotes
        exists={[
          'RemotePatternView shows a second pattern beside yours in a collaboration session, read-only and chosen by the other person.',
          'The pattern editor itself is one grid on the current pattern; ReadOnlyPatternCanvas is the second renderer.',
          'Copy and paste work inside the one editor today.',
        ]}
        questions={[
          'How many panes at most: two, or three as drawn?',
          'Is Stacked needed, or only Side by side?',
          'When the song moves on to a pattern no pane shows: do the panes stay (as drawn), or does one pane follow the song?',
          'Two panes on the same pattern (two places in a long pattern): allowed, as drawn?',
          'Does a pane remember its own cursor and scroll position when the keyboard moves to another pane (as drawn)?',
        ]}
      />
    </>
  );
};

export default SideBySideDraft;
