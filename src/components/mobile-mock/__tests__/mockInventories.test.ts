import { describe, expect, it } from 'vitest';
import { DB303_CONTROLS, db303Section, elementsControlCount } from '../mockInventories';

describe('mock control inventories', () => {
  it('lists the 75 controls of the DB303 panel, each once', () => {
    expect(DB303_CONTROLS).toHaveLength(75);
    expect(new Set(DB303_CONTROLS.map((c) => c.id)).size).toBe(75);
    expect((['header', 'classic', 'oscillator', 'mojo', 'lfo', 'devilFish', 'effects'] as const).map((s) => db303Section(s).length))
      .toEqual([3, 9, 6, 17, 8, 17, 15]);
  });

  it('lists the 50 controls of the Elements panel', () => {
    expect(elementsControlCount()).toBe(50);
  });
});
