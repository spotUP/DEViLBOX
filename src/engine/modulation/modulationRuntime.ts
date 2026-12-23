/**
 * Keeps sounding instruments at their modulated values: after every edit of an instrument, at every note, and every
 * 20 ms while a modulator runs (playing or stopped). The instrument store starts it and passes in the store, the engine
 * and the way to the synth; importing them here would put this file in the store's import cycle.
 * shortcut: timer steps of 20 ms, so a fast envelope opens up to 20 ms late; schedule on the audio clock if it is heard.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import { isWholeSongSynth } from '../wholeSongSynths';
import {
  alignModulationToSong, forgetInstrument, keepOnlyInstances, modulationChanges, modulationLinks,
} from './modulationState';

export const MODULATION_TICK_MS = 20;

interface InstrumentList { instruments: InstrumentConfig[] }

export interface ModulationHost {
  store: { getState(): InstrumentList; subscribe(listener: (state: InstrumentList, prev: InstrumentList) => void): () => void };
  engine(): { instancesOf(instrumentId: number): readonly unknown[]; getInstrumentSynthType(instrumentId: number): string | undefined };
  send(instance: object, instrument: InstrumentConfig, values: Array<[string, number]>): void;
  knobOf(parameter: string, config: InstrumentConfig): number | null;
}

let host: ModulationHost | null = null;
let unfollow: (() => void) | null = null;
const instrumentsNow = (): InstrumentConfig[] => host?.store.getState().instruments ?? [];
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

const isModulated = (i: InstrumentConfig): boolean => !!i.modulators?.routes.length;
/** A route from a modulator keeps moving by itself; a macro only moves when somebody turns it. */
const runs = (i: InstrumentConfig): boolean =>
  !!i.modulators?.routes.some((r) => i.modulators!.sources.some((s) => s.id === r.sourceId && s.kind !== 'macro'));

function refreshInstrument(instrument: InstrumentConfig): void {
  if (!host) return;
  const engine = host.engine();
  const alive = engine.instancesOf(instrument.id);
  keepOnlyInstances(instrument.id, alive);
  for (const instance of alive) {
    if (typeof instance !== 'object' || instance === null) continue;
    // A whole-song replayer plays every channel through one instance: nothing of one instrument may reach it.
    if (isWholeSongSynth(engine.getInstrumentSynthType(instrument.id))) continue;
    const values = modulationChanges(instance, instrument.id, instrument);
    if (values.length) host.send(instance, instrument, values);
  }
}

function refresh(instrumentId: number): void {
  const instrument = instrumentsNow().find((i) => i.id === instrumentId);
  if (instrument) refreshInstrument(instrument);
}

function tick(): void {
  for (const instrument of instrumentsNow()) if (runs(instrument)) refreshInstrument(instrument);
  for (const listener of listeners) listener();
}

function follow(instruments: InstrumentConfig[], previous: InstrumentConfig[]): void {
  const before = modulationLinks.instruments;
  const now = new Set(instruments.filter(isModulated).map((i) => i.id));
  if (before.size === 0 && now.size === 0) return;
  modulationLinks.instruments = now;
  for (const instrument of instruments) {
    if (!now.has(instrument.id) && !before.has(instrument.id)) continue;
    if (!previous.includes(instrument)) refreshInstrument(instrument);
  }
  for (const id of before) if (!now.has(id)) forgetInstrument(id);
  const running = instruments.some(runs);
  if (running && timer === null) timer = setInterval(tick, MODULATION_TICK_MS);
  if (!running && timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  for (const listener of listeners) listener();
}

/** The instrument store calls this when it is made; a store made anew (hot reload) takes the place of the old one. */
export function startModulation(newHost: ModulationHost): void {
  unfollow?.();
  host = newHost;
  modulationLinks.refresh = refresh;
  modulationLinks.knobOf = newHost.knobOf;
  unfollow = newHost.store.subscribe((state, prev) => {
    if (state.instruments !== prev.instruments) follow(state.instruments, prev.instruments);
  });
}

/** After a stop or jump, once the lanes are gone. */
export function refreshModulation(): void {
  for (const id of modulationLinks.instruments) refresh(id);
}

/** Playback starts here. shortcut: counts the song in rows of this length; an earlier tempo change moves the phase. */
export function startModulationAt(songSeconds: number, time: number): void {
  for (const { id, modulators } of instrumentsNow()) {
    if (modulators && modulationLinks.instruments.has(id)) alignModulationToSong(id, modulators, songSeconds, time);
  }
}

/** Called after every tick and every edit that may move a bar under a knob. */
export function subscribeModulation(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
