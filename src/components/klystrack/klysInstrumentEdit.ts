/**
 * Klystrack instrument edits - ONE write path for the instrument editor, the MIDI/NKS knobs and KlysSynth.
 *
 * Two homes for an instrument, one set of edit functions (the caller passes the same `index` = id - 1 either way):
 *  - SONG instrument (a klystrack song is loaded and owns slot `index`): `useFormatStore.klysNative.instruments`;
 *    the engine slot `index` of the song is edited member by member.
 *  - STANDALONE instrument (a KlysSynth instrument of no klystrack song - created from the synth menu or sitting in
 *    any other song): `InstrumentConfig.klystrack`, a whole instrument value serialized with the project like every
 *    other synth's config. The engine holds ONE preview copy of it (setPreviewInstrument), re-sent whole after each
 *    edit and before each key (KlysSynth), so any number of standalone instruments share it.
 * Standalone edits have no undo stack (the song's stack belongs to the song).
 *
 * `useFormatStore.klysNative.instruments` is the source of truth (klys_save_song serialises the WASM song, so
 * every edit must reach the store AND the engine in the same call). Each edit clamps through KLYS_FIELDS, sends
 * the changed member to the engine at once (a knob must be heard as it moves), and writes the store once per
 * animation frame (docs/CONTROL_PATTERNS.md: rAF-batched store write; one undo entry per gesture frame).
 */
import { useFormatStore } from '@stores/useFormatStore';
import type { useInstrumentStore as InstrumentStoreType } from '@stores/useInstrumentStore';
import { getInstrumentStoreRef, getInstrumentStoreRefOrNull } from '@stores/storeAccess';
import { KlysEngine } from '@/engine/klystrack/KlysEngine';
import type { KlysNativeInstrument, KlysNativeWavetable } from '@/types/tracker';
import { klysInstrumentToEngine, klysNativeWithSongData } from '@/engine/klystrack/klysSongData';
import type { KlysSongData } from '@/engine/klystrack/KlysEngine';
import { markEdited } from './klysEdit';
import { klysInitInstrument, type KlysPreset } from '@constants/klysPresets';
import {
  KLYS_EMPTY_STEP,
  KLYS_EXEMPT_BITS,
  KLYS_FIELDS,
  KLYS_FLAG_MEMBER,
  KLYS_MEMBERS,
  KLYS_NAME_LENGTH,
  KLYS_PARAM_IDS,
  KLYS_PROGRAM_LENGTH,
  klysInstrumentId,
  type KlysFieldKey,
  type KlysFlagWord,
  type KlysMemberKey,
} from '@/engine/klystrack/klysInstrumentFields';

/** Late bound: KlysSynth reaches this module, and a static store import would close the store import cycle. */
const instrumentState = () => getInstrumentStoreRef().getState() as ReturnType<typeof InstrumentStoreType.getState>;

type Inst = KlysNativeInstrument;

/** Edits made since the last animation frame, per instrument: the working copy the next edit builds on. */
const pending = new Map<number, Inst>();
let flushScheduled = false;

const clone = (i: Inst): Inst => ({ ...i, adsr: { ...i.adsr }, fm: { ...i.fm, adsr: { ...i.fm.adsr } }, program: [...i.program] });

/** The instrument-list entry of slot `index`. */
function configOf(index: number) {
  return getInstrumentStoreRefOrNull()?.getState().instruments.find((c) => c.id === klysInstrumentId(index));
}

/**
 * Whether slot `index` is a standalone instrument: its config carries its own instrument value, or it is a KlysSynth
 * entry no loaded klystrack song has a slot for. A song's instruments never carry config.klystrack.
 */
export function isStandaloneKlysInstrument(index: number): boolean {
  const config = configOf(index);
  if (!config || config.synthType !== 'KlysSynth') return false;
  return config.klystrack !== undefined || !useFormatStore.getState().klysNative?.instruments[index];
}

/** The instrument as the editor should read it now: pending edits first, then its home (see the file comment). */
function current(index: number): Inst | null {
  const queued = pending.get(index);
  if (queued) return queued;
  if (isStandaloneKlysInstrument(index)) {
    const own = configOf(index)?.klystrack;
    return own ? clone(own) : klysInitInstrument();
  }
  const stored = useFormatStore.getState().klysNative?.instruments[index];
  return stored ? clone(stored) : null;
}

/**
 * The instrument as an editor must read it now: edits made since the last animation frame are already in it, the
 * store catches up on the frame. Callers read; they never mutate the result.
 */
export function readKlysInstrument(index: number): Readonly<Inst> | null {
  return current(index);
}

