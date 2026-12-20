/**
 * Draft tfmx-a: one time axis for the whole TFMX view. The arrangement (in place of the position matrix) and
 * the pattern editor both run top to bottom in song time, so both move at one constant rate. A track is a
 * lane; a pattern is a block as long as it really plays; a trackstep line is a marker on the ruler; every
 * command sits at its own tick. Real song data, simulated clock, no audio.
 */
import React, { useState } from 'react';
import { TabStrip } from '@components/ui/TabStrip';
import { DraftNotes, DraftSection } from './draftParts';
import { TfmxTransport } from './tfmxDraftParts';
import { PT_FONT, hex2, lastAtTick, useTfmxDraftClock, useTfmxDraftSong, type TfmxDraftSong, type TfmxDraftSongId } from './tfmxDraftSong';

const HEIGHT = 448, PLAYHEAD = 144, ROW = 16, LANE = 168, RULER = 64, BLOCK = 40, MARK = 8;

interface PaneProps { song: TfmxDraftSong; tick: number; onSeek: (tick: number) => void }

/** Rows of the ruler in view: [y, row number in its trackstep line, line number when the row starts one]. */
function rulerRows(song: TfmxDraftSong, from: number, to: number, y: (tick: number) => number): [number, number, number | null][] {
  const rows: [number, number, number | null][] = [];
  const { visits } = song.walk;
  for (let i = Math.max(0, lastAtTick(visits, from)); i < visits.length && visits[i].tick < to; i++) {
    const v = visits[i];
    for (let k = Math.max(0, Math.floor((from - v.tick) / song.unit)); v.tick + k * song.unit < Math.min(to, v.tick + v.ticks); k++) {
      rows.push([y(v.tick + k * song.unit), k, k === 0 ? v.step : null]);
    }
  }
  return rows;
}

const Arrangement: React.FC<PaneProps> = ({ song, tick, onSeek }) => {
  const perTick = 2 / song.unit; // two pixels a ruler row: a bar of sixteen rows is 32 pixels
  const y = (t: number) => (t - tick) * perTick + PLAYHEAD;
  const from = tick - PLAYHEAD / perTick, to = tick + (HEIGHT - PLAYHEAD) / perTick;
  return (
    <div
      className="relative shrink-0 overflow-hidden rounded border border-dark-border bg-dark-bg cursor-pointer"
      style={{ height: HEIGHT, width: RULER + song.tracks.length * BLOCK, ...PT_FONT }}
      onClick={(e) => onSeek(tick + (e.clientY - e.currentTarget.getBoundingClientRect().top - PLAYHEAD) / perTick)}
    >
      {song.walk.visits.filter((v) => v.tick + v.ticks > from && v.tick < to).map((v) => (
        <div key={v.tick} className="absolute left-0 right-0 border-t border-dark-borderLight text-[10px] text-text-secondary pl-1" style={{ top: y(v.tick) }}>
          {v.ticks * perTick >= 10 ? `Line ${hex2(v.step)}` : ''}
        </div>
      ))}
      {song.walk.blocks.filter((b) => b.ticks > 0 && b.tick + b.ticks > from && b.tick < to).map((b, i) => (
        <div
          key={`${b.track}-${b.tick}-${i}`}
          className="absolute rounded-sm bg-dark-bgActive border border-dark-borderLight text-[10px] text-text-primary overflow-hidden pl-1"
          style={{ top: y(b.tick), height: Math.max(2, b.ticks * perTick - 1), left: RULER + song.tracks.indexOf(b.track) * BLOCK, width: BLOCK - 2 }}
          title={`Pattern ${hex2(b.pattern)}, transpose ${b.transpose}, ${b.ticks} ticks, over ${b.visits} trackstep ${b.visits === 1 ? 'line' : 'lines'}`}
        >
          {hex2(b.pattern)}
        </div>
      ))}
      <div className="absolute left-0 right-0 h-px bg-accent-primary" style={{ top: PLAYHEAD }} />
    </div>
  );
};

