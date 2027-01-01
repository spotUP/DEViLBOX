/**
 * Saved-project schema migrations.
 *
 * The persistence layer stamps every saved project with a `schemaVersion`. When
 * the schema changes in a purely-additive way (a new optional field), older
 * projects MUST still load — they simply lack the new data. This module holds
 * the forward-migration chain and the minimum schema we can still load.
 *
 * House rule (localStorage / IndexedDB migration): never hard-discard a project
 * whose schema is >= MIN_LOADABLE_SCHEMA. Only genuinely-incompatible schemas
 * (below the minimum, predating data-bug fixes that can't be forward-migrated)
 * are discarded.
 */

import { pitchToNoteValue } from '@/lib/tracker/noteValue';
import { hivelyNoteToCell } from '@/lib/amiga/periodNotes';
import { ownInstrument } from './ownPlugins';
import { migrateTFMXVoiceNames } from './tfmxVoiceNames';
import { hashCell } from '@/lib/song/gridBaseline';
import { interpolateAutomationValue, type AutomationCurve, type AutomationHandle, type AutomationPoint } from '@/types/automation';
import type { InstrumentModulators } from '@/types/instrument/modulators';
import type { HivelyNativeData, Pattern } from '@/types/tracker';

/**
 * Lowest `schemaVersion` the current code can forward-migrate and load.
 *
 * Bump this ONLY when a schema change is NOT forward-compatible (e.g. it fixes a
 * data-corruption bug that can't be repaired by adding defaults). Additive
 * bumps (new optional fields) must leave this untouched so existing saves load.
 *
 * 21: last schema before the companion/sidecar-files addition (schema 22).
 *     Schema-21 projects load fine under 22 — they just have no companions.
 */
export const MIN_LOADABLE_SCHEMA = 21;

/**
 * Current saved-project schema version. `useProjectPersistence` stamps this on
 * every save and gates loads against it. Kept here so the migration chain and
 * the writer share one source of truth.
 */
export const CURRENT_SCHEMA = 42;

/**
 * Forward-migrate a saved project in place from `fromVersion` up to the current
 * schema. Assumes `fromVersion >= MIN_LOADABLE_SCHEMA` (callers gate on that and
 * discard anything older). Each step is additive and idempotent.
 *
 * @param project     the parsed saved project (mutated in place)
 * @param fromVersion the project's stored `schemaVersion`
 */
