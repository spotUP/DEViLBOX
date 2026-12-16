/**
 * ProTrekkr 303 steps in the pattern grid (plan thoughts/shared/plans/2026-12-14-protrekkr-303-grid.md, 4.1-4.6).
 *
 * The two built-in 303 units play their own 16-step patterns; a track fires one with effect 31 (unit 1) or 32
 * (unit 2), the replayer then steps it once every `scale` rows (replay.cpp Fire303 / Go303). This module shows those
 * steps as two virtual channels after the song's tracks, "303 Unit 1" and "303 Unit 2" (only the units the song
 * fires), at the rows where each step plays. Note = the step's tone (TD-3 octave helpers), flag1 = accent,
 * flag2 = slide. A step shared by several rows (a 303 pattern fired again, or a tracker pattern played twice) is
 * one value: editing it changes every place it plays.
 *
 * Source of truth: the song file's 303 fields plus the format store's field edits (protrekkrFieldEdits, the same
 * overlay the panels use). An edit writes '303.tone' / '303.flags' there, so Export and the next Play carry it, and
 * sends the step to the running replayer (ptk_303_set_step).
 */
import type { ChannelData, Pattern, TrackerCell } from '@/types';
import type { TD3Step } from '@/midi/types';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { td3StepToTrackerCell, trackerCellToTD3Step } from '@/midi/sysex/TD3PatternTranslator';
import { useFormatStore } from '@stores/useFormatStore';
import { openProTrekkrSong, readProTrekkrField, type ProTrekkrModule } from './protrekkrGridWasm';
import { setProTrekkrField } from './protrekkrFieldEdits';
import { PTK303_LANE_COMMANDS, ptk303CommandUnit } from '@/lib/import/formats/protrekkr303EffectGlyphs';

const FLAG_SLIDE = 1, FLAG_ACCENT = 2, FLAG_UP = 4, FLAG_DOWN = 8, FLAG_NOTE = 16;
export const PTK303_UNIT_NAMES = ['303 Unit 1', '303 Unit 2'] as const;

/** One 303 step: the unit, its pattern (0..31) and step (0..15). Field index = unit*512 + pattern*16 + step. */
export interface Ptk303Step { unit: number; pattern: number; step: number }
const fieldIndex = ({ unit, pattern, step }: Ptk303Step): number => unit * 512 + pattern * 16 + step;

/** The 303 values the projection needs, read from the song file. */
export interface Ptk303File { scale: number[]; selected: number[]; length: number[]; tone: number[]; flags: number[] }

export function readPtk303File(m: ProTrekkrModule): Ptk303File {
  const all = (name: string, n: number) => Array.from({ length: n }, (_, i) => readProTrekkrField(m, name, i));
  return {
    scale: [0, 1].map((u) => m._ptk_303_scale(u)),
    selected: all('303.selectedpattern', 2),
    length: all('303.length', 64),
    tone: all('303.tone', 1024),
    flags: all('303.flags', 1024).map((f) => f >>> 0),
  };
}

/** A 303 step as a grid cell. Tone 0..12 is the middle octave (12 = top C); the up/down bits move it an octave. */
export function ptk303StepToCell(tone: number, flags: number): Pick<TrackerCell, 'note' | 'flag1' | 'flag2'> {
  const step: TD3Step = {
    note: flags & FLAG_NOTE
      ? { value: tone % 12, octave: flags & FLAG_DOWN ? 0 : flags & FLAG_UP ? 2 : 1, upperC: tone === 12 }
      : null,
    accent: (flags & FLAG_ACCENT) !== 0, slide: (flags & FLAG_SLIDE) !== 0, tie: false,
  };
  const c = td3StepToTrackerCell(step);
  return { note: c.note, flag1: step.accent ? 1 : 0, flag2: step.slide ? 2 : 0 };
}

/** A grid cell back to a 303 step, keeping the step's other flag bits (and its tone on a rest). */
export function cellToPtk303Step(cell: TrackerCell, tone: number, flags: number): { tone: number; flags: number } {
  const step = trackerCellToTD3Step(cell);
  let f = flags & ~(FLAG_SLIDE | FLAG_ACCENT | FLAG_UP | FLAG_DOWN | FLAG_NOTE);
  if (step.accent) f |= FLAG_ACCENT;
  if (step.slide) f |= FLAG_SLIDE;
  if (!step.note) return { tone, flags: f };
  const n = step.note.octave * 12 + step.note.value + (step.note.upperC ? 12 : 0);
  f |= FLAG_NOTE;
  if (n < 12) return { tone: n, flags: f | FLAG_DOWN };
  if (n > 24) return { tone: n - 24, flags: f | FLAG_UP };
  return { tone: n - 12, flags: f };
}