/** A program padded to 32 words with the empty step (the parser's stub songs carry no program). */
function paddedProgram(program: number[]): number[] {
  const out = program.slice(0, KLYS_PROGRAM_LENGTH);
  while (out.length < KLYS_PROGRAM_LENGTH) out.push(KLYS_EMPTY_STEP);
  return out;
}

/** Write every queued instrument to the store now (one undo entry each). */
export function flushKlysInstrumentEdits(): void {
  flushScheduled = false;
  const queued = [...pending];
  pending.clear();
  for (const [index, inst] of queued) {
    if (isStandaloneKlysInstrument(index)) instrumentState().updateInstrument(klysInstrumentId(index), { klystrack: inst });
    else useFormatStore.getState().setKlysInstrument(index, inst);
  }
}

function queue(index: number, inst: Inst): void {
  pending.set(index, inst);
  if (flushScheduled) return;
  flushScheduled = true;
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flushKlysInstrumentEdits);
  else setTimeout(flushKlysInstrumentEdits, 0);
}

function engine(): KlysEngine | null {
  return KlysEngine.hasInstance() ? KlysEngine.getInstance() : null;
}

/** The engine for a write into the loaded SONG's instrument: marks the song edited so Play loads the engine's serialisation (klysEdit). */
function songEngine(): KlysEngine | null {
  const e = engine();
  if (e) markEdited();
  return e;
}

function sendMember(index: number, member: KlysMemberKey, inst: Inst): void {
  if (isStandaloneKlysInstrument(index)) { sendStandalone(inst); return; }
  songEngine()?.setInstrumentParam(index, KLYS_PARAM_IDS[member], KLYS_MEMBERS[member].get(inst));
}

/** The engine's one preview copy := this standalone instrument (also called by KlysSynth before each key). */
export function sendStandalone(inst: Readonly<Inst>): void {
  engine()?.setPreviewInstrument(klysInstrumentToEngine(inst as Inst));
}

/** Set one field to `value` (clamped to the original editor's range). */
export function editKlysField(index: number, key: KlysFieldKey, value: number): void {
  const inst = current(index);
  if (!inst) return;
  const field = KLYS_FIELDS[key];
  const next = { ...inst, ...field.set(inst, field.clamp(value)) };
  queue(index, next);
  sendMember(index, field.member, next);
}

/** Flip one user bit of a flag word. Bits no control shows (KLYS_EXEMPT_BITS) are never changed. */
export function toggleKlysBit(index: number, word: KlysFlagWord, bit: number): void {
  if (bit & KLYS_EXEMPT_BITS[word]) return;
  const inst = current(index);
  if (!inst) return;
  const member = KLYS_FLAG_MEMBER[word];
  const next = { ...inst, ...KLYS_MEMBERS[member].patch(inst, (KLYS_MEMBERS[member].get(inst) ^ bit) >>> 0) };
  queue(index, next);
  sendMember(index, member, next);
}

function writeProgram(index: number, inst: Inst, program: number[]): void {
  const before = paddedProgram(inst.program);
  queue(index, { ...inst, program });
  if (isStandaloneKlysInstrument(index)) { sendStandalone({ ...inst, program }); return; }
  const e = songEngine();
  if (!e) return;
  for (let step = 0; step < KLYS_PROGRAM_LENGTH; step++) {
    if (program[step] !== before[step]) e.setInstrumentProgramStep(index, step, program[step]);
  }
}

/** Set one program word (0..0xFFFF). */
export function editKlysProgramStep(index: number, step: number, word: number): void {
  const inst = current(index);
  if (!inst || step < 0 || step >= KLYS_PROGRAM_LENGTH) return;
  const program = paddedProgram(inst.program);
  program[step] = Math.min(0xFFFF, Math.max(0, Math.round(word)));
  writeProgram(index, inst, program);
}

/** Insert an empty step at `step`; the later steps move down and the last one falls off (edit_program_event). */
export function insertKlysProgramStep(index: number, step: number): void {
  const inst = current(index);
  if (!inst || step < 0 || step >= KLYS_PROGRAM_LENGTH) return;
  const program = paddedProgram(inst.program);
  program.splice(step, 0, KLYS_EMPTY_STEP);
  program.length = KLYS_PROGRAM_LENGTH;
  writeProgram(index, inst, program);
}

/** Delete the step at `step`; the later steps move up and an empty step is added at the end. */
export function deleteKlysProgramStep(index: number, step: number): void {
  const inst = current(index);
  if (!inst || step < 0 || step >= KLYS_PROGRAM_LENGTH) return;
  const program = paddedProgram(inst.program);
  program.splice(step, 1);
  program.push(KLYS_EMPTY_STEP);
  writeProgram(index, inst, program);
}

