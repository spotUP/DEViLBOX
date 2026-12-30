/**
 * Space Laser, Synare and the Dub Siren laid their cards in a fixed grid of four (two) columns, whatever the
 * width: on a 390 px phone a card was 90 px wide, its knobs lay over each other and its buttons ran out of it.
 * The grids take their count from the panel's own width: one column on a phone, the old count where there is room.
 * The option buttons showed raw values in capitals by a class ("EXP", "W", "LOWPASS"); they are words now.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (name: string) => readFileSync(join(process.cwd(), 'src/components/instruments/controls', `${name}.tsx`), 'utf-8');
const grids = (text: string) => [...text.matchAll(/data-card-grid="" className="[^"]*" style=\{panelCols\((\d), (\d+), [\d.]+\)\}/g)].map((m) => [Number(m[1]), Number(m[2])]);

describe('card grids of the editors with fixed columns', () => {
  it.each([['SpaceLaserControls', 3, 4], ['SynareControls', 2, 4], ['DubSirenControls', 1, 2]])(
    '%s: every card grid is one column on a phone, and the old count where the panel has room', (name, count, columns) => {
      const found = grids(read(name));
      expect(found).toHaveLength(count);
      for (const [most, narrowest] of found) {
        expect(most).toBe(columns);
        // Two of the narrowest cards do not fit side by side in the 374 px a phone's panel has at most
        expect(narrowest * 16 * 2).toBeGreaterThan(374);
      }
      // No card grid is left with a fixed count
      expect(read(name)).not.toMatch(/className="grid grid-cols-[2-9] gap-\d p-2"/);
    });

  it('option buttons show words, not raw values cut short', () => {
    const laser = read('SpaceLaserControls');
    expect(laser).not.toMatch(/\{type\[0\]\}|\{curve\.slice\(0, 3\)\}|\{type\.slice\(0, 4\)\}/);
    expect(laser).toContain("{curve === 'exponential' ? 'Exp' : 'Lin'}");
    expect(read('SynareControls')).not.toMatch(/^\s*\{type\}\s*$/m);
    expect(read('DubSirenControls')).not.toMatch(/>\{type\}<\/Button>/);
  });
});
