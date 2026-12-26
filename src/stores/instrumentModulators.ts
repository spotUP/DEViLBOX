/**
 * Edits of an instrument's macros, modulators and routes. The instrument itself holds them (saved, copied and deleted
 * with it); these write only that part, so no synth is rebuilt and no knob changes. Each edit is one undo step.
 * Reaches the store through storeAccess: parameterRouter and useTrackerStore import this, and the store imports them.
 * `gesture`: any text that stays the same for one drag, so the whole drag is one step.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import {
  DEFAULT_MODULATORS, MACRO_PREFIX, type InstrumentModulators, type MacroSource, type ModulatorSource,
} from '@typedefs/instrument/modulators';
import { useHistoryStore } from './useHistoryStore';
import { getInstrumentStoreRefOrNull } from './storeAccess';

const between = (low: number, high: number, v: number): number => Math.max(low, Math.min(high, v));

/** What an instrument has, or four empty macros. */
export const modulatorsOf = (instrument: Pick<InstrumentConfig, 'modulators'> | undefined): InstrumentModulators =>
  instrument?.modulators ?? DEFAULT_MODULATORS;

const find = (id: number): InstrumentConfig | undefined => getInstrumentStoreRefOrNull()?.getState().instruments.find((i) => i.id === id);

export function writeModulators(id: number, modulators: InstrumentModulators | undefined): void {
  const store = getInstrumentStoreRefOrNull();
  store?.setState({
    instruments: store.getState().instruments.map((x) => {
      if (x.id !== id) return x;
      const { modulators: _old, ...rest } = x;
      return modulators ? { ...rest, modulators } : rest;
    }),
  });
}

function edit(id: number, description: string, change: (m: InstrumentModulators) => InstrumentModulators, gesture?: string): void {
  const instrument = find(id);
  if (!instrument) return;
  const before = instrument.modulators;
  const current = modulatorsOf(instrument);
  const after = change(current);
  if (after === current) return;
  writeModulators(id, after);
  useHistoryStore.getState().pushModulatorsAction(
    description, { instrumentId: id, before, after }, gesture === undefined ? undefined : `modulators:${id}:${description}:${gesture}`,
  );
}

const withMacro = (m: InstrumentModulators, macroId: string, change: Partial<Pick<MacroSource, 'name' | 'value'>>): InstrumentModulators =>
  m.sources.some((s) => s.id === macroId && s.kind === 'macro')
    ? { ...m, sources: m.sources.map((s) => (s.id === macroId && s.kind === 'macro' ? { ...s, ...change } : s)) }
    : m;

/** Turn a macro, 0..1. */
export function setMacroValue(id: number, macroId: string, value: number, gesture?: string): void {
  if (!Number.isFinite(value)) return;
  edit(id, 'Turn Macro', (m) => withMacro(m, macroId, { value: between(0, 1, value) }), gesture === undefined ? undefined : `${macroId}:${gesture}`);
}

/** A controller turns `macro.<id>`: like every other knob a controller turns, no undo step. */
export function turnMacroParameter(id: number, parameter: string, value: number): void {
  const instrument = find(id);
  if (!instrument || !Number.isFinite(value)) return;
  const current = modulatorsOf(instrument);
  const after = withMacro(current, parameter.slice(MACRO_PREFIX.length), { value: between(0, 1, value) });
  if (after !== current) writeModulators(id, after);
}

export function renameModulationSource(id: number, sourceId: string, name: string): void {
  edit(id, 'Rename Modulator', (m) => ({ ...m, sources: m.sources.map((s) => (s.id === sourceId ? { ...s, name } : s)) }));
}

/** What a new modulator of each kind starts as. */
const NEW_MODULATOR = {
  lfo: { kind: 'lfo', name: 'LFO', shape: 'sine', sync: '1/4', rateHz: 2 },
  envelope: { kind: 'envelope', name: 'Envelope', attackMs: 5, decayMs: 300 },
  steps: { kind: 'steps', name: 'Steps', steps: [1, 0, 0.5, 0, 1, 0, 0.5, 0], sync: '1/16', rateHz: 8 },
} as const;

/** Add a modulator and get its id back; null when the instrument is gone. */
export function addModulator(id: number, kind: ModulatorSource['kind']): string | null {
  if (!find(id)) return null;
  let sourceId = '';
  edit(id, 'Add Modulator', (m) => {
    const count = m.sources.filter((s) => s.kind === kind).length;
    let n = count + 1;
    while (m.sources.some((s) => s.id === `${kind}${n}`)) n++;
    sourceId = `${kind}${n}`;
    const source = { ...structuredClone(NEW_MODULATOR[kind]), id: sourceId, name: `${NEW_MODULATOR[kind].name} ${n}` } as ModulatorSource;
    return { ...m, sources: [...m.sources, source] };
  });
  return sourceId;
}

type ModulatorChange = { [K in ModulatorSource['kind']]: Partial<Omit<Extract<ModulatorSource, { kind: K }>, 'id' | 'kind'>> };

/** Change settings of a modulator; `kind` says which settings there are and must be the modulator's own. */
export function updateModulator<K extends ModulatorSource['kind']>(
  id: number, sourceId: string, kind: K, change: ModulatorChange[K], gesture?: string,
): void {
  edit(id, 'Change Modulator', (m) => (m.sources.some((s) => s.id === sourceId && s.kind === kind)
    ? { ...m, sources: m.sources.map((s) => (s.id === sourceId ? { ...s, ...change } as typeof s : s)) }
    : m), gesture === undefined ? undefined : `${sourceId}:${gesture}`);
}

/** Remove a modulator with its routes. Macros stay: every instrument has four. */
export function removeModulator(id: number, sourceId: string): void {
  edit(id, 'Remove Modulator', (m) => (m.sources.some((s) => s.id === sourceId && s.kind !== 'macro')
    ? { sources: m.sources.filter((s) => s.id !== sourceId), routes: m.routes.filter((r) => r.sourceId !== sourceId) }
    : m));
}

/** Let a source move a knob by `amount` of its travel (-1..1): a new route, or a new amount on the one that is there. */
export function setModulationRoute(id: number, sourceId: string, parameter: string, amount: number, gesture?: string): void {
  if (!Number.isFinite(amount)) return;
  edit(id, 'Set Modulation Amount', (m) => {
    const source = m.sources.find((s) => s.id === sourceId);
    // A macro may not move a macro: that could go round in circles.
    if (!source || (source.kind === 'macro' && parameter.startsWith(MACRO_PREFIX))) return m;
    const route = { sourceId, parameter, amount: between(-1, 1, amount) };
    const at = m.routes.findIndex((r) => r.sourceId === sourceId && r.parameter === parameter);
    return { ...m, routes: at < 0 ? [...m.routes, route] : m.routes.map((r, i) => (i === at ? route : r)) };
  }, gesture === undefined ? undefined : `${sourceId}:${parameter}:${gesture}`);
}

export function removeModulationRoute(id: number, sourceId: string, parameter: string): void {
  edit(id, 'Remove Modulation', (m) => (m.routes.some((r) => r.sourceId === sourceId && r.parameter === parameter)
    ? { ...m, routes: m.routes.filter((r) => r.sourceId !== sourceId || r.parameter !== parameter) }
    : m));
}
