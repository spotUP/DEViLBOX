/**
 * Server File System API
 * Client-side wrapper for file operations on the backend.
 * Falls back to static manifest for GitHub Pages (no backend).
 */

import { API_URL as API_BASE } from '@lib/apiBase';

export interface ServerFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size?: number;
  modifiedAt?: string;
}

/**
 * Check if server file system is available
 */
export async function isServerFSAvailable(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 1000); // 1 second timeout

    // Check the public demo endpoint instead of auth-required endpoint
    const response = await fetch(`${API_BASE}/demo/songs/`, {
      method: 'HEAD',
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    return response.ok;
  } catch {
    return false;
  }
}

/** A listing takes well under a second; a busy server that holds the request must not hold its caller. */
const LIST_TIMEOUT_MS = 10_000;

let manifestPromise: Promise<string[]> | null = null;

/** The build-time manifest is 1+ MB: fetched as its own chunk on first use, never part of the initial bundle. A failed load is retried on the next call. */
export function loadManifest(): Promise<string[]> {
  manifestPromise ??= import('@generated/file-manifest.json').then(m => m.default as string[]).catch(err => {
    manifestPromise = null;
    throw new Error(`Could not load the file list: ${err instanceof Error ? err.message : String(err)}`);
  });
  return manifestPromise;
}

/**
 * Check if static manifest is available (loads it on first call)
 */
export async function isManifestAvailable(): Promise<boolean> {
  const fileManifest = await loadManifest();
  return Array.isArray(fileManifest) && fileManifest.length > 0;
}

/**
 * List directory contents from the static file manifest.
 * Used on GitHub Pages where no backend API exists.
 * Manifest paths are like "/public/data/songs/foo.mod" — we strip "/public/data/" to get relative paths.
 */
