/**
 * patchLibrary - a synth's own patch files shipped with the page, listed without downloading them.
 *
 * A library is a folder of archives and an index.json naming every patch and the archive it is in (written by the
 * tool that packs the archives). The list needs the index only; one pick fetches one archive.
 */

/** The page server answers a missing file with the page itself. */
const isThere = (r: Response) => r.ok && !r.headers.get('content-type')?.includes('text/html');

interface LibraryIndex { root: string; archives: { file: string; patches: string[] }[] }

export interface LibraryPatch {
  /** Path under the library's root, without the extension: unique in a library. */
  path: string;
  name: string;
  /** First folder, and the folder below it when there is one. */
  group: string;
  subgroup?: string;
  /** URL of the archive that holds it, and its entry there without the extension. */
  archive: string;
  entry: string;
}

const lists = new Map<string, Promise<LibraryPatch[]>>();

/** The patches of the library at `indexUrl`. Asked once; a failed read is asked again next time. */
export function listPatchLibrary(indexUrl: string): Promise<LibraryPatch[]> {
  let list = lists.get(indexUrl);
  if (!list) {
    list = (async () => {
      const response = await fetch(indexUrl);
      if (!isThere(response)) throw new Error(`${indexUrl}: not found`);
      const index = (await response.json()) as LibraryIndex;
      const folder = indexUrl.slice(0, indexUrl.lastIndexOf('/') + 1);
      return index.archives.flatMap(({ file, patches }) => patches.map((path): LibraryPatch => {
        const parts = path.split('/');
        return {
          path, name: parts[parts.length - 1], group: parts[0], subgroup: parts.length > 2 ? parts.slice(1, -1).join(' / ') : undefined,
          archive: folder + encodeURIComponent(file), entry: `${index.root}/${path}`,
        };
      }));
    })();
    lists.set(indexUrl, list);
    list.catch(() => { if (lists.get(indexUrl) === list) lists.delete(indexUrl); });
  }
  return list;
}

/** The archives of the library at `indexUrl`, for a reader that wants them all. */
export async function patchLibraryArchives(indexUrl: string): Promise<string[]> {
  return [...new Set((await listPatchLibrary(indexUrl)).map((p) => p.archive))];
}

/** The archive fetched last: the next pick is often from the same folder. */
let held: { url: string; bytes: Promise<ArrayBuffer> } | null = null;

/** The file of a patch, with the given extension, from its archive. */
export async function libraryPatchBytes(patch: LibraryPatch, extension: string): Promise<Uint8Array> {
  let archive = held?.url === patch.archive ? held.bytes : null;
  if (!archive) {
    const url = patch.archive;
    const bytes = fetch(url).then((response) => {
      if (!isThere(response)) throw new Error(`${url}: not found`);
      return response.arrayBuffer();
    });
    held = { url, bytes };
    bytes.catch(() => { if (held?.bytes === bytes) held = null; });
    archive = bytes;
  }
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await archive);
  const file = zip.file(patch.entry + extension);
  if (!file) throw new Error(`${patch.name}: not in ${patch.archive}`);
  return file.async('uint8array');
}

/**
 * Picks in a row: each waits for the one before, and only the last one still wanted is applied.
 * `load` fetches, `apply` changes the instrument; `apply` is skipped for a pick that another one followed.
 */
export function lastPickWins() {
  let wanted = 0;
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(load: () => Promise<T>, apply: (loaded: T) => void | Promise<void>): Promise<'applied' | 'replaced'> => {
    const own = ++wanted;
    const loading = load();
    loading.catch(() => undefined);
    const run = tail.then(async () => {
      if (own !== wanted) return 'replaced' as const;
      const loaded = await loading;
      if (own !== wanted) return 'replaced' as const;
      await apply(loaded);
      return 'applied' as const;
    });
    tail = run.catch(() => undefined);
    return run;
  };
}
