/**
 * Owner on the iPhone, 31 December 2026: "Surge works with big knobs but i see no presets browser". The 639 factory
 * patches were one 7.3 MB archive that only the drawn editor read. They are one archive per folder now, with an index
 * of the names, so a preset list shows them without a download and a pick fetches one archive.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { lastPickWins, libraryPatchBytes, listPatchLibrary, patchLibraryArchives } from '../patchLibrary';
import { patchLibraryFormat } from '@lib/presetImport';
import { SURGE_PATCH_LIBRARY } from '@engine/vstbridge/surgePreset';
import { unpackSurgePatches, type SurgeFiles } from '@engine/vstbridge/surgeLooks';

const LIBRARIES = [
  { synthType: 'Surge', folder: 'surge', extension: '.fxp', count: 639 },
  { synthType: 'Helm', folder: 'helm', extension: '.helm', count: 274 },
  { synthType: 'OBXf', folder: 'obxf', extension: '.fxp', count: 620 },
] as const;

/** The page server: a missing file is answered with the page itself. */
const serve = (missing: string[] = []) => vi.fn(async (url: string) => {
  const path = resolve(process.cwd(), 'public', `.${decodeURIComponent(url)}`);
  return missing.includes(url) || !existsSync(path)
    ? new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    : new Response(new Uint8Array(readFileSync(path)), { headers: { 'content-type': 'application/octet-stream' } });
});

afterEach(() => { vi.unstubAllGlobals(); });

describe.each(LIBRARIES)('the factory patches of $synthType as packed', ({ synthType, folder, extension, count: patches }) => {
  const FOLDER = resolve(process.cwd(), 'public', folder, 'patches');
  const index = JSON.parse(readFileSync(resolve(FOLDER, 'index.json'), 'utf8')) as { root: string; archives: { file: string; patches: string[] }[] };
  const zips = readdirSync(FOLDER).filter((name) => name.endsWith('.zip')).sort();

  it('are the library of its import format', () => {
    expect(patchLibraryFormat(synthType)).toMatchObject({ library: `/${folder}/patches/index.json`, synthType });
    expect(patchLibraryFormat(synthType)!.extensions[0]).toBe(extension);
  });

  it('the index names every patch of every archive, one to one', async () => {
    expect(index.archives.map((a) => a.file).sort()).toEqual(zips);
    let count = 0;
    for (const archive of index.archives) {
      const zip = await JSZip.loadAsync(readFileSync(resolve(FOLDER, archive.file)));
      const inside = Object.values(zip.files).filter((f) => !f.dir).map((f) => f.name).sort();
      expect(inside, archive.file).toEqual(archive.patches.map((path) => `${index.root}/${path}${extension}`).sort());
      count += inside.length;
    }
    expect(count).toBe(patches);
    expect(new Set(index.archives.flatMap((a) => a.patches)).size).toBe(patches);
  });

  it('a pick is under 500 KB and the list is small; the one large archive is gone', () => {
    for (const name of zips) expect(statSync(resolve(FOLDER, name)).size, name).toBeLessThan(500 * 1024);
    expect(statSync(resolve(FOLDER, 'index.json')).size).toBeLessThan(32 * 1024);
    expect(existsSync(resolve(FOLDER, 'factory.zip'))).toBe(false);
  });

  it('an archive holds one folder, so the folders are the groups', () => {
    for (const archive of index.archives) expect(new Set(archive.patches.map((path) => path.split('/')[0])).size, archive.file).toBe(1);
  });
});

// tools/patch_library.py leaves out a file that names no licence, and writes who made the others
describe('the credits of the Helm and OB-Xf patches', () => {
  it.each(LIBRARIES.slice(1))('$synthType: every shipped patch stands under an author and a licence, with the source', ({ folder }) => {
    const at = resolve(process.cwd(), 'public', folder, 'patches');
    const credits = readFileSync(resolve(at, 'CREDITS.txt'), 'utf8').split('\n');
    const named = credits.filter((line) => line.startsWith('  ')).map((line) => line.trim()).sort();
    const { archives } = JSON.parse(readFileSync(resolve(at, 'index.json'), 'utf8')) as { archives: { patches: string[] }[] };
    expect(named).toEqual(archives.flatMap((a) => a.patches).sort());
    expect(credits[2]).toMatch(/^Source: https:\/\/github\.com\/\S+, commit [0-9a-f]{40}, /);
    const groups = credits.filter((line) => /\(\d+\): /.test(line));
    expect(groups.length).toBeGreaterThan(5);
    for (const line of groups) expect(line).toMatch(/: (Creative Commons Attribution 4\.0|GNU General Public License|CC0 \/ public domain)/);
    expect(named).not.toContain('Bells/Singing Noise');
  });
});

