/**
 * TrackerCanvas2DRenderer — Canvas2D fallback for environments where
 * OffscreenCanvas WebGL2 is unavailable (e.g. Safari < 17.4, Chrome with
 * hardware acceleration disabled).
 *
 * Implements the same render() / resize() interface as TrackerGLRenderer
 * so the worker can swap between them transparently.
 */

import { mixColumnWidth, shownMixColumns } from '@/lib/tracker/mixColumns';
import { getColumnField } from '@/lib/tracker/noteColumns';
import type { ChannelSnapshot, TrackerRenderInput } from './worker-types';
import { editRowTop } from '@/lib/tracker/editRowAnchor';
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
import { hasHiddenEffect, HIDDEN_EFFECT_MARK_PX } from '@/lib/tracker/shownEffectColumns';
import { anySoloActive, isChannelDimmed } from '@/lib/tracker/channelDim';
import {
  CHANNEL_COLOR_TINT_ALPHA, CHANNEL_STRIPE_ALPHA, CURSOR_CHANNEL_TINT_ALPHA,
  MUTED_OVERLAY_ALPHA, MUTED_TEXT_ALPHA, isStripedChannel, EMPTY_INSTRUMENT_ALPHA, carriedInstrument,
} from './channelOverlayStyle';
import { nativeFlowOf } from '@/lib/tracker/flowRules';
import { formatNoteText, noteValueToPitch, pitchName, playerNoteName } from '@/lib/tracker/noteValue';
import { hasTd3FlagColumns, td3FlagBlockWidth } from '../td3Step';
import { drawsLanes, laneCellRects, LANE_EDIT_TEXT_ALPHA, type LaneRectSink } from './laneRects';
import { songLaneKey } from './worker-types';

const ROW_HEIGHT   = 24;
const CHAR_WIDTH   = 10;
const LINE_NUMBER_WIDTH = 40;
const FONT_SIZE_PX = 13;
const FONT = `${FONT_SIZE_PX}px "JetBrains Mono", "Fira Code", monospace`;
const COL_GAP = 4;

// Mobile-scaled constants (1.6x for finger-friendly targets)
const MOBILE_SCALE     = 1.6;
const M_CHAR_WIDTH     = Math.round(CHAR_WIDTH * MOBILE_SCALE);
const M_LINE_NUM_W     = Math.round(LINE_NUMBER_WIDTH * MOBILE_SCALE);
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

/** Where a channel's mix columns start: behind every column that PatternEditorCanvas gives width to. */
function mixBlockOffset(cw: number, { ui, layout }: TrackerRenderInput, chan: ChannelSnapshot | undefined, ch: number): number {
  const vis = ui.columnVisibility;
  return (chan?.noteCols ?? 1) * noteColGroupWidth(cw, vis.volume !== false, chan?.instrumentDigits)
    + (layout.effectCols?.[ch] ?? chan?.effectCols ?? 2) * effectCellWidth(cw, chan?.effectNotation)
    + (vis.flag1 || vis.flag2 || vis.flag3 || vis.flag4 ? td3FlagBlockWidth(cw) : 0)
    + (vis.probability ? cw * 2 + 4 : 0)
    + (chan?.rows[0]?.ornament !== undefined ? cw + 4 : 0);
}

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

