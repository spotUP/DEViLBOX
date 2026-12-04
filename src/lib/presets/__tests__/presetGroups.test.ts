import { describe, it, expect } from 'vitest';
import { groupPresets, countPresets, presetGroupPath, presetGroupToSelectOptions } from '../presetGroups';

interface P { name: string; category?: string; subcategory?: string }
const key = (p: P) => ({ category: p.category, subcategory: p.subcategory });

describe('groupPresets', () => {
  const presets: P[] = [
    { name: 'Loose' },
    { name: 'Sub Bass', category: 'Factory', subcategory: 'Bass' },
    { name: 'Warm Pad', category: 'Factory', subcategory: 'Pads' },
    { name: 'Acid', category: 'Factory', subcategory: 'Bass' },
    { name: 'Lundh Lead', category: 'Lukas Lundh' },
  ];

  it('keeps uncategorised presets loose and nests category > subcategory in first-seen order', () => {
    const tree = groupPresets(presets, key);
    expect(tree.items.map(p => p.name)).toEqual(['Loose']);
    expect(tree.groups.map(g => g.label)).toEqual(['Factory', 'Lukas Lundh']);
    expect(tree.groups[0].groups.map(g => g.label)).toEqual(['Bass', 'Pads']);
    expect(tree.groups[0].groups[0].items.map(p => p.name)).toEqual(['Sub Bass', 'Acid']);
    expect(countPresets(tree)).toBe(5);
  });

  it('folds a single category so its subcategories become the top level', () => {
    const tree = groupPresets(presets.filter(p => p.category === 'Factory'), key);
    expect(tree.items).toEqual([]);
    expect(tree.groups.map(g => g.label)).toEqual(['Bass', 'Pads']);
  });

  it('finds the group path of a preset', () => {
    const tree = groupPresets(presets, key);
    expect(presetGroupPath(tree, p => p.name === 'Warm Pad')).toEqual(['Factory', 'Pads']);
    expect(presetGroupPath(tree, p => p.name === 'Loose')).toEqual([]);
    expect(presetGroupPath(tree, p => p.name === 'Missing')).toBeUndefined();
  });

  it('builds nested select options', () => {
    const opts = presetGroupToSelectOptions(groupPresets(presets, key), p => ({ value: p.name, label: p.name }));
    expect(opts[0]).toEqual({ value: 'Loose', label: 'Loose' });
    expect(opts[1]).toEqual({
      label: 'Factory',
      options: [
        { label: 'Bass', options: [{ value: 'Sub Bass', label: 'Sub Bass' }, { value: 'Acid', label: 'Acid' }] },
        { label: 'Pads', options: [{ value: 'Warm Pad', label: 'Warm Pad' }] },
      ],
    });
  });
});