const FIRE: Record<number, number> = { 0x31: 0, 0x32: 1 };
const firePattern = (dat: number, selected: number): number | null => {
  if (dat === 0) return selected;
  const bank = (dat >> 4) - 0xa, slot = (dat & 15) - 1;
  return bank >= 0 && bank < 4 && slot >= 0 && slot < 8 ? bank * 8 + slot : null;
};
const effects = (c: TrackerCell): [number, number][] =>
  [[c.effTyp, c.eff], [c.effTyp2, c.eff2], [c.effTyp3 ?? 0, c.eff3 ?? 0], [c.effTyp4 ?? 0, c.eff4 ?? 0]];
const isNoteOff = (c: TrackerCell): boolean =>
  Object.entries(c).some(([k, v]) => /^note\d*$/.test(k) && v === NOTE_OFF_VALUE);

/**
 * Walk the song order like replay.cpp and record, per tracker pattern row, the 303 step each unit plays there
 * (first time the pattern plays). shortcut: Chan_Active_State is not consulted; a switched-off track still fires.
 */
export function simulatePtk303(patterns: readonly Pattern[], order: readonly number[], tracks: number,
  file: Ptk303File): { steps: Map<number, (Ptk303Step | null)[][]>; home: Map<number, number[][]>; used: boolean[] } {
  const eng = [0, 1].map(() => ({ pattern: 255, line: 0, mult: 0, noteOff: false, track: 255 }));
  const scale = [...file.scale];
  const steps = new Map<number, (Ptk303Step | null)[][]>();
  const home = new Map<number, number[][]>();
  const used = [false, false];
  for (const p of order) {
    const pat = patterns[p];
    if (!pat) continue;
    const first = !steps.has(p);
    const rows: (Ptk303Step | null)[][] = [[], []];
    const homes: number[][] = [[], []];
    for (let r = 0; r < pat.length; r++) {
      const fired = [false, false];
      for (let ct = 0; ct < tracks; ct++) {
        const c = pat.channels[ct]?.rows[r];
        if (!c) continue;
        for (const [t, d] of effects(c)) {
          if (t === 0x3f || t === 0x40) { const u = t - 0x3f; scale[u] = Math.min(16, Math.max(1, d)); eng[u].mult = scale[u]; }
          const u = FIRE[t];
          if (u === undefined) continue;
          const e = eng[u];
          e.track = ct; e.line = 0; e.noteOff = false; fired[u] = true; used[u] = true;
          const fp = firePattern(d, file.selected[u]);
          e.pattern = fp ?? 255;
          if (fp !== null) e.mult = scale[u];
        }
        if (isNoteOff(c) && (!fired[0] || !fired[1])) for (const e of eng) if (e.track === ct) e.noteOff = true;
      }
      for (let u = 0; u < 2; u++) {
        const e = eng[u];
        rows[u][r] = null;
        homes[u][r] = e.track === 255 ? -1 : e.track;
        if (e.pattern === 255 || ++e.mult < scale[u]) continue;
        e.mult = 0;
        if (!e.noteOff) rows[u][r] = { unit: u, pattern: e.pattern, step: e.line };
        if (++e.line >= (file.length[u * 32 + e.pattern] || 16)) e.line = 0;
      }
    }
    if (first) { steps.set(p, rows); home.set(p, homes); }
  }
  return { steps, home, used };
}

type Slot = { track: number; slot: number };
const TYP = ['effTyp', 'effTyp2', 'effTyp3', 'effTyp4'] as const;
const VAL = ['eff', 'eff2', 'eff3', 'eff4'] as const;
/** What a 303 channel cell shows of its unit's commands. */
export type Ptk303FxCell = Pick<TrackerCell, 'effTyp' | 'eff' | 'effTyp2' | 'eff2' | 'effTyp3' | 'eff3' | 'effTyp4' | 'eff4'
  | 'cutoff' | 'resonance' | 'envMod'>;

/**
 * The commands of unit u on one row, from every track (the track cells are the only stored copy). A command type
 * found twice shows once, with the value the replayer ends on (last track, last slot). shortcut: more than four
 * distinct commands of one unit on a row show only the first four.
 */
