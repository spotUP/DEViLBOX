/**
 * TrackerCanvas2DRenderer — Canvas2D fallback for environments where
 * OffscreenCanvas WebGL2 is unavailable (e.g. Safari < 17.4, Chrome with
 * hardware acceleration disabled).
 *
 * Implements the same render() / resize() interface as TrackerGLRenderer
 * so the worker can swap between them transparently.
 */

import { mixBlockWidth, mixColumnWidth, shownMixColumns } from '@/lib/tracker/mixColumns';
import { getColumnField } from '@/lib/tracker/noteColumns';
import type { ChannelSnapshot, PatternSnapshot, TrackerRenderInput } from './worker-types';
import { SUN_EFFECT_GLYPH } from '@/lib/import/formats/sunEffectGlyphs';
import { SNX_EFFECT_GLYPH } from '@/lib/import/formats/sonixEffectGlyphs';
import { SPL_EFFECT_GLYPH } from '@/lib/import/formats/soundPlayerEffectGlyphs';
import { FRED_EFFECT_GLYPH } from '@/lib/import/formats/fredEffectGlyphs';
import { SM_EFFECT_GLYPH } from '@/lib/import/formats/soundMasterEffectGlyphs';
import { AST_EFFECT_GLYPH } from '@/lib/import/formats/actionamicsEffectGlyphs';
import { AVP_EFFECT_GLYPH } from '@/lib/import/formats/activisionProEffectGlyphs';
import { TW_EFFECT_GLYPH } from '@/lib/import/formats/tonyWilliamsEffectGlyphs';
import { JX_EFFECT_GLYPH } from '@/lib/import/formats/jxsEffectGlyphs';
import { DW_EFFECT_GLYPH } from '@/lib/import/formats/davidWhittakerEffectGlyphs';
import { BD_EFFECT_GLYPH } from '@/lib/import/formats/benDaglishEffectGlyphs';
import { SF_EFFECT_GLYPH } from '@/lib/import/formats/soundFactoryEffectGlyphs';
import { RH_EFFECT_GLYPH } from '@/lib/import/formats/robHubbardEffectGlyphs';
import { FP_EFFECT_GLYPH } from '@/lib/import/formats/fpEffectGlyphs';
import { MA_EFFECT_GLYPH } from '@/lib/import/formats/maEffectGlyphs';
import { BTH_EFFECT_GLYPH } from '@/lib/import/formats/beathovenEffectGlyphs';
import { CS_EFFECT_GLYPH } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { DL_EFFECT_GLYPH } from '@/lib/import/formats/daveLoweEffectGlyphs';
import { JO_EFFECT_GLYPH } from '@/lib/import/formats/jesperOlsenEffectGlyphs';
import { QST_EFFECT_GLYPH } from '@/lib/import/formats/quartetStEffectGlyphs';
import { CMF_EFFECT_GLYPH } from '@/lib/import/formats/cmfEffectGlyphs';
import { ADPLUG_EFFECT_GLYPH } from '@/lib/import/formats/adplugEffectGlyphs';
import { STK_EFFECT_GLYPH } from '@/lib/import/formats/synTrackerEffectGlyphs';
import { V8_EFFECT_GLYPH } from '@/lib/import/formats/voices8EffectGlyphs';
import { columnChars, computeCaretRect, computeFieldRect, computeFormatCaretRect, FIELD_OUTLINE_STYLE, noteColGroupWidth } from '@/lib/tracker/caretGeometry';
import { effectCellWidth, emptyEffectText, furnaceEffectText } from '@/lib/tracker/effectNotation';
import { effectTypeAt, effectValueAt, hasHiddenEffect, hasHiddenText, HIDDEN_EFFECT_MARK_PX } from '@/lib/tracker/shownEffectColumns';
import { instrumentGlyphs, rowLabel } from './cellText';
import { DUB_PART_PALETTE } from '@/constants/dubPartColors';
import { cellContentWidth, gridFrame, lineTop, placeCell, sharedRow, textColumnOfRow, type PlacedCell, type SharedRow } from './cellPlacement';
import { anySoloActive, isChannelDimmed } from '@/lib/tracker/channelDim';
import {
  CHANNEL_COLOR_TINT_ALPHA, CHANNEL_STRIPE_ALPHA, CURSOR_CHANNEL_TINT_ALPHA,
  MUTED_OVERLAY_ALPHA, MUTED_TEXT_ALPHA, isStripedChannel, EMPTY_INSTRUMENT_ALPHA, carriedInstrument,
  PART_HOLD_TINT_ALPHA, PART_ONSET_TINT_ALPHA, CHANNEL_EDGE_ALPHA, HIGHLIGHT_TINT_ALPHA, DRAG_OVER_TINT_ALPHA,
} from './channelOverlayStyle';
import { nativeFlowOf } from '@/lib/tracker/flowRules';
import { formatNoteText, noteValueToPitch, pitchName, playerNoteName } from '@/lib/tracker/noteValue';
import { hasTd3FlagColumns, TD3_FLAG_KEYS, td3FlagBlockWidth } from '../td3Step';
import { drawsLanes, knobBarRects, knobBarsExtra, laneCellRects, laneStripeReserve, pastKnobBars, LANE_EDIT_TEXT_ALPHA, type LaneRectSink } from './laneRects';
import { songLaneKey } from './worker-types';

const ROW_HEIGHT   = 24;
const CHAR_WIDTH   = 10;
const FONT_SIZE_PX = 13;
const FONT = `${FONT_SIZE_PX}px "JetBrains Mono", "Fira Code", monospace`;
const COL_GAP = 4;
/** Rows of the pattern before and after, as in TrackerGLRenderer. */
const GHOST_ALPHA = 0.35;

