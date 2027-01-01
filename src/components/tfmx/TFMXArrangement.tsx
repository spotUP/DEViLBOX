/**
 * TFMXArrangement — the song on its own tick clock (model "one time axis"). Time runs top to bottom at one
 * constant height per tick, the same clock the pattern editor's rows are drawn on. A lane is a TFMX track; a
 * block is one pattern for as long as it really plays, across every trackstep line it plays through; a
 * trackstep line is a marker on the ruler. The data is the song walk (lib/tfmx/tfmxSongWalk), proven against
 * the decoder tick for tick. The raw trackstep table stays the editable second view (TFMXTrackstepMatrix).
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TFMXNativeData } from '@/types/tfmxNative';
import { tfmxSecondsPerTick, walkTfmxSong } from '@/lib/tfmx/tfmxSongWalk';
import { tfmxFollowVisit, tfmxGlideTick, tfmxGridPlaceOfTick, tfmxLabelDrop, tfmxRulerUnit, tfmxTickOfGridRow } from '@/lib/tfmx/tfmxTimeAxis';

const RULER = 72, LANE = 44, HEADER = 16, ROW_PIXELS = 2;

/** `labelWidth`: a track label on one line; `cellChrome`: the header cell's borders plus padding; `rowHeight`: the header row. */
export interface TfmxHeaderBox { labelWidth: number; cellChrome: number; rowHeight: number }

/**
 * Lane width and header height that show the track labels whole. Bitmap-font looks pin every text to the font's own
 * cell (index.css pixelFont: Topaz is 16 px, so "Track 8" is 56 px wide), so the default lane and header can be too small.
 */
export function tfmxArrangementFit(box: TfmxHeaderBox): { lane: number; header: number } {
  return { lane: Math.max(LANE, Math.ceil(box.labelWidth + box.cellChrome)), header: Math.max(HEADER, Math.ceil(box.rowHeight)) };
}
// A label is one 12 pixel text line (leading-3) below a 1 pixel edge: shown only where that fits, so none is cut.
const LABEL = 13;

const hex2 = (n: number): string => (n & 0xff).toString(16).toUpperCase().padStart(2, '0');

export interface TFMXArrangementProps {
  width: number;
  height: number;
  native: TFMXNativeData;
  /** The module bytes the walk reads (useFormatStore.tfmxFileData). */
  fileData: ArrayBuffer;
  /** Grid position playing or under the cursor (index into native.gridSteps). */
  position: number;
  /** Row of that grid pattern. */
  row: number;
  /** The player is reporting `position` and `row`: a row that goes back inside one line means the line began again. */
  playing?: boolean;
  selectedPattern: number;
  onSelectPattern: (pattern: number) => void;
  /** A block was pressed: the grid position and row where it starts (the cursor goes there, and a playing song with it). */
  onSeek?: (position: number, row: number) => void;
}

