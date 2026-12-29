/**
 * useModule.tsx - what the editors of the drawn effect units share (Clouds, Warps, the lemus effects): typed access to the
 * parameters, the momentary press, presets and the two views (drawn panel, knobs).
 */
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EffectPageBareContext } from '../effectPageChrome';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import type { MutableParam } from '@constants/cloudsWarps';
import { getParam, type VisualEffectEditorProps } from './shared';

export const MODULE_COLOR = 'var(--color-accent)';
/** Longer than one store write to the engine, so the module sees the press and the release. */
const PRESS_MS = 80;

/** A 19 inch unit drawn narrower than this has knobs and legends too small to use (owner 2026-12-29: "A: knobs"). */
export const RACK_PANEL_MIN_PX = 480;

const percent = (v: number) => `${Math.round(v * 100)}%`;

type Preset<K extends string> = { name: string; params: Partial<Record<K, number>> };

export function useModule<K extends string>(props: VisualEffectEditorProps, prefix: string, params: readonly MutableParam<K>[], presets: Preset<K>[],
  /** The panel is a rack unit: in a place narrower than RACK_PANEL_MIN_PX the editor (`frame` on its card) opens on the knobs. */
  rack = false) {
  const latest = useRef(props);
  useEffect(() => { latest.current = props; });
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);
  /** The phone's effect page: the unit's name is in the page's top row, and the view is chosen by two finger-high buttons. */
  const bare = useContext(EffectPageBareContext);
  /** What the user chose; until then the room decides. The phone's page scrolls the panel instead, so it opens on it. */
  const [chosen, setPlate] = useState<boolean | null>(null);
  const frame = useRef<HTMLElement>(null);
  const measured = rack && !bare;
  const [narrow, setNarrow] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!measured || !el) return;
    // Width 0: not laid out (hidden), which says nothing about the room.
    const measure = () => setNarrow((was) => (el.clientWidth > 0 ? el.clientWidth < RACK_PANEL_MIN_PX : was ?? false));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measured]);
  // Not measured yet counts as narrow: the panel is a wasm that must not load only to be put away.
  const plate = chosen ?? (!measured || narrow === false);

  const find = (key: K) => params.find((p) => p.key === key)!;
  const get = (key: K) => getParam(props.effect, key, find(key).def);
  const set = (key: K, value: number) => latest.current.onUpdateParameter(key, value);
  const setMany = (values: Record<string, number>) => {
    const { onUpdateParameters, onUpdateParameter } = latest.current;
    if (onUpdateParameters) onUpdateParameters(values);
    else for (const [key, value] of Object.entries(values)) onUpdateParameter(key, value);
  };
  /** Press now, release a moment later. `also` goes out with the press. */
  const pulse = (key: K, also: Record<string, number> = {}) => {
    setMany({ ...also, [key]: 1 });
    const timer = setTimeout(() => { timers.current.delete(timer); set(key, 0); }, PRESS_MS);
    timers.current.add(timer);
  };
  const applyPreset = (name: string) => {
    const preset = presets.find((x) => x.name === name);
    if (preset) setMany({ ...Object.fromEntries(params.map((p) => [p.key, p.def])), ...preset.params } as Record<string, number>);
  };

  const knob = (key: K, format: (v: number) => string = percent, label?: string) => {
    const p = find(key);
    return (
      <Knob key={key} value={get(key)} min={p.min} max={p.max} defaultValue={p.def} label={label ?? p.label} color={MODULE_COLOR}
        paramKey={`${prefix}.${key}`} formatValue={format} onChange={(v) => set(key, p.step ? Math.round(v) : v)} />
    );
  };
  const select = (key: K, labels: readonly string[]) => (
    <label className="text-[10px] text-text-secondary">{find(key).label}
      <CustomSelect value={String(Math.round(get(key)))} options={labels.map((label, i) => ({ value: String(i), label }))}
        onChange={(v) => set(key, Number(v))} />
    </label>
  );
  const presetSelect = (
    <label className="text-[10px] text-text-secondary">Preset
      <CustomSelect value="" placeholder="Load preset" options={presets.map((x) => ({ value: x.name, label: x.name }))} onChange={applyPreset} />
    </label>
  );
  const viewButton = bare ? (
    <div data-fx-view-switch="" role="group" aria-label="View" className="flex w-full">
      <Button size="sm" aria-pressed={plate} onClick={() => setPlate(true)} className={`h-11 flex-1 justify-center rounded-r-none ${plate ? 'btn-selected' : ''}`}>Front panel</Button>
      <Button size="sm" aria-pressed={!plate} onClick={() => setPlate(false)} className={`h-11 flex-1 justify-center rounded-l-none border-l-0 ${plate ? '' : 'btn-selected'}`}>Knobs</Button>
    </div>
  ) : <Button size="sm" onClick={() => setPlate(!plate)}>{plate ? 'Show Knobs' : 'Show Faceplate'}</Button>;
  return { get, set, pulse, knob, select, presetSelect, viewButton, plate, bare, frame };
}