export function migrateSavedProject(
  project: { schemaVersion?: number },
  fromVersion: number,
): void {
  // 21 → 22: `nativeCompanionFiles` (Sonix .instr/.ss, TFMX smpl, Richard
  //          Joseph, Jason Page) added. Purely additive — a v21 project simply
  //          has no companions, so there is nothing to transform. Future
  //          migrations chain below, guarded by `if (fromVersion < N)`.
  // 22 → 23: `performanceJournal` (Gate M1) — what the dub performer played
  //          and why. Purely additive AND forward-compatible: a v22 project
  //          simply has no journal, and a v23 project loads in a build that
  //          has never heard of the field, because it is commentary rather
  //          than anything replay depends on.
  // 23 → 24: the mixer channel's dub filter (`dubFilterMode`/`dubFilterHz`)
  //          became the sound-shaping slot (`dubShape`/`dubShapeValue`), which
  //          holds the filter as two of its seven kinds. Transformed, not
  //          dropped: a v23 project's filter carries over as the same filter.
  if (fromVersion < 24) {
    const mixer = (project as { mixer?: { channels?: Array<Record<string, unknown>> } }).mixer;
    if (Array.isArray(mixer?.channels)) mixer.channels = mixer.channels.map((c) => migrateMixerChannelShape(c));
  }

  // 24 → 25: `klysNative.instrumentsFrom` (where the klystrack instruments came from; 'edited' ones survive a
  //          reopen). Additive: a project saved before it holds the engine's copy of the file, so it reads 'engine'.
  if (fromVersion < 25) {
    const klys = (project as { nativeEngineMeta?: { klysNative?: { instrumentsFrom?: string } } }).nativeEngineMeta?.klysNative;
    if (klys && klys.instrumentsFrom === undefined) klys.instrumentsFrom = 'engine';
  }

  // 25 → 26: SunVox has one instrument format. A non-song `SunVoxModular` instrument (graph stored as a DEViLBOX
  //          ModularPatchConfig) becomes a `SunVoxSynth` whose graph is `sunvox.patchData` (sv_save_to_memory bytes).
  //          The old patch stays as the build recipe; the engine builds it once and replaces it with the bytes.
  if (fromVersion < 26) {
    const instruments = (project as { instruments?: Array<Record<string, unknown>> }).instruments;
    if (Array.isArray(instruments)) migrateSunVoxModularInstruments(instruments);
  }

  // 26 → 27: a cell's further note columns (note2..note4, instrument2.., volume2.., delay2..) became the list
  //          `extraNotes` (any number of columns, src/lib/tracker/noteColumns.ts). Transformed, not dropped.
  if (fromVersion < 27) {
    const patterns = (project as { patterns?: Array<{ channels?: Array<{ rows?: Array<Record<string, unknown>> }> }> }).patterns;
    if (Array.isArray(patterns)) migrateNoteColumns(patterns as unknown as NoteColumnPatterns);
  }

  // 27 → 28: Pattern.chopRegion, the beat slicer's generator memory on each pattern Generate wrote
  //          (src/types/tracker.ts ChopRegion). Purely additive: a pattern without it loads and plays as
  //          before, so there is nothing to transform.

  // 28 → 29: ChopRegion.sampleOffset.segments, [first slice, instrument id] pairs that split a break
  //          longer than one 9xx range (0xFF * 256 frames) into segment instruments. Purely additive: a
  //          record without it plays every 9xx slice from the source as before (slices past the range
  //          keep their own slice instruments), so there is nothing to transform.

  // 29 -> 30: `slices` / `sliceConfig` on a Furnace sample (instrument `furnace.userSample` and the song's
  //          `furnaceSamples` entries; src/types/beatSlicer.ts SampleSlicing), the beat slicer state a Sampler
  //          keeps on `sample`. Purely additive: a sample without them simply has no slices yet.

  // 30 -> 31: mixer channel `dubRole` picks are dropped. Until 454123539d a new song kept the last song's
  //          role picks (they are per channel index), and every save captured them, so a v30 save cannot tell
  //          a pick made on its own song from one left over by an earlier song (2026-12-05: sleng teng's
  //          recovery snapshot brought back Skank / Skank / Lead / Drums nobody picked for it). applySong now
  //          clears picks on every load, so a v31 save holds only picks made on the song it carries.
  if (fromVersion < 31) {
    const mixer = (project as { mixer?: { channels?: Array<Record<string, unknown>> } }).mixer;
    if (Array.isArray(mixer?.channels)) for (const c of mixer.channels) if (c) delete c.dubRole;
  }

  // 31 -> 32: ZynAddSubFX part volumes span about 79 dB and voice volumes silent to 1 dB, instead of 1 dB each
  //          (zynaddsubfx-wasm/zasfx_bridge.cpp, volumeDb and voiceDb). The stored values are converted to the ones that keep
  //          the level the project was saved with. savedSongToApply does the same for song files.
  if (fromVersion < 32) {
    const p = project as { instruments?: object[] };
    if (Array.isArray(p.instruments)) p.instruments = p.instruments.map(migrateZynVolumes);
  }

  // 32 -> 33: the knobs of the Buzz machines Makk M3, Jeskola Noise and CyanPhase DTMF reach the sound (migrateBuzzKnobs).
  if (fromVersion < 33) {
    const p = project as { instruments?: object[] };
    if (Array.isArray(p.instruments)) p.instruments = p.instruments.map(migrateBuzzKnobs);
  }

  // 33 -> 34: the KS0164 Release is a time in seconds; it was the level lost per sample (migrateKs0164Release). The curves
  //          on that knob turn with it. savedSongToApply does the same for song files.
  if (fromVersion < 34) {
    const p = project as { instruments?: object[]; automation?: unknown; automationCurves?: unknown };
    if (Array.isArray(p.instruments)) p.instruments = p.instruments.map(migrateKs0164Release);
    if (p.automation) p.automation = migrateKs0164ReleaseLanes(p.automation);
    if (p.automationCurves) p.automationCurves = migrateKs0164ReleaseLanes(p.automationCurves);
  }

  // 34 -> 35: the VL-Tone Tempo runs from slowest to fastest; it was fastest in the middle (migrateVl1Tempo). The curves on
  //          that knob turn with it. savedSongToApply does the same for song files.
  if (fromVersion < 35) {
    const p = project as { instruments?: object[]; automation?: unknown; automationCurves?: unknown };
    if (Array.isArray(p.instruments)) p.instruments = p.instruments.map(migrateVl1Tempo);
    if (p.automation) p.automation = migrateVl1TempoLanes(p.automation);
    if (p.automationCurves) p.automationCurves = migrateVl1TempoLanes(p.automationCurves);
  }

  // 35 -> 36: the ZSG-2 Attack and Release are times in seconds; they were the level per sample (migrateZsg2Envelope). The
  //          curves on those knobs turn with them. savedSongToApply does the same for song files.
  if (fromVersion < 36) {
    const p = project as { instruments?: object[]; automation?: unknown; automationCurves?: unknown };
    if (Array.isArray(p.instruments)) p.instruments = p.instruments.map(migrateZsg2Envelope);
    if (p.automation) p.automation = migrateZsg2EnvelopeLanes(p.automation);
    if (p.automationCurves) p.automationCurves = migrateZsg2EnvelopeLanes(p.automationCurves);
  }

  // 36 -> 37: the Attack, Decay and Release of the Apple Sound Chip are times in seconds; they were the level per sample
  //          (migrateAscEnvelope). The curves on those knobs turn with them. savedSongToApply does the same for song files.
  if (fromVersion < 37) {
    const p = project as { instruments?: object[]; automation?: unknown; automationCurves?: unknown };
    if (Array.isArray(p.instruments)) p.instruments = p.instruments.map(migrateAscEnvelope);
    if (p.automation) p.automation = migrateAscEnvelopeLanes(p.automation);
    if (p.automationCurves) p.automationCurves = migrateAscEnvelopeLanes(p.automationCurves);
  }

  // 37 -> 38: ZynAddSubFX stores the number of SUB filter stages itself (it was a seventh of it), and the Chorus Preset knob
  //          acts on the effect the Chorus Type knob chose (migrateZynStagesAndChorus). The curves on the stages turn with
  //          them. savedSongToApply does the same for song files.
  if (fromVersion < 38) {
    const p = project as { instruments?: object[]; automation?: unknown; automationCurves?: unknown };
    if (Array.isArray(p.instruments)) p.instruments = p.instruments.map(migrateZynStagesAndChorus);
    if (p.automation) p.automation = migrateZynStagesLanes(p.automation);
    if (p.automationCurves) p.automationCurves = migrateZynStagesLanes(p.automationCurves);
  }

  // 38 -> 39: the Wavetable synth lost its fixed 11 dB boost and its unison voices no longer add up (migrateWavetableVolume).
  //          savedSongToApply does the same for song files.
  if (fromVersion < 39) {
    const p = project as { instruments?: object[] };
    if (Array.isArray(p.instruments)) p.instruments = p.instruments.map(migrateWavetableVolume);
  }

  // 39 -> 40: the VL-Tone Tune knob covers the 0 to 1 the engine takes (it was 0.5 to 1.5) and the Rhythm knob reaches all ten
  //          rhythms. The curves on both keep what they play (migrateVl1RangeLanes); stored instrument values mean what they
  //          did. savedSongToApply does the same for song files.
  if (fromVersion < 40) {
    const p = project as { automation?: unknown; automationCurves?: unknown };
    if (p.automation) p.automation = migrateVl1RangeLanes(p.automation);
    if (p.automationCurves) p.automationCurves = migrateVl1RangeLanes(p.automationCurves);
  }

  // 40 -> 41: the VL-Tone Tune goes a half tone down and up around normal pitch; it was the pitch factor itself, 0 (silent) to 1
  //          (migrateVl1Tune). The curves and modulators on that knob turn with it. savedSongToApply does the same for song files.
  if (fromVersion < 41) {
    const p = project as { instruments?: object[]; automation?: unknown; automationCurves?: unknown };
    if (Array.isArray(p.instruments)) p.instruments = p.instruments.map(migrateVl1Tune);
    if (p.automation) p.automation = migrateVl1TuneLanes(p.automation);
    if (p.automationCurves) p.automationCurves = migrateVl1TuneLanes(p.automationCurves);
  }

  // 41 -> 42: the columns of a TFMX song are named "Voice N"; the importer's "Track N" becomes it, typed names stay
  //          (migrateTFMXVoiceNames). savedSongToApply does the same for song files.
  if (fromVersion < 42) {
    const p = project as { patterns?: Pattern[] };
    if (Array.isArray(p.patterns)) migrateTFMXVoiceNames(p.patterns);
  }

  // CZ-101 instruments carry their own patch as the string parameters `_cz101Tone` (128 tone bytes, base64) and
  // `_cz101Name` inside `instrument.parameters`. Additive, so there is no schema bump and nothing to transform: a
  // project saved before it has no such parameter and plays the bank patch, one saved with it loads in a build
  // that has never heard of it (the parameters are ignored). The User library that lists these patches is a
  // list of CZ101 presets in usePresetStore (src/stores/cz101UserPatches.ts).

  // Stamp the project at the current schema so a subsequent save is not
  // re-migrated.
  project.schemaVersion = CURRENT_SCHEMA;
}

