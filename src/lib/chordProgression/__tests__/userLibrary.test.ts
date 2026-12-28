import { beforeEach, describe, expect, it } from 'vitest';
import {
  USER_PROGRESSIONS_KEY, deleteUserProgression, loadUserProgressions, saveUserProgression,
} from '../userLibrary';
import type { Progression } from '../theory';

const prog: Progression = { keyRoot: 2, scale: 'dorian', slots: [{ degree: 1, chordType: 'Minor 7th', rows: 16, inversion: 1 }] };

describe('user progression library', () => {
  beforeEach(() => localStorage.clear());

  it('saves, loads, replaces by name and deletes', () => {
    expect(loadUserProgressions()).toEqual([]);
    const a = saveUserProgression('  Groove  ', prog, { kind: 'retrigger', everyRows: 4 });
    expect(a?.name).toBe('Groove');
    expect(loadUserProgressions()).toEqual([a]);
    const b = saveUserProgression('Groove', { ...prog, keyRoot: 5 });
    expect(b?.id).toBe(a?.id);
    expect(loadUserProgressions()).toHaveLength(1);
    expect(loadUserProgressions()[0].progression.keyRoot).toBe(5);
    saveUserProgression('Other', prog);
    expect(deleteUserProgression(a?.id ?? '')).toBe(true);
    expect(loadUserProgressions().map((u) => u.name)).toEqual(['Other']);
    expect(JSON.parse(localStorage.getItem(USER_PROGRESSIONS_KEY) ?? '{}').version).toBe(1);
  });

  it('unreadable or wrong-version storage loads as empty', () => {
    localStorage.setItem(USER_PROGRESSIONS_KEY, '{not json');
    expect(loadUserProgressions()).toEqual([]);
    localStorage.setItem(USER_PROGRESSIONS_KEY, JSON.stringify({ version: 2, items: [] }));
    expect(loadUserProgressions()).toEqual([]);
    expect(saveUserProgression('   ', prog)).toBeNull();
  });
});
