/**
 * Store glue for the tracker's per-instrument colours (resolver: stores/instrumentCategoryColors).
 * One table, id -> [text, digits], read by the pattern grid workers and the DOM surfaces.
 */
import type { CSSProperties } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useInstrumentTypeStore } from '@stores/useInstrumentTypeStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useThemeStore, type Theme } from '@stores/useThemeStore';
import { themeSnapshot } from '@stores/formatTheme';
import { instrumentColor, synthTypeColor, type ColourPair } from '@stores/instrumentCategoryColors';
import type { ThemeSnapshot } from '@engine/renderer/worker-types';
import type { SynthType } from '@typedefs/instrument';

export type InstrumentColorTable = Record<number, ColourPair>;

/** Every coloured instrument's pair in `theme`; undefined when the setting is off. */
export function instrumentColorTable(theme: Theme): InstrumentColorTable | undefined {
  const { instrumentColors, instrumentColorMode } = useSettingsStore.getState();
  if (!instrumentColors) return undefined;
  const results = useInstrumentTypeStore.getState().results;
  const table: InstrumentColorTable = {};
  for (const inst of useInstrumentStore.getState().instruments) {
    // results is a Map in the app; tests mock the store with a plain object
    table[inst.id] = instrumentColor(inst, theme, results instanceof Map ? results.get(inst.id)?.instrumentType : undefined, instrumentColorMode);
  }
  return table;
}

/** The grid workers' theme with the instrument colours in it. */
export const gridThemeSnapshot = (theme: Theme): ThemeSnapshot => ({ ...themeSnapshot(theme), instrumentColors: instrumentColorTable(theme) });

/** Changes exactly when the colour table can change (not on knob moves), for effect deps. */
export function useInstrumentColorsKey(): string {
  const on = useSettingsStore((s) => `${s.instrumentColors}:${s.instrumentColorMode}`);
  const instruments = useInstrumentStore((s) => s.instruments.map((i) => `${i.id}:${i.color ?? ''}:${i.manualInstrumentType ?? ''}:${i.synthType}`).join('|'));
  const types = useInstrumentTypeStore((s) => (s.results instanceof Map ? [...s.results].map(([id, r]) => `${id}:${r.instrumentType}`).join('|') : ''));
  const theme = useThemeStore((s) => { const c = s.getCurrentTheme().colors; return [c.trackerRowEven, c.trackerRowOdd, c.trackerRowHighlight, c.trackerRowCurrent, c.trackerCursorBg, c.accent, c.accentGlow, c.trackerNote, c.textSecondary].join(); });
  return `${on}/${theme}/${instruments}/${types}`;
}

/** The colour table for DOM surfaces; empty when the setting is off. */
export function useInstrumentColorTable(): InstrumentColorTable {
  useInstrumentColorsKey();
  return instrumentColorTable(useThemeStore.getState().getCurrentTheme()) ?? {};
}

/** A synth type's NKS category colour for the synth browser. */
export function useSynthTypeColor(): (type: SynthType) => string {
  useThemeStore((s) => { const c = s.getCurrentTheme().colors; return [c.bgSecondary, c.bgTertiary, c.textSecondary, c.accent, c.accentGlow].join(); });
  return (type) => synthTypeColor(type, useThemeStore.getState().getCurrentTheme());
}

/** A synth browser card tinted with the synth's colour. Opaque; inline, so it also wins over the silver themes' metal image. */
export function synthCardStyle(color: string): CSSProperties {
  const tint = (percent: number, base: string): string => `color-mix(in srgb, ${color} ${percent}%, var(${base}))`;
  return {
    backgroundImage: `linear-gradient(to bottom right, ${tint(28, '--color-bg-secondary')}, ${tint(8, '--color-bg-secondary')})`,
    borderColor: tint(45, '--color-border'),
  };
}