/**
 * A saved mixer channel's legacy dub filter as the shaping slot (schema 24).
 *
 * `dubFilterMode: 'hpf' | 'lpf'` becomes `dubShape` of the same kind with the
 * cutoff carried as `dubShapeValue`; `'off'` becomes Off. Idempotent: a
 * channel that already has `dubShape` is returned with the legacy keys
 * stripped. Also applied by `loadMixerState` itself, because song files and
 * exports carry a mixer snapshot without passing through the project chain.
 */
export function migrateMixerChannelShape<T extends object>(channel: T): T {
  const c = channel as Record<string, unknown>;
  if (c.dubFilterMode === undefined && c.dubFilterHz === undefined) return channel;
  const { dubFilterMode, dubFilterHz, ...rest } = c;
  if (rest.dubShape === undefined) {
    const mode = dubFilterMode === 'hpf' || dubFilterMode === 'lpf' ? dubFilterMode : 'off';
    rest.dubShape = mode;
    rest.dubShapeValue = mode === 'off' ? 0 : (typeof dubFilterHz === 'number' && Number.isFinite(dubFilterHz) ? dubFilterHz : 200);
  }
  return rest as T;
}

/**
 * Songs saved while two parsers shifted a whole grid up to fit it above C-0 (Hippel TFMX, 858d8ef85: cells
 * carry `hippelBias`; Future Player, 2673e7140: instruments carry `metadata.fpOctaveBias`) are moved back
 * down to the pitch they play, now that the grid holds the octave below C-0 (G15, src/lib/tracker/noteValue.ts).
 * Without this their export would write every note an octave off, because the writers no longer add a shift.
 * Keyed on the fields themselves, which it removes, so it is idempotent and leaves every other song untouched.
 * Mutates and returns its arguments.
 */
export function migrateGridOctaveBias<P extends { channels: Array<{ rows: Array<Record<string, unknown>> }> }, I extends { metadata?: Record<string, unknown> }>(
  patterns: P[],
  instruments: I[],
): { patterns: P[]; instruments: I[]; shifted: number } {
  let bias = 0;
  for (const p of patterns) for (const ch of p.channels) for (const c of ch.rows) {
    const b = c?.hippelBias;
    if (typeof b === 'number' && b !== 0) bias = b;
  }
  for (const inst of instruments) {
    const b = inst.metadata?.fpOctaveBias;
    if (typeof b === 'number' && b !== 0) bias = b;
    if (inst.metadata && 'fpOctaveBias' in inst.metadata) delete inst.metadata.fpOctaveBias;
  }
  let shifted = 0;
  for (const p of patterns) for (const ch of p.channels) for (const c of ch.rows) {
    if (!c) continue;
    if ('hippelBias' in c) delete c.hippelBias;
    if (bias === 0) continue;
    const columns: Array<Record<string, unknown>> = [c, ...(Array.isArray(c.extraNotes) ? (c.extraNotes as Array<Record<string, unknown>>) : [])];
    for (const col of columns) {
      const v = col.note;
      if (typeof v === 'number' && v >= 1 && v <= 96) { col.note = pitchToNoteValue(v - bias); shifted++; }
    }
  }
  return { patterns, instruments, shifted };
}

/**
 * AHX / HVL grids saved before 2026-12-19 hold the file's note byte itself, an octave below HivelyTracker's
 * names (hivelyNoteToCell). Keyed on the saved native steps, one pattern per position: a grid that agrees with
 * the raw bytes more often than with the names is an old one. So it is idempotent. `baseline` (the hashes of the
 * unedited cells) moves along, or every note would count as a user edit. Mutates its arguments.
 */
export function migrateHivelyNoteNames(patterns: Pattern[], native: HivelyNativeData | null | undefined, baseline?: number[][] | null): void {
  if (!native?.tracks || !native.positions) return;
  let old = 0, named = 0;
  patterns.forEach((p, pi) => p.channels.forEach((ch, c) => {
    const steps = native.tracks[native.positions[pi]?.track[c]]?.steps;
    if (steps) ch.rows.forEach((cell, r) => {
      const byte = steps[r]?.note;
      if (!byte) return;
      if (cell.note === byte) old++;
      else if (cell.note === hivelyNoteToCell(byte)) named++;
    });
  }));
  if (old <= named) return;
  patterns.forEach((p, pi) => {
    let flat = 0;
    for (const ch of p.channels) for (const cell of ch.rows) {
      const i = flat++;
      if (!cell.note) continue;
      const unedited = baseline?.[pi]?.[i] === hashCell(cell);
      cell.note = hivelyNoteToCell(cell.note);
      if (unedited) baseline![pi][i] = hashCell(cell);
    }
  });
}

/**
 * Fold non-song `SunVoxModular` instruments into `SunVoxSynth` (schema 26).
 *
 * The instrument keeps `sunvoxModular` as the recipe and gets a `sunvox` config with no bytes yet:
 * SunVoxModularSynth builds the recipe in its own handle, saves it into `sunvox.patchData` and drops
 * `sunvoxModular`. Song-import instruments (`sunvox.isSong` with the song bytes, one shared handle) stay
 * `SunVoxModular`. Idempotent; also applied by `savedSongToApply` for .dbx files and song tabs.
 */