export async function listManifestDirectory(dirPath: string): Promise<ServerFileEntry[]> {
  const fileManifest = await loadManifest();
  const cleanDir = dirPath.replace(/^\/+/, '').replace(/\/+$/, ''); // e.g. "songs" or "instruments/furnace"

  const dirs = new Set<string>();
  const files: ServerFileEntry[] = [];

  for (const raw of fileManifest) {
    // Strip "/public/data/" prefix to get relative path like "songs/mod/break the box.mod"
    const rel = raw.replace(/^\/public\/data\//, '');

    // Check if this file is inside the requested directory
    if (cleanDir && !rel.startsWith(cleanDir + '/')) continue;

    // Get the portion after the current directory
    const remainder = cleanDir ? rel.slice(cleanDir.length + 1) : rel;
    if (!remainder) continue;

    const slashIdx = remainder.indexOf('/');
    if (slashIdx !== -1) {
      // There's a subdirectory — record it
      const subdir = remainder.slice(0, slashIdx);
      dirs.add(subdir);
    } else {
      // Direct child file
      // Skip metadata files
      if (remainder === 'modules.json') continue;

      files.push({
        name: remainder,
        path: cleanDir ? `${cleanDir}/${remainder}` : remainder,
        isDirectory: false,
      });
    }
  }

  // Build directory entries
  const dirEntries: ServerFileEntry[] = Array.from(dirs).sort().map(d => ({
    name: d,
    path: cleanDir ? `${cleanDir}/${d}` : d,
    isDirectory: true,
  }));

  // Sort files alphabetically
  files.sort((a, b) => a.name.localeCompare(b.name));

  return [...dirEntries, ...files];
}

/**
 * List directory contents (public demo files, no auth required)
 */
export async function listServerDirectory(dirPath: string): Promise<ServerFileEntry[]> {
  const cleanPath = dirPath.replace(/^\/+/, '');

  // Determine type (songs or instruments) and subpath
  let type = 'songs';
  let subpath = '';

  if (cleanPath === '' || cleanPath === 'songs') {
    type = 'songs';
    subpath = '';
  } else if (cleanPath === 'instruments') {
    type = 'instruments';
    subpath = '';
  } else if (cleanPath.startsWith('instruments/')) {
    type = 'instruments';
    subpath = cleanPath.replace(/^instruments\/?/, '');
  } else if (cleanPath.startsWith('songs/')) {
    type = 'songs';
    subpath = cleanPath.replace(/^songs\/?/, '');
  } else {
    // Assume it's a subpath within songs
    type = 'songs';
    subpath = cleanPath;
  }

  const encodedSubpath = subpath.split('/').map(s => encodeURIComponent(s)).join('/');
  const response = await fetch(`${API_BASE}/demo/${type}/${encodedSubpath}`, {
    signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Failed to list directory: ${response.statusText}`);
  }

  const data = await response.json();

  // New API returns array directly
  if (Array.isArray(data)) {
    return data.map(entry => ({
      name: entry.name,
      path: cleanPath ? `${cleanPath}/${entry.name}` : entry.name,
      isDirectory: entry.isDirectory,
      size: entry.size,
      modifiedAt: entry.modifiedAt,
    }));
  }

  // Fallback for old format
  return data.items || [];
}

/**
 * Read file from server, or fetch statically on GitHub Pages
 */
export async function readServerFile(filePath: string): Promise<ArrayBuffer> {
  const cleanPath = filePath.replace(/^\/+/, '');

  // Determine type and subpath (same logic as listServerDirectory)
  let type = 'songs';
  let subpath = '';

  if (cleanPath === '' || cleanPath === 'songs') {
    type = 'songs';
    subpath = '';
  } else if (cleanPath === 'instruments') {
    type = 'instruments';
    subpath = '';
  } else if (cleanPath.startsWith('instruments/')) {
    type = 'instruments';
    subpath = cleanPath.replace(/^instruments\/?/, '');
  } else if (cleanPath.startsWith('songs/')) {
    type = 'songs';
    subpath = cleanPath.replace(/^songs\/?/, '');
  } else {
    // Assume it's a subpath within songs
    type = 'songs';
    subpath = cleanPath;
  }

  const encodedSubpath = subpath.split('/').map(s => encodeURIComponent(s)).join('/');
  const response = await fetch(`${API_BASE}/demo/${type}/${encodedSubpath}`);

  if (!response.ok) {
    throw new Error(`Failed to read file: ${response.statusText}`);
  }

  return response.arrayBuffer();
}

/**
 * Read a file from the static deployment (GitHub Pages).
 * Files in public/data/ are served at <base>/data/
 */
export async function readStaticFile(filePath: string): Promise<ArrayBuffer> {
  const cleanPath = filePath.replace(/^\/+/, '');
  const base = import.meta.env.BASE_URL || '/';
  // Encode each path segment to handle spaces and special characters (iOS Safari requires this)
  const encodedPath = cleanPath.split('/').map(s => encodeURIComponent(s)).join('/');
  const url = `${base}data/${encodedPath}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Failed to fetch static file: ${response.status} ${url}`);
  }

  // Guard against SPA catch-all: if the server returned HTML instead of a binary file,
  // the requested file doesn't actually exist in the static deployment.
  const ct = response.headers.get('content-type') || '';
  if (ct.includes('text/html')) {
    throw new Error(`Static file not found (SPA fallback returned HTML): ${url}`);
  }

  return response.arrayBuffer();
}

/**
 * Write file to server (base64 encoded)
 */
export async function writeServerFile(
  filePath: string,
  content: ArrayBuffer | Uint8Array
): Promise<void> {
  const cleanPath = filePath.replace(/^\/+/, '');
  
  // Convert to base64
  const bytes = content instanceof ArrayBuffer ? new Uint8Array(content) : content;
  const base64 = btoa(String.fromCharCode(...bytes));
  
  const response = await fetch(`${API_BASE}/files/${cleanPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ content: base64 }),
  });
  
  if (!response.ok) {
    throw new Error(`Failed to write file: ${response.statusText}`);
  }
}

/**
 * Delete file from server
 */
export async function deleteServerFile(filePath: string): Promise<void> {
  const cleanPath = filePath.replace(/^\/+/, '');
  const response = await fetch(`${API_BASE}/files/${cleanPath}`, {
    method: 'DELETE',
  });
  
  if (!response.ok) {
    throw new Error(`Failed to delete file: ${response.statusText}`);
  }
}
