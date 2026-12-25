/**
 * TrackerGLRenderer — WebGL2 instanced renderer for the pattern editor
 *
 * 3-pass rendering strategy:
 *   Pass 1 — Row backgrounds (alternating rows, highlights, selection)
 *   Pass 2 — Glyphs        (all visible characters, instanced from atlas)
 *   Pass 3 — Overlays      (cursor rect, center-line, channel separators)
 *
 * Each pass uses a single instanced drawArrays call regardless of pattern size.
 * At 60fps with 256 rows × 16 channels, this is ~3 draw calls / frame.
 */

import { mixBlockWidth, mixColumnWidth, shownMixColumns } from '@/lib/tracker/mixColumns';
import { getColumnField } from '@/lib/tracker/noteColumns';
import { cellGlows, createGlowClock, glowTextColor, noteGlow } from '@/lib/tracker/editRowAnchor';
import { buildGlyphAtlas, glyphX, parseColor, parseRgba, type GlyphAtlas, type GlyphInfo } from './glyph-atlas';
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
import { anySoloActive, isChannelDimmed } from '@/lib/tracker/channelDim';
import { formatNoteText, noteValueToPitch, pitchName, playerNoteName } from '@/lib/tracker/noteValue';
import { columnBarRow, editBarRow, editRowWindow } from '@/lib/tracker/editRowAnchor';
import { rowsHeight, rowTop, textLaneLeft, unitsAtRow } from '@/lib/tracker/rowHeights';
import { effectTypeAt, effectValueAt, hasHiddenEffect, HIDDEN_EFFECT_MARK_PX, shownLaneEffectColumns } from '@/lib/tracker/shownEffectColumns';
import { DUB_PART_RGB } from '@/constants/dubPartColors';
import type {
  PatternSnapshot,
  ThemeSnapshot,
  TrackerRenderInput,
} from './worker-types';
import {
  CHANNEL_COLOR_TINT_ALPHA, CHANNEL_STRIPE_ALPHA, CURSOR_CHANNEL_TINT_ALPHA,
  MUTED_OVERLAY_ALPHA, MUTED_TEXT_ALPHA, isStripedChannel,
  PART_HOLD_TINT_ALPHA, PART_ONSET_TINT_ALPHA, EMPTY_INSTRUMENT_ALPHA, carriedInstrument,
} from './channelOverlayStyle';
import { hasTd3FlagColumns, td3FlagBlockWidth, TD3_FLAG_KEYS } from '../td3Step';
import { drawsLanes, laneCellRects, LANE_EDIT_TEXT_ALPHA, type LaneRectSink } from './laneRects';
import { songLaneKey } from './worker-types';

// ─── Constants matching PatternEditorCanvas ───────────────────────────────────
const ROW_HEIGHT = 24;
const CHAR_WIDTH = 10;
const FONT_FAMILY = '"JetBrains Mono", "Fira Code", monospace';
const FONT_SIZE_PX = 14;

// ─── Shader source ────────────────────────────────────────────────────────────

// Renders colored rectangles (row backgrounds, overlays, cursor, separators)
const RECT_VERT = /* glsl */ `#version 300 es
layout(location=0) in vec2 aCorner;   // unit quad corner: (0,0)..(1,1)
layout(location=1) in vec4 aRect;     // x, y, w, h  (per instance, logical px)
layout(location=2) in vec4 aColor;    // r, g, b, a  (per instance)

uniform vec2 uResolution; // logical canvas size (CSS pixels)

out vec4 vColor;

void main() {
  vec2 pixelPos = aCorner * aRect.zw + aRect.xy;
  vec2 ndc = (pixelPos / uResolution) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vColor = aColor;
}`;

const RECT_FRAG = /* glsl */ `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 fragColor;

void main() {
  fragColor = vColor;
}`;

// Renders atlas-sampled glyphs with per-glyph color
const GLYPH_VERT = /* glsl */ `#version 300 es
layout(location=0) in vec2 aCorner;    // unit quad corner (0,0)..(1,1)
layout(location=1) in vec2 aPos;       // screen position (logical px, per instance)
layout(location=2) in vec2 aSize;      // glyph logical size (per instance)
layout(location=3) in vec4 aAtlasUV;  // u0,v0,u1,v1 (per instance)
layout(location=4) in vec4 aColor;    // r,g,b,a (per instance)

uniform vec2 uResolution;

out vec2 vUV;
out vec4 vColor;

void main() {
  vec2 pixelPos = aPos + aCorner * aSize;
  vec2 ndc = (pixelPos / uResolution) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vUV = aAtlasUV.xy + aCorner * (aAtlasUV.zw - aAtlasUV.xy);
  vColor = aColor;
}`;

const GLYPH_FRAG = /* glsl */ `#version 300 es
precision mediump float;
in vec2 vUV;
in vec4 vColor;
uniform sampler2D uAtlas;
out vec4 fragColor;

void main() {
  float a = texture(uAtlas, vUV).a; // white text on transparent background
  fragColor = vec4(vColor.rgb, a * vColor.a);
}`;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('createShader failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error(`Shader compile error: ${gl.getShaderInfoLog(sh)}`);
  }
  return sh;
}

function linkProgram(gl: WebGL2RenderingContext, vert: string, frag: string): WebGLProgram {
  const prog = gl.createProgram();
  if (!prog) throw new Error('createProgram failed');
  gl.attachShader(prog, compileShader(gl, gl.VERTEX_SHADER, vert));
  gl.attachShader(prog, compileShader(gl, gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
  }
  return prog;
}

// ─── Pre-computed lookup tables (zero-alloc in hot path) ──────────────────────

const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];

// Pre-compute all 256 hex byte strings
const HEX_TABLE: string[] = new Array(256);
const DEC_TABLE: string[] = new Array(256);
for (let i = 0; i < 256; i++) {
  HEX_TABLE[i] = i.toString(16).toUpperCase().padStart(2, '0');
  DEC_TABLE[i] = i.toString(10).padStart(2, '0');
}

/**
 * Row number text. Base: the user's Number Format setting (Settings > Number Format), always.
 * Digit count: the design card's `grid` format (hex2/dec2/dec3/hex4, which also sizes the gutter), else 2.
 */
export function rowNumberText(rowNum: number, card: ThemeSnapshot['rowNumber'], useHex: boolean): string {
  if (rowNum < 0) return `-${rowNumberText(-rowNum, card, useHex)}`; // SunVox lines before line 0
  const digits = card ? Number(card.slice(-1)) : 2;
  if (digits === 2 && rowNum < 256) return (useHex ? HEX_TABLE : DEC_TABLE)[rowNum];
  return rowNum.toString(useHex ? 16 : 10).toUpperCase().padStart(digits, '0');
}

// Pre-compute single hex digit strings (0-F)
const HEX1_TABLE: string[] = Array.from({ length: 16 }, (_, i) => i.toString(16).toUpperCase());

// Pre-compute note strings — 192 entries covers GT Ultra range (1-188), standard (1-96), and OFF (97)
const NOTE_CACHE = new Map<number, string[]>();
export function getNoteTable(displayOffset: number): string[] {
  let table = NOTE_CACHE.get(displayOffset);
  if (table) return table;
  table = new Array(192);
  table[0] = '---';
  for (let n = 1; n < 189; n++) {
    const adj = n + displayOffset - 1;
    const noteIndex = ((adj % 12) + 12) % 12;
    const octave = Math.floor(adj / 12);
    table[n] = `${NOTE_NAMES[noteIndex]}${octave}`;
  }
  table[97] = 'OFF';
  NOTE_CACHE.set(displayOffset, table);
  return table;
}

/** An instrument number in a column of `digits`; two digits read the byte tables. */
export function instrumentGlyphs(inst: number, digits: number, useHex: boolean): string {
  if (digits === 2) return (useHex ? HEX_TABLE : DEC_TABLE)[inst & 0xFF];
  // shortcut: a decimal number above 9999 is one glyph wider than four digits; add a fifth when a song has such a module.
  return inst.toString(useHex ? 16 : 10).toUpperCase().padStart(digits, '0');
}

/** The glyphs of a stored note: the table for 0..191, the octave below C-0 (stored -12..-1) by its own name. */
export function noteGlyphs(table: string[], v: number, displayOffset: number): string {
  if (v >= 0) return table[v] ?? playerNoteName(v, displayOffset) ?? '---';
  const p = noteValueToPitch(v);
  return (p !== null ? pitchName(p + displayOffset) : playerNoteName(v, displayOffset)) ?? '---';
}

const COL_GAP = 4; // Gap between columns in data-driven mode

// Effect type char lookup (0-35 → '0'-'9','A'-'Z', 36-40 → dub 'Z')
// Sized to cover the highest declared dub slot (42). Literal, not an import:
// this module is bundled into the render worker and must not pull in the dub
// engine. The dub-slot ratchet test asserts coverage of DUB_EFFECT_TYPE_MAX.
const EFFECT_CHARS: string[] = new Array(43);
for (let i = 0; i < 10; i++) EFFECT_CHARS[i] = i.toString();
for (let i = 10; i < 36; i++) EFFECT_CHARS[i] = String.fromCharCode(55 + i);
EFFECT_CHARS[36] = 'Z';  // DUB_EFFECT_GLOBAL
EFFECT_CHARS[37] = 'Z';  // DUB_EFFECT_PERCHANNEL
EFFECT_CHARS[38] = 'Z';  // DUB_EFFECT_PARAM_STEP
EFFECT_CHARS[39] = 'Z';  // DUB_EFFECT_GLOBAL_X — extended slot for moves 16-31
EFFECT_CHARS[40] = 'Z';  // DUB_EFFECT_PERCHANNEL_X — extended slot for moves 16-31
EFFECT_CHARS[41] = 'Z';  // DUB_EFFECT_GLOBAL_X2 — third pair, moves 32-47
EFFECT_CHARS[42] = 'Z';  // DUB_EFFECT_PERCHANNEL_X2 — third pair, moves 32-47

// Pre-parsed probability colors
const PROB_COLORS: [number, number, number, number][] = [
  parseColor('#f87171'),  // 0-24
  parseColor('#fb923c'),  // 25-49
  parseColor('#facc15'),  // 50-74
  parseColor('#4ade80'),  // 75-99
];

// ─── Instance data arrays (pre-allocated, grown as needed) ───────────────────

