/**
 * Nick Jones' PC Ad Lib driver: "first samurai.mus" is the resident x86 driver with its music behind it.
 * The shipped AdPlug WASM must make the register writes that x86 code makes, tick for tick, and its
 * grid must show the note bytes that code reads. The oracle runs the code in the file itself.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { parseModuleToSong } from '../../parseModuleToSong';
import { invalidateAdPlugModule } from '../AdPlugWasmExtractor';
import { X86DriverOracle } from './x86DriverOracle';

const root = path.resolve(__dirname, '../../../../..');
const songs = path.join(root, 'public/data/songs');
const image = new Uint8Array(readFileSync(path.join(songs, 'ad-lib/MUS/Nick Jones/first samurai.mus')));

const RESET = 0x3bd, QUEUE_SOUND = 0x423, TICK = 0x340;
const SOUNDS = [30, 31, 32, 33];           // the control-channel sounds that start a whole piece
const LENGTHS = [1203, 319, 447, 11519];   // ticks at 50 Hz until the longest voice loop came round
const CHANNEL = (ch: number, field: number): number => 0x4a + ch * 0x40 + field;

interface AdPlug {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _adplug_init(rate: number): number;
  _adplug_load(data: number, length: number, name: number): number;
  _adplug_rewind(subsong: number): void;
  _adplug_get_subsongs(): number;
  _adplug_get_patterns(): number;
  _adplug_get_position(): number;
  _adplug_get_row(): number;
  _adplug_get_note(pattern: number, row: number, channel: number): number;
  _adplug_tick_writes(out: number, maxPairs: number): number;
}

async function loadedModule(): Promise<AdPlug> {
  const js = readFileSync(path.join(root, 'public/adplug/AdPlugPlayer.js'), 'utf8');
  const create = new Function(`${js}\nreturn createAdPlugPlayer;`)() as (o: object) => Promise<AdPlug>;
  const m = await create({ wasmBinary: readFileSync(path.join(root, 'public/adplug/AdPlugPlayer.wasm')) });
  m._adplug_init(44100);
  const copy = (b: Uint8Array): number => { const p = m._malloc(b.length); m.HEAPU8.set(b, p); return p; };
  expect(m._adplug_load(copy(image), image.length, copy(new TextEncoder().encode('first samurai.mus\0')))).toBe(0);
  return m;
}

function oracleAt(sound: number): { oracle: X86DriverOracle; start: Array<[number, number]> } {
  const oracle = new X86DriverOracle(image);
  return { oracle, start: [...oracle.call(RESET), ...oracle.call(QUEUE_SOUND, sound)] };
}

describe('first samurai.mus', () => {
  it.each(SOUNDS.map((sound, piece) => ({ piece, sound })))(
    'piece $piece makes the driver\'s own register writes on every tick', async ({ piece, sound }) => {
      const m = await loadedModule();
      expect(m._adplug_get_subsongs()).toBe(4);
      m._adplug_rewind(piece);
      const { oracle, start } = oracleAt(sound);
      const out = m._malloc(2048);
      let mismatches = 0, writes = 0;
      for (let tick = 0; tick < 12000; tick++) {   // past the end of the longest piece
        const want = [...(tick ? [] : start), ...oracle.call(TICK)].flat();
        const pairs = m._adplug_tick_writes(out, 1024);
        const got = m.HEAPU8.subarray(out, out + pairs * 2);
        writes += pairs;
        if (want.length !== got.length || want.some((v, i) => v !== got[i])) mismatches++;
      }
      expect(writes).toBeGreaterThan(200);
      expect(mismatches).toBe(0);
    }, 120_000);

  it.each(SOUNDS.map((sound, piece) => ({ piece, sound })))(
    'piece $piece shows the note byte of every key-on, on the row that plays', async ({ piece, sound }) => {
      const m = await loadedModule();
      m._adplug_rewind(piece);
      const { oracle } = oracleAt(sound);
      const out = m._malloc(2048);
      const keyed = new Array<boolean>(9).fill(false);
      const wrong: string[] = [];
      let keyOns = 0;
      for (let tick = 1; tick <= LENGTHS[piece]; tick++) {
        const writes = oracle.call(TICK);
        m._adplug_tick_writes(out, 1024);
        const on = new Set<number>();
        for (const [reg, value] of writes) {
          if (reg < 0xb0 || reg > 0xb8) continue;
          const ch = reg - 0xb0;
          if (value & 0x20 && !keyed[ch]) on.add(ch);
          keyed[ch] = (value & 0x20) !== 0;
        }
        for (const ch of on) {
          if (!keyed[ch]) continue;   // a voice reset pulses the key bit within one tick: no note
          keyOns++;
          const cell = m._adplug_get_note(m._adplug_get_position(), m._adplug_get_row(), ch);
          // Note byte 60 is 260 Hz (block 4, F-number 0x157), middle C: grid note 49, C-4.
          const typed = oracle.memory[CHANNEL(ch, 0x1e)], instrument = oracle.memory[CHANNEL(ch, 0x3b)];
          if ((cell & 0xff) !== typed - 60 + 49 || (cell >> 8 & 0xff) !== instrument + 1)
            wrong.push(`tick ${tick} channel ${ch}: driver ${typed}/${instrument}, grid ${cell & 0xff}/${cell >> 8 & 0xff}`);
        }
      }
      let cells = 0;
      for (let p = 0; p < m._adplug_get_patterns(); p++)
        for (let r = 0; r < 64; r++)
          for (let ch = 0; ch < 9; ch++) if (m._adplug_get_note(p, r, ch) >> 8 & 0xff) cells++;
      expect(wrong.slice(0, 5)).toEqual([]);
      expect(cells).toBe(keyOns);
    }, 120_000);

  describe('through parseModuleToSong', () => {
    beforeAll(() => {
      vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.stubGlobal('fetch', async (url: string) => {
        const f = path.join(root, 'public', url.split('?')[0]);
        return new Response(readFileSync(f), { headers: { 'Content-Type': f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
      });
    });
    afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

    it('opens with its grid and its 31 instruments', async () => {
      const song = await parseModuleToSong(new File([image], 'first samurai.mus'));
      expect(song.adplugFileData).toBeTruthy();
      expect(song.patterns[0].channels.length).toBe(9);
      expect(song.instruments.length).toBe(31);
      const notes = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note > 0 && r.note < 97)));
      expect(notes.length).toBe(192);   // the key-ons only: a key-off is 97, not a B-7
      expect(song.patterns.some((p) => p.channels.some((c) => c.rows.some((r) => r.note === 97)))).toBe(true);
    }, 180_000);

    it.each(['boogie.mus', 'comic.mus', 'doink.mus'])('%s is still refused', async (name) => {
      const file = new File([readFileSync(path.join(songs, 'karl-morton', name))], name);
      await expect(parseModuleToSong(file)).rejects.toThrow('no player for this .mus');
    }, 180_000);
  });
});