export function mirrorPtk303Effects(row: readonly (TrackerCell | undefined)[], u: number):
  { cell: Ptk303FxCell; sources: Map<number, Slot> } {
  const sources = new Map<number, Slot>();
  const value = new Map<number, number>();
  row.forEach((c, track) => c && effects(c).forEach(([t, v], slot) => {
    if (ptk303CommandUnit(t) !== u) return;
    sources.set(t, { track, slot }); value.set(t, v);
  }));
  const cell: Ptk303FxCell = { effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, effTyp3: 0, eff3: 0, effTyp4: 0, eff4: 0 };
  [...value].slice(0, 4).forEach(([t, v], k) => { cell[TYP[k]] = t; cell[VAL[k]] = v; });
  for (const [lane, t] of PTK303_LANE_COMMANDS) if (value.has(t + u)) cell[lane] = value.get(t + u);
  return { cell, sources };
}

/**
 * An edit of the 303 commands on a 303 channel row, as track cell writes. A changed or removed command edits the
 * track slot it came from; a new one goes into the first free effect slot of the unit's home track (the track that
 * last fired it). A free slot is type 0 and value 0, within the track's effect columns; no column is ever added.
 */
export function ptk303EffectWrites(row: readonly TrackerCell[], effectCols: readonly number[], u: number, home: number,
  before: Ptk303FxCell, after: Ptk303FxCell): { writes: { track: number; cell: TrackerCell }[] } | { error: string } {
  const target = new Map<number, number>();
  for (let k = 0; k < 4; k++) {
    const t = after[TYP[k]] ?? 0;
    if (t === 0) continue;
    if (ptk303CommandUnit(t) !== u) return { error: `A 303 channel only takes unit ${u + 1} 303 commands (${(0x31 + u).toString(16).toUpperCase()}-${(0x41 + u).toString(16).toUpperCase()}, every second number).` };
    target.set(t, after[VAL[k]] ?? 0);
  }
  for (const [lane, t] of PTK303_LANE_COMMANDS) {
    if (after[lane] === before[lane]) continue;
    const v = after[lane];
    if (v === undefined || v === null) target.delete(t + u); else target.set(t + u, v & 255);
  }
  const { sources } = mirrorPtk303Effects(row, u);
  const cells = row.map((c) => ({ ...c }));
  const changed = new Set<number>();
  const put = ({ track, slot }: Slot, t: number, v: number) => {
    const c = cells[track]; c[TYP[slot]] = t; c[VAL[slot]] = v; changed.add(track);
  };
  for (const [t, at] of sources) if (!target.has(t)) put(at, 0, 0);
  for (const [t, v] of target) {
    const at = sources.get(t);
    if (at) { if ((effects(cells[at.track])[at.slot][1]) !== v) put(at, t, v); continue; }
    if (home < 0) return { error: `303 unit ${u + 1} has not fired yet on this row: type its command in a track.` };
    const fx = effects(cells[home]);
    const free = fx.findIndex(([ft, fv], slot) => slot < effectCols[home] && ft === 0 && fv === 0);
    if (free < 0) return { error: `Track ${home + 1} has no free effect column on this row.` };
    put({ track: home, slot: free }, t, v);
  }
  return { writes: [...changed].map((track) => ({ track, cell: cells[track] })) };
}

const fileCache = new WeakMap<ArrayBuffer, Promise<Ptk303File>>();
function ptk303File(file: ArrayBuffer): Promise<Ptk303File> {
  let f = fileCache.get(file);
  if (!f) { f = openProTrekkrSong(new Uint8Array(file)).then(readPtk303File); fileCache.set(file, f); }
  return f;
}

/** Effective tone / flags of one step: the field edit when there is one, else the file's value. */
function stepValue(file: Ptk303File, s: Ptk303Step): { tone: number; flags: number } {
  const edits = useFormatStore.getState().protrekkrFieldEdits;
  const i = fieldIndex(s);
  return { tone: edits[`303.tone:${i}`] ?? file.tone[i], flags: (edits[`303.flags:${i}`] ?? file.flags[i]) >>> 0 };
}

/** Carrier per virtual channel: channel index -> per pattern, per row, the step (or null: not editable). */
let carrier: { tracks: number; units: number[]; steps: Map<number, (Ptk303Step | null)[][]>;
  home: Map<number, number[][]>; cols: number[] } | null = null;
let lastKey = '';

