// Dxx cells hold the typed BCD byte (docs/FORMAT_TYPED_NOTE_GRID.md); libopenmpt holds the decimal row.
// Import must re-encode, export must decode, so a break to row 16 stays D16 (not D10 = row 10) through a round trip.
import { expect, it } from 'vitest';
import { shimOpenMptScriptTag } from './openMptShim';

it('S3M break to row 16 imports as the typed byte 0x16 and exports back to row 16', async () => {
  shimOpenMptScriptTag();
  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
  const { exportWithOpenMPT } = await import('@lib/export/OpenMPTExporter');

  expect(await osl.createNewModule(3, 4, 2)).toBeTruthy();
  await osl.setOrderPattern(0, 0);
  // CMD_PATTERNBREAK holds the decimal row in libopenmpt; S3M save writes it as BCD 'C16'
  await osl.setPatternCell(0, 0, 0, { note: 0, instrument: 0, volcmd: 0, vol: 0, command: 14, param: 16 });
  const file = await osl.saveModule('s3m');
  await osl.destroyModule();

  const song = await parseWithOpenMPT(file!, 'dxx.s3m');
  const cell = song.patterns[0].channels[0].rows[0];
  expect(cell.effTyp).toBe(13);
  expect(cell.eff).toBe(0x16);

  const out = await exportWithOpenMPT(song.patterns, [], song.songPositions, { format: 's3m', moduleName: 'dxx', songFormat: 'S3M' });
  const again = await parseWithOpenMPT(await out.data.arrayBuffer(), 'dxx2.s3m');
  expect(again.patterns[0].channels[0].rows[0].eff).toBe(0x16);
});