describe('the patch library', () => {
  it('lists from the index alone, grouped by folder, and fetches one archive for a pick', async () => {
    const server = serve();
    vi.stubGlobal('fetch', server);
    const list = await listPatchLibrary(SURGE_PATCH_LIBRARY);
    expect(list).toHaveLength(639);
    expect(server.mock.calls.map(([url]) => url)).toEqual([SURGE_PATCH_LIBRARY]);
    expect(new Set(list.map((p) => p.group)).size).toBe(17);
    expect(list.find((p) => p.path === 'Tutorials/Formula Modulator/13 Duophony')).toMatchObject({ name: '13 Duophony', group: 'Tutorials', subgroup: 'Formula Modulator' });
    // The same name in two folders stays two patches
    expect(list.filter((p) => p.name === 'Messy').map((p) => p.group).sort()).toHaveLength(2);

    const bell = list.find((p) => p.path === 'Plucks/Bell 1')!;
    const bytes = await libraryPatchBytes(bell, '.fxp');
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('CcnK');
    await libraryPatchBytes(list.find((p) => p.path === 'Plucks/Bell 2')!, '.fxp'); // the same archive: no second download
    expect(server.mock.calls.map(([url]) => url)).toEqual([SURGE_PATCH_LIBRARY, '/surge/patches/Plucks.zip']);
  });

  it('refuses the page answered for a missing archive', async () => {
    vi.stubGlobal('fetch', serve());
    const list = await listPatchLibrary(SURGE_PATCH_LIBRARY);
    vi.stubGlobal('fetch', serve(['/surge/patches/Winds.zip']));
    await expect(libraryPatchBytes(list.find((p) => p.group === 'Winds')!, '.fxp')).rejects.toThrow(/Winds\.zip: not found/);
  });

  it('is the one the format of the synth names, and the drawn editor reads the same archives', async () => {
    expect(patchLibraryFormat('Surge')?.library).toBe(SURGE_PATCH_LIBRARY);
    expect(patchLibraryFormat('Vital')).toBeUndefined();
    vi.stubGlobal('fetch', serve());
    expect(await patchLibraryArchives(SURGE_PATCH_LIBRARY)).toHaveLength(26);
    const written: string[] = [];
    const files: SurgeFiles = { analyzePath: () => ({ exists: false }), mkdirTree: () => undefined, writeFile: (path) => { written.push(path); } };
    expect(await unpackSurgePatches(files)).toBe('/patches');
    expect(written).toHaveLength(639);
    expect(written).toContain('/patches/patches_factory/Basses/Attacky.fxp');
  });

  it('writes no patch for the drawn editor when one archive is missing', async () => {
    vi.stubGlobal('fetch', serve(['/surge/patches/Keys.zip']));
    const written: string[] = [];
    const files: SurgeFiles = { analyzePath: () => ({ exists: false }), mkdirTree: () => undefined, writeFile: (path) => { written.push(path); } };
    await expect(unpackSurgePatches(files)).rejects.toThrow(/Keys\.zip: not found/);
    expect(written).toEqual([]);
  });
});

describe('picks in a row', () => {
  const later = <T,>(value: T, ms: number) => new Promise<T>((done) => { setTimeout(() => done(value), ms); });

  it('the last one wins, also when an earlier one arrives later', async () => {
    const pick = lastPickWins();
    const applied: string[] = [];
    const first = pick(() => later('slow', 40), (name) => { applied.push(name); });
    const second = pick(() => later('fast', 5), (name) => { applied.push(name); });
    expect(await Promise.all([first, second])).toEqual(['replaced', 'applied']);
    expect(applied).toEqual(['fast']);
  });

  it('a pick waits until the one before is applied', async () => {
    const pick = lastPickWins();
    const order: string[] = [];
    const first = pick(async () => 'a', async (name) => { await later(null, 30); order.push(name); });
    await later(null, 5); // the first is being applied
    const second = pick(async () => 'b', (name) => { order.push(name); });
    await Promise.all([first, second]);
    expect(order).toEqual(['a', 'b']);
  });

  it('a failed download rejects, applies nothing, and the next pick still works', async () => {
    const pick = lastPickWins();
    const applied: string[] = [];
    await expect(pick(() => Promise.reject(new Error('offline')), () => { applied.push('never'); })).rejects.toThrow('offline');
    expect(await pick(async () => 'next', (name) => { applied.push(name); })).toBe('applied');
    expect(applied).toEqual(['next']);
  });
});
