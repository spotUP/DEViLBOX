/**
 * vibe-hub-thumbs.ts - fetches each VIBE firmware's picture and hover-card info from play.thefirmwarehub.com into
 * public/vibe/hub/<id>/icon.webp + info.json (public/vibe/fw/<id>/ for built-in firmwares). Local-only data, never
 * committed. Resumable: a firmware whose two files exist is skipped; `--force` fetches again.
 * Run: nice -n 19 npx tsx tools/vibe-hub-thumbs.ts
 * The fields and the native/description rules copy the hub player's js/host.js (fwCardShow, fwNative, fwDesc).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HUB = 'https://play.thefirmwarehub.com/firmware/';
const PUB = join(import.meta.dirname, '..', 'public', 'vibe');
const BUILTIN = ['obervave'];
const force = process.argv.includes('--force');

interface HubEntry {
  id: string; version?: string; description?: string; protocol?: unknown; installs?: number; installs7?: number;
  generative?: boolean; untested?: boolean; hub?: string;
}

const index = (await (await fetch(`${HUB}index.json`)).json()) as HubEntry[];
const byId = new Map(index.map((f) => [f.id, f]));
const ids = [...BUILTIN, ...(JSON.parse(readFileSync(join(PUB, 'hub', 'manifest.json'), 'utf8')) as { id: string }[]).map((f) => f.id)];
let icons = 0, infos = 0;
for (const id of ids) {
  const dir = join(PUB, BUILTIN.includes(id) ? 'fw' : 'hub', id);
  const icon = join(dir, 'icon.webp'), info = join(dir, 'info.json');
  const f = byId.get(id);
  if (!f) { console.log(`[MISSING] ${id} not in the hub index`); continue; }
  mkdirSync(dir, { recursive: true });
  if (force || !existsSync(info)) {
    const description = (f.description ?? '').replace(/\s*[–-]\s*(native VIBE firmware|FM-1 firmware, converted.*)$/i, '');
    const native = !f.protocol && !/FM-1 firmware, converted/i.test(f.description ?? '');
    writeFileSync(info, JSON.stringify({
      version: f.version ?? '', description, native, generative: !!f.generative, untested: !!f.untested,
      installs: f.installs ?? 0, installs7: f.installs7 ?? 0, hubUrl: f.hub ?? '',
    }, null, 1));
  }
  infos++;
  if (force || !existsSync(icon)) {
    const r = await fetch(`${HUB}icons/${id}.webp`);
    if (!r.ok) { console.log(`[NO ICON] ${id} HTTP ${r.status}`); continue; }
    writeFileSync(icon, Buffer.from(await r.arrayBuffer()));
  }
  icons++;
}
console.log(`[OK] icons ${icons} of ${ids.length}, info ${infos} of ${ids.length}`);
