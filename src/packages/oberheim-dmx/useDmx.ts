/** useDmx.ts - what both views of a DMX read and write: its values, its running machine (display, ROM files), its buttons. */
import type React from 'react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { getToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { dmxValues } from './machine';
import { DMX_AT_REST, type DmxStatus, type OberheimDmxSynth } from './OberheimDmxSynth';

/** The values with every write of this frame in them, and a setter that hands the whole config on (docs/CONTROL_PATTERNS.md). */
export function useDmxValues(config: Partial<PackageConfig> | undefined, onChange: (config: PackageConfig) => void): { values: number[]; set: (index: number, value: number) => void } {
  const values = dmxValues(config?.params);
  const latest = useRef<PackageConfig>({ ...config, params: values });
  useEffect(() => { latest.current = { ...config, params: dmxValues(config?.params) }; }, [config]);
  const set = useCallback((index: number, value: number) => {
    const params = [...latest.current.params];
    params[index] = value;
    latest.current = { ...latest.current, params };
    onChange(latest.current);
  }, [onChange]);
  return { values, set };
}

type Machine = Pick<OberheimDmxSynth, 'status' | 'subscribe' | 'setRow'>;

/**
 * The one machine of the instrument. An open view makes it, so that the display shows before the first note.
 * `press` holds a front button, a footswitch or a trigger input down at once, past the store: `down` are the rows held here.
 */
export function useDmxMachine(instrumentId: number | undefined): { status: DmxStatus; down: ReadonlySet<number>; press: (index: number, on: boolean) => void } {
  const [machine, setMachine] = useState<Machine | null>(null);
  const [down, setDown] = useState<ReadonlySet<number>>(new Set());
  const held = useRef<{ machine: Machine | null; rows: Set<number> }>({ machine: null, rows: new Set() });

  useEffect(() => {
    if (instrumentId === undefined) return undefined;
    // Asked for again now and then: a reload of the song or of the audio context makes a new one
    const bind = () => {
      const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
      if (!instrument) return;
      // No engine without an audio context (tests, audio not yet unlocked)
      try { setMachine(getToneEngine().getInstrument(instrumentId, instrument) as unknown as Machine | null); } catch { /* comes later */ }
    };
    bind();
    const timer = window.setInterval(bind, 1000);
    return () => { window.clearInterval(timer); };
  }, [instrumentId]);

  useEffect(() => {
    const now = held.current;
    now.machine = machine;
    // A view that closes lets go of what it holds
    return () => { for (const row of now.rows) machine?.setRow(row, 0); now.rows.clear(); };
  }, [machine]);

  const press = useCallback((index: number, on: boolean) => {
    const { machine: to, rows } = held.current;
    if (rows.has(index) === on) return;
    if (on) rows.add(index); else rows.delete(index);
    to?.setRow(index, on ? 1 : 0);
    setDown(new Set(rows));
  }, []);

  const subscribe = useCallback((changed: () => void) => machine?.subscribe?.(changed) ?? (() => undefined), [machine]);
  const status = useSyncExternalStore(subscribe, () => machine?.status ?? DMX_AT_REST);
  return { status, down, press };
}

/** Handlers of a button that is down for as long as pointer or key hold it */
export const holdHandlers = (press: (on: boolean) => void) => ({
  onPointerDown: (e: React.PointerEvent) => {
    if (e.button > 0) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer has no capture */ }
    press(true);
  },
  onPointerUp: () => press(false),
  onPointerCancel: () => press(false),
  onLostPointerCapture: () => press(false),
  onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(true); } },
  onKeyUp: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(false); } },
  onBlur: () => press(false),
});