export function migrateSunVoxModularInstruments<I extends object>(instruments: I[]): I[] {
  for (const inst of instruments as Array<Record<string, unknown>>) {
    if (inst.synthType !== 'SunVoxModular') continue;
    const sunvox = inst.sunvox as { isSong?: boolean; patchData?: unknown } | undefined;
    if (sunvox?.isSong === true && sunvox.patchData) continue;
    inst.synthType = 'SunVoxSynth';
    inst.sunvox = { patchData: null, patchName: typeof inst.name === 'string' ? inst.name : '', controlValues: {} };
  }
  return instruments;
}

/**
 * ZynAddSubFX volumes saved before schema 32. The engine stored the knob value v (0..1) as v decibels; a part now reads
 * 0.8 + (127 v - 101.6) * 0.625 decibels and a voice 1 + 60 (v - 1), so v becomes the knob position of v decibels.
 * Voice 1 at 0 was heard (0 dB) and is converted like any value; voices 2 to 4 at 0 were switched off and stay 0.
 * An imported .xiz stored its own volumes clamped, a part to 1 and a voice to 0, which says nothing: those values are
 * dropped and the instrument document's own volume plays.
 * Returns a new instrument. Not idempotent (old and new values look alike): call it only for a song below schema 32.
 */
export function migrateZynVolumes<I extends object>(instrument: I): I {
  const { zynaddsubfx, zynaddsubfxXml } = (instrument ?? {}) as { zynaddsubfx?: Record<string, unknown>; zynaddsubfxXml?: string };
  if (!zynaddsubfx) return instrument;
  const zyn = { ...zynaddsubfx };
  const clamped = (v: number) => Math.min(1, Math.max(0, v));
  for (const key of ['addVolume', 'subVolume']) {
    const v = zyn[key];
    if (typeof v !== 'number') continue;
    if (zynaddsubfxXml) delete zyn[key];
    else zyn[key] = (101.6 + (clamped(v) - 0.8) / 0.625) / 127;
  }
  for (const voice of [1, 2, 3, 4]) {
    const key = `addVoice${voice}Volume`;
    const v = zyn[key];
    if (typeof v !== 'number') continue;
    if (v > 0 || (voice === 1 && !zynaddsubfxXml)) zyn[key] = 1 + (clamped(v) - 1) / 60;
    else if (zynaddsubfxXml) delete zyn[key];
  }
  return { ...instrument, zynaddsubfx: zyn };
}

/** What these Buzz machines played before schema 33, whatever their knobs said. */
const BUZZ_VALUES_BEFORE_33: Record<string, Record<number, number>> = {
  MakkM3: {}, // the machine's own defaults: the host dropped every value
  JeskolaNoise: { 0: 50, 1: 500, 2: 300, 3: 2048 }, // written on every note
  CyanPhaseDTMF: { 1: 100, 2: 0 }, // written on every note
};
const BUZZ_MACHINE_OF_SYNTH: Record<string, string> = { BuzzM3: 'MakkM3', BuzzNoise: 'JeskolaNoise', BuzzDTMF: 'CyanPhaseDTMF' };

/**
 * A Buzz instrument from before schema 33 keeps its sound: three machines ignored their stored knob values, so those are
 * replaced by the ones that were played. The numbers of all other machines and of the Buzz effects (Notch, Delay,
 * CrossDelay, Panzer Delay, SLimit) stay: the host always passed the stored number to the machine unchanged, only the
 * name shown beside it was wrong. Renumbering them would change the sound.
 */
export function migrateBuzzKnobs<I extends object>(instrument: I): I {
  const { synthType, buzzmachine } = instrument as { synthType?: string; buzzmachine?: { machineType?: string } };
  const machineType = buzzmachine?.machineType ?? BUZZ_MACHINE_OF_SYNTH[synthType ?? ''];
  const played = machineType ? BUZZ_VALUES_BEFORE_33[machineType] : undefined;
  return played ? { ...instrument, buzzmachine: { ...buzzmachine, machineType, parameters: { ...played } } } : instrument;
}

/** Before schema 34 the KS0164 Release was the level lost per sample, 0.0001 at the least. In seconds, at 48 kHz. */
const ks0164ReleaseSeconds = (perSample: number): number => 1 / (Math.max(0.0001, perSample) * 48000);

/** A KS0164 from before schema 34 keeps its release time. Not repeatable: call it for older data only. */
export function migrateKs0164Release<I extends object>(instrument: I): I {
  const { synthType, parameters } = instrument as { synthType?: string; parameters?: Record<string, unknown> };
  if (synthType !== 'MAMEKS0164' || typeof parameters?.release !== 'number') return instrument;
  return { ...instrument, parameters: { ...parameters, release: ks0164ReleaseSeconds(parameters.release) } };
}

/** A 0-1 lane value of the old knob (0.0001 to 0.05 per sample, linear) on the knob of schema 34 (0.0004 to 2 s, logarithmic). */
const ks0164ReleaseTurn = (turn: number): number => Math.log(ks0164ReleaseSeconds(0.0001 + turn * 0.0499) / 0.0004) / Math.log(2 / 0.0004);

/**
 * The automation of a song from before schema 34, in any shape it was stored in (list of curves, or nested by pattern
 * and channel): every point on the KS0164 Release keeps its time. Between two points the path differs a little, the
 * travel of the knob is another. Lanes that add to or multiply the knob hold no time and stay as they are.
 */
export function migrateKs0164ReleaseLanes<T>(automation: T): T {
  if (Array.isArray(automation)) return automation.map(migrateKs0164ReleaseLanes) as T;
  if (!automation || typeof automation !== 'object') return automation;
  const curve = automation as Partial<AutomationCurve>;
  if (!Array.isArray(curve.points)) {
    return Object.fromEntries(Object.entries(automation).map(([key, inner]) => [key, migrateKs0164ReleaseLanes(inner)])) as T;
  }
  if (curve.parameter !== 'mameks0164.release' || (curve.blend ?? 'replace') !== 'replace') return automation;
  const points = curve.points.map((p) => {
    const value = ks0164ReleaseTurn(p.value);
    const bend = (h: AutomationHandle): AutomationHandle => ({ ...h, value: ks0164ReleaseTurn(Math.max(0, Math.min(1, p.value + h.value))) - value });
    return { ...p, value, ...(p.handleIn && { handleIn: bend(p.handleIn) }), ...(p.handleOut && { handleOut: bend(p.handleOut) }) };
  });
  return { ...automation, points };
}

