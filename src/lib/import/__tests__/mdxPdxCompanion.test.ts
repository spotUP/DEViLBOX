/**
 * An MDX whose header names a PDX sample bank: the PDX comes along as a companion (drop and fetch), stays with the
 * song, and reaches mdxmini after the MDX on song load. Without it the ADPCM tracks play silent.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { expectedCompanionNames, resolveCompanions } from '../companionResolver';
import { pickCompanionsFromDrop } from '../companionDrop';
import { mdxPdxFilename, parseMDXFile } from '../formats/MDXParser';
import { WASM_ENGINES } from '@/engine/replayer/wasmEngineRegistry';
import { FILE_DATA_FIELDS } from '@/engine/formatFileDataFields';
import { MdxminiEngine } from '@/engine/mdxmini/MdxminiEngine';

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** Header start as MDXmini reads it: title, 0D 0A 1A, PDX name, 00, then the offset table (not needed here). */
const head = (pdx: string) => bytes(`Stage 1\r\n\x1a${pdx}\0\0\x02\0\x04`);

describe('MDX -> PDX companion', () => {
  it('the lone-file prompt and the fetch gate name the header PDX (".pdx" added when missing)', () => {
    expect(expectedCompanionNames('stage1.mdx', head('DRUMS'))).toEqual(['DRUMS.pdx']);
    expect(expectedCompanionNames('stage1.MDX', head('kit.PDX'))).toEqual(['kit.PDX']);
    expect(expectedCompanionNames('stage1.mdx', head(''))).toEqual([]);
  });

  it('picks the header PDX case-insensitively from the folder; without the header every .pdx goes along', () => {
    const listing = { siblings: ['stage1.mdx', 'stage2.mdx', 'drums.PDX', 'other.pdx', 'readme.txt'] };
    expect(resolveCompanions('stage1.mdx', listing, head('DRUMS')).companions).toEqual(['drums.PDX']);
    expect(resolveCompanions('stage1.mdx', listing).companions).toEqual(['drums.PDX', 'other.pdx']);
  });

  it('a drop of the MDX with its PDX registers the PDX, not the other song', () => {
    const mdx = new File([head('DRUMS')], 'stage1.mdx');
    const pdx = new File([new Uint8Array(8)], 'DRUMS.PDX');
    const other = new File([head('x')], 'stage2.mdx');
    const picked = pickCompanionsFromDrop(mdx, [pdx, other]);
    expect(picked.files.map((f) => f.key)).toEqual(['DRUMS.PDX']);
    expect(mdxPdxFilename(head('DRUMS').buffer)).toBe('DRUMS.pdx');
  });
});

describe('MDX PDX reaches the engine', () => {
  const file = readFileSync(resolve(__dirname, '../../../../public/data/songs/mdx/1943kaia.mdx'));
  const mdx = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const pdx = Uint8Array.from({ length: 96 * 8 + 4 }, (_, i) => i & 0xff).buffer;

  it('the song keeps the PDX bytes (a saved field) and the registry hands them to loadTune', () => {
    const song = parseMDXFile(mdx, undefined, pdx);
    expect([...new Uint8Array(song.mdxPdxData!)]).toEqual([...new Uint8Array(pdx)]);
    expect(FILE_DATA_FIELDS).toContain('mdxPdxData');
    const desc = WASM_ENGINES.find((d) => d.key === 'Mdxmini')!;
    expect(desc.getLoadArgs!(song)).toEqual([song.mdxPdxData]);
    expect(desc.getLoadArgs!(parseMDXFile(mdx))).toEqual([undefined]);
  });

  it('loadTune sends the PDX after the MDX has loaded (mdxmini_wasm_load_pdx needs the MDX first)', async () => {
    const posted: string[] = [];
    const fake = {
      _initPromise: Promise.resolve(),
      workletNode: { port: { postMessage: (m: { type: string }) => posted.push(m.type) } },
      beginModuleLoad: vi.fn(() => { posted.push('begin'); return Promise.resolve(); }),
      loadPdx: MdxminiEngine.prototype.loadPdx,
    };
    await MdxminiEngine.prototype.loadTune.call(fake as unknown as MdxminiEngine, mdx, pdx);
    expect(posted).toEqual(['begin', 'loadModule', 'loadPdx']);
    posted.length = 0;
    await MdxminiEngine.prototype.loadTune.call(fake as unknown as MdxminiEngine, mdx);
    expect(posted).toEqual(['begin', 'loadModule']);
  });
});
