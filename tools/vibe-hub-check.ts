/**
 * vibe-hub-check.ts - headless check of every hub firmware in public/vibe/hub/manifest.json through VibeCore (the
 * module the VibeHost worklet runs): instantiate, note 60 on, render half a second, RMS > 0, screen frame not blank.
 * A firmware silent on a MIDI note gets more tries: a key press, the pads, the Play button, a transport start (sequencers, drones),
 * then every param at its max (drones whose level knobs are zero at their centred default).
 *
 *   nice -n 19 npx tsx tools/vibe-hub-check.ts [--only <id>] [--failed] [--force]
 *
 * Each firmware runs in its own child process with a timeout, so a firmware that hangs or traps fails only its row.
 * Rows go to test-data/vibe-hub-check.json as each finishes; a passed row is skipped unless --force or --only.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { VibeCore, VIBE_EV, VIBE_RATE, VIBE_SCREEN_W, VIBE_SCREEN_H } from '../public/vibe/vibeCore.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const HUB = path.join(ROOT, 'public/vibe/hub');
const RESULTS = path.join(ROOT, 'test-data/vibe-hub-check.json');
const TIMEOUT_MS = 60_000;
/** vibe.h enum vibe_button: VIBE_BTN_PLAY */
const PLAY_BUTTON = 23;

interface Row { id: string; ok: boolean; step: string; error?: string; params?: number; rms?: number; trigger?: 'midi' | 'key' | 'pads' | 'play' | 'transport' | 'knobs'; screenPixels?: number; at: string }

const arg = (k: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };

/** Child: one firmware, prints its row as JSON on the last stdout line. */
async function checkOne(id: string): Promise<Row> {
  const row: Row = { id, ok: false, step: 'instantiate', at: '' };
  try {
    const core = await VibeCore.create(readFileSync(path.join(HUB, id, 'firmware.wasm')), { outRate: VIBE_RATE });
    row.step = 'params'; row.params = core.params().length;
    const l = new Float32Array(256), r = new Float32Array(256);
    const rms = (blocks: number) => {
      let sum = 0;
      for (let b = 0; b < blocks; b++) { core.render(l, r, 256); for (let i = 0; i < 256; i++) sum += l[i] * l[i] + r[i] * r[i]; }
      return Math.sqrt(sum / (blocks * 512));
    };
    row.step = 'render';
    rms(Math.ceil(1.5 * VIBE_RATE / 256)); // boot: some firmwares show a splash and stay silent for about a second
    core.noteOn(60, 100);
    row.rms = rms(Math.ceil(VIBE_RATE / 2 / 256)); row.trigger = 'midi';
    // not every firmware plays a MIDI note: try the keys, then every pad (samplers), then the Play button (sequencers), then the transport
    const tries: [NonNullable<Row['trigger']>, () => void][] = [
      ['key', () => { core.noteOff(60); core.event(VIBE_EV.KEY, 12, 1, 100); }],
      ['pads', () => { for (let p = 0; p < 16; p++) { core.event(VIBE_EV.PAD, p, 1, 100); } }],
      ['play', () => { for (let p = 0; p < 16; p++) core.event(VIBE_EV.PAD, p, 0); core.event(VIBE_EV.BUTTON, PLAY_BUTTON, 1); core.event(VIBE_EV.BUTTON, PLAY_BUTTON, 0); }],
      ['transport', () => core.event(VIBE_EV.TRANSPORT, 0, 1)],
      // drones whose level knobs sit at zero on their centred default (modelar): every param to its max
      ['knobs', () => core.params().forEach((p, i) => core.paramSet(i, p.max))],
    ];
    for (const [name, fire] of tries) {
      if (row.rms > 0) break;
      fire();
      row.rms = rms(Math.ceil(VIBE_RATE / 256)); row.trigger = name;
    }
    row.step = 'screen';
    const px = core.screen();
    let drawn = 0;
    for (let i = 0; i < VIBE_SCREEN_W * VIBE_SCREEN_H; i++) if (px[i] !== px[0]) drawn++;
    row.screenPixels = drawn;
    if (!(row.rms > 0)) throw new Error('silent after note 60, key 12, all pads, Play button, transport start and every param at max');
    if (drawn === 0) throw new Error('screen frame is one flat colour');
    row.step = 'done'; row.ok = true;
  } catch (e) {
    row.error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
  }
  return row;
}

const one = arg('--one');
if (one) {
  const row = await checkOne(one);
  process.stdout.write('\n' + JSON.stringify(row) + '\n');
  process.exit(0);
}

const only = arg('--only'), failed = process.argv.includes('--failed'), force = process.argv.includes('--force');
const manifest: { id: string }[] = JSON.parse(readFileSync(path.join(HUB, 'manifest.json'), 'utf8'));
const rows: Record<string, Row> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
const save = () => { mkdirSync(path.dirname(RESULTS), { recursive: true }); writeFileSync(RESULTS, JSON.stringify(rows, null, 2) + '\n'); };

for (const { id } of manifest) {
  if (only && id !== only) continue;
  const prev = rows[id];
  if (!only && !force && prev?.ok) continue;
  if (failed && (!prev || prev.ok)) continue;
  const res = spawnSync(process.execPath, [...process.execArgv, process.argv[1], '--one', id], { encoding: 'utf8', timeout: TIMEOUT_MS });
  const last = res.stdout?.trim().split('\n').pop() ?? '';
  let row: Row;
  try { row = JSON.parse(last) as Row; } catch {
    const why = res.error ? `child: ${res.error.message}` : `child exit ${res.status ?? res.signal}: ${(res.stderr ?? '').trim().split('\n').pop() ?? ''}`;
    row = { id, ok: false, step: 'process', error: why.slice(0, 500), at: '' };
  }
  row.at = new Date().toISOString();
  rows[id] = row; save();
  console.log(`[${row.ok ? 'OK' : 'ERROR'}] ${id} ${row.ok ? `params=${row.params} rms=${row.rms?.toFixed(4)} via=${row.trigger} px=${row.screenPixels}` : `${row.step}: ${row.error}`}`);
}
const all = manifest.map((m) => rows[m.id]).filter(Boolean);
console.log(`${all.filter((r) => r.ok).length} of ${manifest.length} pass (${all.length} checked)`);