/** Before schema 35 the VL-Tone Tempo was slowest at both ends and fastest in the middle. */
const vl1TempoTurn = (old: number): number => 1 - Math.abs(2 * old - 1);

/** A VL-Tone from before schema 35 keeps its tempo. Not repeatable: call it for older data only. */
export function migrateVl1Tempo<I extends object>(instrument: I): I {
  const { synthType, vl1 } = instrument as { synthType?: string; vl1?: { tempo?: unknown } };
  if (synthType !== 'VL1' || typeof vl1?.tempo !== 'number') return instrument;
  return { ...instrument, vl1: { ...vl1, tempo: vl1TempoTurn(vl1.tempo) } };
}

/**
 * The automation of a song from before schema 35, in any shape it was stored in: every point on the VL-Tone Tempo keeps
 * its tempo. A straight line over the old middle went up to the fastest tempo and down again, so it gets a point there.
 * Lanes that add to or multiply the knob hold no tempo and stay as they are.
 */
export function migrateVl1TempoLanes<T>(automation: T): T {
  if (Array.isArray(automation)) return automation.map(migrateVl1TempoLanes) as T;
  if (!automation || typeof automation !== 'object') return automation;
  const curve = automation as Partial<AutomationCurve>;
  if (!Array.isArray(curve.points)) {
    return Object.fromEntries(Object.entries(automation).map(([key, inner]) => [key, migrateVl1TempoLanes(inner)])) as T;
  }
  if (curve.parameter !== 'vl1.tempo' || (curve.blend ?? 'replace') !== 'replace') return automation;
  const old = curve.points;
  const points = old.flatMap((p, i) => {
    const value = vl1TempoTurn(p.value);
    const bend = (h: AutomationHandle): AutomationHandle => ({ ...h, value: vl1TempoTurn(Math.max(0, Math.min(1, p.value + h.value))) - value });
    const turned = { ...p, value, ...(p.handleIn && { handleIn: bend(p.handleIn) }), ...(p.handleOut && { handleOut: bend(p.handleOut) }) };
    const next = old[i + 1];
    if (!next || (p.value - 0.5) * (next.value - 0.5) >= 0 || (p.curveType ?? curve.interpolation ?? 'linear') !== 'linear') return [turned];
    const row = p.row + ((next.row - p.row) * (0.5 - p.value)) / (next.value - p.value);
    return [turned, { row, value: 1, ...(p.curveType && { curveType: p.curveType }) }];
  });
  return { ...automation, points };
}

/** Before schema 36 the ZSG-2 Attack was the level gained per sample, 0.0001 at the least. In seconds, at 48 kHz. */
const zsg2AttackSeconds = (perSample: number): number => 1 / (Math.max(0.0001, perSample) * 48000);
/** Its Release was the level lost per sample, but a volume ramp ended every note after 256 samples at the latest. */
const zsg2ReleaseSeconds = (perSample: number): number => zsg2AttackSeconds(Math.max(1 / 256, perSample));

/** A ZSG-2 from before schema 36 keeps its attack and release times. Not repeatable: call it for older data only. */
export function migrateZsg2Envelope<I extends object>(instrument: I): I {
  const { synthType, parameters } = instrument as { synthType?: string; parameters?: Record<string, unknown> };
  if (synthType !== 'MAMEZSG2' || !parameters) return instrument;
  const { attack, release } = parameters;
  if (typeof attack !== 'number' && typeof release !== 'number') return instrument;
  return { ...instrument, parameters: {
    ...parameters,
    ...(typeof attack === 'number' && { attack: zsg2AttackSeconds(attack) }),
    ...(typeof release === 'number' && { release: zsg2ReleaseSeconds(release) }),
  } };
}

/** A 0-1 lane value of the old linear knobs on the logarithmic knobs of schema 36 (attack from 0.0002, release from 0.0004, to 2 s). */
const zsg2Turns: Record<string, (turn: number) => number> = {
  'mamezsg2.attack': (turn) => Math.log(zsg2AttackSeconds(0.0001 + turn * 0.0999) / 0.0002) / Math.log(2 / 0.0002),
  'mamezsg2.release': (turn) => Math.log(zsg2ReleaseSeconds(0.0001 + turn * 0.0499) / 0.0004) / Math.log(2 / 0.0004),
};

/** The automation of a song from before schema 36: the ZSG-2 Attack and Release, by the rules of migrateKs0164ReleaseLanes. */
export function migrateZsg2EnvelopeLanes<T>(automation: T): T {
  if (Array.isArray(automation)) return automation.map(migrateZsg2EnvelopeLanes) as T;
  if (!automation || typeof automation !== 'object') return automation;
  const curve = automation as Partial<AutomationCurve>;
  if (!Array.isArray(curve.points)) {
    return Object.fromEntries(Object.entries(automation).map(([key, inner]) => [key, migrateZsg2EnvelopeLanes(inner)])) as T;
  }
  const turn = zsg2Turns[curve.parameter ?? ''];
  if (!turn || (curve.blend ?? 'replace') !== 'replace') return automation;
  const points = curve.points.map((p) => {
    const value = turn(p.value);
    const bend = (h: AutomationHandle): AutomationHandle => ({ ...h, value: turn(Math.max(0, Math.min(1, p.value + h.value))) - value });
    return { ...p, value, ...(p.handleIn && { handleIn: bend(p.handleIn) }), ...(p.handleOut && { handleOut: bend(p.handleOut) }) };
  });
  return { ...automation, points };
}

/** Before schema 37 the envelope knobs of the Apple Sound Chip were the level per sample, held between 0.0001 and 0.1. In seconds, at 48 kHz. */
const ascSeconds = (perSample: number): number => 1 / (Math.max(0.0001, Math.min(0.1, perSample)) * 48000);
const ASC_TIMES = ['attack', 'decay', 'release'];

