/**
 * The looks (skins) of Surge's own drawn editor. The built-in one is '' and needs no file. Dark Mode ships with the page.
 * The user-made ones carry no licence and are shown with their maker (public/surge/user-skins/CREDITS.txt). The largest two
 * are not in git, so a look is offered only where its file is.
 */

export interface SurgeLook { id: string; name: string; author: string }
/** The part of the module's file system a look is written with. */
export interface SurgeFiles {
  analyzePath: (path: string) => { exists: boolean };
  mkdirTree: (path: string) => void;
  writeFile: (path: string, data: Uint8Array) => void;
}

const USER = 'user/';
const SHIPPED: SurgeLook[] = [{ id: '', name: 'Surge Classic', author: 'Surge Synth Team' }, { id: 'dark-mode', name: 'Dark Mode', author: 'Surge Synth Team' }];

const fileOf = (id: string) =>
  id.startsWith(USER) ? `/surge/user-skins/${id.slice(USER.length)}.zip` : `/surge/skins/${id}.zip`;

/** The page server answers a missing file with the page itself. */
const isThere = (r: Response) => r.ok && !r.headers.get('content-type')?.includes('text/html');

/** The looks that can be chosen here: a user-made one whose file is missing is left out. */
export async function listSurgeLooks(): Promise<SurgeLook[]> {
  try {
    const index = await fetch('/surge/user-skins/index.json');
    if (!isThere(index)) return SHIPPED;
    const listed = (await index.json()) as SurgeLook[];
    const looks = listed.map(({ id, name, author }) => ({ id: USER + id, name, author }));
    const there = await Promise.all(looks.map(async ({ id }) => isThere(await fetch(fileOf(id), { method: 'HEAD' }))));
    return [...SHIPPED, ...looks.filter((_, i) => there[i])];
  } catch {
    return SHIPPED;
  }
}

/** Fetches a zip and writes it into the module, once per module. Returns its folder there. */
async function unpackOnce(files: SurgeFiles, url: string, folder: string): Promise<string> {
  if (files.analyzePath(folder).exists) return folder;
  const response = await fetch(url);
  if (!isThere(response)) throw new Error(`${url}: not found`);
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await response.arrayBuffer());
  const unpacked = await Promise.all(
    Object.values(zip.files).filter((f) => !f.dir).map(async (f) => [f.name, await f.async('uint8array')] as const));
  for (const [name, data] of unpacked) {
    const path = `${folder}/${name}`;
    files.mkdirTree(path.slice(0, path.lastIndexOf('/')));
    files.writeFile(path, data);
  }
  return folder;
}

export const unpackSurgeLook = (files: SurgeFiles, id: string) => unpackOnce(files, fileOf(id), `/looks/${id}`);

/** The factory patches of Surge XT, for its own patch browser. Packed by tools/surge-skins.py. */
export const unpackSurgePatches = (files: SurgeFiles) => unpackOnce(files, '/surge/patches/factory.zip', '/patches');
