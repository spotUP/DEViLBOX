/**
 * AdLib tracker songs showed the wrong effects: a volume was an empty cell, a position jump was a pattern break, a volume slide
 * was a jump. Every cell of a real song must show what AdPlug's player does with the command it holds (protrack.cpp update()).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { extractAdPlugPatterns, invalidateAdPlugModule } from '../AdPlugWasmExtractor';
import { xmEffectToString } from '@/lib/xmConversions';
import { playerCells } from './adplugPlayerCells';

const root = path.resolve(__dirname, '../../../../..');
const hex = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

/** The grid text by the player's command, written out from protrack.cpp update(); `v` is the value the player computes. */
function meaning(command: number, param: number, decimal: boolean, bpm: boolean): string {
  const hi = param >> 4, lo = param & 15, v = decimal ? hi * 10 + lo : param;
  if (command <= 6) return `${command}${hex(command >= 1 && command <= 3 ? v : param)}`;
  const slideOnce = (digit: string, own: string): string => (v < 16 ? `E${digit}${hex(v)[1]}` : own + hex(param));
  const extended: Record<number, string> = { 4: `EA${hex(lo)[1]}`, 5: `EB${hex(lo)[1]}`, 6: `E1${hex(lo)[1]}`, 7: `E2${hex(lo)[1]}`, 8: `EE${hex(lo)[1]}` };
  if (lo < 15) extended[3] = `E9${hex(lo + 1)[1]}`;
  const texts: Record<number, string> = {
    7: bpm && v >= 0x20 ? `F${hex(v)}` : `T${hex(param)}`, 8: 'K00', 9: `V${hex(param)}`,
    10: `A${hex(param)}`, 16: `A${hex(param)}`, 26: `A${hex(param)}`,
    11: `B${hex(v)}`, 12: `C${hex(v)}`, 17: `C${hex(v)}`, 13: `D${hex(v)}`, 14: extended[hi] ?? `X${hex(param)}`,
    15: (v > 0 && v < 32) || (bpm && v >= 50) ? `F${hex(v)}` : `S${hex(param)}`, 18: v > 0 && v < 32 ? `F${hex(v)}` : `P${hex(param)}`,
    19: v < 32 ? `F${hex(Math.max(v, 1))}` : `Q${hex(param)}`, 20: `R${hex(param)}`, 21: `M${hex(param)}`, 22: `N${hex(param)}`,
    23: slideOnce('1', 'U'), 24: slideOnce('2', 'J'), 25: `W${hex(param)}`, 27: `Y${hex(param)}`, 28: `G${hex(param)}`, 29: `Z${hex(param)}`,
  };
  return texts[command] ?? `I${hex(param)}`;
}

describe('AdLib tracker songs show the effects their player plays', () => {
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      const file = path.join(root, 'public', url.split('?')[0]);
      return new Response(readFileSync(file), { headers: { 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
    });
  });
  afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  // [song, values are decimal, the tempo is beats per minute]
  it.each([
    ['AMusic/Loolarge/l_aschi.amd', true, false],
    ['Boom Tracker/Fabe/raid.cff', false, true],
    ['Digital FM/Silent Mode/smkerem.dfm', false, false],
    ['DeFy AdLib Tracker/Hector/dtm track 3.dtm', false, false],
    ['Mlat Adlib Tracker/Mem/firework.mad', false, false],
    ['Master Tracker/Clyde/prelude.mtr', false, false],
    ['Surprise! AdLib Tracker 2.0/Mildewy/polly.sa2', false, true],
    ['Surprise! AdLib Tracker/Erik/magic tubes.sat', false, true],
    ['AdLib Tracker 2/Nula/kulje.a2m', false, false],
    ['AdLib Tracker 2/Nula/fresh.a2m', false, false],
  ] as const)('%s', async (rel, decimal, bpm) => {
    const b = readFileSync(path.join(root, 'public/data/songs/ad-lib', rel));
    const file = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const song = await extractAdPlugPatterns(file, path.basename(rel));
    const at = await playerCells(file, path.basename(rel));
    const wrong = new Map<string, string>(), seen = new Set<number>();
    song!.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const { command, param } = at(p, c, r);
      if (!command && !param) {
        if (cell.effTyp || cell.eff) wrong.set('empty', xmEffectToString(cell.effTyp, cell.eff));
        return;
      }
      seen.add(command);
      const shown = xmEffectToString(cell.effTyp, cell.eff), want = meaning(command, param, decimal, bpm);
      if (shown !== want) wrong.set(`command ${command} ${hex(param)} is ${want}`, shown);
    })));
    expect([...wrong].slice(0, 12)).toEqual([]);
    expect(seen.size, 'the song uses commands').toBeGreaterThan(0);
  }, 60_000);
});