/**
 * Gives each 303 unit the song fires its own instrument slot ("303 Unit 1/2", metadata.protrekkr303Unit), so it can
 * be selected and edited like any instrument and the grid cells carry its number. The slot has no ProTrekkr
 * parameters, so the exporter and the replayer skip it. Returns the slot id per unit (0 when the unit is unused).
 * shortcut: the slot takes the next free id; a song that later uses that slot number for a real instrument collides.
 * shortcut: a slot of a unit the song stops firing is kept, not removed.
 */
async function ensurePtk303Slots(units: number[]): Promise<number[]> {
  const { useInstrumentStore } = await import('@stores/useInstrumentStore');
  const ids = [0, 0];
  for (const u of units) {
    const store = useInstrumentStore.getState();
    const found = store.instruments.find((i) => i.metadata?.protrekkr303Unit === u);
    if (found) { ids[u] = found.id; continue; }
    const current = store.currentInstrumentId;
    store.addInstrument({
      id: 0, name: PTK303_UNIT_NAMES[u], type: 'synth', synthType: 'ProTrekkrSynth', effects: [], volume: 0, pan: 0,
      metadata: { protrekkr303Unit: u as 0 | 1 },
    });
    const after = useInstrumentStore.getState();
    ids[u] = after.instruments.find((i) => i.metadata?.protrekkr303Unit === u)?.id ?? 0;
    if (current) after.setCurrentInstrument(current);
  }
  return ids;
}

async function project(): Promise<void> {
  const fmt = useFormatStore.getState();
  const fileData = fmt.protrekkrFileData;
  if (!fileData) return;
  const loaded = await ptk303File(fileData);
  // Scale and pattern length come from the 303 editor's field edits when there are any.
  const edits = fmt.protrekkrFieldEdits;
  const file: Ptk303File = { ...loaded,
    scale: loaded.scale.map((v, u) => edits[`303.scale:${u}`] ?? v),
    length: loaded.length.map((v, i) => edits[`303.length:${i}`] ?? v) };
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const ts = useTrackerStore.getState();
  const m = await openProTrekkrSong(new Uint8Array(fileData));
  const tracks = m._ptk_tracks();
  const cols = Array.from({ length: tracks }, (_, t) => Math.max(1, m._ptk_effect_columns(t)));
  const real = ts.patterns.map((p) => ({ ...p, channels: p.channels.slice(0, tracks) }));
  const { steps, home, used } = simulatePtk303(real, ts.patternOrder, tracks, file);
  const units = [0, 1].filter((u) => used[u]);
  carrier = { tracks, units, steps, home, cols };
  const slots = await ensurePtk303Slots(units);
  const patterns = ts.patterns.map((p, pi) => {
    const rows = steps.get(pi);
    const virtual = units.map((u, k): ChannelData => {
      const prev = p.channels[tracks + k];
      let shown = 0;
      const rowCells = Array.from({ length: p.length }, (_, r): TrackerCell => {
        const fx = mirrorPtk303Effects(real[pi].channels.map((c) => c.rows[r]), u).cell;
        shown = Math.max(shown, TYP.filter((t) => fx[t]).length);
        const s = rows?.[u][r];
        const base: TrackerCell = { note: 0, instrument: 0, volume: 0, ...fx, effTyp: fx.effTyp, eff: fx.eff, effTyp2: fx.effTyp2, eff2: fx.eff2 };
        if (!s) return base;
        const v = stepValue(file, s);
        const cell = { ...base, ...ptk303StepToCell(v.tone, v.flags) };
        return cell.note > 0 && cell.note !== NOTE_OFF_VALUE ? { ...cell, instrument: slots[u] } : cell;
      });
      return {
        id: `ptk303-${u}`, name: PTK303_UNIT_NAMES[u], muted: prev?.muted ?? false, solo: prev?.solo ?? false,
        collapsed: false, volume: 100, pan: 0, instrumentId: slots[u], color: null,
        rows: rowCells,
        // One free effect column past the commands shown, so a new one can be typed; ProTrekkr numbers in hex.
        channelMeta: { importedFromMOD: false, noteCols: 1, effectCols: Math.min(4, shown + 1), effectNotation: 'furnace' },
      };
    });
    return { ...p, channels: [...real[pi].channels, ...virtual] };
  });
  const key = JSON.stringify(patterns.map((p) => p.channels.slice(tracks)));
  if (key === lastKey) return;
  lastKey = key;
  useTrackerStore.setState({ patterns });
  if (units.length) void import('@stores/useEditorStore').then((m) => m.useEditorStore.getState().setColumnVisibility({ flag1: true, flag2: true, flag3: true, flag4: true }));
  void import('./ProTrekkrEngine').then(({ ProTrekkrEngine }) => {
    if (ProTrekkrEngine.hasInstance()) ProTrekkrEngine.getInstance().set303Channels([0, 1].map((u) => (used[u] ? tracks + units.indexOf(u) : null)));
  });
}

