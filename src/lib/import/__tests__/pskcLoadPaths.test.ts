/** PT2.3FC PSKc colours survive the shared import entry under a plain and an Amiga-prefix ("mod.*") name. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseModuleToSong } from '../parseModuleToSong';

const RAMP = ['#225588', '#113355', '#112233', '#001111'];
const bytes = readFileSync(join(process.cwd(), 'src/lib/import/__tests__/fixtures/pt23fc/electro_lisa_col.mod'));

describe('PSKc colours through parseModuleToSong', () => {
  for (const name of ['electro_lisa_col.mod', 'mod.Electro Lisa_col']) {
    it(`keeps instrument 16-19 colours as "${name}"`, async () => {
      const song = await parseModuleToSong(new File([bytes], name));
      RAMP.forEach((c, i) => expect(song.instruments.find((x) => x.id === 16 + i)?.color).toBe(c));
    });
  }
});
