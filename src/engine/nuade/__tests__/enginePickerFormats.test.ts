/**
 * ENGINE-CHOICE-NON-NUADE: the engine picker list keeps every nuade row and adds our uadeFallback formats with the
 * choices Our Engine / UADE; every uadeFallback key outside the nuade table is either listed or excluded with a reason.
 */
import { describe, it, expect } from 'vitest';
import { FORMAT_REGISTRY } from '@lib/import/formatRegistryData';
import { NUADE_FORMAT_LIST } from '../nuadeFormats';
import { ENGINE_PICKER_FORMATS, NO_ENGINE_CHOICE, enginePickerRowsByPrefKey, ownEngineRowForFile } from '../enginePickerFormats';
import { engineOptionsFor } from '../nuadeSelectOptions';

describe('engine picker list', () => {
  it('keeps every nuade row', () => {
    for (const f of NUADE_FORMAT_LIST) expect(ENGINE_PICKER_FORMATS).toContain(f);
  });

  it('adds our formats under unique ids', () => {
    const ids = ENGINE_PICKER_FORMATS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ENGINE_PICKER_FORMATS.filter((f) => f.role === 'own').map((f) => f.prefKey).sort()).toEqual([
      'digi', 'iceTracker', 'jochenHippelST', 'kris', 'mod', 'sidmon1', 'steveTurner', 'tfmx', 'thePlayer40', 'xTracker',
    ]);
  });

  it('lists TFMX with Our Engine and UADE only', () => {
    const [row] = enginePickerRowsByPrefKey('tfmx');
    expect(row?.role).toBe('own');
    expect(engineOptionsFor(row!).map((o) => o.label)).toEqual(['Our Engine', 'UADE']);
    expect(ownEngineRowForFile('mdat.hbtitle')).toBe(row);
  });

  it('accounts for every uadeFallback key outside the nuade table', () => {
    const nuade = new Set(NUADE_FORMAT_LIST.map((f) => f.prefKey as string));
    for (const f of FORMAT_REGISTRY) {
      if (!f.uadeFallback || !f.prefKey || nuade.has(f.prefKey)) continue;
      const listed = enginePickerRowsByPrefKey(f.prefKey).length > 0;
      expect(listed !== f.prefKey in NO_ENGINE_CHOICE, f.prefKey).toBe(true);
    }
  });
});
