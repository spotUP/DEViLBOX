/**
 * presetGroups - the one category > subcategory grouping every preset dropdown uses.
 * Components filter first (search keeps matching across levels), then group, then render.
 */
import type { SelectOption, SelectOptions } from '@components/common/CustomSelect';

export interface PresetGroupKey {
  category?: string;
  subcategory?: string;
}

/** A preset list an editor brings itself, for sounds that are more than a config to spread into the instrument. */
export interface PresetBank {
  presets: readonly { name: string; group: string }[];
  /** Loaded preset; '' when none matches, undefined to go by the instrument's name. */
  current?: string;
  /** Loads the preset; false when nothing was changed. */
  onSelect: (name: string) => boolean;
}

/** A level of the tree: presets loose at this level, then its child groups (first-seen order). */
export interface PresetGroup<T> {
  label: string;
  items: T[];
  groups: PresetGroup<T>[];
}

function childGroup<T>(parent: PresetGroup<T>, label: string): PresetGroup<T> {
  let g = parent.groups.find(x => x.label === label);
  if (!g) {
    g = { label, items: [], groups: [] };
    parent.groups.push(g);
  }
  return g;
}

/** A level holding a single group and nothing loose is folded into its parent: no one-entry submenus. */
function fold<T>(g: PresetGroup<T>): PresetGroup<T> {
  const groups = g.groups.map(fold);
  if (groups.length === 1 && g.items.length === 0) return { label: g.label, items: groups[0].items, groups: groups[0].groups };
  return { label: g.label, items: g.items, groups };
}

/** Group presets by category > subcategory. Presets without a category stay loose at the root, as before. */
export function groupPresets<T>(presets: readonly T[], keyOf: (p: T) => PresetGroupKey | undefined): PresetGroup<T> {
  const root: PresetGroup<T> = { label: '', items: [], groups: [] };
  for (const p of presets) {
    const key = keyOf(p);
    if (!key?.category) {
      root.items.push(p);
      continue;
    }
    const cat = childGroup(root, key.category);
    (key.subcategory ? childGroup(cat, key.subcategory) : cat).items.push(p);
  }
  return fold(root);
}

/** Total presets in a group, all levels. */
export function countPresets<T>(g: PresetGroup<T>): number {
  return g.items.length + g.groups.reduce((n, c) => n + countPresets(c), 0);
}

/** Labels of the groups leading to the first preset matching `match` (empty when loose at the root). */
export function presetGroupPath<T>(g: PresetGroup<T>, match: (p: T) => boolean): string[] | undefined {
  if (g.items.some(match)) return [];
  for (const c of g.groups) {
    const sub = presetGroupPath(c, match);
    if (sub) return [c.label, ...sub];
  }
  return undefined;
}

/** The tree as CustomSelect options: loose presets first, then one submenu per group. */
export function presetGroupToSelectOptions<T>(g: PresetGroup<T>, toOption: (p: T) => SelectOption): SelectOptions {
  return [
    ...g.items.map(toOption),
    ...g.groups.map(c => ({ label: c.label, options: presetGroupToSelectOptions(c, toOption) })),
  ];
}
