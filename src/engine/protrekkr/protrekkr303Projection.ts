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
  file: Ptk303File): { steps: Map<number, (Ptk303Step | null)[][]>; used: boolean[] } {
  const eng = [0, 1].map(() => ({ pattern: 255, line: 0, mult: 0, noteOff: false, track: 255 }));
  const scale = [...file.scale];
  const steps = new Map<number, (Ptk303Step | null)[][]>();
  const used = [false, false];
  for (const p of order) {
    const pat = patterns[p];
    if (!pat) continue;
    const first = !steps.has(p);
    const rows: (Ptk303Step | null)[][] = [[], []];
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
        if (e.pattern === 255 || ++e.mult < scale[u]) continue;
        e.mult = 0;
        if (!e.noteOff) rows[u][r] = { unit: u, pattern: e.pattern, step: e.line };
        if (++e.line >= (file.length[u * 32 + e.pattern] || 16)) e.line = 0;
      }
    }
    if (first) steps.set(p, rows);
  }
  return { steps, used };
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
let carrier: { tracks: number; units: number[]; steps: Map<number, (Ptk303Step | null)[][]> } | null = null;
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
  const tracks = (await openProTrekkrSong(new Uint8Array(fileData)))._ptk_tracks();
  const real = ts.patterns.map((p) => ({ ...p, channels: p.channels.slice(0, tracks) }));
  const { steps, used } = simulatePtk303(real, ts.patternOrder, tracks, file);
  const units = [0, 1].filter((u) => used[u]);
  carrier = { tracks, units, steps };
  const slots = await ensurePtk303Slots(units);
  const patterns = ts.patterns.map((p, pi) => {
    const rows = steps.get(pi);
    const virtual = units.map((u, k): ChannelData => {
      const prev = p.channels[tracks + k];
      return {
        id: `ptk303-${u}`, name: PTK303_UNIT_NAMES[u], muted: prev?.muted ?? false, solo: prev?.solo ?? false,
        collapsed: false, volume: 100, pan: 0, instrumentId: slots[u], color: null,
        rows: Array.from({ length: p.length }, (_, r): TrackerCell => {
          const s = rows?.[u][r];
          const base: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
          if (!s) return base;
          const v = stepValue(file, s);
          const cell = { ...base, ...ptk303StepToCell(v.tone, v.flags) };
          return cell.note > 0 && cell.note !== NOTE_OFF_VALUE ? { ...cell, instrument: slots[u] } : cell;
        }),
      };
    });
    return { ...p, channels: [...real[pi].channels, ...virtual] };
  });
  const key = JSON.stringify(patterns.map((p) => p.channels.slice(tracks)));
  if (key === lastKey) return;
  lastKey = key;
  useTrackerStore.setState({ patterns });
  if (units.length) void import('@stores/useEditorStore').then((m) => m.useEditorStore.getState().setColumnVisibility({ flag1: true, flag2: true }));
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
  for (const e of edits) {
    const k = e.channel - carrier.tracks;
    if (k < 0) { rest.push(e); continue; }
    const u = carrier.units[k];
    const s = u === undefined ? null : carrier.steps.get(e.pattern)?.[u][e.row];
    if (!s) { refused = true; continue; }
    const cur = stepValue(file, s);
    const next = cellToPtk303Step(e.cell, cur.tone, cur.flags);
    setProTrekkrField('303.tone', fieldIndex(s), next.tone);
    setProTrekkrField('303.flags', fieldIndex(s), next.flags);
    void import('./ProTrekkrEngine').then(({ ProTrekkrEngine }) => {
      if (ProTrekkrEngine.hasInstance()) ProTrekkrEngine.getInstance().set303Step(s.unit, s.pattern, s.step, next.tone, next.flags);
    });
  }
  if (refused) {
    void import('@/stores/useNotificationStore').then(({ notify }) =>
      notify.warning('This row has no 303 step: a unit plays one step every scale rows, from the row that fires it.'));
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