/** Rename an instrument: the native model and the instrument list entry. */
export function renameKlysInstrument(index: number, name: string): void {
  const inst = current(index);
  if (!inst) return;
  const clipped = name.slice(0, KLYS_NAME_LENGTH);
  queue(index, { ...inst, name: clipped });
  if (isStandaloneKlysInstrument(index)) sendStandalone({ ...inst, name: clipped });
  else songEngine()?.setInstrumentName(index, clipped);
  instrumentState().updateInstrument(klysInstrumentId(index), { name: clipped });
}

/** Send every difference between two states of one instrument to the engine. */
function sendDiff(index: number, from: Inst, to: Inst): void {
  const e = songEngine();
  if (!e) return;
  for (const member of Object.keys(KLYS_PARAM_IDS) as KlysMemberKey[]) {
    const v = KLYS_MEMBERS[member].get(to);
    if (v !== KLYS_MEMBERS[member].get(from)) e.setInstrumentParam(index, KLYS_PARAM_IDS[member], v);
  }
  const a = paddedProgram(from.program);
  const b = paddedProgram(to.program);
  for (let step = 0; step < KLYS_PROGRAM_LENGTH; step++) if (a[step] !== b[step]) e.setInstrumentProgramStep(index, step, b[step]);
  if (from.name !== to.name) e.setInstrumentName(index, to.name);
}

function applyHistory(entry: { index: number; before: Inst; after: Inst } | null, direction: 'undo' | 'redo'): void {
  if (!entry) return;
  const [from, to] = direction === 'undo' ? [entry.after, entry.before] : [entry.before, entry.after];
  sendDiff(entry.index, from, to);
  if (from.name !== to.name) instrumentState().updateInstrument(klysInstrumentId(entry.index), { name: to.name });
}

export function undoKlysInstrumentEdit(): void {
  flushKlysInstrumentEdits();
  applyHistory(useFormatStore.getState().undoKlysInstrument(), 'undo');
}

export function redoKlysInstrumentEdit(): void {
  flushKlysInstrumentEdits();
  applyHistory(useFormatStore.getState().redoKlysInstrument(), 'redo');
}

/**
 * Replace the whole instrument with a factory preset: ONE store write (one undo entry) and ONE engine message
 * (setInstrumentData, the exact inverse of the songData read), plus the instrument list name. A preset is a full
 * instrument value, so nothing of the previous sound survives.
 */
export function applyKlysPreset(index: number, preset: KlysPreset): void {
  replaceKlysInstrument(index, preset.instrument);
}

/** Replace slot `index` with a whole instrument value (preset, duplicate, kill): one store write, one engine message. */
function replaceKlysInstrument(index: number, value: Readonly<Inst>): void {
  const inst = current(index);
  if (!inst) return;
  const next: Inst = clone(value as Inst);
  queue(index, next);
  if (isStandaloneKlysInstrument(index)) sendStandalone(next);
  else songEngine()?.setInstrumentData(index, klysInstrumentToEngine(next));
  instrumentState().updateInstrument(klysInstrumentId(index), { name: next.name });
}

/** Wavetable entries a klystrack song can hold (CYD_WAVE_MAX_ENTRIES); native klystrack edits any of them. */
export const KLYS_WAVETABLE_ENTRIES = 128;

/** An entry the song does not use yet. baseNote is what the engine gives it on first edit (MIDDLE_C << 8). */
const KLYS_EMPTY_WAVETABLE: KlysNativeWavetable = { name: '', samples: 0, loopBegin: 0, loopEnd: 0, baseNote: 48 << 8, flags: 0, data: [] };

/** The song's wavetable entries padded with empty ones to all KLYS_WAVETABLE_ENTRIES. */
export function klysAllWavetables(wavetables: readonly KlysNativeWavetable[]): KlysNativeWavetable[] {
  return Array.from({ length: KLYS_WAVETABLE_ENTRIES }, (_, i) => wavetables[i] ?? KLYS_EMPTY_WAVETABLE);
}

/**
 * Edit song wavetable entry `index` (any of the 128): samples, loop points and loop flags. Writes the store
 * (klysNative.wavetables) and the engine in the same call; klys_save_song writes the engine's wavetable, so the edit
 * reaches the export. Editing an entry past the song's count grows both to cover it, as the engine does.
 */