/** An Apple Sound Chip from before schema 37 keeps its envelope times. Not repeatable: call it for older data only. */
export function migrateAscEnvelope<I extends object>(instrument: I): I {
  const { synthType, parameters } = instrument as { synthType?: string; parameters?: Record<string, unknown> };
  if (synthType !== 'MAMEASC' || !parameters) return instrument;
  const times = ASC_TIMES.flatMap((key) => { const old = parameters[key]; return typeof old === 'number' ? [[key, ascSeconds(old)]] : []; });
  return times.length ? { ...instrument, parameters: { ...parameters, ...Object.fromEntries(times) } } : instrument;
}

/** A 0-1 lane value of the old linear knob (0 to 1 per sample) on the logarithmic knob of schema 37 (0.0002 to 2 s). */
const ascTurn = (turn: number): number => Math.log(ascSeconds(turn) / 0.0002) / Math.log(2 / 0.0002);
/** The old knob did all its work below 0.1 and stood still above: a straight line gets points here, to keep its path. */
const ASC_KNOTS = [0.0001, 0.0003, 0.001, 0.003, 0.01, 0.03, 0.1];

/** A lane goes from this point to the next in a straight line: a step lane holds the point, a bezier lane bends. */
const drawsLine = (curve: Partial<AutomationCurve>, point: AutomationPoint): boolean =>
  curve.mode !== 'steps' && curve.mode !== 'bezier' && (point.curveType ?? curve.interpolation ?? 'linear') === 'linear';

/** The automation of a song from before schema 37: the Apple Sound Chip envelope, by the rules of migrateVl1TempoLanes. */
export function migrateAscEnvelopeLanes<T>(automation: T): T {
  if (Array.isArray(automation)) return automation.map(migrateAscEnvelopeLanes) as T;
  if (!automation || typeof automation !== 'object') return automation;
  const curve = automation as Partial<AutomationCurve>;
  if (!Array.isArray(curve.points)) {
    return Object.fromEntries(Object.entries(automation).map(([key, inner]) => [key, migrateAscEnvelopeLanes(inner)])) as T;
  }
  if (!ASC_TIMES.some((key) => curve.parameter === `mameasc.${key}`) || (curve.blend ?? 'replace') !== 'replace') return automation;
  const old = curve.points;
  const points = old.flatMap((p, i) => {
    const value = ascTurn(p.value);
    const bend = (h: AutomationHandle): AutomationHandle => ({ ...h, value: ascTurn(p.value + h.value) - value });
    const turned = { ...p, value, ...(p.handleIn && { handleIn: bend(p.handleIn) }), ...(p.handleOut && { handleOut: bend(p.handleOut) }) };
    const next = old[i + 1];
    if (!next || !drawsLine(curve, p)) return [turned];
    const between = ASC_KNOTS.filter((knot) => (knot - p.value) * (knot - next.value) < 0).map((knot) => ({
      row: p.row + ((next.row - p.row) * (knot - p.value)) / (next.value - p.value), value: ascTurn(knot), ...(p.curveType && { curveType: p.curveType }),
    }));
    return [turned, ...between.sort((a, b) => a.row - b.row)];
  });
  return { ...automation, points };
}

/**
 * A ZynAddSubFX instrument from before schema 38 keeps its sound.
 * - SUB filter stages: the engine got round(7 v) of the stored value, so the default 8 played 56 stages. That count is stored
 *   now, also where it is above the knob's 5: fewer stages are 5 to 10 dB louder.
 * - Chorus Preset: a song that was loaded played preset 0 on the effect of slot 1, whatever was stored, because the value
 *   went to the empty slot 2. An instrument with its own document (.xiz) got a Chorus with that preset there; it moves to
 *   slot 1 when that slot is known to be empty.
 * Not repeatable: call it for older data only.
 */
export function migrateZynStagesAndChorus<I extends object>(instrument: I): I {
  const { synthType, zynaddsubfx, zynaddsubfxXml, zynaddsubfxXmlPreset } = (instrument ?? {}) as {
    synthType?: string; zynaddsubfx?: Record<string, unknown>; zynaddsubfxXml?: string; zynaddsubfxXmlPreset?: string;
  };
  if (!zynaddsubfx && synthType !== 'ZynAddSubFX') return instrument;
  const document = Boolean(zynaddsubfxXml || zynaddsubfxXmlPreset);
  if (!zynaddsubfx && document) return instrument;
  const zyn: Record<string, unknown> = { ...zynaddsubfx };
  const { subNumHarmonics: stages, chorusRate, chorusWet } = zyn;
  if (typeof stages === 'number') zyn.subNumHarmonics = Math.min(127, Math.max(0, Math.round(stages * 7)));
  else if (!document) zyn.subNumHarmonics = 56; // the old default, 8
  if (typeof chorusRate === 'number' && Math.round(chorusRate * 7) !== 0) {
    if (document && typeof chorusWet === 'number' && Math.round(chorusWet * 7) === 0) zyn.chorusWet = 3 / 7; // 3 = Chorus
    else zyn.chorusRate = 0;
  }
  return { ...instrument, zynaddsubfx: zyn };
}

/**
 * The curves on the SUB filter stages of a song from before schema 38. A 0-1 value gave 7 (1 + 63 v) stages on the old knob and
 * gives 1 + 4 v now, so old curves go above the top of the lane to keep their count. Lanes that add to the knob stay.
 */
export function migrateZynStagesLanes<T>(automation: T): T {
  if (Array.isArray(automation)) return automation.map(migrateZynStagesLanes) as T;
  if (!automation || typeof automation !== 'object') return automation;
  const curve = automation as Partial<AutomationCurve>;
  if (!Array.isArray(curve.points)) {
    return Object.fromEntries(Object.entries(automation).map(([key, inner]) => [key, migrateZynStagesLanes(inner)])) as T;
  }
  if (curve.parameter !== 'knob.zynaddsubfx.subNumHarmonics' || (curve.blend ?? 'replace') !== 'replace') return automation;
  const bend = (h: AutomationHandle): AutomationHandle => ({ ...h, value: h.value * 110.25 });
  const points = curve.points.map((p) => ({
    ...p, value: (7 * (1 + 63 * p.value) - 1) / 4,
    ...(p.handleIn && { handleIn: bend(p.handleIn) }), ...(p.handleOut && { handleOut: bend(p.handleOut) }),
  }));
  return { ...automation, points };
}