/**
 * Edits on a virtual 303 channel (a grid edit, an undo, a redo: all reach here through the live cell edits).
 * The step is written as field edits and sent to the running replayer; a row without a step is refused.
 * Returns the edits that were not on a 303 channel.
 */
export async function applyPtk303GridEdits<E extends { pattern: number; row: number; channel: number; cell: TrackerCell }>(
  edits: readonly E[]): Promise<E[]> {
  const fileData = useFormatStore.getState().protrekkrFileData;
  if (!carrier || !fileData) return [...edits];
  const file = await ptk303File(fileData);
  const rest: E[] = [];
  let refused = false;
  let fxError = '';
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  for (const e of edits) {
    const k = e.channel - carrier.tracks;
    if (k < 0) { rest.push(e); continue; }
    const u = carrier.units[k];
    if (u === undefined) continue;
    // The unit's commands: written into the track cells, on any row.
    const pat = useTrackerStore.getState().patterns[e.pattern];
    const trackRow = pat ? pat.channels.slice(0, carrier.tracks).map((c) => c.rows[e.row]) : [];
    const before = mirrorPtk303Effects(trackRow, u).cell;
    const fxKeys = [...TYP, ...VAL, ...PTK303_LANE_COMMANDS.map(([lane]) => lane)] as const;
    if (pat && fxKeys.some((key) => (e.cell[key] ?? 0) !== (before[key] ?? 0))) {
      const res = ptk303EffectWrites(trackRow, carrier.cols, u, carrier.home.get(e.pattern)?.[u][e.row] ?? -1, before, e.cell);
      if ('error' in res) fxError = res.error;
      else if (res.writes.length) {
        useTrackerStore.setState((st) => {
          for (const w of res.writes) st.patterns[e.pattern].channels[w.track].rows[e.row] = w.cell;
        });
        for (const w of res.writes) rest.push({ ...e, channel: w.track, cell: w.cell });
      }
    }
    const s = carrier.steps.get(e.pattern)?.[u][e.row];
    if (!s) {
      if (e.cell.note || e.cell.flag1 || e.cell.flag2 || e.cell.flag3 || e.cell.flag4) refused = true;
      continue;
    }
    const cur = stepValue(file, s);
    const next = cellToPtk303Step(e.cell, cur.tone, cur.flags);
    setProTrekkrField('303.tone', fieldIndex(s), next.tone);
    setProTrekkrField('303.flags', fieldIndex(s), next.flags);
    void import('./ProTrekkrEngine').then(({ ProTrekkrEngine }) => {
      if (ProTrekkrEngine.hasInstance()) ProTrekkrEngine.getInstance().set303Step(s.unit, s.pattern, s.step, next.tone, next.flags);
    });
  }
  if (refused || fxError) {
    void import('@/stores/useNotificationStore').then(({ notify }) =>
      notify.warning(fxError || 'This row has no 303 step: a unit plays one step every scale rows, from the row that fires it.'));
    lastKey = '';
    void project();
  }
  return rest;
}

let installed = false;
/** Called when a ProTrekkr song is applied; the subscription is installed once. */
export function installPtk303Projection(): void {
  lastKey = '';
  void project();
  if (installed) return;
  installed = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const later = () => { if (!timer) timer = setTimeout(() => { timer = null; void project(); }, 16); };
  useFormatStore.subscribe((s, prev) => {
    if (s.protrekkrFileData !== prev.protrekkrFileData || s.protrekkrFieldEdits !== prev.protrekkrFieldEdits) later();
  });
  // Effects 31/32/3F/40 typed in the grid move the steps; the projection compares its cells, so its own write is a no-op.
  void import('@/stores/useTrackerStore').then(({ useTrackerStore }) => useTrackerStore.subscribe((s, prev) => {
    if (useFormatStore.getState().protrekkrFileData && (s.patterns !== prev.patterns || s.patternOrder !== prev.patternOrder)) later();
  }));
}
