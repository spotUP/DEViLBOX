import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANNEL_OPS, moveFullName } from '../channelOps';

/**
 * Owner 2026-12-27 "Shorter names": a Dub Deck button shows a short name of full English words,
 * never a name cut with "...", an abbreviation or smaller type. The full name stays as the hover
 * hint and the accessible name. Two buttons never share a name.
 *
 * The limit is what the narrowest button holds. On the controller-shaped deck a button is two of
 * 22 grid units; in a 900 px deck that is 68 px, less 8 px side padding and 2 px border, and the
 * deck's 12 px monospace type is 7.2 px a character: 8 characters. A channel button adds a space
 * and the channel number (up to " 16"), so a channel name gets 5.
 * happy-dom performs no layout, so the widths are arithmetic, not a measured box.
 */
const MOVE_NAME_MAX = 8;
const CHANNEL_NAME_MAX = 5;

const STRIP = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');
const SHAPED = readFileSync(join(process.cwd(), 'src/components/dub/ControllerShapedDeck.tsx'), 'utf-8');

/** The rows of GLOBAL_MOVES, read from the table itself (the strip is too heavy to import). */
const GLOBAL = [...STRIP.matchAll(/\{ label: '([^']+)',\s*title: '((?:[^'\\]|\\.)*)',\s*moveId: '(\w+)'/g)]
  .map(([, label, title, moveId]) => ({ label, title, moveId }));

describe('Dub Deck move names', () => {
  it('reads the whole moves table', () => {
    expect(GLOBAL.length).toBe((STRIP.match(/moveId: '\w+',\s*color: MOVE_COLOR\.\w+,\s*kind: '\w+', group: '/g) ?? []).length);
    expect(GLOBAL.length).toBeGreaterThan(35);
  });

  it('no two buttons share a name', () => {
    const names = [...GLOBAL, ...CHANNEL_OPS].map(m => m.label);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  it('no name is longer than its button holds', () => {
    expect(GLOBAL.filter(m => m.label.length > MOVE_NAME_MAX).map(m => m.label)).toEqual([]);
    expect(CHANNEL_OPS.filter(m => m.label.length > CHANNEL_NAME_MAX).map(m => m.label)).toEqual([]);
  });

  it('the old cut names and abbreviations are gone', () => {
    const names = [...GLOBAL, ...CHANNEL_OPS].map(m => m.label);
    for (const old of ['Version Drop', 'Crush Bass', 'Ping-Pong', 'Sub Harm', 'Emph']) expect(names).not.toContain(old);
  });

  it('every move has a full name before the dash of its hint', () => {
    for (const m of [...GLOBAL, ...CHANNEL_OPS]) {
      expect(m.title, m.moveId).toContain(' — ');
      expect(moveFullName(m.title).length, m.moveId).toBeGreaterThan(0);
    }
    expect(moveFullName('Version Drop — mute all melodic channels')).toBe('Version Drop');
  });

  it('the full name is the accessible name of every move button', () => {
    expect((STRIP.match(/aria-label=\{moveFullName\(m\.title\)\}/g) ?? []).length).toBe(4);
    expect(STRIP).toContain('aria-label={`All channels: ${moveFullName(op.title)}`}');
    expect((SHAPED.match(/aria-label=\{fullName\}/g) ?? []).length).toBe(3);
  });

  it('a rename changes no move id: saved songs and MIDI maps still find their move', () => {
    const ids = Object.fromEntries(GLOBAL.map(m => [m.label, m.moveId]));
    expect(ids).toMatchObject({
      Whoosh: 'delayTimeThrow', Version: 'versionDrop', Crush: 'crushBass', Harmonic: 'subHarmonic', Bounce: 'madProfPingPong',
    });
    expect(CHANNEL_OPS.find(o => o.label === 'Boost')?.moveId).toBe('bassEmphasis');
  });
});

describe('the controller deck at its least width', () => {
  // Measured in the page 2026-12-27: 8 px a character; 18 left units and 4 right units of 2.6 rem; gaps 6 and 12 px.
  const floorRem = Number(SHAPED.match(/const UNIT_FLOOR_REM = ([\d.]+);/)?.[1]);
  const left = 22 * floorRem * 16 - 12 - 4 * 2.6 * 16;
  const twoUnits = ((left - 17 * 6) / 18) * 2 + 6;

  it('a two-unit button holds the longest move name', () => {
    expect(SHAPED).toContain('minWidth: `${layout.width * UNIT_FLOOR_REM}rem`');
    expect(twoUnits - 8 - 2).toBeGreaterThanOrEqual(MOVE_NAME_MAX * 8);
  });

  it('the master column holds "Aim all"', () => {
    // column, less the strip's px-1 and border, less the button's px-0.5 and border
    expect(twoUnits - 8 - 2 - 4 - 2).toBeGreaterThanOrEqual('Aim all'.length * 8);
  });
});

describe('the controller deck fits the Mute row', () => {
  it('every button row, the Mute row too, is one 24 px track', () => {
    expect(SHAPED).toContain("const BUTTON_ROW_TRACK = '1.5rem';");
    expect(SHAPED).not.toContain("? 'auto' : BUTTON_ROW_TRACK");
  });
});