// Rect instance: x, y, w, h, r, g, b, a  (8 floats)
const RECT_FLOATS = 8;
// Glyph instance: posX, posY, sizeW, sizeH, u0, v0, u1, v1, r, g, b, a  (12 floats)
const GLYPH_FLOATS = 12;

// Instances the buffers start with; the CPU arrays and the GPU buffers grow together past them.
const RECT_CAPACITY  = 4096;
const GLYPH_CAPACITY = 8192;

/**
 * Submitted frames the GPU may still be working on. A slow GPU used to get a new frame every
 * refresh regardless; the queue grew until Chrome's watchdog killed the GPU process.
 */
const MAX_FRAMES_IN_FLIGHT = 3;

/** What the canvas shows; a frame equal to it needs no upload, no draw and no compositing. */
interface SentFrame { clear: string; width: number; height: number; atlas: GlyphAtlas; rects: number; glyphs: number }

function sameFloats(a: Float32Array, b: Float32Array, n: number): boolean {
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ─── Main renderer class ──────────────────────────────────────────────────────

/** Overlay on every second channel column: subtle, but visible against the row backgrounds. */
const CHANNEL_STRIPE_COLOR: [number, number, number, number] = [0, 0, 0, CHANNEL_STRIPE_ALPHA];
const MUTED_OVERLAY_COLOR: [number, number, number, number] = [0, 0, 0, MUTED_OVERLAY_ALPHA];

/** Empty note / instrument dashes in an instrument's colour are drawn at this alpha, so notes stand out from the run under them. */

export class TrackerGLRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly rectProg: WebGLProgram;
  private readonly glyphProg: WebGLProgram;

  // Uniforms
  private readonly rectResLoc: WebGLUniformLocation;
  private readonly glyphResLoc: WebGLUniformLocation;
  private readonly glyphAtlasLoc: WebGLUniformLocation;

  // Rect draw resources
  private readonly rectVAO: WebGLVertexArrayObject;
  private readonly rectCornerBuf: WebGLBuffer;
  private readonly rectInstanceBuf: WebGLBuffer;

  // Glyph draw resources
  private readonly glyphVAO: WebGLVertexArrayObject;
  private readonly glyphCornerBuf: WebGLBuffer;
  private readonly glyphInstanceBuf: WebGLBuffer;

  // Atlas
  private atlas: GlyphAtlas | null = null;

  // Instance data
  private rectData: Float32Array<ArrayBuffer>;
  private glyphData: Float32Array<ArrayBuffer>;
  private rectCount = 0;
  private glyphCount = 0;
  private rectBufferBytes = 0;
  private glyphBufferBytes = 0;
  // The last submitted frame: its instance arrays swap with the ones being filled.
  private sent: SentFrame | null = null;
  private sentRectData = new Float32Array(RECT_CAPACITY * RECT_FLOATS);
  private sentGlyphData = new Float32Array(GLYPH_CAPACITY * GLYPH_FLOATS);
  private readonly inFlight: WebGLSync[] = [];

  // Canvas size in logical CSS pixels
  private width = 1;
  private height = 1;
  /** Grid height with the dub deck closed (see editRowTop); the height itself when no deck is open. */
  private referenceHeight = 1;
  /** Note-glow fade on real time, so it moves every drawn frame (createGlowClock). */
  private readonly glowClock = createGlowClock();
  private dpr = 1;

  // Cached parsed theme colors — only re-parsed when theme object changes
  private cachedTheme: ThemeSnapshot | null = null;
  private colors = {
    bg:                  [0,0,0,1] as [number,number,number,number],
    rowNormal:           [0,0,0,1] as [number,number,number,number],
    rowHighlight:        [0,0,0,1] as [number,number,number,number],
    rowSecondaryHighlight: [0,0,0,1] as [number,number,number,number],
    rowCurrent:          [0,0,0,1] as [number,number,number,number],
    rowBevelLight:       null as [number,number,number,number] | null,
    rowBevelDark:        null as [number,number,number,number] | null,
    cursor:              [0,0,0,1] as [number,number,number,number],
    cursorSecondary:     [0,0,0,1] as [number,number,number,number],
    text:                [0,0,0,1] as [number,number,number,number],
    textMuted:           [0,0,0,1] as [number,number,number,number],
    textNote:            [0,0,0,1] as [number,number,number,number],
    textNoteActive:      [0,0,0,1] as [number,number,number,number],
    textInstrument:      [0,0,0,1] as [number,number,number,number],
    textVolume:          [0,0,0,1] as [number,number,number,number],
    textEffect:          [0,0,0,1] as [number,number,number,number],
    textEffectParam:     [0,0,0,1] as [number,number,number,number],
    cursorText:          null as [number,number,number,number] | null,
    cursorRowText:       null as [number,number,number,number] | null,
    border:              [0,0,0,1] as [number,number,number,number],
    lineNumber:          [0,0,0,1] as [number,number,number,number],
    lineNumberHighlight: [0,0,0,1] as [number,number,number,number],
    lineNumberBg:        null as [number,number,number,number] | null,
    selection:           [0,0,0,1] as [number,number,number,number],
    bookmark:            [0.961, 0.620, 0.044, 1.0] as [number,number,number,number],
    accent:              [0,0,0,1] as [number,number,number,number],
    flagAccent:          [0.961, 0.620, 0.044, 1.0] as [number,number,number,number],
    flagSlide:           [0.024, 0.714, 0.831, 1.0] as [number,number,number,number],
    flagMute:            [0.980, 0.800, 0.082, 1.0] as [number,number,number,number],
    flagHammer:          [0.133, 0.827, 0.933, 1.0] as [number,number,number,number],
  };

  // Reusable color tuple to avoid per-cell allocations
  private readonly tmpColor: [number, number, number, number] = [0, 0, 0, 1];
  private readonly tmpColor2: [number, number, number, number] = [0, 0, 0, 1];
  // Format-theme text overrides for this frame: current-row text colour, and the caret rect whose glyphs take cursorText
  private readonly laneSink: LaneRectSink = (x, y, w, h, lane, alpha) => {
    const c = this.tmpColor2;
    c[0] = lane.rgb[0]; c[1] = lane.rgb[1]; c[2] = lane.rgb[2]; c[3] = alpha;
    this.addRect(x, y, w, h, c);
  };
  private rowText: [number, number, number, number] | null = null;
  /** Height scale of the glyphs being added: below 1 on a row drawn lower than its text (rowHeights.ts). */
  private rowGrad: [number, number, number, number][] | null = null;
  // Per-instrument colours (theme.instrumentColors parsed): id -> [note text, instrument digits]
  private instColors: Map<number, [[number, number, number, number], [number, number, number, number]]> | null = null;
  private caretX0 = 0;
  private caretX1 = -1;
  private caretY0 = 0;
  private caretY1 = 0;

  /**
   * `translucent`: something shows through the grid (the visual background). Otherwise the canvas
   * is opaque, so the window compositor need not blend its full area on every frame.
   */
  constructor(canvas: OffscreenCanvas, translucent = false) {
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: translucent,
      premultipliedAlpha: false,
    });
    if (!gl) throw new Error('[TrackerGLRenderer] WebGL2 not supported');
    this.gl = gl;

    // Compile shader programs
    this.rectProg  = linkProgram(gl, RECT_VERT,  RECT_FRAG);
    this.glyphProg = linkProgram(gl, GLYPH_VERT, GLYPH_FRAG);

    // Uniform locations
    this.rectResLoc   = gl.getUniformLocation(this.rectProg,  'uResolution')!;
    this.glyphResLoc  = gl.getUniformLocation(this.glyphProg, 'uResolution')!;
    this.glyphAtlasLoc = gl.getUniformLocation(this.glyphProg, 'uAtlas')!;

    // Unit quad corners (2 triangles)
    const corners = new Float32Array([0,0, 1,0, 0,1, 1,0, 1,1, 0,1]);

    // ── Rect VAO ──────────────────────────────────────────────────────────────
    this.rectVAO = gl.createVertexArray()!;
    gl.bindVertexArray(this.rectVAO);

    this.rectCornerBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rectCornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.rectInstanceBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rectInstanceBuf);
    this.rectData = new Float32Array(RECT_CAPACITY * RECT_FLOATS);
    this.rectBufferBytes = this.rectData.byteLength;
    gl.bufferData(gl.ARRAY_BUFFER, this.rectBufferBytes, gl.DYNAMIC_DRAW);

    const stride = RECT_FLOATS * 4;
    // location 1 = aRect (vec4: x,y,w,h)
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(1, 1);
    // location 2 = aColor (vec4: r,g,b,a)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
    gl.vertexAttribDivisor(2, 1);

    gl.bindVertexArray(null);

    // ── Glyph VAO ─────────────────────────────────────────────────────────────
    this.glyphVAO = gl.createVertexArray()!;
    gl.bindVertexArray(this.glyphVAO);

    this.glyphCornerBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glyphCornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.glyphInstanceBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glyphInstanceBuf);
    this.glyphData = new Float32Array(GLYPH_CAPACITY * GLYPH_FLOATS);
    this.glyphBufferBytes = this.glyphData.byteLength;
    gl.bufferData(gl.ARRAY_BUFFER, this.glyphBufferBytes, gl.DYNAMIC_DRAW);

    const gStride = GLYPH_FLOATS * 4;
    // loc 1 = aPos   (vec2: x, y)
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, gStride, 0);
    gl.vertexAttribDivisor(1, 1);
    // loc 2 = aSize  (vec2: w, h)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, gStride, 8);
    gl.vertexAttribDivisor(2, 1);
    // loc 3 = aAtlasUV (vec4: u0,v0,u1,v1)
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, gStride, 16);
    gl.vertexAttribDivisor(3, 1);
    // loc 4 = aColor (vec4: r,g,b,a)
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, gStride, 32);
    gl.vertexAttribDivisor(4, 1);

    gl.bindVertexArray(null);

    // GL state
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE, gl.ONE_MINUS_SRC_ALPHA,
    );
    gl.disable(gl.DEPTH_TEST);
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  /** Move the edit row without touching the canvas size (centralise cursor off). */
  setReferenceHeight(referenceH: number): void { this.referenceHeight = referenceH; }

  resize(logicalW: number, logicalH: number, dpr: number, referenceH: number = logicalH): void {
    this.width  = logicalW;
    this.height = logicalH;
    this.referenceHeight = referenceH;
    this.dpr    = dpr;
    // Rebuild atlas at new DPR if needed
    if (!this.atlas || this.atlas.dpr !== dpr) {
      this.buildAtlas();
    }
  }

  private buildAtlas(): void {
    const gl = this.gl;
    if (this.atlas) {
      gl.deleteTexture(this.atlas.texture);
    }
    const font = this.cachedTheme?.font;
    this.atlas = buildGlyphAtlas(gl, font?.family ?? FONT_FAMILY, font?.sizePx ?? FONT_SIZE_PX, font?.rowPx ?? ROW_HEIGHT, this.dpr);
  }

  /** Redraw the glyphs: a theme font that finished loading after the atlas was built. */
  refreshFont(): void {
    this.buildAtlas();
  }

  /**
   * Render one frame of the tracker pattern editor.
   * All state is provided as plain data — no Zustand, no React.
   * Returns false when the GPU is still busy with earlier frames: the caller asks again next frame.
   */
  render(opts: TrackerRenderInput): boolean {
    if (this.gpuBusy()) return false;
    if (!this.atlas) this.buildAtlas();
    const atlas = this.atlas!;

    // Reset instance counts
    this.rectCount  = 0;
    this.glyphCount = 0;

    const {
      patterns, currentPatternIndex, scrollX, cursor, selection,
      playback, theme, ui, layout, dragOver, preview, lanes,
    } = opts;

    const { isPlaying, row: playRow, smoothOffset, patternIndex: playPatternIdx, channelRows: playChannelRows } = playback;
    const activePatternIdx = isPlaying ? playPatternIdx : currentPatternIndex;
    const pattern = patterns[activePatternIdx];

    const { width, height } = this;
    const { offsets: channelOffsets, widths: channelWidths } = layout;

    // Skip rendering when dimensions are too small (e.g. during init before
    // the ResizeObserver fires). With height ≤ rowHeight the center line rect
    // overflows NDC and fills the entire viewport.
    if (height < 48 || width < 48) return true;

    // Re-parse theme colors only when theme reference changes
    if (theme !== this.cachedTheme) {
      const fontChanged = theme.font?.family !== this.cachedTheme?.font?.family || theme.font?.sizePx !== this.cachedTheme?.font?.sizePx || theme.font?.rowPx !== this.cachedTheme?.font?.rowPx;
      this.cachedTheme = theme;
      if (fontChanged) this.buildAtlas();
      this.colors.bg                  = parseColor(theme.bg);
      this.colors.rowNormal           = parseColor(theme.rowNormal);
      this.colors.rowHighlight        = parseColor(theme.rowHighlight);
      this.colors.rowSecondaryHighlight = parseColor(theme.rowSecondaryHighlight);
      this.colors.rowCurrent          = parseColor(theme.rowCurrent);
      this.colors.rowBevelLight       = theme.rowBevel ? parseColor(theme.rowBevel.light) : null;
      this.colors.rowBevelDark        = theme.rowBevel ? parseColor(theme.rowBevel.dark) : null;
      this.colors.cursor              = parseColor(theme.cursorBg ?? theme.accent);
      this.colors.cursorSecondary     = parseColor(theme.accentSecondary);
      this.colors.text                = parseColor(theme.textNote);
      this.colors.textMuted           = parseColor(theme.textMuted);
      this.colors.textNote            = parseColor(theme.textNote);
      this.colors.textNoteActive      = parseColor(theme.textNoteActive);
      this.colors.textInstrument      = parseColor(theme.textInstrument);
      this.colors.textVolume          = parseColor(theme.textVolume);
      this.colors.textEffect          = parseColor(theme.textEffect);
      this.colors.textEffectParam     = parseColor(theme.textEffectParam ?? theme.textEffect);
      this.colors.cursorText          = theme.cursorText ? parseColor(theme.cursorText) : null;
      this.colors.cursorRowText       = theme.cursorRowText ? parseColor(theme.cursorRowText) : null;
      this.colors.border              = parseColor(theme.trackerBorder || theme.border);
      this.colors.lineNumber          = parseColor(theme.lineNumber);
      this.colors.lineNumberHighlight = parseColor(theme.lineNumberHighlight);
      this.colors.lineNumberBg        = theme.lineNumberBg ? parseColor(theme.lineNumberBg) : null;
      this.rowGrad                    = theme.rowGrad?.length ? theme.rowGrad.map(parseColor) : null;
      this.instColors                 = theme.instrumentColors
        ? new Map(Object.entries(theme.instrumentColors).map(([id, [text, digits]]) => [Number(id), [parseColor(text), parseColor(digits)]]))
        : null;
      this.colors.selection           = parseRgba(theme.selection);
      this.colors.bookmark            = parseColor(theme.bookmark || '#f59e0b');
      this.colors.accent              = parseColor(theme.accent);
    }
    const colors = this.colors;
    this.rowText = null;
    this.caretX1 = -1; // no caret until the cursor rect is laid out

    // Current row
    const currentRow = isPlaying ? playRow : cursor.rowIndex;
    const now = performance.now();
    if (isPlaying) this.glowClock.update(playRow, playPatternIdx, now);

    // Compute layout values
    const noteWidth = CHAR_WIDTH * 3 + 4;
    const showAcid = ui.columnVisibility.flag1 || ui.columnVisibility.flag2 || !!ui.columnVisibility.flag3 || !!ui.columnVisibility.flag4;
    const showProb = ui.columnVisibility.probability;
    const mixCols = shownMixColumns(ui.columnVisibility);
    const mixW = mixBlockWidth(CHAR_WIDTH, ui.columnVisibility);
    const showVolume = ui.columnVisibility.volume !== false;

    // Visible rows
    const rowH = ui.rowHeight ?? 24;
    const { centerLineTop, topLines, visibleLines } = editRowWindow(height, rowH, this.referenceHeight);
    const vStart = currentRow - topLines;
    const visibleEnd = vStart + visibleLines;
    const baseY = centerLineTop - topLines * rowH - smoothOffset;
    // Row shown as current (text colour, glow, gutter): the one inside the bar, not the one sliding out of it.
    const barRow = editBarRow(currentRow, smoothOffset, rowH);
    const hlInterval = ui.rowHighlightInterval ?? 4;
    const hl2Interval = ui.rowSecondaryHighlightInterval ?? 0;

    // ── Clear colour ─────────────────────────────────────────────────────────────────
    // Over the visual background the rows are not filled, so the wash takes their colour: a fixed black one hid the
    // notes of every look with dark text.
    const row = colors.rowNormal;
    const clear: [number, number, number, number] = ui.trackerVisualBg ? [row[0], row[1], row[2], 0.75] : colors.bg;

    // ═══════════════════════════════════════════════════════════════════════════
    // PASS 1 — Row backgrounds + channel backgrounds
    // ═══════════════════════════════════════════════════════════════════════════

    if (!pattern) {
      this.submit(clear, 1);
      return true;
    }

    const numChannels = pattern.channels.length;

    // Mute / solo dimming — compute once per frame
    const anySolo = anySoloActive(pattern.channels);

    // Selection ranges
    const sel = selection;
    const minSelCh  = sel ? Math.min(sel.startChannel, sel.endChannel) : -1;
    const maxSelCh  = sel ? Math.max(sel.startChannel, sel.endChannel) : -1;
    const minSelRow = sel ? Math.min(sel.startRow, sel.endRow) : -1;
    const maxSelRow = sel ? Math.max(sel.startRow, sel.endRow) : -1;

    // Every look draws ghost rows (bitmap-font looks included), dimmed by ghostAlpha below.
    const showGhost = ui.showGhostPatterns;

    // Row backgrounds
    for (let i = vStart; i < visibleEnd; i++) {
      let rowIndex: number;
      let isGhostRow = false;
      let ghostPattern: PatternSnapshot | null = null;

      if (i < 0 || i >= pattern.length) {
        if (!showGhost) continue;
        if (i < 0) {
          const prevIdx = isPlaying ? activePatternIdx - 1 : currentPatternIndex - 1;
          ghostPattern = prevIdx >= 0 ? patterns[prevIdx] : patterns[patterns.length - 1] ?? null;
          if (!ghostPattern) continue;
          rowIndex = ghostPattern.length + i;
          if (rowIndex < 0 || rowIndex >= ghostPattern.length) continue;
        } else {
          const nextIdx = isPlaying ? activePatternIdx + 1 : currentPatternIndex + 1;
          ghostPattern = nextIdx < patterns.length ? patterns[nextIdx] : patterns[0] ?? null;
          if (!ghostPattern) continue;
          rowIndex = i - pattern.length;
          if (rowIndex < 0 || rowIndex >= ghostPattern.length) continue;
        }
        isGhostRow = true;
      } else {
        rowIndex = i;
      }

      const y = baseY + (i - vStart) * rowH;
      if (y + rowH < 0 || y > height) continue;

      if (!ui.trackerVisualBg) {
        const rowNum = (ghostPattern ?? pattern).rowNumbers?.[rowIndex] ?? rowIndex;
        const isHL2 = hl2Interval > 0 && rowNum % hl2Interval === 0;
        const isHL = rowNum % hlInterval === 0;
        const bgColor = isHL2 ? colors.rowSecondaryHighlight : isHL ? colors.rowHighlight : colors.rowNormal;
        const alpha = isGhostRow ? bgColor[3] * 0.35 : bgColor[3];
        this.addRect(0, y, width, rowH, [bgColor[0], bgColor[1], bgColor[2], alpha]);
        // Row number column in the card's own colour, on every row but the current one.
        const nb = colors.lineNumberBg;
        if (nb && !(ui.currentRowHighlight !== false && i === barRow)) this.addRect(0, y, channelOffsets[0], rowH, [nb[0], nb[1], nb[2], isGhostRow ? 0.35 : 1]);
      }
    }

    // Full-height channel overlays, drawn over the row backgrounds. Main rows are opaque, so an overlay drawn before
    // them only showed through the translucent ghost rows.
    for (let ch = 0; ch < numChannels; ch++) {
      const colX = channelOffsets[ch] - scrollX;
      const chW  = channelWidths[ch];
      if (chW <= 0 || colX + chW < 0 || colX > width) continue; // width 0 = hidden channel
      const chData = pattern.channels[ch];
      const neutral = drawsLanes(lanes, pattern.id, ch, chData);

      // Every second channel slightly darker, so channel boundaries read at a glance
      if (isStripedChannel(ch)) {
        this.addRect(colX, 0, chW, height, CHANNEL_STRIPE_COLOR);
      }
      // Active channel highlight, in the accent hue so it never reads as one of the brightness stripes. A one-channel
      // table (an instrument step table) has nothing to tell apart; tinting it all only tints the whole surface.
      if (ch === cursor.channelIndex && numChannels > 1) {
        const ac = neutral ? colors.textNote : colors.accent;
        this.addRect(colX, 0, chW, height, [ac[0], ac[1], ac[2], CURSOR_CHANNEL_TINT_ALPHA]);
      }
      // Channel color tint: its own colour, else its role colour (effectiveChannelColor)
      const tint = chData.color || ui.roleColors?.[ch];
      if (tint && !neutral) {
        const c = parseColor(tint);
        this.addRect(colX, 0, chW, height, [c[0], c[1], c[2], CHANNEL_COLOR_TINT_ALPHA]);
      }
      // Muted / non-solo darkening overlay
      const isDimmed = isChannelDimmed(!!chData.muted, !!chData.solo, anySolo);
      if (isDimmed) {
        this.addRect(colX, 0, chW, height, MUTED_OVERLAY_COLOR);
      }
    }

    // Auto Dub part tints: each note's detected part, faint over the rows it holds the lane, strong on its own row
    const tints = ui.partTints?.[activePatternIdx];
    if (tints) {
      for (let k = 0; k < tints.length; k += 4) {
        const row = tints[k], ch = tints[k + 1], len = tints[k + 2];
        const rgb = DUB_PART_RGB[tints[k + 3]];
        const chW = channelWidths[ch];
        if (!rgb || !chW || row + len <= vStart || row >= visibleEnd || drawsLanes(lanes, pattern.id, ch, pattern.channels[ch])) continue;
        const colX = channelOffsets[ch] - scrollX;
        if (colX + chW < 0 || colX > width) continue;
        const y = baseY + (row - vStart) * rowH;
        this.addRect(colX, y, chW, rowH * len, [rgb[0], rgb[1], rgb[2], PART_HOLD_TINT_ALPHA]);
        this.addRect(colX, y, chW, rowH, [rgb[0], rgb[1], rgb[2], PART_ONSET_TINT_ALPHA]);
      }
    }

    // Bookmark indicators — small colored bar at left edge of gutter
    if (ui.bookmarks && ui.bookmarks.length > 0) {
      const bmColor = colors.bookmark;
      for (const bm of ui.bookmarks) {
        if (bm < vStart || bm >= visibleEnd) continue;
        if (bm < 0 || bm >= pattern.length) continue;
        const y = baseY + (bm - vStart) * rowH;
        if (y + rowH < 0 || y > height) continue;
        this.addRect(0, y, 3, rowH, [bmColor[0], bmColor[1], bmColor[2], 0.9]);
      }
    }

    // Edit-row bar: always solid, over the visual background too
    const showBar = ui.currentRowHighlight !== false;
    if (showBar) this.addRect(0, centerLineTop, width, rowH, colors.rowCurrent);
    // Bevel edge of the bar (one pixel of the look's font); the caret stays inside it so it never paints over it.
    const barEdge = showBar && colors.rowBevelLight && colors.rowBevelDark ? (theme.font ? theme.font.sizePx / theme.font.cellPx : 1) : 0;
    if (showBar && colors.rowBevelLight && colors.rowBevelDark) {
      const [left, right] = theme.rowBevel?.topRight ? [colors.rowBevelDark, colors.rowBevelLight] : [colors.rowBevelLight, colors.rowBevelDark];
      this.addRect(0, centerLineTop, barEdge, rowH, left);
      this.addRect(width - barEdge, centerLineTop, barEdge, rowH, right);
      this.addRect(0, centerLineTop, width, barEdge, colors.rowBevelLight);
      this.addRect(0, centerLineTop + rowH - barEdge, width, barEdge, colors.rowBevelDark);
    }

    // Cursor caret background — drawn behind text so notes remain readable
    if (!pattern.channels[cursor.channelIndex]?.collapsed) {
      const chData = pattern.channels[cursor.channelIndex];
      // The caret is in the text column of its row (ChannelData.rowLanes).
      const caretLanes = chData?.textLanes ?? 1;
      const caretLane = Math.max(0, chData?.rowLanes?.[cursor.rowIndex] ?? 0);
      let chW  = channelWidths[cursor.channelIndex] / caretLanes;
      let colX = channelOffsets[cursor.channelIndex] - scrollX + caretLane * chW;
      const chColumns = chData?.columnSpecs ?? ui.columns;
      const colIdx = parseInt(cursor.columnType, 10);

      let caretOffX = 0;
      let caretW    = CHAR_WIDTH;
      let fieldOffX = 0;
      let fieldW    = CHAR_WIDTH;
      let cursorX: number;

      if (!isNaN(colIdx) && chColumns) {
        // DATA-DRIVEN CURSOR — format mode uses numeric column indices
        const dataContentWidth = chColumns.reduce((s, c) => s + columnChars(c) * CHAR_WIDTH + COL_GAP, 0) - COL_GAP;
        cursorX = colX + Math.floor((chW - dataContentWidth) / 2);
        const { caret, field } = computeFormatCaretRect(chColumns, colIdx, cursor.digitIndex, CHAR_WIDTH, COL_GAP);
        caretOffX = caret.offX;
        caretW = caret.width;
        fieldOffX = field.offX;
        fieldW = field.width;
      } else {
        // FIXED-COLUMN CURSOR
        let cursorEffectCols = layout.effectCols?.[cursor.channelIndex] ?? chData?.effectCols ?? 2;
        const cursorLaneCols = shownLaneEffectColumns(chData?.laneEffectCols, cursorEffectCols);
        const cursorNotation = chData?.effectNotation;
        const cursorNoteCols = chData?.noteCols ?? 1;
        const CURSOR_NOTE_COL_GROUP_W = noteColGroupWidth(CHAR_WIDTH, showVolume, chData?.instrumentDigits);
        let cursorContentWidth = CURSOR_NOTE_COL_GROUP_W * cursorNoteCols + cursorEffectCols * effectCellWidth(CHAR_WIDTH, cursorNotation)
          + (showAcid ? td3FlagBlockWidth(CHAR_WIDTH) : 0) + (showProb ? CHAR_WIDTH * 2 + 4 : 0)
          + (chData?.rows[0]?.ornament !== undefined ? CHAR_WIDTH + 4 : 0) + mixW;
        // The caret's text column is as wide as the effect columns it draws, as the cells are (textLaneLeft).
        // shortcut: an effect column past the text column's own is not drawn, so the caret there lies outside it;
        // widen ChannelData.laneEffectCols on edit when typing into such a column is wanted.
        if (caretLanes > 1 && cursorLaneCols) {
          const effW = effectCellWidth(CHAR_WIDTH, cursorNotation);
          const left = textLaneLeft(caretLane, caretLanes, cursorLaneCols, cursorEffectCols, cursorContentWidth, effW, channelWidths[cursor.channelIndex]);
          chW = textLaneLeft(caretLane + 1, caretLanes, cursorLaneCols, cursorEffectCols, cursorContentWidth, effW, channelWidths[cursor.channelIndex]) - left;
          colX = channelOffsets[cursor.channelIndex] - scrollX + left;
          const laneCols = cursorLaneCols[caretLane] ?? cursorEffectCols;
          cursorContentWidth -= (cursorEffectCols - laneCols) * effW;
          cursorEffectCols = laneCols;
        }
        cursorX = colX + Math.floor((chW - cursorContentWidth) / 2);

        const hasAcidC  = hasTd3FlagColumns(chData?.rows[0]);
        // Per-nibble caret geometry — shared with the Canvas2D fallback.
        const caretInput = {
          columnType: cursor.columnType,
          digitIndex: cursor.digitIndex,
          noteColumnIndex: cursor.noteColumnIndex ?? 0,
          charWidth: CHAR_WIDTH,
          noteCols: cursorNoteCols,
          effectCols: cursorEffectCols,
          effectNotation: cursorNotation,
          hasAcid: hasAcidC,
          hasProb: showProb,
          mixOff: cursorContentWidth - mixW,
          mixColumns: mixCols,
          hasVolume: showVolume,
          instrumentDigits: chData?.instrumentDigits,
        };
        const rect = computeCaretRect(caretInput);
        caretOffX = rect.offX;
        caretW = rect.width;
        const field = computeFieldRect(caretInput);
        fieldOffX = field.offX;
        fieldW = field.width;
      }

      const caretX = cursorX + caretOffX;
      const caretY = centerLineTop + barEdge;
      this.caretX0 = caretX; this.caretX1 = caretX + caretW;
      this.caretY0 = centerLineTop; this.caretY1 = centerLineTop + rowH;
      const caretH = rowH - 2 * barEdge;
      // Field outline: lights up the whole field the caret is in.
      const { borderAlpha, fillAlpha, pad } = FIELD_OUTLINE_STYLE;
      const [cr, cg, cb] = colors.cursor;
      const fx = cursorX + fieldOffX - pad;
      const fw = fieldW + pad * 2;
      if (theme.cursorOutline) {
        // Outline box around the caret cell only; the row text keeps its colour.
        this.caretX1 = this.caretX0;
        this.addRect(caretX - 1, caretY, caretW + 2, 1, colors.cursor);
        this.addRect(caretX - 1, caretY + caretH - 1, caretW + 2, 1, colors.cursor);
        this.addRect(caretX - 1, caretY, 1, caretH, colors.cursor);
        this.addRect(caretX + caretW, caretY, 1, caretH, colors.cursor);
      } else {
        this.addRect(fx, caretY, fw, caretH, [cr, cg, cb, fillAlpha]);
        this.addRect(caretX, caretY, caretW, caretH, colors.cursor);
        const border: [number, number, number, number] = [cr, cg, cb, borderAlpha];
        this.addRect(fx, caretY, fw, 1, border);
        this.addRect(fx, caretY + caretH - 1, fw, 1, border);
        this.addRect(fx, caretY, 1, caretH, border);
        this.addRect(fx + fw - 1, caretY, 1, caretH, border);
      }
    }

    // Channel separators and left stripes (full height). The gutter (row numbers + global lane) ends at
    // channelOffsets[0] and does not scroll, so its divider is fixed there, full height like the rest.
    if (channelOffsets[0] > 0) this.addRect(channelOffsets[0] - 1, 0, 1, height, colors.border);
    for (let ch = 0; ch < numChannels; ch++) {
      const colX = channelOffsets[ch] - scrollX;
      const chW  = channelWidths[ch];
      if (chW <= 0 || colX + chW < 0 || colX > width) continue; // width 0 = hidden channel
      const chData = pattern.channels[ch];

      // Separator
      this.addRect(colX + chW, 0, 1, height, colors.border);

      // Left stripe
      const stripe = chData.color || ui.roleColors?.[ch];
      if (stripe) {
        const c = parseColor(stripe);
        const stripeW = chData.collapsed ? 4 : 2;
        this.addRect(colX, 0, stripeW, height, [c[0], c[1], c[2], 0.4]);
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // PASS 2 — Glyphs (all visible cell text)
    // ═══════════════════════════════════════════════════════════════════════════

    // Pre-compute note lookup table outside the loop
    const noteTable = getNoteTable(ui.noteDisplayOffset);

    // The patterns shown before and after the playing one (ghost rows).
    const ghostBase = isPlaying ? activePatternIdx : currentPatternIndex;
    const prevGhost = ghostBase - 1 >= 0 ? patterns[ghostBase - 1] : patterns[patterns.length - 1] ?? null;
    const nextGhost = ghostBase + 1 < patterns.length ? patterns[ghostBase + 1] : patterns[0] ?? null;

    // Pattern borders of each lane (ChannelSnapshot.patternEdges), in the ruler's own colour.
    const addEdges = (source: PatternSnapshot | null, firstRow: number, alpha: number) => {
      const [r, g, b, a] = colors.lineNumberHighlight;
      for (let ch = 0; source && ch < numChannels; ch++) {
        const colX = channelOffsets[ch] - scrollX, chW = channelWidths[ch];
        if (chW <= 0 || colX + chW < 0 || colX > width) continue;
        for (const row of source.channels[ch]?.patternEdges ?? []) {
          const y = baseY + (firstRow + row - vStart) * rowH;
          if (y >= 0 && y <= height) this.addRect(colX, y, chW, 1, [r, g, b, a * alpha]);
        }
      }
    };
    if (showGhost) {
      addEdges(prevGhost, -(prevGhost?.length ?? 0), 0.35);
      addEdges(nextGhost, pattern.length, 0.35);
    }
    addEdges(pattern, 0, 1);
    // Columns with rows of unequal height (rowHeights.ts) place their rows themselves, and more of them can be in
    // view than the shared row count, so the loop runs wider for them; all other columns keep the shared rows.
    let varChannels: boolean[] | null = null;
    for (let ch = 0; ch < numChannels; ch++) {
      if (pattern.channels[ch]?.rowTops || prevGhost?.channels[ch]?.rowTops || nextGhost?.channels[ch]?.rowTops) {
        (varChannels ??= new Array<boolean>(numChannels).fill(false))[ch] = true;
      }
    }
    const widen = varChannels ? visibleLines : 0;
    for (let i = vStart - widen; i < visibleEnd + widen; i++) {
      let rowIndex = i;
      let isGhostRow = false;
      let sourcePattern = pattern;
      // The shared row exists (a row of this pattern or of the ghost before or after it).
      let shared = true;

      if (i < 0 || i >= pattern.length) {
        const gp = i < 0 ? prevGhost : nextGhost;
        rowIndex = i < 0 ? (gp?.length ?? 0) + i : i - pattern.length;
        if (!showGhost || !gp || rowIndex < 0 || rowIndex >= gp.length) shared = false;
        else sourcePattern = gp;
        isGhostRow = true;
      }

      const y = baseY + (i - vStart) * rowH;
      const inView = shared && i >= vStart && i < visibleEnd && y + rowH >= 0 && y <= height;
      if (!inView && !varChannels) continue;

      const ghostAlpha = isGhostRow ? 0.35 : 1.0;
      // Per-row alpha for ghost; per-channel mute alpha computed in channel loop below
      const rowNum = (shared ? sourcePattern.rowNumbers?.[rowIndex] : undefined) ?? rowIndex;
      const isHL2b = hl2Interval > 0 && rowNum % hl2Interval === 0;
      const isHL = rowNum % hlInterval === 0 || isHL2b;

      // Line number — use pre-computed hex/dec tables
      // Glow trails behind the HEARD row (currentRow), not the bar row: the bar takes the next row half a
      // row before it sounds when scrolling smoothly. Active row = white, rows above fade out.
      const heardBehind = isPlaying && !isGhostRow ? currentRow - i : -1;
      let behind = heardBehind;
      let bold = behind === 0 && !theme.font; // bold on the exact active row; a bitmap font has no bold
      // Card `grad`: text colour by distance from the current row, the middle entry on it, clamped at both ends.
      const grad = this.rowGrad;
      this.rowText = showBar && i === barRow && !isGhostRow ? colors.cursorRowText
        : grad ? grad[Math.max(0, Math.min(grad.length - 1, i - barRow + (grad.length >> 1)))] : null;
      let lineNumStr: string;
      if (ui.showBeatLabels) {
        const beat = Math.floor(rowNum / hlInterval) + 1;
        const tick = (rowNum % hlInterval) + 1;
        lineNumStr = `${beat}.${tick}`;
      } else {
        lineNumStr = rowNumberText(rowNum, theme.rowNumber, ui.useHex);
      }
      // The row number never glows: only a cell holding a sounding note does (cellGlows).
      const lnColor = this.lit(isHL ? colors.lineNumberHighlight : colors.lineNumber, 0);
      this.setTmpColor(lnColor, ghostAlpha);
      if (inView) this.addGlyphString(lineNumStr, 4, y + (rowH - atlas.glyphLogicalHeight) / 2,
        atlas, this.tmpColor, bold);

      // Song lane (channel -1): its column is the right end of the gutter and does not scroll sideways.
      const songLanes = lanes && shared && inView ? lanes[songLaneKey(sourcePattern.id)]?.[0] : null;
      if (songLanes?.width) laneCellRects(songLanes, rowIndex, channelOffsets[0] - songLanes.width, y, songLanes.width, rowH, ghostAlpha, this.laneSink);

      // Each channel
      for (let ch = 0; ch < numChannels; ch++) {
        let colX = channelOffsets[ch] - scrollX;
        let chW  = channelWidths[ch];
        if (chW <= 0 || colX + chW < 0 || colX > width) continue; // width 0 = hidden channel

        // A channel with its own play row (TFMX voices) shows its own rows at the center line.
        const ownRows = pattern.channels[ch]?.ownRows;
        const chPlayRow = isPlaying && (sourcePattern === pattern || ownRows !== undefined) ? playChannelRows?.[ch] ?? -1 : -1;
        // The row may be fractional: whole rows pick the cell, the fraction slides the text, so the
        // column scrolls smoothly on its own clock (the shared smoothOffset is undone for it).
        const chWhole = Math.floor(chPlayRow);
        const ownPlay = chPlayRow >= 0 && ownRows !== undefined;
        // Rows of unequal height: while its own rows play, and when no play row drives the column (stopped).
        const varRows = varChannels !== null && varChannels[ch] && (ownPlay || chPlayRow < 0);
        if (!varRows && !inView) continue;
        if (!ownPlay && !shared) continue;
        let chSource = sourcePattern;
        let cellRow = rowIndex;
        let chGhost = isGhostRow;
        if (ownPlay) {
          // A column with its own rows (ChannelSnapshot.ownRows) runs through them by itself: its own play row is
          // at the center line, and where its own rows end the pattern before or after goes on, in that column only.
          const own = i + chWhole - playRow;
          chGhost = own < 0 || own >= ownRows;
          if (chGhost && !showGhost) continue;
          const gp = own < 0 ? prevGhost : own >= ownRows ? nextGhost : pattern;
          if (!gp) continue;
          chSource = gp;
          cellRow = own < 0 ? (gp.channels[ch]?.ownRows ?? gp.length) + own : own >= ownRows ? own - ownRows : own;
        } else if (chPlayRow >= 0) cellRow = rowIndex + chWhole - playRow;
        const chData = chSource.channels[ch];
        if (!chData) continue;
        // An empty row that has no room for its dashes (rowHeights.ts placeTextLanes): no text.
        if (chData.rowLanes?.[cellRow] === -1) continue;
        // Rows past a column's own rows are padding to the pattern's length: nothing is there.
        if (cellRow < 0 || cellRow >= (chData.ownRows ?? Infinity)) continue;
        const cell = chData.rows[cellRow];
        if (!cell) continue;
        // Several text columns (ChannelData.textLanes): the cell is drawn in the text column of its row.
        const chFrac = chPlayRow - chWhole;
        const chDy = chPlayRow >= 0 ? smoothOffset - chFrac * rowH : 0;
        // The column slides by its own fraction, so its bar row comes from that fraction too: on the
        // shared one the highlight hopped between the row in the bar and its neighbour.
        const chBar = columnBarRow(playRow, chPlayRow, barRow);
        // A column on its own row clock shows its heard cell at currentRow too, and fades on its own fraction.
        behind = chGhost === isGhostRow ? heardBehind : isPlaying && !chGhost ? currentRow - i : -1;
        bold = behind === 0 && !theme.font;
        this.rowText = showBar && i === chBar && !chGhost ? colors.cursorRowText
          : grad ? grad[Math.max(0, Math.min(grad.length - 1, i - chBar + (grad.length >> 1)))] : null;
        // PT2.3 FC rule: note, instrument digits and empty dashes take the colour of the instrument sounding on the row.
        const instPair = this.instColors?.get(cell.instrument || carriedInstrument(chData.rows, cellRow)) ?? null;

        // Combined alpha: ghost dimming × mute/solo dimming
        const chDimmed = isChannelDimmed(!!chData.muted, !!chData.solo, anySolo);
        let cellAlpha = (chGhost ? 0.35 : 1.0) * (chDimmed ? MUTED_TEXT_ALPHA : 1.0);

        const isCollapsed = chData.collapsed;
        const laneX = colX;
        const laneW = chW;
        // The channel's own effect columns, and those drawn now (shownEffectColumns.ts).
        let ownEffectCols = chData.effectCols ?? 2;
        let effectCols = layout.effectCols?.[ch] ?? ownEffectCols;
        const effectNotation = chData.effectNotation;
        const effCellW = effectCellWidth(CHAR_WIDTH, effectNotation);
        // Several text columns (ChannelData.textLanes): the cell is drawn in the text column of its row, which is
        // as wide as the effect columns it draws (ChannelData.laneEffectCols, rowHeights.ts textLaneLeft).
        const textLanes = isCollapsed ? 1 : chData.textLanes ?? 1;
        if (textLanes > 1) {
          const lane = chData.rowLanes?.[cellRow] ?? 0;
          const content = noteColGroupWidth(CHAR_WIDTH, showVolume, chData.instrumentDigits) * (chData.noteCols ?? 1) + effectCols * effCellW
            + (showAcid ? td3FlagBlockWidth(CHAR_WIDTH) : 0) + (showProb ? CHAR_WIDTH * 2 + 4 : 0)
            + (chData.rows[0]?.ornament !== undefined ? CHAR_WIDTH + 4 : 0) + mixW;
          const laneCols = shownLaneEffectColumns(chData.laneEffectCols, effectCols);
          const left = textLaneLeft(lane, textLanes, laneCols, effectCols, content, effCellW, chW);
          chW = textLaneLeft(lane + 1, textLanes, laneCols, effectCols, content, effCellW, chW) - left;
          colX += left;
          effectCols = laneCols?.[lane] ?? effectCols;
          ownEffectCols = chData.laneEffectCols?.[lane] ?? ownEffectCols;
        }
        // Where the cell is drawn: the shared row, or the column's own place and height (rowHeights.ts).
        let cellY = y;
        const cellH = rowH;
        let textY = y + chDy;
        if (varRows) {
          const curTops = pattern.channels[ch]?.rowTops;
          const curRows = ownPlay ? ownRows : pattern.length;
          const before = ownPlay ? i + chWhole - playRow < 0 : i < 0;
          // Top of the cell in row units from the top of the playing pattern's column.
          const top = !chGhost ? rowTop(curTops, cellRow)
            : before ? rowTop(chData.rowTops, cellRow) - (ownPlay ? rowsHeight(chData.rowTops, chData.ownRows ?? chSource.length) : rowTop(chData.rowTops, chSource.length))
            : (ownPlay ? rowsHeight(curTops, curRows) : rowTop(curTops, curRows)) + rowTop(chData.rowTops, cellRow);
          // The play position runs through the true row lengths, so the column moves at one speed per tick.
          const at = ownPlay ? unitsAtRow(curTops, chPlayRow) : rowTop(curTops, currentRow);
          cellY = centerLineTop - (ownPlay ? 0 : smoothOffset) + (top - at) * rowH;
          // Text is always one full row high at the row's exact tick (rowHeights.ts); it is never squeezed.
          if (cellY + cellH < 0 || cellY > height) continue;
          textY = cellY;
        }
        const gy = textY + (rowH - atlas.glyphLogicalHeight) / 2;

        // Automation lanes: rectangles of this pass are flushed before the glyphs, so they sit behind the text.
        // shortcut: not drawn in a column with rows of unequal height (rowTops), draw per row height if such a format gets lanes.
        const chLanes = lanes && !isCollapsed && !varRows ? lanes[chSource.id]?.[ch] : null;
        if (chLanes) {
          laneCellRects(chLanes, cellRow, laneX, textY, laneW, rowH, cellAlpha, this.laneSink);
          if (chLanes.dimText) cellAlpha *= LANE_EDIT_TEXT_ALPHA;
        }

        // Voice to Notes ghost note for this cell (null = no preview here)
        const previewNote = preview && !chGhost && ch === preview.channelIndex
          && cellRow >= preview.startRow && cellRow < preview.startRow + preview.notes.length
          ? preview.notes[cellRow - preview.startRow] : null;
        // Only a cell with a sounding note glows; effect, volume or instrument data alone stays unlit.
        const glow = cellGlows(cell, ui.columns ? chData.columnSpecs ?? ui.columns : null)
          ? noteGlow(behind, chPlayRow >= 0 && (smoothOffset !== 0 || chFrac !== 0) ? behind - 1 + chFrac : this.glowClock.since(behind, now)) : 0;
        if (previewNote !== null) {
          const ac = colors.accent;
          this.addRect(colX, cellY, chW, cellH, [ac[0], ac[1], ac[2], 0.12]);
        }

        if (isCollapsed) {
          const x = colX + Math.floor((chW - noteWidth) / 2);
          const shownNote = previewNote ?? cell.note ?? 0;
          const noteHas = shownNote !== 0;
          const nc = this.lit(instPair && shownNote !== 97 ? instPair[0] : noteHas ? colors.textNote : colors.textMuted, noteHas ? glow : 0);
          if (previewNote !== null && noteHas) this.setTmpColor(colors.accent, 0.6 * cellAlpha);
          else this.setTmpColor(nc, noteHas || !instPair ? cellAlpha : cellAlpha * EMPTY_INSTRUMENT_ALPHA);
          this.addGlyphString(noteGlyphs(noteTable, shownNote, ui.noteDisplayOffset), x, gy, atlas, this.tmpColor, noteHas && bold);
          continue;
        }

        // Per-channel row number (format ui perChannelRowNumbers): the gutter's string and colour at the channel's left edge.
        // The fixed-column layout reserves its room (PatternEditorCanvas rowNumberRoom); the format-column layout does not.
        if (ui.perChannelRowNumbers && !ui.columns) {
          this.setTmpColor(lnColor, cellAlpha);
          this.addGlyphString(lineNumStr, colX + 4, gy, atlas, this.tmpColor, bold);
        }

        if (ui.columns && cell.params) {
          // DATA-DRIVEN PATH — renders custom format columns
          const chColumns = chData.columnSpecs ?? ui.columns;
          const dataContentWidth = chColumns.reduce((s, c) => s + columnChars(c) * CHAR_WIDTH + COL_GAP, 0) - COL_GAP;
          const x = colX + Math.floor((chW - dataContentWidth) / 2);
          let px = x;
          for (let ci = 0; ci < chColumns.length; ci++) {
            const col = chColumns[ci];
            const val = cell.params[ci] ?? col.emptyValue;
            const isEmpty = val === col.emptyValue;
            // PT2.3FC rule as in the fixed-column path: instrument digits darker, every other column at full colour.
            const baseColor: [number, number, number, number] = instPair
              ? instPair[col.instrument && !isEmpty ? 1 : 0]
              : isEmpty ? col.emptyColor : col.color;
            this.setTmpColor(this.lit(baseColor, isEmpty ? 0 : glow), instPair && isEmpty ? cellAlpha * EMPTY_INSTRUMENT_ALPHA : cellAlpha);

            let str: string;
            if (col.type === 'note') {
              str = isEmpty ? '---' : formatNoteText(col, val, noteTable);
            } else if (isEmpty) {
              // Show dots for empty hex cells, matching normal mode
              switch (col.hexDigits) {
                case 1:  str = '.'; break;
                case 2:  str = '..'; break;
                case 3:  str = '...'; break;
                default: str = '....'; break;
              }
            } else {
              switch (col.hexDigits) {
                case 1:  str = HEX1_TABLE[val & 0xF]; break;
                case 2:  str = col.instrument && !ui.useHex ? DEC_TABLE[val & 0xFF] : HEX_TABLE[val & 0xFF]; break;
                case 3:  str = (val & 0xFFF).toString(col.instrument && !ui.useHex ? 10 : 16).toUpperCase().padStart(3, '0'); break;
                default: str = (val & 0xFFFF).toString(16).toUpperCase().padStart(4, '0'); break;
              }
            }

            if (!isEmpty || !ui.blankEmpty) {
              this.addGlyphString(str, px, gy, atlas, this.tmpColor, !isEmpty && bold);
            }
            px += columnChars(col) * CHAR_WIDTH + COL_GAP;
          }
        } else {
          // FIXED-COLUMN PATH (note/inst/vol/eff) — supports multi-note columns
          const totalNoteCols = chData.noteCols ?? 1;
          const instDigits = chData.instrumentDigits ?? 2;
          const NOTE_COL_GROUP_W = noteColGroupWidth(CHAR_WIDTH, showVolume, instDigits);
          const chContentWidth = NOTE_COL_GROUP_W * totalNoteCols + effectCols * effCellW
            + (showAcid ? td3FlagBlockWidth(CHAR_WIDTH) : 0) + (showProb ? CHAR_WIDTH * 2 + 4 : 0)
            + (chData.rows[0]?.ornament !== undefined ? CHAR_WIDTH + 4 : 0) + mixW;
          const x = colX + Math.floor((chW - chContentWidth) / 2);

          // Render each note column group (note + inst + vol)
          for (let nc = 0; nc < totalNoteCols; nc++) {
            const ncX = x + nc * NOTE_COL_GROUP_W;
            const isPreviewNc = nc === 0 && previewNote !== null;
            const cellNote = isPreviewNc ? previewNote
              : nc === 0 ? (cell.note ?? 0)
              : (getColumnField(cell, nc, 'note') ?? 0);
            const inst = nc === 0 ? (cell.instrument ?? 0)
              : (getColumnField(cell, nc, 'instrument') ?? 0);
            // Extra note columns carry no instrument down the rows: coloured only where they name one.
            const pair = nc === 0 ? instPair : this.instColors?.get(inst) ?? null;
            if (!ui.blankEmpty || cellNote !== 0) {
              const noteHas = cellNote !== 0;
              const noteColor = this.lit(
                cellNote === 97 ? colors.textEffect
                : pair ? pair[0]
                : cellNote === 0 ? colors.textMuted
                : colors.textNote, noteHas ? glow : 0);
              if (isPreviewNc && noteHas) this.setTmpColor(colors.accent, 0.6 * cellAlpha);
              else this.setTmpColor(noteColor, noteHas || !pair ? cellAlpha : cellAlpha * EMPTY_INSTRUMENT_ALPHA);
              this.addGlyphString(noteGlyphs(noteTable, cellNote, ui.noteDisplayOffset), ncX, gy, atlas, this.tmpColor, noteHas && bold);
            }

            let px = ncX + noteWidth + 4;

            if (inst !== 0) {
              this.setTmpColor(this.lit(pair ? pair[1] : colors.textInstrument, glow), cellAlpha);
              // Instrument numbers follow Number Format like the instrument list; effect and volume bytes stay hex (nibble commands).
              this.addGlyphString(instrumentGlyphs(inst, instDigits, ui.useHex), px, gy, atlas, this.tmpColor, bold);
            } else if (!ui.blankEmpty) {
              this.setTmpColor(this.lit(pair ? pair[0] : colors.textMuted, 0), pair ? cellAlpha * EMPTY_INSTRUMENT_ALPHA : cellAlpha);
              this.addGlyphString('.'.repeat(instDigits), px, gy, atlas, this.tmpColor, false);
            }
            px += CHAR_WIDTH * instDigits + 4;

            if (!showVolume) continue;
            const vol = nc === 0 ? (cell.volume ?? 0)
              : (getColumnField(cell, nc, 'volume') ?? 0);
            if (nc > 0 && chData.noteColDelay === true) {
              const delay = getColumnField(cell, nc, 'delay') ?? 0;
              if (delay !== 0) {
                this.setTmpColor(this.lit(pair ? pair[0] : colors.textEffect, glow), cellAlpha);
                this.addGlyphString(HEX_TABLE[delay & 0xFF], px, gy, atlas, this.tmpColor, bold);
              } else if (!ui.blankEmpty) {
                this.setTmpColor(this.lit(pair ? pair[0] : colors.textMuted, 0), pair ? cellAlpha * EMPTY_INSTRUMENT_ALPHA : cellAlpha);
                this.addGlyphString('..', px, gy, atlas, this.tmpColor, false);
              }
              continue;
            }
            const hasVol = chData.volumeHex === true ? vol !== 0 : vol >= 0x10 && vol <= 0x50;
            if (hasVol) {
              this.setTmpColor(this.lit(pair ? pair[0] : colors.textVolume, glow), cellAlpha);
              this.addGlyphString(HEX_TABLE[vol & 0xFF], px, gy, atlas, this.tmpColor, bold);
            } else if (!ui.blankEmpty) {
              this.setTmpColor(this.lit(pair ? pair[0] : colors.textMuted, 0), pair ? cellAlpha * EMPTY_INSTRUMENT_ALPHA : cellAlpha);
              this.addGlyphString('..', px, gy, atlas, this.tmpColor, false);
            }
          }

          if (layout.effectCols && hasHiddenEffect(cell, effectCols, ownEffectCols)) {
            const mc = instPair ? instPair[0] : colors.textEffect;
            this.addRect(x + chContentWidth, textY + Math.floor((rowH - HIDDEN_EFFECT_MARK_PX) / 2), HIDDEN_EFFECT_MARK_PX, HIDDEN_EFFECT_MARK_PX, [mc[0], mc[1], mc[2], cellAlpha]);
          }

          // Effects start after all note column groups
          let px = x + totalNoteCols * NOTE_COL_GROUP_W;

          // Effect columns (variable) — use EFFECT_CHARS and HEX_TABLE lookups
          for (let ecol = 0; ecol < effectCols; ecol++) {
            const colEffTyp = effectTypeAt(cell, ecol);
            const colEff = effectValueAt(cell, ecol);

            const hasEff = colEffTyp !== 0 || colEff !== 0;
            if (hasEff) {
              // Commands take the row's instrument colour like the note (letter and parameter alike).
              this.setTmpColor(this.lit(instPair ? instPair[0] : colors.textEffect, glow), cellAlpha);
              this.setTmpColor(this.lit(instPair ? instPair[0] : colors.textEffectParam, glow), cellAlpha, this.tmpColor2);
              // Symphonie DSP effects: effTyp 0x50-0x54 → type letter + value
              let effStr: string;
              if (effectNotation === 'furnace') {
                // Furnace's own notation: code + value, two hex digits each (effectNotation.ts)
                effStr = furnaceEffectText(colEffTyp, colEff);
              } else if (colEffTyp >= 0x50 && colEffTyp <= 0x54) {
                const DSP_CHARS = ['D', 'E', 'C', 'L', 'X'];
                effStr = (DSP_CHARS[colEffTyp - 0x50] ?? 'D') + HEX_TABLE[colEff & 0xFF];
              } else if (colEffTyp >= 0x30 && colEffTyp <= 0x3F) {
                // OPL native effects: ~F=feedback, ~C=carrier vol, ~M=mod vol, ~V=inst vol
                const OPL_CHARS = ['F', 'C', 'M', 'V'];
                effStr = '~' + (OPL_CHARS[colEffTyp - 0x30] ?? '?') + ((colEff & 0xF).toString(16).toUpperCase());
              } else if (SUN_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // SunTronic private control effects (reserved block 0x40..0x4F)
                effStr = SUN_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (SNX_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // SNX (Sonix Music Driver) private control effects (block 0x60..0x62)
                effStr = SNX_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (SPL_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Sound Player private control effects (block 0x63..0x69)
                effStr = SPL_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (FRED_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Fred Editor private control effects (block 0x70..0x73)
                effStr = FRED_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (SM_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Sound Master private control effects (block 0x74..0x78)
                effStr = SM_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (AST_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Actionamics private control effects (block 0xA0..0xAF)
                effStr = AST_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (AVP_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Activision Pro private operations (block 0xB0..0xB9)
                effStr = AVP_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (DW_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // David Whittaker track commands (block 0xC0..0xD4)
                effStr = DW_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (JO_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Jesper Olsen set-words (block 0x80..0x8E)
                effStr = JO_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (QST_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Quartet ST slide speed (block 0x504..0x505)
                effStr = QST_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (CMF_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Creative Music File velocity and pitch (block 0x518..0x51E)
                effStr = CMF_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (ADPLUG_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Own commands of AdPlug's module player (block 0x800..0x81F)
                effStr = ADPLUG_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (TW_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Tony Williams stream commands (block 0x90..0x9F)
                effStr = TW_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (JX_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // JayTrax row scripts (block 0x100..)
                effStr = JX_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (BD_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Ben Daglish track and position-list commands (block 0xD8..0xEC)
                effStr = BD_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (SF_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Sound Factory stream commands (block 0x300..0x322)
                effStr = SF_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (RH_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Rob Hubbard stream commands (block 0xED..0xF2)
                effStr = RH_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (FP_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Future Player stream commands (block 0xF3..0xFA)
                effStr = FP_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (MA_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Music Assembler track and position commands (block 0xFB..0xFE)
                effStr = MA_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (BTH_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Beathoven Synthesizer stream commands (block 0x500..0x503)
                effStr = BTH_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (CS_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Riff Raff / Howie Davies stream commands (blocks 0x510..0x517, 0x520..0x521)
                effStr = CS_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (DL_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // Dave Lowe / Dave Lowe New volume envelope (0x400)
                effStr = DL_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (STK_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // SynTracker command letters (block 0x600..0x6FF)
                effStr = STK_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else if (V8_EFFECT_GLYPH[colEffTyp] !== undefined) {
                // 8 Voices command letters (block 0x700..0x7FF)
                effStr = V8_EFFECT_GLYPH[colEffTyp] + HEX_TABLE[colEff & 0xFF];
              } else {
                effStr = (EFFECT_CHARS[colEffTyp] ?? '?') + HEX_TABLE[colEff & 0xFF];
              }
              // Parameter digits: the last two, one for the OPL native effects
              const paramDigits = effectNotation !== 'furnace' && colEffTyp >= 0x30 && colEffTyp <= 0x3F ? 1 : 2;
              this.addGlyphString(effStr, px, gy, atlas, this.tmpColor, bold, this.tmpColor2, effStr.length - paramDigits);
            } else if (!ui.blankEmpty) {
              this.setTmpColor(this.lit(instPair ? instPair[0] : colors.textMuted, 0), instPair ? cellAlpha * EMPTY_INSTRUMENT_ALPHA : cellAlpha);
              this.addGlyphString(emptyEffectText(effectNotation), px, gy, atlas, this.tmpColor, false);
            }
            px += effCellW;
          }

          // Flag columns
          const hasFlagCols = hasTd3FlagColumns(cell);
          if (hasFlagCols) {
            const drawFlag = (flagVal: number | undefined, fx: number) => {
              let flagStr = '.';
              let fc: [number,number,number,number] = colors.textMuted;
              if (flagVal === 1) { flagStr = 'A'; fc = colors.flagAccent; }
              else if (flagVal === 2) { flagStr = 'S'; fc = colors.flagSlide; }
              else if (flagVal === 3) { flagStr = 'M'; fc = colors.flagMute; }
              else if (flagVal === 4) { flagStr = 'H'; fc = colors.flagHammer; }
              else if (flagVal === 5) { flagStr = 'T'; fc = colors.accent; }
              if (flagVal || !ui.blankEmpty) {
                this.setTmpColor(this.lit(fc, flagVal ? glow : 0), cellAlpha);
                this.addGlyphString(flagStr, fx, gy, atlas, this.tmpColor, !!flagVal && bold);
              }
            };
            for (const k of TD3_FLAG_KEYS) {
              drawFlag(cell[k], px);
              px += CHAR_WIDTH + 4;
            }
          }

          // Probability — use pre-parsed PROB_COLORS instead of parseColor() in hot loop
          if (cell.probability !== undefined && cell.probability > 0) {
            const p = Math.min(99, Math.max(0, cell.probability));
            const pc = p >= 75 ? PROB_COLORS[3] : p >= 50 ? PROB_COLORS[2] : p >= 25 ? PROB_COLORS[1] : PROB_COLORS[0];
            const probStr = ui.useHex ? HEX_TABLE[p] : DEC_TABLE[p];
            this.setTmpColor(this.lit(pc, glow), cellAlpha);
            this.addGlyphString(probStr, px, gy, atlas, this.tmpColor, bold);
          }

          // Ornament (PT3): one hex digit after probability; -1 = none, drawn '.'
          if (cell.ornament !== undefined) {
            const ox = px + (showProb ? CHAR_WIDTH * 2 + 4 : 0);
            const has = cell.ornament >= 0;
            if (has || !ui.blankEmpty) {
              this.setTmpColor(this.lit(colors.textMuted, has ? glow : 0), cellAlpha);
              this.addGlyphString(has ? HEX_TABLE[cell.ornament & 15][1] : '.', ox, gy, atlas, this.tmpColor, has && bold);
            }
          }

          // Mix columns (pan, send A, send B): two hex digits each, last in the channel.
          mixCols.forEach((c, i) => {
            const v = cell[c];
            const has = v !== undefined;
            if (!has && ui.blankEmpty) return;
            this.setTmpColor(this.lit(has ? (c === 'mixPan' ? colors.flagAccent : colors.flagSlide) : colors.textMuted, has ? glow : 0), cellAlpha);
            this.addGlyphString(has ? HEX_TABLE[v & 0xff] : '..', x + chContentWidth - mixW + i * mixColumnWidth(CHAR_WIDTH), gy, atlas, this.tmpColor, has && bold);
          });
        } // end fixed-column path

        // Selection highlight (rect pass would be cleaner but we need to do it here per row)
        if (sel && !chGhost && ch >= minSelCh && ch <= maxSelCh
            && cellRow >= minSelRow && cellRow <= maxSelRow) {
          const [sr, sg, sb, sa] = colors.selection;
          this.addRect(colX, cellY, chW, cellH, [sr, sg, sb, sa]);
        }

        if (cell.highlight && !chGhost) {
          const ac = colors.accent;
          this.addRect(colX, cellY, chW, cellH, [ac[0], ac[1], ac[2], 0.2]);
        }

        // Drag-over highlight
        if (dragOver && !chGhost
            && ch === dragOver.channelIndex && cellRow === dragOver.rowIndex) {
          const ac = colors.accent;
          this.addRect(colX, cellY, chW, cellH, [ac[0], ac[1], ac[2], 0.4]);
        }
      }
    }

    this.rowText = null;

    this.submit(clear, opts.fade ?? 1);
    return true;
  }

  // ─── Instance data helpers ───────────────────────────────────────────────────

  private ensureRectCapacity(needed: number): void {
    if (this.rectCount + needed > this.rectData.length / RECT_FLOATS) {
      const newCap = Math.max(this.rectData.length / RECT_FLOATS * 2, this.rectCount + needed);
      const next = new Float32Array(newCap * RECT_FLOATS);
      next.set(this.rectData);
      this.rectData = next;
    }
  }

  private addRect(x: number, y: number, w: number, h: number, color: [number,number,number,number]): void {
    this.ensureRectCapacity(1);
    const off = this.rectCount * RECT_FLOATS;
    this.rectData[off+0] = x; this.rectData[off+1] = y;
    this.rectData[off+2] = w; this.rectData[off+3] = h;
    this.rectData[off+4] = color[0]; this.rectData[off+5] = color[1];
    this.rectData[off+6] = color[2]; this.rectData[off+7] = color[3];
    this.rectCount++;
  }

  private ensureGlyphCapacity(needed: number): void {
    if (this.glyphCount + needed > this.glyphData.length / GLYPH_FLOATS) {
      const newCap = Math.max(this.glyphData.length / GLYPH_FLOATS * 2, this.glyphCount + needed);
      const next = new Float32Array(newCap * GLYPH_FLOATS);
      next.set(this.glyphData);
      this.glyphData = next;
    }
  }

  private addGlyph(
    x: number, y: number,
    info: GlyphInfo,
    color: [number,number,number,number],
  ): void {
    this.ensureGlyphCapacity(1);
    const off = this.glyphCount * GLYPH_FLOATS;
    this.glyphData[off+0]  = x;
    this.glyphData[off+1]  = y;
    this.glyphData[off+2]  = info.logicalWidth;
    this.glyphData[off+3]  = info.logicalHeight;
    this.glyphData[off+4]  = info.u0;
    this.glyphData[off+5]  = info.v0;
    this.glyphData[off+6]  = info.u1;
    this.glyphData[off+7]  = info.v1;
    this.glyphData[off+8]  = color[0];
    this.glyphData[off+9]  = color[1];
    this.glyphData[off+10] = color[2];
    this.glyphData[off+11] = color[3];
    this.glyphCount++;
  }

  /** Cell text colour `c` in the current row's look colour, lit by note glow `t` (see glowTextColor). */
  private lit(c: [number,number,number,number], t: number): [number,number,number,number] {
    return glowTextColor(c, this.rowText, t);
  }

  /** Set tmpColor to base color × alpha multiplier (avoids allocating new arrays) */
  private setTmpColor(c: [number,number,number,number], alphaMul: number, out = this.tmpColor): void {
    out[0] = c[0];
    out[1] = c[1];
    out[2] = c[2];
    out[3] = c[3] * alphaMul;
  }

  private addGlyphString(
    str: string,
    x: number,
    y: number,
    atlas: GlyphAtlas,
    color: [number,number,number,number],
    bold = false,
    tailColor: [number,number,number,number] = color,
    tailFrom = 0,
  ): void {
    // Test the glyph's middle: at a fractional fit scale the atlas cell is a little taller than the row, so its top
    // sits just above the bar and the next row's top just inside it (the caret text tinted the row below).
    const mid = y + atlas.glyphLogicalHeight / 2;
    const caretText = mid >= this.caretY0 && mid < this.caretY1 ? this.colors.cursorText : null;
    for (let si = 0; si < str.length; si++) {
      const info = atlas.lookup.get(str[si]);
      if (!info) continue;
      const cx = glyphX(x, si, atlas.advance, atlas.dpr);
      const midX = cx + atlas.advance / 2;
      const c = caretText && midX >= this.caretX0 && midX < this.caretX1 ? caretText : si >= tailFrom ? tailColor : color;
      this.addGlyph(cx, y, info, c);
      if (bold) this.addGlyph(cx + 1, y, info, c); // fake bold: double-strike offset
    }
  }

  // ─── GPU flush ───────────────────────────────────────────────────────────────

  /** True while the GPU has MAX_FRAMES_IN_FLIGHT unfinished frames of this canvas. */
  private gpuBusy(): boolean {
    const { gl, inFlight } = this;
    // Only UNSIGNALED counts: a lost context answers null and must not block the renderer.
    while (inFlight.length > 0 && gl.getSyncParameter(inFlight[0], gl.SYNC_STATUS) !== gl.UNSIGNALED) {
      gl.deleteSync(inFlight.shift()!);
    }
    return inFlight.length >= MAX_FRAMES_IN_FLIGHT;
  }

  /** Send the collected instances: one upload per buffer, then rects, glyphs and the fade over both. */
  private submit(clear: [number, number, number, number], fade: number): void {
    const gl = this.gl;
    const atlas = this.atlas!;
    const underText = this.rectCount;
    if (fade < 1) this.addRect(0, 0, this.width, this.height, [clear[0], clear[1], clear[2], clear[3] * (1 - fade)]);

    const next: SentFrame = {
      clear: clear.join(), width: this.width, height: this.height, atlas, rects: this.rectCount, glyphs: this.glyphCount,
    };
    const last = this.sent;
    if (last && last.clear === next.clear && last.width === next.width && last.height === next.height
        && last.atlas === atlas && last.rects === next.rects && last.glyphs === next.glyphs
        && sameFloats(this.rectData, this.sentRectData, next.rects * RECT_FLOATS)
        && sameFloats(this.glyphData, this.sentGlyphData, next.glyphs * GLYPH_FLOATS)) return;

    // Physical pixel size of the backing store. Set here, with the draw, because setting it clears the canvas:
    // a frame held back by a busy GPU would leave it blank.
    const canvas = gl.canvas as OffscreenCanvas;
    const w = Math.ceil(this.width * this.dpr);
    const h = Math.ceil(this.height * this.dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);

    gl.clearColor(...clear);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.rectBufferBytes = this.upload(this.rectInstanceBuf, this.rectData, this.rectCount * RECT_FLOATS, this.rectBufferBytes);
    this.glyphBufferBytes = this.upload(this.glyphInstanceBuf, this.glyphData, this.glyphCount * GLYPH_FLOATS, this.glyphBufferBytes);
    this.flushRects(0, underText);
    this.flushGlyphs();
    if (fade < 1) this.flushRects(underText, 1);

    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) this.inFlight.push(sync);
    gl.flush();

    this.sent = next;
    [this.rectData, this.sentRectData] = [this.sentRectData, this.rectData];
    [this.glyphData, this.sentGlyphData] = [this.sentGlyphData, this.glyphData];
  }

  /** Write `floats` of `data` into `buffer`, growing it when the array has outgrown it. Returns its size. */
  private upload(buffer: WebGLBuffer, data: Float32Array, floats: number, bufferBytes: number): number {
    if (floats === 0) return bufferBytes;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (floats * 4 > bufferBytes) {
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      return data.byteLength;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, floats);
    return bufferBytes;
  }

  /** Draw `count` uploaded rects from instance `first`. */
  private flushRects(first: number, count: number): void {
    if (count === 0) return;
    const gl = this.gl;
    gl.useProgram(this.rectProg);
    gl.uniform2f(this.rectResLoc, this.width, this.height);
    gl.bindVertexArray(this.rectVAO);
    // WebGL2 has no base instance: move the attributes to the first rect instead.
    const stride = RECT_FLOATS * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rectInstanceBuf);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, first * stride);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, first * stride + 16);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    gl.bindVertexArray(null);
  }

  private flushGlyphs(): void {
    if (this.glyphCount === 0 || !this.atlas) return;
    const gl = this.gl;
    gl.useProgram(this.glyphProg);
    gl.uniform2f(this.glyphResLoc, this.width, this.height);
    gl.uniform1i(this.glyphAtlasLoc, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas.texture);
    gl.bindVertexArray(this.glyphVAO);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.glyphCount);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.rectProg);
    gl.deleteProgram(this.glyphProg);
    gl.deleteBuffer(this.rectCornerBuf);
    gl.deleteBuffer(this.rectInstanceBuf);
    gl.deleteBuffer(this.glyphCornerBuf);
    gl.deleteBuffer(this.glyphInstanceBuf);
    gl.deleteVertexArray(this.rectVAO);
    gl.deleteVertexArray(this.glyphVAO);
    if (this.atlas) gl.deleteTexture(this.atlas.texture);
  }
}
