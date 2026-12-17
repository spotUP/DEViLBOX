/**
 * A loaded song that carries TD-3 step commands shows the four flag columns.
 * The cursor only steps into visible columns (useCursorStore.channelColumns), so a song
 * loaded while the flags were hidden left its accent/slide/tie cells unreachable.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { channelColumns } from '@/stores/useCursorStore';
import { parseTD3File, TD3_FILE_BASE_OCTAVE } from '@/lib/import/TD3PatternLoader';
import { td3StepsToTrackerCells } from '@/midi/sysex/TD3PatternTranslator';
import { generateAcidPattern } from '@/lib/generators/acidPatternGenerator';
import type { Pattern } from '@/types/tracker';

const hideFlags = () => useEditorStore.getState().setColumnVisibility({ flag1: false, flag2: false, flag3: false, flag4: false });
const patternOf = (rows: Pattern['channels'][number]['rows']): Pattern =>
  ({ id: 'p', name: 'p', length: rows.length, channels: [{ id: 'c', name: 'c', rows, muted: false, solo: false, collapsed: false, volume: 64, pan: 0, instrumentId: null, color: null }] }) as Pattern;

describe('loadPatterns and the TD-3 flag columns', () => {
  it('a real .seq import makes the cursor reach flag1-flag4', async () => {
    hideFlags();
    const bytes = readFileSync(join(process.cwd(), 'public/data/songs/behringer-td-3/Acid Pattern 8.seq'));
    const td3 = (await parseTD3File(new Uint8Array(bytes).buffer)).patterns[0];
    const pattern = patternOf(td3StepsToTrackerCells(td3.steps, TD3_FILE_BASE_OCTAVE));
    useTrackerStore.getState().loadPatterns([pattern]);
    const cols = channelColumns(useTrackerStore.getState().patterns[0], 0).map((c) => c.type);
    expect(cols).toEqual(expect.arrayContaining(['flag1', 'flag2', 'flag3', 'flag4']));
  });

  it('an Acid Generator fill (setChannelRows) makes the cursor reach flag1-flag4', () => {
    useTrackerStore.getState().loadPatterns([patternOf(Array.from({ length: 16 }, () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })))]);
    hideFlags();
    const rows = generateAcidPattern({ patternLength: 16, density: 100, accentsDensity: 100, slidesDensity: 100, instrumentId: 1 });
    useTrackerStore.getState().setChannelRows(0, rows);
    const cols = channelColumns(useTrackerStore.getState().patterns[0], 0).map((c) => c.type);
    expect(cols).toEqual(expect.arrayContaining(['flag1', 'flag2', 'flag3', 'flag4']));
  });

  it('a song without step commands leaves hidden flags hidden', () => {
    hideFlags();
    useTrackerStore.getState().loadPatterns([patternOf([{ note: 49, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }])]);
    const vis = useEditorStore.getState().columnVisibility;
    expect([vis.flag1, vis.flag2, vis.flag3, vis.flag4]).toEqual([false, false, false, false]);
  });
});
