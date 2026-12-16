/**
 * Online MusicMaker loads need <tune>.ip beside <tune>.sdata. The client lists the Modland directory
 * (/modland/list reads modland_files), so the instruments must be INDEXED. They were dropped: the
 * 'MusicMaker V8 Old' folder was not in the whitelist and `.ip` is no song extension, so the live
 * list showed moveback.sdata alone (2026-12-16).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../db/database', () => ({ default: {} }));

import { parseAllmodsLine } from './modlandAllmods';
import { companionPathsIn } from './modlandCompanions';

describe('Modland index keeps MusicMaker instruments beside the song', () => {
  it('indexes .sdata, .ip and the editor side files, flagging all but the song as companions', () => {
    const lines = [
      '108852\tMusicMaker V8 Old/_unknown/moveback.ip',
      '576\tMusicMaker V8 Old/_unknown/moveback.ip.n',
      '3102\tMusicMaker V8 Old/_unknown/moveback.sdata',
    ];
    const entries = lines.map((l) => parseAllmodsLine(l));
    expect(entries.map((e) => e?.filename)).toEqual(['moveback.ip', 'moveback.ip.n', 'moveback.sdata']);
    const companions = companionPathsIn(entries.map((e) => ({ format: e!.format, author: e!.author, filename: e!.filename })));
    expect(companions.has('pub/modules/MusicMaker V8 Old/_unknown/moveback.ip')).toBe(true);
    expect(companions.has('pub/modules/MusicMaker V8 Old/_unknown/moveback.sdata')).toBe(false);
  });
});
