/**
 * A note edit wrote the whole cell again from the grid, so bytes the grid shows differently or not at all changed with it: a SoundMon
 * volume or speed command, a Digital Mugician command, a Sound Factory note length. Every per-cell writer goes through
 * encodeStoredCell; here each one changes only the note of real songs' cells.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installWasmNodeFetches } from '@/lib/import/__tests__/helpers/dwNodeFetch';
import type { UADEPatternLayout } from '../UADEPatternEncoder';
import { encodeOverLoaded } from '../UADEPatternEncoder';
import { ENCODER_FIXTURES } from './fixtures.map';
import { noteEditFaults } from './noteEditCheck';
import { parseFixture, readFixture } from './parseFixture';

const SONGS = 'public/data/songs';
const MORE_SONGS = [
  'art-of-noise/action_section.aon', 'art-of-noise/inside.blipp.aon', 'bp-soundmon-2/aquarivs.bp', 'bp-soundmon-3/antidust.bp3', 'bp-soundmon-3/testmod.bp3',
  'digital-mugician/flight.dmu', 'digital-mugician-2/cockwise.mug', 'graoumf-tracker-2/gimmekuh.gt2', 'soundfactory/goldrunner.psf', 'soundfactory/oriental.psf', 'tfmx/mdat.acieed1',
].map((s) => ({ fixture: `${SONGS}/${s}`, parser: undefined as { module: string; parseFn: string } | undefined }))
  .concat({ fixture: `${SONGS}/darius-zendeh/crash and burn.dz`, parser: { module: '@/lib/import/formats/DariusZendehParser', parseFn: 'parseDariusZendehFile' } });

/** Cells whose note cannot change alone, and why. */
const KNOWN: Record<string, number> = {};

describe('a note edit changes only the note of the cell', () => {
  beforeAll(() => installWasmNodeFetches([['davidwhittaker', 'DavidWhittaker'], ['bd', 'Bd'], ['digmug', 'DigMugEdit'], ['quartet', 'Quartet']]));

  const fixed = ENCODER_FIXTURES.filter((f) => f.kind === 'fixed');
  it.each([...fixed, ...MORE_SONGS].map((f) => [f.fixture, f] as const))('%s', async (_name, f) => {
    const raw = readFixture(f.fixture);
    const song = await parseFixture(f.fixture, raw, f.parser);
    const { changed, stuck } = noteEditFaults(song!, raw, 2000);
    expect(changed.slice(0, 5)).toHaveLength(Math.min(5, KNOWN[f.fixture] ?? 0));
    expect(stuck.slice(0, 5)).toEqual([]);
  }, 60000);
});

describe('encodeOverLoaded', () => {
  // A cell of a 12-bit value over two bytes, a command and its parameter; the grid shows command 1 as nothing.
  const layout = {
    bytesPerCell: 4,
    encodeCell: (c) => Uint8Array.of(c.note >> 4, (c.note & 0x0F) << 4, c.effTyp, c.eff),
    decodeCell: (b) => ({ note: (b[0] << 4) | (b[1] >> 4), instrument: 0, volume: 0, effTyp: b[2] === 1 ? 0 : b[2], eff: b[2] === 1 ? 0 : b[3], effTyp2: 0, eff2: 0 }),
  } as UADEPatternLayout;
  const cell = (note: number, effTyp = 0, eff = 0) => ({ note, instrument: 0, volume: 0, effTyp, eff, effTyp2: 0, eff2: 0 });
  const stored = Uint8Array.of(2, 0x53, 1, 0x30);

  it('keeps what the grid does not show', () => expect([...encodeOverLoaded(layout, cell(0x35), stored)]).toEqual([3, 0x53, 1, 0x30]));
  it('writes a typed command with its own parameter, also a zero', () => expect([...encodeOverLoaded(layout, cell(0x25, 15, 0), stored)].slice(2)).toEqual([15, 0]));
  it('writes an emptied cell empty', () => expect([...encodeOverLoaded(layout, cell(0), stored)]).toEqual([0, 0, 0, 0]));
});
