/** Exports to formats that cannot hold macros and modulators say so, through the warnings every export returns. */
import { expect, it, vi } from 'vitest';

const song = vi.hoisted(() => ({
  name: 'Song', format: 'XM', initialBPM: 125, initialSpeed: 6, patterns: [], songPositions: [],
  instruments: [
    { id: 1, name: 'Wobble', modulators: { sources: [], routes: [{ sourceId: 'macro1', parameter: 'wobblebass.filter.cutoff', amount: 0.5 }] } },
    { id: 2, name: 'Lead', modulators: { sources: [], routes: [] } },
    { id: 3, name: 'Drums' },
  ],
}));
vi.mock('@/lib/song/liveSong', () => ({ liveTrackerSong: () => song }));
vi.mock('../OpenMPTExporter', () => ({ exportWithOpenMPT: async () => ({ data: new Uint8Array(1), warnings: ['kept'] }) }));

import { modulationDropWarnings } from '../AutomationBaker';
import { exportModuleFile } from '../moduleExportService';

const WARNING = 'Macros and modulators not saved: Wobble - XM has no place for them. They stay in the DEViLBOX project and in audio renders.';

it('names the instruments whose macros or modulators move a knob, and only those', () => {
  expect(modulationDropWarnings(song.instruments, 'XM')).toEqual([WARNING]);
  expect(modulationDropWarnings(song.instruments.slice(1), 'XM')).toEqual([]);
});

it('a module export carries the warning beside the exporter\'s own', async () => {
  const result = await exportModuleFile({ format: 'xm' });
  expect(result.warnings).toEqual(['kept', WARNING]);
});
