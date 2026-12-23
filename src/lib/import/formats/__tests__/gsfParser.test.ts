/** GSF container: tags, the library chain, a missing library named to the user, and a saved song opening again. */
import { describe, expect, it } from 'vitest';
import { resolveCompanions } from '../../companionResolver';
import { FormatRefusedError } from '../../FormatRefusedError';
import { parseModuleToSong } from '../../parseModuleToSong';
import { packGsf, parseGsfFile, readGsfTags } from '../GsfParser';

/** A PSF file with a 4-byte program block and the given tag text. */
function gsf(tags: string, version = 0x22): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(`[TAG]${tags}`);
  const out = new Uint8Array(20 + text.length);
  out.set([0x50, 0x53, 0x46, version]);
  out[8] = 4;
  out.set(text, 20);
  return out;
}
const song = gsf('_lib=Set.gsflib\nTITLE=Aniki\nArtist=Someone\nutf8=1\nlength=3:21.8\n');

describe('GSF container', () => {
  it('reads tags whatever their case, in their encoding, and none from another PSF kind', () => {
    expect(readGsfTags(song).get('title')).toBe('Aniki');
    expect(readGsfTags(song).get('length')).toBe('3:21.8');
    expect(readGsfTags(gsf('\nutf8=1\ntitle=\u00c5ska')).get('title')).toBe('\u00c5ska');
    expect(readGsfTags(gsf('title=x', 0x41)).size).toBe(0);
  });

  it('names the missing library on the import path', async () => {
    const error = await parseModuleToSong(new File([song], 'Aniki.minigsf')).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(FormatRefusedError);
    expect((error as Error).message).toContain('missing library file Set.gsflib');
  });

  it('packs the whole library chain, each file once', () => {
    const first = gsf('_lib=base.gsflib\n_lib2=Set.gsflib');
    const base = gsf('');
    const files = new Map([['dir/set.GSFLIB', first.buffer], ['base.gsflib', base.buffer], ['other.gsflib', gsf('').buffer]]);
    const names = ['Aniki.minigsf', 'Set.gsflib', 'base.gsflib'];
    expect(packGsf(song, 'Aniki.minigsf', files).byteLength)
      .toBe(4 + 24 + names.join('').length + song.length + first.length + base.length);
  });

  it('opens with empty cells, and the saved song opens again without its library', async () => {
    const opened = parseGsfFile(song.buffer, 'Aniki.minigsf', new Map([['Set.gsflib', gsf('').buffer]]));
    expect([opened.name, opened.author]).toEqual(['Aniki', 'Someone']);
    const { channels } = opened.patterns[0];
    expect(channels.map((c) => c.name)).toEqual(['Pulse 1', 'Pulse 2', 'Wave', 'Noise', 'Sample A', 'Sample B']);
    expect(channels.every((c) => c.rows.every((r) => r.note === 0 && r.instrument === 0))).toBe(true);
    const again = await parseModuleToSong(new File([opened.gsfFileData!], 'Aniki.minigsf'));
    expect(again.name).toBe('Aniki');
    expect(new Uint8Array(again.gsfFileData!)).toEqual(new Uint8Array(opened.gsfFileData!));
  });

  it('takes the library of its folder along', () => {
    const siblings = ['Aniki.minigsf', 'Other.minigsf', 'Set.gsflib', 'cover.png'];
    expect(resolveCompanions('Aniki.minigsf', { siblings }).companions).toEqual(['Set.gsflib']);
  });
});