/** `mode`: how lines closer than one row are kept apart (tfmxDraftSong.TfmxDraftPlace). None: they overlap (tfmx-a). */
export const PatternLanes: React.FC<PaneProps & { zoom: number; mode?: 'lanes' | 'rows' }> = ({ song, tick, onSeek, zoom, mode }) => {
  // With a mode a track is as wide as the song asks for: its text columns, each the song's longest line, so no
  // text is cut off. Widths are then in characters of the pattern font (ch), whose pixel width the browser knows.
  const chars = song.lineChars + 2;
  const lanePx = mode ? MARK + 28 : LANE, laneCh = mode ? Math.max(24, song.textColumns[mode] * chars) : 0;
  /** Left edge of track column `n` plus an offset in pixels and characters. */
  const x = (n: number, px = 0, ch = 0): string => `calc(${RULER + n * lanePx + px}px + ${n * laneCh + ch}ch)`;
  const laneWidth = `calc(${lanePx}px + ${laneCh}ch)`, fullWidth = x(song.tracks.length);
  const col = (track: number): number => song.tracks.indexOf(track);
  const perTick = (ROW * zoom) / song.unit;
  const y = (t: number) => (t - tick) * perTick + PLAYHEAD;
  const from = tick - PLAYHEAD / perTick, to = tick + (HEIGHT - PLAYHEAD) / perTick;
  const first = Math.max(0, lastAtTick(song.lines, from - song.unit));
  const lines = [];
  for (let i = first; i < song.lines.length && song.lines[i].tick < to; i++) lines.push({ ...song.lines[i], ...song.places[i] });
  return (
    <div className="min-w-0 rounded border border-dark-border bg-dark-bg overflow-x-auto">
      {/* The header row has the pattern font's size so its ch widths equal the body's; its text is the UI font. */}
      <div className="flex border-b border-dark-border bg-dark-bgSecondary text-[12px] text-text-secondary" style={{ width: fullWidth, ...PT_FONT }}>
        <div style={{ width: RULER }} className="px-1 py-0.5 font-sans text-[10px]">Line, row</div>
        {song.tracks.map((t) => {
          const b = song.walk.blocks.filter((x) => x.track === t && x.tick <= tick && tick < x.tick + x.ticks).pop();
          return (
            <div key={t} style={{ width: laneWidth }} className="px-1 py-0.5 border-l border-dark-border">
              <span className="font-sans text-[10px]">
                Track {t + 1}{' '}
                <span className="font-mono text-text-primary">{b ? `pattern ${hex2(b.pattern)} transpose ${b.transpose}` : 'no pattern'}</span>
              </span>
            </div>
          );
        })}
      </div>
      <div
        className="relative overflow-hidden cursor-pointer text-[12px] text-text-primary"
        style={{ height: HEIGHT, width: fullWidth, ...PT_FONT }}
        onClick={(e) => onSeek(tick + (e.clientY - e.currentTarget.getBoundingClientRect().top - PLAYHEAD) / perTick)}
      >
        {rulerRows(song, from, to, y).map(([top, row, line]) => (
          <div
            key={top}
            className={`absolute left-0 right-0 pl-1 ${line !== null ? 'border-t border-accent-primary' : ''} ${row % 16 === 0 ? 'bg-dark-bgActive' : row % 4 === 0 ? 'bg-dark-bgTertiary' : ''} ${row % 4 === 0 ? 'text-text-primary' : 'text-text-muted'}`}
            style={{ top, height: ROW * zoom, lineHeight: `${ROW}px` }}
          >
            {line !== null ? `${hex2(line)} ` : '   '}{String(row).padStart(3, '0')}
          </div>
        ))}
        {song.walk.blocks.filter((b) => b.ticks > 0 && b.tick >= from && b.tick < to).map((b, i) => (
          <div key={`b${b.track}-${b.tick}-${i}`} className="absolute border-t border-accent-secondary text-[10px] text-accent-secondary text-right pr-1" style={{ top: y(b.tick), left: x(col(b.track)), width: laneWidth }}>
            {hex2(b.pattern)}
          </div>
        ))}
        {lines.map((l) => (
          <div
            key={`${l.track}-${l.tick}`}
            className={`absolute overflow-hidden whitespace-nowrap pl-1 ${mode === 'rows' ? '' : 'border-l-2 border-accent-highlight'}`}
            style={{
              top: y(mode === 'rows' ? l.rowTick : l.tick), height: ROW, lineHeight: `${ROW}px`,
              left: mode ? x(col(l.track), MARK, (mode === 'rows' ? l.slot : l.lane) * chars) : x(col(l.track)),
              width: mode ? `${chars}ch` : LANE - 28,
            }}
            title={`Tick ${l.tick}: ${l.text}`}
          >
            {l.text}
          </div>
        ))}
        {/* The exact tick of every line, as a mark at the lane's edge: the text of a ruler row does not show it. */}
        {mode === 'rows' && lines.map((l) => (
          <div key={`m${l.track}-${l.tick}`} className="absolute h-0.5 bg-accent-highlight" style={{ top: y(l.tick), left: x(col(l.track)), width: MARK }} />
        ))}
        <div className="absolute left-0 right-0 border-t border-accent-primary bg-accent-primary/20 pointer-events-none" style={{ top: PLAYHEAD, height: ROW }} />
      </div>
    </div>
  );
};