// ─────────────────────────────────────────────────────────────────────────────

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
  private readonly lnw: number;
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
    this.lnw    = mobile ? M_LINE_NUM_W : LINE_NUMBER_WIDTH;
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
      playback, theme, ui, layout, preview,
    } = opts;

    const { isPlaying, row: playRow, patternIndex: playPatIdx } = playback;
    const activePatIdx = isPlaying ? playPatIdx : currentPatternIndex;
    const pattern = patterns[activePatIdx];

    const { ctx, dpr, cw, lnw, colGap } = this;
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
    const visibleRows = Math.ceil(H / rowH) + 2;

    // Scroll so cursor/playback row is centered
    const centerRow = isPlaying ? playRow : cursor.rowIndex;
    const halfVisible = Math.floor((editRowTop(H, rowH, this.referenceHeight) + rowH / 2) / rowH);
    const scrollRow = Math.max(0, Math.min(centerRow - halfVisible, numRows - 1));
    const startRow = Math.max(0, scrollRow);
    const endRow   = Math.min(numRows, startRow + visibleRows);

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
    for (let r = startRow; r < endRow; r++) {
      const y = (r - scrollRow) * rowH;
      const isPast = r >= breakRow;
      const rowNum = pattern.rowNumbers?.[r] ?? r;

      if (isPlaying && r === playRow) {
        ctx.fillStyle = 'rgba(233,69,96,0.18)';
      } else if (selection &&
        r >= selection.startRow && r <= selection.endRow) {
        ctx.fillStyle = theme.selection;
      } else if (hi2Interval > 0 && rowNum % hi2Interval === 0) {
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
      if (r === dRow) {
        ctx.fillStyle = 'rgba(233,180,69,0.7)'; // amber
        ctx.fillRect(0, y + rowH - 2, W, 2);
      }
    }

    // ── Line number gutter ──────────────────────────────────────────────────
    ctx.font = font;
    for (let r = startRow; r < endRow; r++) {
      const y = (r - scrollRow) * rowH;
      const isPast = r >= breakRow;
      const rowNum = pattern.rowNumbers?.[r] ?? r;
      const isHi2 = !isPast && hi2Interval > 0 && rowNum % hi2Interval === 0;
      const isHi = !isPast && rowNum % hiInterval === 0;
      ctx.globalAlpha = isPast ? 0.3 : 1;
      ctx.fillStyle = (isHi2 || isHi) ? theme.lineNumberHighlight : theme.lineNumber;
      const label = ui.useHex
        ? rowNum.toString(16).toUpperCase().padStart(3, '0')
        : rowNum.toString().padStart(3, ' ');
      ctx.fillText(label, 2, y + rowH - Math.round(6 * (this.mobile ? MOBILE_SCALE : 1)));
    }
    ctx.globalAlpha = 1;

    // ── Bookmark indicators ──────────────────────────────────────────────────
    if (ui.bookmarks && ui.bookmarks.length > 0) {
      ctx.fillStyle = theme.bookmark || '#f59e0b';
      ctx.globalAlpha = 0.9;
      for (const bm of ui.bookmarks) {
        if (bm >= startRow && bm < endRow) {
          const y = (bm - scrollRow) * rowH;
          ctx.fillRect(0, y, 3, rowH);
        }
      }
      ctx.globalAlpha = 1;
    }

    // ── Channel separator lines ─────────────────────────────────────────────
    ctx.strokeStyle = theme.trackerBorder || theme.border;
    ctx.lineWidth   = 1;
    for (let ch = 0; ch < numChan; ch++) {
      const x = lnw + (chanOffsets[ch] ?? 0);
      ctx.beginPath();
      ctx.moveTo(x - 0.5, 0);
      ctx.lineTo(x - 0.5, H);
      ctx.stroke();
    }

    // Pattern borders of each lane (ChannelSnapshot.patternEdges), in the ruler's own colour.
    ctx.fillStyle = theme.lineNumberHighlight;
    for (let ch = 0; ch < numChan; ch++) {
      for (const row of pattern.channels[ch]?.patternEdges ?? []) {
        if (row >= startRow && row <= endRow) ctx.fillRect(lnw + (chanOffsets[ch] ?? 0), (row - scrollRow) * rowH, chanWidths[ch] ?? cw * 9, 1);
      }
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
    const songLanes = opts.lanes?.[songLaneKey(pattern.id)]?.[0];
    if (songLanes?.width) {
      const songX = lnw + (chanOffsets[0] ?? 0) - songLanes.width;
      for (let r = startRow; r < endRow; r++) laneCellRects(songLanes, r, songX, (r - scrollRow) * rowH, songLanes.width, rowH, 1, laneSink);
      ctx.globalAlpha = 1;
    }

    for (let ch = 0; ch < numChan; ch++) {
      const chanX  = lnw + (chanOffsets[ch] ?? 0);
      const chan   = pattern.channels[ch];
      if (!chan) continue;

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
      if (ch === cursor.channelIndex) overlay(neutral ? theme.textNote : theme.accent, CURSOR_CHANNEL_TINT_ALPHA);
      const tint = chan.color || ui.roleColors?.[ch]; // own colour, else role colour (effectiveChannelColor)
      if (tint && !neutral) overlay(tint, CHANNEL_COLOR_TINT_ALPHA);
      if (isDimmed) overlay('#000000', MUTED_OVERLAY_ALPHA);
      ctx.globalAlpha = 1;

      // Dim text alpha for muted/non-solo channels
      if (isDimmed) ctx.globalAlpha = MUTED_TEXT_ALPHA;

      const chLanes = chan.collapsed ? null : opts.lanes?.[pattern.id]?.[ch] ?? null;
      for (let r = startRow; r < endRow; r++) {
        // Unreachable rows (past D00 break) render at reduced alpha
        const isPastBreak = r >= breakRow;
        const baseAlpha = isDimmed ? MUTED_TEXT_ALPHA : isPastBreak ? 0.25 : 1;
        const rowAlpha = chLanes?.dimText ? baseAlpha * LANE_EDIT_TEXT_ALPHA : baseAlpha;
        const y   = (r - scrollRow) * rowH + rowH / 2;
        // Automation lanes, before this row's text so they sit behind it.
        if (chLanes) laneCellRects(chLanes, r, chanX, y - rowH / 2, chW, rowH, baseAlpha, laneSink);
        ctx.globalAlpha = rowAlpha;
        const cell = chan.rows[r];
        const isPlayRow = isPlaying && r === playRow;
        const playText = theme.cursorRowText ?? theme.textNoteActive; // the look's current-row text, as in TrackerGLRenderer
        // Instrument Colors, the WebGL renderer's rule: [full, digits] of the instrument sounding on the row.
        const pair = !isPlayRow && cell ? theme.instrumentColors?.[cell.instrument || carriedInstrument(chan.rows, r)] : undefined;
        /** Instrument colour (digits shade when `digits`) or `fallback`; empty cells at EMPTY_INSTRUMENT_ALPHA. */
        const tint = (fallback: string, empty: boolean, digits = false): void => {
          ctx.fillStyle = pair ? pair[digits && !empty ? 1 : 0] : fallback;
          ctx.globalAlpha = pair && empty ? rowAlpha * EMPTY_INSTRUMENT_ALPHA : rowAlpha;
        };

        // Voice to Notes ghost note for this cell (null = no preview here)
        const previewNote = preview && ch === preview.channelIndex
          && r >= preview.startRow && r < preview.startRow + preview.notes.length
          ? preview.notes[r - preview.startRow] : null;
        if (previewNote !== null) {
          const keepAlpha = ctx.globalAlpha;
          ctx.globalAlpha = 0.12 * keepAlpha;
          ctx.fillStyle = theme.accent;
          ctx.fillRect(chanX, y - rowH / 2, chanWidths[ch] ?? cw * 9, rowH);
          ctx.globalAlpha = keepAlpha;
        }

        if (ui.columns && cell?.params) {
          // DATA-DRIVEN PATH — renders custom format columns
          const chColumns = chan.columnSpecs ?? ui.columns;
          let px = chanX + 2;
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
                case 2:  str = isEmpty ? '··' : hex2(val); break;
                case 3:  str = isEmpty ? '···' : (val & 0xFFF).toString(16).toUpperCase().padStart(3, '0'); break;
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
            ctx.fillText(str, px, y);
            px += columnChars(col) * cw + colGap;
          }
        } else {
          // FIXED-COLUMN PATH (Note / Inst / Vol / Eff)
          // Render all note column groups
          const totalNoteCols = chan.noteCols ?? 1;
          const instDigits = chan.instrumentDigits ?? 2;
          const showVolume = ui.columnVisibility.volume !== false;
          const NOTE_COL_GROUP_W = noteColGroupWidth(cw, showVolume, chan.instrumentDigits); // note+inst+vol+gaps
          for (let nc = 0; nc < totalNoteCols; nc++) {
            const ncX = chanX + 2 + nc * NOTE_COL_GROUP_W;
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
              else tint(noteVal === 0 ? theme.textMuted : theme.textNote, noteVal === 0);
              ctx.fillText(noteText, ncX, y);
            }

            const inst = nc === 0 ? (cell?.instrument ?? 0)
              : (cell ? getColumnField(cell, nc, 'instrument') ?? 0 : 0);
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(inst === 0 ? theme.textMuted : theme.textInstrument, inst === 0, true);
            ctx.fillText(inst === 0 ? '·'.repeat(instDigits) : instDigits > 2 ? inst.toString(16).toUpperCase().padStart(instDigits, '0') : hex2(inst), ncX + cw * 3 + 2, y);

            if (!showVolume) continue;
            const vol = nc === 0 ? (cell?.volume ?? 0)
              : (cell ? getColumnField(cell, nc, 'volume') ?? 0 : 0);
            const showDelay = nc > 0 && chan.noteColDelay === true;
            const delay = (cell ? getColumnField(cell, nc, 'delay') ?? 0 : 0);
            const sub = showDelay ? delay : vol;
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(sub === 0 ? theme.textMuted : showDelay ? theme.textEffect : theme.textVolume, sub === 0);
            ctx.fillText(sub === 0 ? '··' : hex2(sub), ncX + cw * (3 + instDigits) + 4, y);
          }

          // Effects start after all note column groups
          const effBaseX = chanX + 2 + totalNoteCols * NOTE_COL_GROUP_W;
          const eff  = cell?.effTyp ?? 0;
          const effp = cell?.eff    ?? 0;
          if (isPlayRow) ctx.fillStyle = playText;
          else tint(eff === 0 && effp === 0 ? theme.textMuted : theme.textEffect, eff === 0 && effp === 0);
          const effStr = eff === 0 && effp === 0
            ? emptyEffectText(chan.effectNotation, '·')
            : chan.effectNotation === 'furnace'
            ? furnaceEffectText(eff, effp)
            // SunTronic (0x40..0x4F) / SNX (0x60..0x62) / Sound Player (0x63..0x69) / Fred Editor (0x70..0x73) / Sound Master (0x74..0x78) private control effects
            : `${SUN_EFFECT_GLYPH[eff] ?? SNX_EFFECT_GLYPH[eff] ?? SPL_EFFECT_GLYPH[eff] ?? FRED_EFFECT_GLYPH[eff] ?? SM_EFFECT_GLYPH[eff] ?? AST_EFFECT_GLYPH[eff] ?? AVP_EFFECT_GLYPH[eff] ?? DW_EFFECT_GLYPH[eff] ?? JO_EFFECT_GLYPH[eff] ?? QST_EFFECT_GLYPH[eff] ?? CMF_EFFECT_GLYPH[eff] ?? ADPLUG_EFFECT_GLYPH[eff] ?? TW_EFFECT_GLYPH[eff] ?? JX_EFFECT_GLYPH[eff] ?? BD_EFFECT_GLYPH[eff] ?? SF_EFFECT_GLYPH[eff] ?? RH_EFFECT_GLYPH[eff] ?? FP_EFFECT_GLYPH[eff] ?? MA_EFFECT_GLYPH[eff] ?? BTH_EFFECT_GLYPH[eff] ?? CS_EFFECT_GLYPH[eff] ?? DL_EFFECT_GLYPH[eff] ?? STK_EFFECT_GLYPH[eff] ?? V8_EFFECT_GLYPH[eff] ?? EFFECT_CHARS_2D[eff] ?? '?'}${hex2(effp)}`;
          // Format-theme parameter colour: the two parameter digits draw apart from the command
          if (theme.textEffectParam && !pair && !isPlayRow && (eff !== 0 || effp !== 0)) {
            ctx.fillText(effStr.slice(0, -2), effBaseX, y);
            ctx.fillStyle = theme.textEffectParam;
            ctx.fillText(effStr.slice(-2), effBaseX + cw * (effStr.length - 2), y);
          } else {
            ctx.fillText(effStr, effBaseX, y);
          }
          // This renderer draws the first effect column only, so the open channel carries the mark too (shownEffectColumns.ts).
          if (cell && opts.layout.effectCols && hasHiddenEffect(cell, 1, chan.effectCols ?? 2)) {
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(theme.textEffect, false);
            ctx.fillRect(effBaseX + effectCellWidth(cw, chan.effectNotation), y - Math.floor(HIDDEN_EFFECT_MARK_PX / 2), HIDDEN_EFFECT_MARK_PX, HIDDEN_EFFECT_MARK_PX);
          }
          const mixX = mixCols.length > 0 ? chanX + 2 + mixBlockOffset(cw, opts, chan, ch) : 0;
          mixCols.forEach((c, i) => {
            const v = cell?.[c];
            if (isPlayRow) ctx.fillStyle = playText;
            else tint(v === undefined ? theme.textMuted : theme.textEffect, v === undefined);
            ctx.fillText(v === undefined ? '··' : hex2(v), mixX + i * mixColumnWidth(cw), y);
          });
        }
      }

      // Restore alpha after muted channel or past-break rows
      ctx.globalAlpha = 1;
    }

    // ── Cursor rect (per-nibble, matches the GL renderer) ────────────────────
    const curY = (cursor.rowIndex - scrollRow) * rowH;
    if (curY >= -rowH && curY < H) {
      const ch = cursor.channelIndex;
      const chanX = lnw + (chanOffsets[ch] ?? 0);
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
        caretX = chanX + 2 + caret.offX;
        caretW = caret.width;
        fieldX = chanX + 2 + field.offX;
        fieldW = field.width;
      } else {
        // FIXED-COLUMN per-nibble caret from the shared geometry helper.
        const hasAcid = hasTd3FlagColumns(chan?.rows[0]);
        const caretInput = {
          columnType: cursor.columnType,
          digitIndex: cursor.digitIndex,
          noteColumnIndex: cursor.noteColumnIndex ?? 0,
          charWidth: cw,
          noteCols: chan?.noteCols ?? 1,
          effectCols: opts.layout.effectCols?.[cursor.channelIndex] ?? chan?.effectCols ?? 2,
          effectNotation: chan?.effectNotation,
          hasAcid,
          hasVolume: ui.columnVisibility.volume !== false,
          instrumentDigits: chan?.instrumentDigits,
          mixOff: mixBlockOffset(cw, opts, chan, ch),
          mixColumns: mixCols,
        };
        const rect = computeCaretRect(caretInput);
        caretX = chanX + 2 + rect.offX;
        caretW = rect.width;
        const field = computeFieldRect(caretInput);
        fieldX = chanX + 2 + field.offX;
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

    // ── Center line ─────────────────────────────────────────────────────────
    if (ui.currentRowHighlight !== false) {
      const centerY = editRowTop(H, rowH, this.referenceHeight) + rowH / 2;
      ctx.strokeStyle = theme.accentGlow;
      ctx.lineWidth   = 1;
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.moveTo(0, centerY);
      ctx.lineTo(W, centerY);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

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