/**
 * A 0-1 Rhythm value of before schema 40 that picks the same rhythm now. The old knob stored tenths and the engine reads ninths,
 * so its places 5 and 6 were both the sixth rhythm and every later place was one rhythm lower.
 */
const VL1_RHYTHM_KNOTS = [1 / 2, 13 / 18];
const vl1RhythmTurn = (old: number): number =>
  old <= VL1_RHYTHM_KNOTS[0] ? old : old >= VL1_RHYTHM_KNOTS[1] ? old - 1 / 9 : 0.5 + (old - 0.5) / 2;

/**
 * The curves on the VL-Tone Tune and Rhythm of a song from before schema 40.
 * - Tune gave 0.5 + v and gives v now, held at 1 by the engine: old curves go above the top of the lane to keep their path.
 *   Adding lanes keep their value, because the width of the knob is the same. Multiplying lanes are exact for the start value
 *   of the knob (1), where they gave 0.5 + 0.5 v.
 * - Rhythm: step lanes and straight lines keep their points, other shapes become straight lines from row to row. Lanes that add
 *   to or multiply the knob stay, as in migrateVl1TempoLanes.
 * Not repeatable: call it for older data only.
 */
export function migrateVl1RangeLanes<T>(automation: T): T {
  if (Array.isArray(automation)) return automation.map(migrateVl1RangeLanes) as T;
  if (!automation || typeof automation !== 'object') return automation;
  const curve = automation as Partial<AutomationCurve>;
  if (!Array.isArray(curve.points)) {
    return Object.fromEntries(Object.entries(automation).map(([key, inner]) => [key, migrateVl1RangeLanes(inner)])) as T;
  }
  const blend = curve.blend ?? 'replace';
  const old = curve.points;
  if (curve.parameter === 'vl1.tune' && blend !== 'add') {
    const scale = blend === 'multiply' ? 0.5 : 1;
    const bend = (h: AutomationHandle): AutomationHandle => ({ ...h, value: h.value * scale });
    return { ...automation, points: old.map((p) => ({
      ...p, value: 0.5 + p.value * scale, ...(p.handleIn && { handleIn: bend(p.handleIn) }), ...(p.handleOut && { handleOut: bend(p.handleOut) }),
    })) };
  }
  if (curve.parameter !== 'vl1.rhythm' || blend !== 'replace') return automation;
  const points = old.flatMap((p, i): AutomationPoint[] => {
    const { handleIn: _in, handleOut: _out, ...bare } = p;
    const turned = { ...bare, value: vl1RhythmTurn(p.value) };
    const next = old[i + 1];
    if (!next || curve.mode === 'steps') return [turned];
    if (drawsLine(curve, p)) {
      const between = VL1_RHYTHM_KNOTS.filter((knot) => (knot - p.value) * (knot - next.value) < 0).map((knot) => ({
        row: p.row + ((next.row - p.row) * (knot - p.value)) / (next.value - p.value), value: vl1RhythmTurn(knot), ...(p.curveType && { curveType: p.curveType }),
      }));
      return [turned, ...between.sort((a, b) => a.row - b.row)];
    }
    const rows = [{ ...turned, curveType: 'linear' as const }];
    for (let row = Math.floor(p.row) + 1; row < next.row; row++) {
      rows.push({ row, value: vl1RhythmTurn(interpolateAutomationValue([p, next], row, curve.interpolation, curve.mode)!), curveType: 'linear' });
    }
    return rows;
  });
  return { ...automation, points };
}

/**
 * Before schema 41 the VL-Tone Tune was the pitch factor, held to 0..1 by the engine. The Tune that plays the same pitch now:
 * 0.5 is normal pitch and the bottom is 100 cents below it, which is also the nearest pitch for every lower factor.
 */
const vl1TuneTurn = (factor: number): number => (factor >= 1 ? 0.5 : factor <= 0 ? 0 : Math.max(0, 0.5 + 6 * Math.log2(factor)));

/**
 * A VL-Tone from before schema 41 keeps its pitch down to a half tone below normal; what was lower goes to that bottom.
 * A macro or modulator on Tune keeps the pitch of its furthest swing. One that only pushed up did nothing, because the knob
 * ended at normal pitch, so its amount becomes 0. Not repeatable: call it for older data only.
 */
export function migrateVl1Tune<I extends object>(instrument: I): I {
  const { synthType, vl1, modulators } = (instrument ?? {}) as { synthType?: string; vl1?: { tune?: unknown }; modulators?: InstrumentModulators };
  if (synthType !== 'VL1') return instrument;
  const old = Math.min(1, typeof vl1?.tune === 'number' ? vl1.tune : 1); // 1 was the start value
  const moves = (amount: number): number => vl1TuneTurn(old + amount) - vl1TuneTurn(old);
  const routes = modulators?.routes?.map((route) => {
    if (route.parameter !== 'vl1.tune') return route;
    // An LFO swings both ways: where the way up was closed, its way down counts
    const lfo = modulators.sources.find((s) => s.id === route.sourceId)?.kind === 'lfo';
    return { ...route, amount: moves(route.amount) || (lfo && -moves(-route.amount)) || 0 };
  });
  return {
    ...instrument,
    ...(typeof vl1?.tune === 'number' && { vl1: { ...vl1, tune: vl1TuneTurn(vl1.tune) } }),
    ...(routes && { modulators: { ...modulators, routes } }),
  };
}

/** Pitch factors 25 cents apart over the new range below normal: a straight line gets points there, to keep its path within 0.1 cent. */
const VL1_TUNE_KNOTS = [100, 75, 50, 25, 0].map((cents) => 2 ** (-cents / 1200));

/**
 * The curves on the VL-Tone Tune of a song from before schema 41 keep their pitch, by the rules of migrateVl1Tune. Step lanes and
 * straight lines keep their points, other shapes become straight lines from row to row. Lanes that add to or multiply the
 * knob are exact for the start value of the knob, as in migrateVl1RangeLanes. Not repeatable: call it for older data only.
 */