// Mobile-scaled constants (1.6x for finger-friendly targets)
const MOBILE_SCALE     = 1.6;
const M_CHAR_WIDTH     = Math.round(CHAR_WIDTH * MOBILE_SCALE);
const M_FONT_SIZE_PX   = Math.round(FONT_SIZE_PX * MOBILE_SCALE);
const M_FONT           = `${M_FONT_SIZE_PX}px "JetBrains Mono", "Fira Code", monospace`;
const M_COL_GAP        = Math.round(COL_GAP * MOBILE_SCALE);

// ── Note name lookup ─────────────────────────────────────────────────────────

const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const NOTE_CACHE = new Map<number, string[]>();

function buildNoteTable(displayOffset: number): string[] {
  const table = new Array<string>(256).fill('   ');
  for (let n = 1; n <= 96; n++) {
    const adjusted = n + displayOffset;
    const idx = ((adjusted - 1) % 12 + 12) % 12;
    const oct = Math.floor((adjusted - 1) / 12);
    table[n] = `${NOTE_NAMES[idx]}${oct}`;
  }
  table[97] = 'OFF';
  table[98] = 'FAD';
  NOTE_CACHE.set(displayOffset, table);
  return table;
}

export function noteStr(n: number, displayOffset: number): string {
  if (n < 0) {
    // The octave below C-0 (stored -12..-1) by its own name, c_1..b_1
    const p = noteValueToPitch(n);
    return (p !== null ? pitchName(p + displayOffset) : playerNoteName(n, displayOffset)) ?? '???';
  }
  const table = NOTE_CACHE.get(displayOffset) ?? buildNoteTable(displayOffset);
  return n === 0 ? '···' : (table[n] ?? playerNoteName(n, displayOffset) ?? '???');
}

const HEX: string[] = Array.from({ length: 256 }, (_, i) => i.toString(16).toUpperCase().padStart(2, '0'));
const HEX1: string[] = Array.from({ length: 16 }, (_, i) => i.toString(16).toUpperCase());

function hex2(v: number): string { return HEX[v & 0xff] ?? '00'; }

/** Text and colour of a 303 flag value (td3Step.ts): accent, slide, mute, hammer. A tie takes the look's accent. */
const FLAG_2D: Record<number, [string, string]> = {
  1: ['A', '#f59e0b'], 2: ['S', '#06b6d4'], 3: ['M', '#facc15'], 4: ['H', '#22d3ee'],
};

// Effect type → display char (matches TrackerGLRenderer's EFFECT_CHARS)
// Sized to cover the highest declared dub slot (42). Kept as a literal rather
// than an import because this module is bundled into the render worker, which
// must not pull in the dub engine. The dub-slot ratchet test asserts this
// array covers DUB_EFFECT_TYPE_MAX, so declaring a slot pair fails loudly here.
const EFFECT_CHARS_2D: string[] = new Array(43);
for (let i = 0; i < 10; i++) EFFECT_CHARS_2D[i] = i.toString();
for (let i = 10; i < 36; i++) EFFECT_CHARS_2D[i] = String.fromCharCode(55 + i);
EFFECT_CHARS_2D[36] = 'Z';  // DUB_EFFECT_GLOBAL
EFFECT_CHARS_2D[37] = 'Z';  // DUB_EFFECT_PERCHANNEL
EFFECT_CHARS_2D[38] = 'Z';  // DUB_EFFECT_PARAM_STEP
EFFECT_CHARS_2D[39] = 'Z';  // DUB_EFFECT_GLOBAL_X — extended slot for moves 16-31
EFFECT_CHARS_2D[40] = 'Z';  // DUB_EFFECT_PERCHANNEL_X — extended slot for moves 16-31
EFFECT_CHARS_2D[41] = 'Z';  // DUB_EFFECT_GLOBAL_X2 — third pair, moves 32-47
EFFECT_CHARS_2D[42] = 'Z';  // DUB_EFFECT_PERCHANNEL_X2 — third pair, moves 32-47

/** Effect command and parameter of the formats with one glyph per effect number. */
function effectText2D(eff: number, effp: number): string {
  if (eff >= 0x50 && eff <= 0x54) return 'DECLX'[eff - 0x50] + hex2(effp); // Symphonie
  if (eff >= 0x30 && eff <= 0x3F) return `~${'FCMV'[eff - 0x30] ?? '?'}${HEX1[effp & 0xF]}`; // OPL
  // SunTronic (0x40..0x4F) / SNX (0x60..0x62) / Sound Player (0x63..0x69) / Fred Editor (0x70..0x73) / Sound Master (0x74..0x78) private control effects
  return `${SUN_EFFECT_GLYPH[eff] ?? SNX_EFFECT_GLYPH[eff] ?? SPL_EFFECT_GLYPH[eff] ?? FRED_EFFECT_GLYPH[eff] ?? SM_EFFECT_GLYPH[eff] ?? AST_EFFECT_GLYPH[eff] ?? AVP_EFFECT_GLYPH[eff] ?? DW_EFFECT_GLYPH[eff] ?? JO_EFFECT_GLYPH[eff] ?? QST_EFFECT_GLYPH[eff] ?? CMF_EFFECT_GLYPH[eff] ?? ADPLUG_EFFECT_GLYPH[eff] ?? TW_EFFECT_GLYPH[eff] ?? JX_EFFECT_GLYPH[eff] ?? BD_EFFECT_GLYPH[eff] ?? SF_EFFECT_GLYPH[eff] ?? RH_EFFECT_GLYPH[eff] ?? FP_EFFECT_GLYPH[eff] ?? MA_EFFECT_GLYPH[eff] ?? BTH_EFFECT_GLYPH[eff] ?? CS_EFFECT_GLYPH[eff] ?? DL_EFFECT_GLYPH[eff] ?? STK_EFFECT_GLYPH[eff] ?? V8_EFFECT_GLYPH[eff] ?? EFFECT_CHARS_2D[eff] ?? '?'}${hex2(effp)}`;
}

