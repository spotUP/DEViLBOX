#!/usr/bin/env node
/**
 * Generate a manifest of all importable files in /public/data
 * (demo songs: every song the app can open).
 * This avoids issues with special characters in filenames when using import.meta.glob
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildSync } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DATA_DIR = path.join(__dirname, '../public/data');
const OUTPUT_FILE = path.join(__dirname, '../src/generated/file-manifest.json');

const EXTENSIONS = [
  '.dbx', '.dbi', '.json', '.xml',
  '.mod', '.xm', '.it', '.s3m', '.mptm',
  '.669', '.amf', '.ams', '.dbm', '.digi', '.dmf',
  '.dsm', '.far', '.ftm', '.gdm', '.gmc', '.imf',
  '.j2b', '.m15', '.mdl', '.med', '.mms', '.mt2',
  '.mtm', '.okt', '.psm', '.pt36', '.ptm', '.puma',
  '.sfx', '.sfx2', '.stk', '.stm', '.stp', '.stx',
  '.symmod', '.ult', '.umx',
  '.fur', '.fui',
  '.mid', '.midi',
  '.sqs', '.seq',
  '.wav', '.mp3', '.ogg', '.flac', '.aif', '.aiff'
];

// Extensions of the bundled patch folders live in src/constants/synthPatchDirs.ts (single source). This script
// is plain Node and cannot import TypeScript, so read that file as text and collect its `extensions: [...]` literals.
function patchDirExtensions() {
  const src = fs.readFileSync(path.join(__dirname, '../src/constants/synthPatchDirs.ts'), 'utf8');
  const out = [];
  for (const m of src.matchAll(/extensions:\s*\[([^\]]*)\]/g)) {
    for (const e of m[1].matchAll(/'(\.[a-z0-9]+)'/gi)) out.push(e[1].toLowerCase());
  }
  return out;
}
const PATCH_EXTENSIONS = patchDirExtensions();
if (PATCH_EXTENSIONS.length === 0) throw new Error('synthPatchDirs.ts: no extensions found');

// Types the app opens without a FORMAT_REGISTRY entry. Recordings and JSON lie beside demo songs but are none.
const NOT_A_SONG = new Set(['.json', '.wav', '.mp3', '.ogg', '.flac', '.aif', '.aiff']);
const OTHER_SONG_EXTENSIONS = new Set(EXTENSIONS.filter((e) => !NOT_A_SONG.has(e)));

// The demo songs are chosen by the app's own format detection (scripts/lib/demoSongs.ts), since Amiga songs carry
// their format as a name prefix (mdat.x, MAX.x). Bundled in memory because plain Node cannot import TypeScript.
async function demoSongs() {
  const { outputFiles } = buildSync({
    entryPoints: [path.join(__dirname, 'lib/demoSongs.ts')],
    tsconfig: path.join(__dirname, '../tsconfig.app.json'),
    bundle: true, format: 'esm', platform: 'node', write: false,
  });
  const { songGroups, isOpenable, webPath } = await import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
  return songGroups().flatMap((g) => g.files)
    .filter((f) => isOpenable(f, OTHER_SONG_EXTENSIONS))
    .map((f) => `/public${webPath(f.path)}`);
}

function scanDirectory(dir, baseDir = dir) {
  const files = [];
  
  if (!fs.existsSync(dir)) {
    return files;
  }
  
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(baseDir, fullPath);
    
    if (relativePath === 'songs') continue; // demoSongs()
    if (entry.isDirectory()) {
      files.push(...scanDirectory(fullPath, baseDir));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (EXTENSIONS.includes(ext) || PATCH_EXTENSIONS.includes(ext)) {
        // Store as /public/data/... path for consistency with import.meta.glob format
        files.push(`/public/data/${relativePath.replace(/\\/g, '/')}`);
      }
    }
  }
  
  return files;
}

// Scan the directory
console.log('Scanning', PUBLIC_DATA_DIR);
const files = [...scanDirectory(PUBLIC_DATA_DIR), ...await demoSongs()];
console.log(`Found ${files.length} files`);

// Create output directory if it doesn't exist
const outputDir = path.dirname(OUTPUT_FILE);
if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

// Write manifest
fs.writeFileSync(OUTPUT_FILE, JSON.stringify(files, null, 2));
console.log('Wrote manifest to', OUTPUT_FILE);
