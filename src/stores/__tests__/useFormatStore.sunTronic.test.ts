// useFormatStore.sunTronic.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { useFormatStore } from '@/stores/useFormatStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import type { SunTronicNativeData } from '@/lib/import/formats/sunNativeData';
import type { Pattern } from '@/types/tracker';

const nd: SunTronicNativeData = {
  blocks: [[{ note: 40, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }]],
  positions: [{ blockIndex: [0, 0, 0, 0], transpose: [0, 0, 0, 0] }],
  widths: { arpShift: 4, volSlideRateFromStream: false },
  numSampled: 0,
};

describe('setSunTronicPositionCell', () => {
  beforeEach(() => { useFormatStore.setState({ sunTronicNative: JSON.parse(JSON.stringify(nd)) }); });
  it('sets transpose and clamps to signed byte range', () => {
    useFormatStore.getState().setSunTronicPositionCell(0, 1, 'transpose', 200);
    expect(useFormatStore.getState().sunTronicNative!.positions[0].transpose[1]).toBe(127);
  });
  // A block change rebuilds the module bytes and the grid (sunTronicPositionEditPlays.test.ts); the matrix
  // takes the clamped block at once.
  it('blockIndex edit sets the block, clamped to the pool', () => {
    const ndTwoBlocks: SunTronicNativeData = {
      blocks: [
        [{ note: 40, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }],
        [{ note: 50, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }],
      ],
      positions: [{ blockIndex: [0, 0, 0, 0], transpose: [0, 0, 0, 0] }],
      widths: { arpShift: 4, volSlideRateFromStream: false },
      numSampled: 0,
    };
    useFormatStore.setState({ sunTronicNative: JSON.parse(JSON.stringify(ndTwoBlocks)) });
    useFormatStore.getState().setSunTronicPositionCell(0, 0, 'blockIndex', 9);
    expect(useFormatStore.getState().sunTronicNative!.positions[0].blockIndex[0]).toBe(1);
  });
});

// ── Reprojection regression ──────────────────────────────────────────────────
// A transpose edit is stored without touching the typed note of the grid: it applies at play time
// (layout playTranspose, docs/FORMAT_TYPED_NOTE_GRID.md).

describe('setSunTronicPositionCell and the display grid', () => {
  const makeChannel = (rows: Pattern['channels'][0]['rows']): Pattern['channels'][0] => ({
    id: 'ch0', name: 'CH0', muted: false, solo: false, collapsed: false,
    volume: 100, pan: 0, instrumentId: null, color: null, rows,
  });

  const makeDisplayPattern = (): Pattern => ({
    id: 'p0',
    name: 'test',
    length: 1,
    channels: [
      makeChannel([
        {
          // Display note = pool note 40, transpose 0 (initial state)
          note: 40,
          instrument: 0,
          volume: -1,
          effTyp: 0,
          eff: 0,
          effTyp2: 0,
          eff2: 0,
          sunBlockIndex: 0,
          sunRowInBlock: 0,
          sunPosition: 0,
        },
      ]),
      makeChannel([{ note: 0, instrument: 0, volume: -1, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }]),
      makeChannel([{ note: 0, instrument: 0, volume: -1, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }]),
      makeChannel([{ note: 0, instrument: 0, volume: -1, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }]),
    ],
    importMetadata: undefined,
  });

  beforeEach(() => {
    useFormatStore.setState({ sunTronicNative: JSON.parse(JSON.stringify(nd)) });
    useTrackerStore.setState({ patterns: [makeDisplayPattern()] });
  });

  it('a transpose edit is stored and leaves the typed note', () => {
    useFormatStore.getState().setSunTronicPositionCell(0, 0, 'transpose', 5);

    expect(useFormatStore.getState().sunTronicNative!.positions[0].transpose[0]).toBe(5);
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[0].note).toBe(40);
  });
});
