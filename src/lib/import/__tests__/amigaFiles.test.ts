import { describe, expect, it } from 'vitest';
import { isAmigaFile } from '../amigaFormats';

describe('isAmigaFile', () => {
  // UADE plays Amiga music only, so its own formats open at C-3 like the rest (owner, 2026-12-23).
  it.each(['combat.mso', 'mso.combat', 'skyfox2.cus', 'cust.amanzing', 'curious thoughts.synmod', 'silkworm.vss', 'crash and burn.dz'])(
    '%s is an Amiga song', (name) => expect(isAmigaFile(name)).toBe(true));

  it.each(['battleships.rho', 'rhst.goldrunner', 'agi.kq3', 'chiptracker.cba', 'tune.sqt', 'BeRo - popcorn.t0ast', 'x.pt3'])(
    '%s is from another machine', (name) => expect(isAmigaFile(name)).toBe(false));
});