export class TrackerCanvas2DRenderer {
  private readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  width  = 800;
  height = 600;
  /** Grid height with the dub deck closed (see editRowTop); the height itself when no deck is open. */
  referenceHeight = 600;
  private dpr = 1;
  private readonly mobile: boolean;
  // Resolved constants based on mobile flag
  private readonly cw: number;
  private readonly font: string;
  private readonly colGap: number;

  constructor(canvas: OffscreenCanvas | HTMLCanvasElement, mobile = false) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('[TrackerCanvas2DRenderer] Canvas2D not supported');
    this.ctx = ctx as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    this.width  = canvas.width;
    this.height = canvas.height;
    this.referenceHeight = this.height;
    this.mobile = mobile;
    this.cw     = mobile ? M_CHAR_WIDTH : CHAR_WIDTH;
    this.font   = mobile ? M_FONT : FONT;
    this.colGap = mobile ? M_COL_GAP : COL_GAP;
  }

  setReferenceHeight(referenceH: number): void { this.referenceHeight = referenceH; }

  resize(w: number, h: number, dpr: number, referenceH: number = h): void {
    this.width  = w;
    this.height = h;
    this.referenceHeight = referenceH;
    this.dpr    = dpr;
    this.ctx.canvas.width  = Math.round(w * dpr);
    this.ctx.canvas.height = Math.round(h * dpr);
  }

  render(opts: TrackerRenderInput): void {
    const {
      patterns, currentPatternIndex, cursor, selection,
      playback, theme, ui, layout, preview, scrollX, dragOver,
    } = opts;

    const { isPlaying, patternIndex: playPatIdx } = playback;
    const activePatIdx = isPlaying ? playPatIdx : currentPatternIndex;
    const pattern = patterns[activePatIdx];

    const { ctx, dpr, cw, colGap } = this;
    const mixCols = shownMixColumns(opts.ui.columnVisibility);
    const font = theme.font ? `${theme.font.sizePx}px ${theme.font.family}` : this.font;
    const W = this.width;
    const H = this.height;
    // On mobile, enforce a larger minimum row height for finger-friendly targets
    const baseRowH = ui.rowHeight ?? ROW_HEIGHT;
    const rowH = this.mobile ? Math.max(Math.round(ROW_HEIGHT * MOBILE_SCALE), baseRowH) : baseRowH;
    const hiInterval = ui.rowHighlightInterval || 4;
    const hi2Interval = ui.rowSecondaryHighlightInterval || 0;
    const displayOffset = ui.noteDisplayOffset ?? 0;

    if (H < 48 || W < 48) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // ── Background ──────────────────────────────────────────────────────────
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, H);

    if (!pattern) {
      ctx.restore();
      return;
    }

    const numRows = pattern.length;

    // The edit row stands still and the pattern scrolls past it. Every cell's place comes from cellPlacement.ts, as in
    // TrackerGLRenderer. The caller scrolls in its own row height; phones draw taller rows.
    const frame = gridFrame(opts, pattern, H, rowH, this.referenceHeight, playback.smoothOffset * rowH / baseRowH);
    const { centerLineTop } = frame;
    const shared: SharedRow = { line: 0, source: pattern, row: 0, ghost: false, exists: false, y: 0, inView: false };
    const placed: PlacedCell = { chan: pattern.channels[0], source: pattern, row: 0, ghost: false, cellY: 0, textY: 0, barLine: 0, playRow: -1, unequal: false };
    /** Runs `draw` for every shared row in view, ghost rows included. */
    const eachRow = (draw: (row: SharedRow) => void): void => {
      for (let line = frame.firstLine; line < frame.endLine; line++) {
        sharedRow(frame, line, shared);
        if (shared.inView) draw(shared);
      }
    };

    // D (0xD = Pattern Break) and B (0xB = Position Jump) effects both cause
    // the pattern to end early — rows after either are unreachable.
    // Find the earliest occurrence across all channels. A format with its own effect numbers breaks by those.
    const native = nativeFlowOf(ui.flowFormatId);
    const isBreak = (typ: number | undefined, param: number | undefined): boolean => {
      const e = native ? native(typ ?? 0, param ?? 0)[0] : typ;
      return e === 0xD || e === 0xB;
    };
    let dRow = -1;
    let breakRow = numRows; // first unreachable row index
    outer: for (let r = 0; r < numRows; r++) {
      for (let ch = 0; ch < pattern.channels.length; ch++) {
        const cell = pattern.channels[ch]?.rows?.[r];
        if (!cell) continue;
        if (isBreak(cell.effTyp,  cell.eff)  || isBreak(cell.effTyp2, cell.eff2) ||
            isBreak(cell.effTyp3, cell.eff3) || isBreak(cell.effTyp4, cell.eff4) ||
            isBreak(cell.effTyp5, cell.eff5) || isBreak(cell.effTyp6, cell.eff6) ||
            isBreak(cell.effTyp7, cell.eff7) || isBreak(cell.effTyp8, cell.eff8)) {
          dRow = r;
          breakRow = r + 1; // rows AFTER the break row are unreachable
          break outer;
        }
      }
    }

    const { offsets: chanOffsets, widths: chanWidths } = layout;
    const numChan = pattern.channels.length;

    // Mute / solo dimming
    const anySolo = anySoloActive(pattern.channels);

    // ── Row backgrounds ─────────────────────────────────────────────────────
    eachRow(({ row: r, y, ghost, source }) => {
      const isPast = !ghost && r >= breakRow;
      const rowNum = source.rowNumbers?.[r] ?? r;

      ctx.globalAlpha = ghost ? GHOST_ALPHA : 1;
      if (hi2Interval > 0 && rowNum % hi2Interval === 0) {
        ctx.fillStyle = isPast ? theme.rowNormal : theme.rowSecondaryHighlight;
      } else if (rowNum % hiInterval === 0) {
        ctx.fillStyle = isPast ? theme.rowNormal : theme.rowHighlight;
      } else {
        ctx.fillStyle = theme.rowNormal;
      }
      ctx.fillRect(0, y, W, rowH);

      // Hatching overlay for unreachable rows (past D00 break)
      if (isPast) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(0, y, W, rowH);
      }

      // D row indicator — accent line at the bottom of the break row so
      // it's visible even when D00 is on the last row (nothing to dim below)
      if (!ghost && r === dRow) {
        ctx.fillStyle = 'rgba(233,180,69,0.7)'; // amber
        ctx.fillRect(0, y + rowH - 2, W, 2);
      }
    });
    ctx.globalAlpha = 1;

    // Edit-row bar: fixed on screen, the rows pass behind it.
    if (ui.currentRowHighlight !== false) {
      ctx.fillStyle = theme.rowCurrent;
      ctx.fillRect(0, centerLineTop, W, rowH);
    }

    // ── Line number gutter ──────────────────────────────────────────────────
    ctx.font = font;
    /** Colour of a row's number, in the gutter and in the channels. */
    const numberColor = (rowNum: number, plain: boolean): string => (
      !plain && (rowNum % hiInterval === 0 || (hi2Interval > 0 && rowNum % hi2Interval === 0)) ? theme.lineNumberHighlight : theme.lineNumber);
    eachRow(({ row: r, y, ghost, source }) => {
      const isPast = !ghost && r >= breakRow;
      const rowNum = source.rowNumbers?.[r] ?? r;
      ctx.globalAlpha = ghost ? GHOST_ALPHA : isPast ? 0.3 : 1;
      ctx.fillStyle = numberColor(rowNum, isPast);
      ctx.fillText(rowLabel(rowNum, ui, theme.rowNumber, hiInterval), 2, y + rowH - Math.round(6 * (this.mobile ? MOBILE_SCALE : 1)));
    });
    ctx.globalAlpha = 1;

    // ── Bookmark indicators ──────────────────────────────────────────────────
    if (ui.bookmarks && ui.bookmarks.length > 0) {
      ctx.fillStyle = theme.bookmark || '#f59e0b';
      ctx.globalAlpha = 0.9;
      for (const bm of ui.bookmarks) {
        if (bm >= frame.firstLine && bm < frame.endLine) ctx.fillRect(0, lineTop(frame, bm), 3, rowH);
      }
      ctx.globalAlpha = 1;
    }

    // ── Cell text ───────────────────────────────────────────────────────────
    const laneSink: LaneRectSink = (x, y, w, h, lane, alpha) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = lane.color;
      ctx.fillRect(x, y, w, h);
    };
    ctx.font = font;
    ctx.textBaseline = 'middle';

    // Song lane (channel -1), in its column at the right end of the gutter.
    if (opts.lanes) {
      eachRow(({ row, y, ghost, source }) => {
        const songLanes = opts.lanes?.[songLaneKey(source.id)]?.[0];
        if (songLanes?.width) laneCellRects(songLanes, row, (chanOffsets[0] ?? 0) - songLanes.width, y, songLanes.width, rowH, ghost ? GHOST_ALPHA : 1, laneSink);
      });
      ctx.globalAlpha = 1;
    }

    // The gutter stays put when the channels scroll sideways, so they are cut off at its edge.
    ctx.save();
    ctx.beginPath();
    ctx.rect((chanOffsets[0] ?? 0) - 1, 0, W, H);
    ctx.clip();

    // ── Channel separator lines ─────────────────────────────────────────────
    // The gutter's edge stands still, each channel's right edge scrolls. A hidden channel (width 0) has none.
    ctx.fillStyle = theme.trackerBorder || theme.border;
    ctx.fillRect((chanOffsets[0] ?? 0) - 1, 0, 1, H);
    for (let ch = 0; ch < numChan; ch++) {
      if (chanWidths[ch] > 0) ctx.fillRect(chanOffsets[ch] - scrollX + chanWidths[ch], 0, 1, H);
    }

    // Pattern borders of each lane (ChannelSnapshot.patternEdges), in the ruler's own colour.
    ctx.fillStyle = theme.lineNumberHighlight;
    const edges = (source: PatternSnapshot | null, firstRow: number, alpha: number): void => {
      ctx.globalAlpha = alpha;
      for (let ch = 0; source && ch < numChan; ch++) {
        for (const edge of chanWidths[ch] > 0 ? source.channels[ch]?.patternEdges ?? [] : []) {
          const row = firstRow + edge;
          if (row >= frame.firstLine && row <= frame.endLine) ctx.fillRect(chanOffsets[ch] - scrollX, lineTop(frame, row), chanWidths[ch], 1);
        }
      }
    };
    if (frame.showGhost) {
      edges(frame.prevGhost, -(frame.prevGhost?.length ?? 0), GHOST_ALPHA);
      edges(frame.nextGhost, numRows, GHOST_ALPHA);
    }
    edges(pattern, 0, 1);

    const vis = ui.columnVisibility;
    /** The text of a fixed-column cell: centred in the text column of its row, as the header and the pointer count it. */
    const cellBox = (chan: ChannelSnapshot, ch: number, row: number) => {
      // The stripes of bars take the right edge; the text is centred in the rest.
      const cellW = effectCellWidth(cw, chan.effectNotation);
      const chW = (chanWidths[ch] ?? cw * 9) - laneStripeReserve(opts.lanes?.[pattern.id]?.[ch], chan, cellW);
      const column = textColumnOfRow(cw, vis, chan, row, layout.effectCols?.[ch] ?? chan.effectCols ?? 2, chW);
      const content = chan.collapsed ? cw * 3 + 4 : cellContentWidth(cw, vis, chan, column.effectCols);
      const left = (chanOffsets[ch] ?? 0) - scrollX + column.left;
      return { left, x: left + Math.max(2, Math.floor((column.width - content) / 2)), right: left + column.width,
        effectCols: column.effectCols, ownEffectCols: column.ownEffectCols, mixOff: content - mixBlockWidth(cw, vis),
        /** The knob column as bar columns: how far right everything after it is drawn (laneRects.ts knobBarsExtra). */
        knobExtra: knobBarsExtra(opts.lanes?.[pattern.id]?.[ch], chan, cellW) };
    };
    /** The same for format columns. */
    const formatX = (columns: NonNullable<typeof ui.columns>, ch: number): number => (chanOffsets[ch] ?? 0) - scrollX
      + Math.max(2, Math.floor(((chanWidths[ch] ?? cw * 9) - columns.reduce((w, c) => w + columnChars(c) * cw + colGap, -colGap)) / 2));

    for (let ch = 0; ch < numChan; ch++) {
      const chanX  = (chanOffsets[ch] ?? 0) - scrollX;
      const chan   = pattern.channels[ch];
      if (!chan) continue;
      if (chanWidths[ch] <= 0 || chanX + chanWidths[ch] < 0 || chanX > W) continue; // width 0 = hidden channel

      // Full-height channel overlays, the same set and strengths as the WebGL renderer
      const chW = chanWidths[ch] ?? cw * 9;
      const isDimmed = isChannelDimmed(!!chan.muted, !!chan.solo, anySolo);
      const overlay = (fill: string, alpha: number) => {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fill;
        ctx.fillRect(chanX, 0, chW, H);
      };
      if (isStripedChannel(ch)) overlay('#000000', CHANNEL_STRIPE_ALPHA);
      const neutral = drawsLanes(opts.lanes, pattern.id, ch, chan);
      if (ch === cursor.channelIndex && numChan > 1) overlay(neutral ? theme.textNote : theme.accent, CURSOR_CHANNEL_TINT_ALPHA);
      const tint = chan.color || ui.roleColors?.[ch]; // own colour, else role colour (effectiveChannelColor)
      if (tint && !neutral) overlay(tint, CHANNEL_COLOR_TINT_ALPHA);
      if (isDimmed) overlay('#000000', MUTED_OVERLAY_ALPHA);
      // Auto Dub part tints: faint over the rows a note holds its lane, stronger on its own row.
      const parts = neutral ? undefined : ui.partTints?.[activePatIdx];
      for (let k = 0; parts && k < parts.length; k += 4) {
        const row = parts[k], len = parts[k + 2], color = DUB_PART_PALETTE[parts[k + 3]];
        if (parts[k + 1] !== ch || !color || row + len <= frame.firstLine || row >= frame.endLine) continue;
        ctx.fillStyle = color;
        ctx.globalAlpha = PART_HOLD_TINT_ALPHA;
        ctx.fillRect(chanX, lineTop(frame, row), chW, rowH * len);
        ctx.globalAlpha = PART_ONSET_TINT_ALPHA;
        ctx.fillRect(chanX, lineTop(frame, row), chW, rowH);
      }
      if (tint) {
        ctx.fillStyle = tint;
        ctx.globalAlpha = CHANNEL_EDGE_ALPHA;
        ctx.fillRect(chanX, 0, chan.collapsed ? 4 : 2, H);
      }
      ctx.globalAlpha = 1;

      // Dim text alpha for muted/non-solo channels
      if (isDimmed) ctx.globalAlpha = MUTED_TEXT_ALPHA;

      for (let line = frame.firstLine - frame.widen; line < frame.endLine + frame.widen; line++) {
        sharedRow(frame, line, shared);
        if (!placeCell(frame, shared, ch, placed)) continue;
        const { chan, source, row: r, ghost } = placed;
        const chLanes = chan.collapsed || placed.unequal ? null : opts.lanes?.[source.id]?.[ch] ?? null;
        // Unreachable rows (past D00 break) render at reduced alpha. A channel on its own play row has its own end.
        const isPastBreak = !ghost && placed.playRow < 0 && r >= breakRow;
        const baseAlpha = (isDimmed ? MUTED_TEXT_ALPHA : isPastBreak ? 0.25 : 1) * (ghost ? GHOST_ALPHA : 1);
        const rowAlpha = chLanes?.dimText ? baseAlpha * LANE_EDIT_TEXT_ALPHA : baseAlpha;
        const y   = placed.textY + rowH / 2;
        const cell = chan.rows[r];
        // Automation lanes and cell tints, before this row's text so they sit behind it.
        if (chLanes) laneCellRects(chLanes, r, chanX, placed.textY, chW, rowH, baseAlpha, laneSink);
        /** Fills the cell: the row's text column, as wide as the text it holds. */
        const mark = (fill: string, alpha: number): void => {
          const column = textColumnOfRow(cw, vis, chan, r, layout.effectCols?.[ch] ?? chan.effectCols ?? 2, chW);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = fill;
          ctx.fillRect(chanX + column.left, placed.cellY, column.width, rowH);
        };
        if (selection && !ghost
          && ch >= Math.min(selection.startChannel, selection.endChannel) && ch <= Math.max(selection.startChannel, selection.endChannel)
          && r >= Math.min(selection.startRow, selection.endRow) && r <= Math.max(selection.startRow, selection.endRow)) {
          mark(theme.selection, 1);
        }
        if (cell?.highlight && !ghost) mark(theme.accent, HIGHLIGHT_TINT_ALPHA);
        if (dragOver && !ghost && ch === dragOver.channelIndex && r === dragOver.rowIndex) mark(theme.accent, DRAG_OVER_TINT_ALPHA);
        ctx.globalAlpha = rowAlpha;
        const isPlayRow = isPlaying && !ghost && line === placed.barLine;
        const playText = theme.cursorRowText ?? theme.textNoteActive; // the look's current-row text, as in TrackerGLRenderer
        // Instrument Colors, the WebGL renderer's rule: [full, digits] of the instrument sounding on the row.
        const rowPair = !isPlayRow && cell ? theme.instrumentColors?.[cell.instrument || carriedInstrument(chan.rows, r)] : undefined;
        let pair = rowPair; // an extra note column takes its own instrument's
        /** Instrument colour (digits shade when `digits`) or `fallback`; empty cells at EMPTY_INSTRUMENT_ALPHA. */
        const tint = (fallback: string, empty: boolean, digits = false): void => {
          ctx.fillStyle = pair ? pair[digits && !empty ? 1 : 0] : fallback;
          ctx.globalAlpha = pair && empty ? rowAlpha * EMPTY_INSTRUMENT_ALPHA : rowAlpha;
        };

        // Voice to Notes ghost note for this cell (null = no preview here)
        const previewNote = preview && !ghost && ch === preview.channelIndex
          && r >= preview.startRow && r < preview.startRow + preview.notes.length
          ? preview.notes[r - preview.startRow] : null;
        if (previewNote !== null) {
          mark(theme.accent, 0.12);
          ctx.globalAlpha = rowAlpha;
        }

        if (ui.columns && cell?.params) {
          // DATA-DRIVEN PATH — renders custom format columns
          const chColumns = chan.columnSpecs ?? ui.columns;
          let px = formatX(chColumns, ch);
          for (let ci = 0; ci < chColumns.length; ci++) {
            const col = chColumns[ci];
            const val = cell.params[ci] ?? col.emptyValue;
            const isEmpty = val === col.emptyValue;
            let str: string;
            if (col.type === 'note') {
              const table = NOTE_CACHE.get(displayOffset) ?? buildNoteTable(displayOffset);
              str = isEmpty ? '---' : formatNoteText(col, val, table);
            } else {
              switch (col.hexDigits) {
                case 1:  str = isEmpty ? '·' : (HEX1[val & 0xF] ?? '0'); break;
                case 2:  str = isEmpty ? '··' : col.instrument ? instrumentGlyphs(val, 2, ui.useHex) : hex2(val); break;
                case 3:  str = isEmpty ? '···' : (val & 0xFFF).toString(col.instrument && !ui.useHex ? 10 : 16).toUpperCase().padStart(3, '0'); break;
                default: str = isEmpty ? '····' : (val & 0xFFFF).toString(16).toUpperCase().padStart(4, '0'); break;
              }
            }
            if (isPlayRow) {
              ctx.fillStyle = playText;
            } else if (pair) {
              tint('', isEmpty, col.instrument);
            } else if (isEmpty) {
              const [r, g, b, a] = col.emptyColor;
              ctx.fillStyle = `rgba(${Math.round(r*255)},${Math.round(g*255)},${Math.round(b*255)},${a})`;
            } else {
              const [r, g, b, a] = col.color;
              ctx.fillStyle = `rgba(${Math.round(r*255)},${Math.round(g*255)},${Math.round(b*255)},${a})`;
            }
            if (!isEmpty || !ui.blankEmpty) ctx.fillText(str, px, y);
            px += columnChars(col) * cw + colGap;
          }
        } else {
          // FIXED-COLUMN PATH (Note / Inst / Vol / Eff)
          // Render all note column groups
          const totalNoteCols = chan.noteCols ?? 1;
          const instDigits = chan.instrumentDigits ?? 2;
          const showVolume = ui.columnVisibility.volume !== false;
          const NOTE_COL_GROUP_W = noteColGroupWidth(cw, showVolume, chan.instrumentDigits); // note+inst+vol+gaps
          const box = cellBox(chan, ch, r);
          // Format ui perChannelRowNumbers: the shared row's gutter text at the channel's left edge (PatternEditorCanvas rowNumberRoom).
          if (ui.perChannelRowNumbers && !ui.columns && !chan.collapsed) {
            const rowNum = (shared.exists ? shared.source.rowNumbers?.[shared.row] : undefined) ?? shared.row;
            ctx.fillStyle = numberColor(rowNum, isPastBreak);
            ctx.fillText(rowLabel(rowNum, ui, theme.rowNumber, hiInterval), box.left + 4, y);
          }
          /** Draws a value, or its dots unless the look leaves empty cells blank. */
          const put = (text: string, x: number, empty: boolean): void => { if (!empty || !ui.blankEmpty) ctx.fillText(text, x, y); };
          for (let nc = 0; nc < (chan.collapsed ? 1 : totalNoteCols); nc++) {
            const ncX = box.x + nc * NOTE_COL_GROUP_W;
            const inst = nc === 0 ? (cell?.instrument ?? 0) : (cell ? getColumnField(cell, nc, 'instrument') ?? 0 : 0);
            pair = nc === 0 || isPlayRow ? rowPair : theme.instrumentColors?.[inst];
            const isPreviewNc = nc === 0 && previewNote !== null;
            const noteVal = isPreviewNc ? previewNote
              : nc === 0 ? (cell?.note ?? 0)
              : (cell ? getColumnField(cell, nc, 'note') ?? 0 : 0);
            const noteText = noteStr(noteVal, displayOffset);
            if (isPreviewNc && noteVal !== 0) {
              const keepAlpha = ctx.globalAlpha;
              ctx.globalAlpha = 0.6 * keepAlpha;
              ctx.fillStyle = theme.accent;
              ctx.fillText(noteText, ncX, y);
              ctx.globalAlpha = keepAlpha;
            } else {
              if (isPlayRow) ctx.fillStyle = playText;
              else if (noteVal === 97) { ctx.fillStyle = theme.textEffect; ctx.globalAlpha = rowAlpha; }
              else tint(noteVal === 0 ? theme.textMuted : theme.textNote, noteVal === 0);
              put(noteText, ncX, noteVal === 0);
            }

            if (chan.collapsed) break; // a folded channel shows its note only

            if (isPlayRow) ctx.fillStyle = playText;
            else tint(inst === 0 ? theme.textMuted : theme.textInstrument, inst === 0, true);
            put(inst === 0 ? '·'.repeat(instDigits) : instrumentGlyphs(inst, instDigits, ui.useHex), ncX + cw * 3 + 8, inst === 0);

            if (!showVolume) continue;
            const vol = nc === 0 ? (cell?.volume ?? 0)
              : (cell ? getColumnField(cell, nc, 'volume') ?? 0 : 0);
            const showDelay = nc > 0 && chan.noteColDelay === true;
            const delay = (cell ? getColumnField(cell, nc, 'delay') ?? 0 : 0);
            // A volume column byte outside 10..50 is no volume, unless the format stores plain numbers.
            const sub = showDelay ? delay : chan.volumeHex || (vol >= 0x10 && vol <= 0x50) ? vol : 0;
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(sub === 0 ? theme.textMuted : showDelay ? theme.textEffect : theme.textVolume, sub === 0);
            put(sub === 0 ? '··' : hex2(sub), ncX + cw * (3 + instDigits) + 12, sub === 0);
          }

          if (chan.collapsed) continue;
          pair = rowPair;

          // Effects start after all note column groups
          const effBaseX = box.x + totalNoteCols * NOTE_COL_GROUP_W;
          const effW = effectCellWidth(cw, chan.effectNotation);
          let drawnEffects = 0;
          for (let k = 0; k < box.effectCols; k++) {
            const effX = effBaseX + k * effW + (k > 0 ? box.knobExtra : 0);
            if (k > 0 && effX + effW > box.right) break; // phone columns can be narrower than their text
            drawnEffects++;
            // Bar view of the knob column: a bar column per knob in place of the code; a code no bar shows keeps its text.
            if (k === 0 && chLanes?.knobBars) {
              const command = knobBarRects(chLanes, r, effX, placed.textY, effW, rowH, baseAlpha, laneSink);
              ctx.globalAlpha = rowAlpha;
              if (command || !chan.effectTexts?.[0]?.[r]) continue;
            }
            const eff  = cell ? effectTypeAt(cell, k) : 0;
            const effp = cell ? effectValueAt(cell, k) : 0;
            const namedText = chan.effectNotation === 'named' ? chan.effectTexts?.[k]?.[r] ?? '' : null;
            const empty = namedText !== null ? namedText === '' : eff === 0 && effp === 0;
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(empty ? theme.textMuted : theme.textEffect, empty);
            const effStr = empty ? emptyEffectText(chan.effectNotation, '·')
              : namedText !== null ? namedText : chan.effectNotation === 'furnace' ? furnaceEffectText(eff, effp) : effectText2D(eff, effp);
            // Format-theme parameter colour: the two parameter digits draw apart from the command
            const digits = namedText !== null ? 0 : chan.effectNotation !== 'furnace' && eff >= 0x30 && eff <= 0x3F ? 1 : 2;
            if (theme.textEffectParam && digits > 0 && !pair && !isPlayRow && !empty) {
              ctx.fillText(effStr.slice(0, -digits), effX, y);
              ctx.fillStyle = theme.textEffectParam;
              ctx.fillText(effStr.slice(-digits), effX + cw * (effStr.length - digits), y);
            } else {
              put(effStr, effX, empty);
            }
          }
          if (cell && opts.layout.effectCols && (chan.effectNotation === 'named' ? hasHiddenText(chan.effectTexts, r, drawnEffects) : hasHiddenEffect(cell, drawnEffects, box.ownEffectCols))) {
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(theme.textEffect, false);
            ctx.fillRect(effBaseX + drawnEffects * effW + box.knobExtra, y - Math.floor(HIDDEN_EFFECT_MARK_PX / 2), HIDDEN_EFFECT_MARK_PX, HIDDEN_EFFECT_MARK_PX);
          }

          // 303 flags, probability, ornament: behind the effect columns, each in its own block
          let px = effBaseX + box.effectCols * effW + box.knobExtra;
          if (vis.flag1 || vis.flag2 || vis.flag3 || vis.flag4) {
            if (hasTd3FlagColumns(cell)) {
              TD3_FLAG_KEYS.forEach((key, i) => {
                const flag = cell[key] === 5 ? ['T', theme.accent] : FLAG_2D[cell[key] ?? 0];
                if (isPlayRow) ctx.fillStyle = playText;
                else tint(flag?.[1] ?? theme.textMuted, !flag);
                put(flag?.[0] ?? '·', px + i * (cw + 4), !flag);
              });
            }
            px += td3FlagBlockWidth(cw);
          }
          if (vis.probability) {
            const p = Math.min(99, Math.max(0, cell.probability ?? 0));
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(p >= 75 ? '#4ade80' : p >= 50 ? '#facc15' : p >= 25 ? '#fb923c' : '#f87171', false);
            if (p > 0) ctx.fillText(instrumentGlyphs(p, 2, ui.useHex), px, y);
            px += cw * 2 + 4;
          }
          pair = undefined; // the ornament and the mix columns keep their own colours
          if (cell.ornament !== undefined) {
            const has = cell.ornament >= 0;
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(theme.textMuted, !has);
            put(has ? HEX1[cell.ornament & 15] : '·', px, !has);
          }
          const mixX = box.x + box.mixOff + box.knobExtra;
          mixCols.forEach((c, i) => {
            const v = cell?.[c];
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(v === undefined ? theme.textMuted : FLAG_2D[c === 'mixPan' ? 1 : 2][1], v === undefined);
            put(v === undefined ? '··' : hex2(v), mixX + i * mixColumnWidth(cw), v === undefined);
          });
        }
      }

      // Restore alpha after muted channel or past-break rows
      ctx.globalAlpha = 1;
    }

    // ── Cursor rect (per-nibble, matches the GL renderer) ────────────────────
    // The caret stands in the edit-row bar; a folded or hidden channel has none.
    const curY = centerLineTop;
    if (pattern.channels[cursor.channelIndex] && !pattern.channels[cursor.channelIndex].collapsed && chanWidths[cursor.channelIndex] !== 0) {
      const ch = cursor.channelIndex;
      const chan = pattern.channels[ch];
      const chColumns = chan?.columnSpecs ?? ui.columns;
      const colIdx = parseInt(cursor.columnType, 10);

      let caretX: number;
      let caretW: number;
      let fieldX: number;
      let fieldW: number;
      if (!isNaN(colIdx) && chColumns) {
        // DATA-DRIVEN column caret: the shared format geometry (note = whole note, hex = the digit typed next).
        const { caret, field } = computeFormatCaretRect(chColumns, colIdx, cursor.digitIndex, cw, colGap);
        const left = formatX(chColumns, ch);
        caretX = left + caret.offX;
        caretW = caret.width;
        fieldX = left + field.offX;
        fieldW = field.width;
      } else {
        // FIXED-COLUMN per-nibble caret from the shared geometry helper.
        const hasAcid = hasTd3FlagColumns(chan.rows[0]);
        const box = cellBox(chan, ch, cursor.rowIndex);
        const caretInput = {
          columnType: cursor.columnType,
          digitIndex: cursor.digitIndex,
          noteColumnIndex: cursor.noteColumnIndex ?? 0,
          charWidth: cw,
          noteCols: chan?.noteCols ?? 1,
          effectCols: box.effectCols,
          effectNotation: chan?.effectNotation,
          hasAcid,
          hasProb: vis.probability,
          hasVolume: ui.columnVisibility.volume !== false,
          instrumentDigits: chan?.instrumentDigits,
          mixOff: box.mixOff,
          mixColumns: mixCols,
        };
        const rect = computeCaretRect(caretInput);
        const knobColumnEnd = noteColGroupWidth(cw, caretInput.hasVolume, chan?.instrumentDigits) * caretInput.noteCols + effectCellWidth(cw, chan?.effectNotation);
        caretX = box.x + pastKnobBars(rect.offX, knobColumnEnd, box.knobExtra);
        caretW = rect.width;
        const field = computeFieldRect(caretInput);
        fieldX = box.x + pastKnobBars(field.offX, knobColumnEnd, box.knobExtra);
        fieldW = field.width;
      }
      // Field outline: lights up the whole field the caret is in.
      const { borderAlpha, fillAlpha, pad } = FIELD_OUTLINE_STYLE;
      const fx = fieldX - pad;
      const fw = Math.min(fieldW + pad * 2, W - fx);
      const cursorColor = theme.cursorBg ?? theme.accent;
      if (!theme.cursorOutline) {
        ctx.fillStyle = cursorColor;
        ctx.globalAlpha = fillAlpha;
        ctx.fillRect(fx, curY, fw, rowH);
        ctx.globalAlpha = borderAlpha;
        ctx.strokeStyle = cursorColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(fx + 0.5, curY + 0.5, fw - 1, rowH - 1);
        ctx.globalAlpha = 1;
      }
      // Clamp caret to canvas bounds (channel may be wider than viewport on mobile)
      const clampedW = Math.min(caretW, W - caretX - 2);
      ctx.strokeStyle = cursorColor;
      if (theme.cursorOutline) {
        // 1px box around the cell, as the GL renderer draws it.
        ctx.lineWidth = 1;
        ctx.strokeRect(caretX - 0.5, curY + 0.5, clampedW + 1, rowH - 1);
      } else {
        ctx.lineWidth   = this.mobile ? 3 : 2;
        ctx.strokeRect(caretX + 1, curY + 1, clampedW, rowH - 2);
      }
    }

    ctx.restore();

    if (opts.fade !== undefined && opts.fade < 1) {
      ctx.globalAlpha = 1 - opts.fade;
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  dispose(): void {
    // Nothing to clean up for Canvas2D
  }
}