export function editKlysWavetable(
  index: number,
  patch: Partial<Pick<KlysNativeWavetable, 'data' | 'loopBegin' | 'loopEnd' | 'flags'>>,
): void {
  const native = useFormatStore.getState().klysNative;
  if (!native || index < 0 || index >= KLYS_WAVETABLE_ENTRIES) return;
  const current = native.wavetables?.[index] ?? KLYS_EMPTY_WAVETABLE;
  const data = patch.data ?? current.data;
  const loopEnd = Math.max(0, Math.min(patch.loopEnd ?? current.loopEnd, data.length));
  const loopBegin = Math.max(0, Math.min(patch.loopBegin ?? current.loopBegin, loopEnd));
  const next: KlysNativeWavetable = { ...current, ...patch, data, samples: data.length, loopBegin, loopEnd };
  const wavetables = klysAllWavetables(native.wavetables ?? []).slice(0, Math.max(index + 1, native.wavetables?.length ?? 0));
  wavetables[index] = next;
  useFormatStore.setState({ klysNative: { ...native, wavetables } });
  songEngine()?.setWavetableData(index, next);
}

/**
 * Mirror an engine instrument-table reply into the store: klysNative (instruments + wavetables) and one KlysSynth
 * instrument-list entry per slot (new slots copy slot 0's entry, the song's own shape). Marks the song edited so Play
 * and the .kt export read the engine.
 */
function applyTableReply(data: KlysSongData | null): boolean {
  const native = useFormatStore.getState().klysNative;
  if (!data || !native) return false;
  markEdited();
  pending.clear();
  // Store edits were flushed before the request, so the engine's table is the truth even for an 'edited' song
  // (klysNativeWithSongData keeps an 'edited' song's store instruments, which would hide the resize).
  const next = { ...klysNativeWithSongData({ ...native, instrumentsFrom: 'engine' }, data), instrumentsFrom: native.instrumentsFrom === 'edited' ? 'edited' as const : 'engine' as const };
  useFormatStore.setState({ klysNative: next });
  const store = instrumentState();
  const template = configOf(0);
  next.instruments.forEach((inst, index) => {
    const id = klysInstrumentId(index);
    if (store.instruments.some((c) => c.id === id)) store.updateInstrument(id, { name: inst.name });
    else if (template) store.addInstrument({ ...template, id, name: inst.name });
  });
  for (let index = next.instruments.length; configOf(index)?.synthType === 'KlysSynth' && !configOf(index)?.klystrack; index++) {
    store.deleteInstrument(klysInstrumentId(index));
  }
  return true;
}

/** Append one default instrument slot to the song (native klystrack: a new instrument). Returns its index or -1. */
export async function addKlysInstrumentSlot(): Promise<number> {
  flushKlysInstrumentEdits();
  const count = useFormatStore.getState().klysNative?.instruments.length ?? 0;
  const e = engine();
  if (!e || !applyTableReply(await e.setNumInstruments(count + 1))) return -1;
  return count;
}

/** Append a slot holding a copy of slot `index` (the full instrument value, sent with setInstrumentData). */
export async function duplicateKlysInstrumentSlot(index: number): Promise<number> {
  flushKlysInstrumentEdits();
  const source = current(index);
  if (!source) return -1;
  const slot = await addKlysInstrumentSlot();
  if (slot < 0) return -1;
  replaceKlysInstrument(slot, source);
  flushKlysInstrumentEdits();
  return slot;
}

/** Delete slot `index`: the last slot shrinks the table, any other is reset to the default ("kill", as klystrack does). */
export async function deleteKlysInstrumentSlot(index: number): Promise<boolean> {
  flushKlysInstrumentEdits();
  const count = useFormatStore.getState().klysNative?.instruments.length ?? 0;
  if (index < 0 || index >= count) return false;
  if (index === count - 1 && count > 1) {
    const e = engine();
    return !!e && applyTableReply(await e.setNumInstruments(count - 1));
  }
  replaceKlysInstrument(index, klysInitInstrument());
  flushKlysInstrumentEdits();
  return true;
}

/** Load a klystrack .ki file into slot `index` (parsed by klystrack's own mus_load_instrument_RW2 in WASM). */
export async function loadKlysInstrumentFile(index: number, bytes: ArrayBuffer): Promise<boolean> {
  flushKlysInstrumentEdits();
  const e = engine();
  return !!e && applyTableReply(await e.loadInstrumentFile(index, bytes));
}

/** Slot `index` as a klystrack .ki file (written by klystrack's own save_instrument in WASM), or null. */
export async function saveKlysInstrumentFile(index: number): Promise<Uint8Array | null> {
  flushKlysInstrumentEdits();
  return engine()?.saveInstrumentFile(index) ?? null;
}