export function migrateVl1TuneLanes<T>(automation: T): T {
  if (Array.isArray(automation)) return automation.map(migrateVl1TuneLanes) as T;
  if (!automation || typeof automation !== 'object') return automation;
  const curve = automation as Partial<AutomationCurve>;
  if (!Array.isArray(curve.points)) {
    return Object.fromEntries(Object.entries(automation).map(([key, inner]) => [key, migrateVl1TuneLanes(inner)])) as T;
  }
  if (curve.parameter !== 'vl1.tune') return automation;
  // Over the old start value 1 an adding lane gave 2 v and a multiplying one v; over the new one, 0.5, they give 2 v - 0.5 and v / 2.
  const adds = curve.blend === 'add';
  const turn = (v: number): number => {
    const tune = vl1TuneTurn(adds ? 2 * v : v);
    return adds ? 0.25 + tune / 2 : curve.blend === 'multiply' ? 2 * tune : tune;
  };
  const knots = adds ? VL1_TUNE_KNOTS.map((knot) => knot / 2) : VL1_TUNE_KNOTS;
  const old = curve.points;
  const points = old.flatMap((p, i): AutomationPoint[] => {
    const { handleIn: _in, handleOut: _out, ...bare } = p;
    const turned = { ...bare, value: turn(p.value) };
    const next = old[i + 1];
    if (!next || curve.mode === 'steps') return [turned];
    if (drawsLine(curve, p)) {
      const between = knots.filter((knot) => (knot - p.value) * (knot - next.value) < 0).map((knot) => ({
        row: p.row + ((next.row - p.row) * (knot - p.value)) / (next.value - p.value), value: turn(knot), ...(p.curveType && { curveType: p.curveType }),
      }));
      return [turned, ...between.sort((a, b) => a.row - b.row)];
    }
    const rows = [{ ...turned, curveType: 'linear' as const }];
    for (let row = Math.floor(p.row) + 1; row < next.row; row++) {
      rows.push({ row, value: turn(interpolateAutomationValue([p, next], row, curve.interpolation, curve.mode)!), curveType: 'linear' });
    }
    return rows;
  });
  return { ...automation, points };
}

/** What the Wavetable synth added before schema 39: a registry offset of 5 dB and an output gain of 2. */
const WAVETABLE_OLD_BOOST_DB = 5 + 20 * Math.log10(2);

/**
 * A Wavetable instrument from before schema 39 keeps its loudness: the boost and the sum of its unison voices move into the
 * stored volume. The result can lie above the knob's 0 dB; a cap would make such a song quieter. Not repeatable: call it for
 * older data only.
 */
export function migrateWavetableVolume<I extends object>(instrument: I): I {
  const { synthType, volume, wavetable } = (instrument ?? {}) as { synthType?: string; volume?: number; wavetable?: { unison?: { voices?: number } } };
  if (synthType !== 'Wavetable') return instrument;
  const voices = Math.max(1, wavetable?.unison?.voices ?? 1);
  return { ...instrument, volume: (volume ?? -12) + WAVETABLE_OLD_BOOST_DB + 10 * Math.log10(voices) };
}

/**
 * An instrument stored outside a project (preset, instrument file, clipboard, pattern library, drum pad), brought to
 * today's values. `schemaVersion` is the one stored with it; without one it dates from before schema 32, the first
 * that these places stored. Every such place goes through here, so a new instrument step is added once.
 */
export function migrateStoredInstrument<I extends object>(instrument: I, schemaVersion: number | undefined): I {
  const from = schemaVersion ?? 0;
  const zyn = from < 32 ? migrateZynVolumes(instrument) : instrument;
  const buzz = from < 33 ? migrateBuzzKnobs(zyn) : zyn;
  const ks0164 = from < 34 ? migrateKs0164Release(buzz) : buzz;
  const vl1 = from < 35 ? migrateVl1Tempo(ks0164) : ks0164;
  const zsg2 = from < 36 ? migrateZsg2Envelope(vl1) : vl1;
  const asc = from < 37 ? migrateAscEnvelope(zsg2) : zsg2;
  const stages = from < 38 ? migrateZynStagesAndChorus(asc) : asc;
  const wavetable = from < 39 ? migrateWavetableVolume(stages) : stages;
  return ownInstrument(from < 41 ? migrateVl1Tune(wavetable) : wavetable);
}

/** For places that store bare instruments: the schema travels on the stored copy. Read it with `readStampedInstrument`. */
export function stampInstrument<I extends object>(instrument: I): I & { schemaVersion: number } {
  return { ...instrument, schemaVersion: CURRENT_SCHEMA };
}

/** The instrument of a stored copy: converted when it is old, without the stamp. */
export function readStampedInstrument<I extends object>(stored: I): I {
  const { schemaVersion, ...instrument } = stored as I & { schemaVersion?: number };
  return migrateStoredInstrument(instrument as unknown as I, schemaVersion);
}

type NoteColumnPatterns = Array<{ channels: Array<{ rows: Array<Record<string, unknown> | undefined> }> }>;

/**
 * Cells saved with the fixed further note columns (note2..note4 with instrument/volume/delay of the same
 * number, schema 26 and older) become `extraNotes` (schema 27). Keyed on the old fields themselves, which it
 * removes, so it is idempotent and leaves a cell that already has `extraNotes` as it is.
 * Mutates and returns its argument.
 */
export function migrateNoteColumns<P extends NoteColumnPatterns>(patterns: P): P {
  const FIELDS = ['note', 'instrument', 'volume', 'delay'] as const;
  for (const p of patterns) for (const ch of p.channels) for (const c of ch.rows) {
    if (!c) continue;
    const extra: Array<Record<string, number>> = Array.isArray(c.extraNotes) ? (c.extraNotes as Array<Record<string, number>>) : [];
    let touched = false;
    for (const n of [2, 3, 4]) {
      const col: Record<string, number> = {};
      for (const f of FIELDS) {
        const key = `${f}${n}`;
        if (key in c) {
          const v = c[key];
          if (typeof v === 'number') col[f] = v;
          delete c[key];
          touched = true;
        }
      }
      if (Object.keys(col).length > 0) { while (extra.length < n - 1) extra.push({}); extra[n - 2] = { ...extra[n - 2], ...col }; }
    }
    if (touched && extra.length > 0) c.extraNotes = extra;
  }
  return patterns;
}