export const TFMXArrangement: React.FC<TFMXArrangementProps> = ({ width, height, native, fileData, position, row, playing = false, selectedPattern, onSelectPattern, onSeek }) => {
  // The walk reads the whole song: only again when the song data changes (an edit replaces native).
  const walk = useMemo(() => walkTfmxSong(new Uint8Array(fileData), native), [fileData, native]);
  const unit = native.gridTicksPerRow ?? tfmxRulerUnit(walk);
  const visitRef = useRef(0);
  const heardRef = useRef({ position, row });
  const restarted = playing && heardRef.current.position === position && row < heardRef.current.row;
  heardRef.current = { position, row };
  const found = tfmxFollowVisit(walk, native.gridSteps[position] ?? -1, visitRef.current,
    // A step with a grid pattern per pass: only the passes this pattern shows.
    native.gridPasses && ((i) => native.gridPasses?.[i]?.pattern === position), restarted);
  if (found >= 0) visitRef.current = found;
  const visit = walk.visits[found];
  const rowTicks = native.gridRowTicks[position];
  const tick = visit ? tfmxTickOfGridRow(visit, rowTicks, row) : 0;
  // Where the following row starts: while the song plays the view runs on to there at the song's tempo, so it moves
  // tick by tick and not a row at a time. The blocks are placed for `tick`; only their layer is shifted, outside React.
  const nextTick = visit ? (row + 1 < (rowTicks?.length ?? 0) ? tfmxTickOfGridRow(visit, rowTicks, row + 1) : visit.tick + visit.ticks) : 0;
  const glideRef = useRef<HTMLDivElement>(null);

  const headerRef = useRef<HTMLDivElement>(null);
  const cellRef = useRef<HTMLDivElement>(null);
  const [{ lane, header }, setFit] = useState({ lane: LANE, header: HEADER });
  useLayoutEffect(() => {
    const row = headerRef.current, cell = cellRef.current, label = cell?.firstElementChild as HTMLElement | null;
    if (!row || !cell || !label) return;
    const measure = () => {
      const cs = getComputedStyle(cell);
      const cellChrome = cell.offsetWidth - cell.clientWidth + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const fit = tfmxArrangementFit({ labelWidth: label.getBoundingClientRect().width, cellChrome, rowHeight: row.offsetHeight });
      setFit((f) => (f.lane === fit.lane && f.header === fit.header ? f : fit));
    };
    measure();
    // the label's font follows the format look, which can change while the view stays mounted
    const ro = new ResizeObserver(measure);
    ro.observe(label);
    return () => ro.disconnect();
  }, []);

  const perTick = ROW_PIXELS / unit;
  useEffect(() => {
    const layer = glideRef.current;
    if (!layer) return;
    layer.style.transform = '';
    if (!playing || nextTick <= tick) return;
    const perSecond = tfmxSecondsPerTick(walk, tick), since = performance.now();
    let frame = requestAnimationFrame(function run(now) {
      layer.style.transform = `translateY(${-(tfmxGlideTick(tick, nextTick, (now - since) / 1000, perSecond) - tick) * perTick}px)`;
      frame = requestAnimationFrame(run);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, tick, nextTick, walk, perTick]);
  const body = Math.max(0, height - header);
  const playhead = Math.round(body / 3);
  const y = (t: number) => (t - tick) * perTick + playhead;
  // `to` reaches as far as the view runs on before the next row is reported.
  const from = tick - playhead / perTick, to = Math.max(tick, nextTick) + (body - playhead) / perTick;

  return (
    <div className="flex flex-col bg-dark-bg overflow-x-auto overflow-y-hidden" style={{ width, height }}>
      <div ref={headerRef} className="flex shrink-0 bg-dark-bgSecondary border-b border-dark-border text-[10px] leading-none text-text-secondary whitespace-nowrap" style={{ minHeight: HEADER, width: RULER + 8 * lane }}>
        <div className="flex items-center px-1" style={{ width: RULER }}>Line</div>
        {Array.from({ length: 8 }, (_, t) => (
          <div key={t} ref={t === 7 ? cellRef : undefined} className="flex items-center px-1 border-l border-dark-border" style={{ width: lane }}><span>Track {t + 1}</span></div>
        ))}
      </div>
      <div className="relative shrink-0 overflow-hidden font-mono text-[10px] leading-3" style={{ height: body, width: RULER + 8 * lane }}>
        <div ref={glideRef} className="absolute inset-0" data-tfmx-glide>
        {walk.visits.filter((v) => v.tick + v.ticks > from && v.tick < to).map((v) => (
          <div key={v.tick} className="absolute left-0 right-0 border-t border-dark-borderLight text-text-secondary pl-1" style={{ top: y(v.tick) }}>
            {/* The number stays at the top of the part of its line that is in view. */}
            {v.ticks * perTick >= LABEL ? <span className="relative" data-tfmx-label style={{ top: tfmxLabelDrop(y(v.tick), v.ticks * perTick, LABEL) }}>{hex2(v.step)}</span> : ''}
          </div>
        ))}
        {/* Edge as a ring, text offset as padding: the silver look removes button borders, which moved the text off its line number. */}
        {walk.blocks.filter((b) => b.ticks > 0 && b.tick + b.ticks > from && b.tick < to).map((b, i) => (
          <button
            type="button"
            key={`${b.track}-${b.tick}-${i}`}
            className={`absolute flex items-start rounded-sm ring-1 ring-inset pt-px pl-1 overflow-hidden ${b.pattern === selectedPattern ? 'bg-accent-primary ring-accent-primary text-text-inverse' : 'bg-dark-bgActive ring-dark-borderLight text-text-primary'}`}
            style={{ top: y(b.tick), height: Math.max(2, b.ticks * perTick - 1), left: RULER + b.track * lane, width: lane - 2 }}
            // A block is as long as its pattern plays: the pixel looks give every button one fixed height (card-look.css).
            data-ft-free-height
            title={`Pattern ${hex2(b.pattern)}, transpose ${b.transpose}, ${b.ticks} ticks, over ${b.visits} trackstep ${b.visits === 1 ? 'line' : 'lines'}`}
            onClick={() => {
              onSelectPattern(b.pattern);
              const place = onSeek && tfmxGridPlaceOfTick(walk, native, b.tick);
              if (place) onSeek(place.position, place.row);
            }}
          >
            {b.ticks * perTick - 1 >= LABEL + 1 ? <span className="relative" data-tfmx-label style={{ top: tfmxLabelDrop(y(b.tick), b.ticks * perTick - 1, LABEL + 1) }}>{hex2(b.pattern)}</span> : ''}
          </button>
        ))}
        </div>
        <div className="absolute left-0 right-0 h-px bg-accent-highlight pointer-events-none" style={{ top: playhead }} />
      </div>
    </div>
  );
};