const ZOOMS = [{ id: '1', label: 'One row' }, { id: '2', label: 'Two rows' }, { id: '4', label: 'Four rows' }] as const;
type Zoom = (typeof ZOOMS)[number]['id'];

const TfmxTimeDraft: React.FC = () => {
  const [songId, setSongId] = useState<TfmxDraftSongId>('monkey');
  const [zoom, setZoom] = useState<Zoom>('1');
  const { song, error } = useTfmxDraftSong(songId);
  const clock = useTfmxDraftClock(song?.walk);
  return (
    <div className="flex flex-col gap-3">
      <TfmxTransport songId={songId} onSong={setSongId} song={song} error={error} tick={clock.tick} playing={clock.playing} onPlaying={clock.setPlaying} onSeek={clock.seek} />
      <DraftSection title="One time axis: arrangement and pattern lanes" recommended tradeOff="Both panes move at one constant rate. A pattern is as long as it plays; the ruler, not the pattern, gives rows and beats.">
        {song && (
          <div className="flex gap-3 items-start">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-text-secondary">Arrangement: a block is one pattern on one track. Click to move.</span>
              <Arrangement song={song} tick={clock.tick} onSeek={clock.seek} />
            </div>
            <div className="flex flex-col gap-1 min-w-0">
              <span className="text-[11px] text-text-secondary flex items-center gap-2">
                Pattern lanes: every command at its own tick. Row height
                <TabStrip tabs={ZOOMS} active={zoom} onChange={setZoom} ariaLabel="Row height" className="w-48" dense />
              </span>
              <PatternLanes song={song} tick={clock.tick} onSeek={clock.seek} zoom={Number(zoom)} />
            </div>
          </div>
        )}
      </DraftSection>
      <DraftNotes
        exists={[
          'Row height that follows ticks, in the pattern grid (the commit for Monkey Island lengths).',
          'Patterns per channel and loops unrolled as linked copies.',
          'The position matrix, one row per trackstep line: it steps once per line, so its rate follows the line lengths.',
        ]}
        questions={[
          'Row of the ruler: the most used wait of the song (shown), or a value you set per song?',
          'Commands closer than one row overlap at this size. Larger rows (the switch above), or a second text column?',
          'Lanes are the eight tracks of the song, not the four voices. Keep voices as a colour on the command?',
        ]}
      />
    </div>
  );
};

export default TfmxTimeDraft;
