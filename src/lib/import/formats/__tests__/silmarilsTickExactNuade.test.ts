/**
 * Silmarils grid vs the real replayer, tick by tick (nuade C port, Nuade.wasm). At every tick of the stream each voice must hold
 * the note and the instrument slot of its last grid note. A row lasts as long as its wait byte says (sil_music_tick): the wait
 * counts down from units * 256 by the tempo's rate, and the batch behind it runs on the tick that finds at most one rate left.
 * The sample bytes are checked in ../../__tests__/amigaPlayerSamples.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { songFile } from '../../__tests__/helpers/playerInstruments';
import { parseSilmarilsFile } from '../SilmarilsParser';

const RATE = 48000;
/** SIL_TICK_LENGTH at the PAL CIA clock. */
const TICK_FRAMES = RATE * 0xCD0 / 709379;

/** The wait units that close each row, from the raw stream (`block`: file offset of the music block). */
function rowWaits(b: Uint8Array, block: number): number[] {
  const waits: number[] = [];
  let command = 0;
  for (let at = block + 6; ;) {
    if (b[at] === 0xff) {
      command = b[at + 1] & 0x3f;
      at += 2;
      if (command === 0) return waits;
    } else if (b[at] >= 0x80) { waits.push(b[at++] - 0x80); continue; }
    at += command === 1 ? 2 : command === 2 ? 1 : 0;
  }
}

/** A main file (sil_container_parse) that fills slot n with sample block n: silmarils_smallest.mok has no samples of its own. */
function standInMainFile(slots: number): Uint8Array {
  const script = [...Array.from({ length: slots }, (_, n) => [0xcd, 0, n, 0, n, 0, 0]).flat(), 0x3f];
  const header = 0x18 + script.length + (script.length & 1);
  const table = header + 0x58;
  const first = table + 4 * (slots + 1);
  const size = 0x10 + 64;
  const out = new Uint8Array(first + slots * size);
  const v = new DataView(out.buffer);
  v.setUint16(4, 0x16);
  v.setUint32(0x0e, header);
  v.setUint16(0x12, 0x20);
  v.setUint16(0x16, 0x20);
  out.set(script, 0x18);
  v.setUint32(header, 0x58);
  v.setUint32(header + 0x0c, 0x58);
  v.setUint16(header + 0x10, slots);
  for (let n = 0; n < slots; n++) {
    const block = first + n * size;
    v.setUint32(table + 4 * n, block - (table + 4 * n));
    out[block] = 1;
    v.setUint32(block + 2, size);
    out.fill(0x20, block + 0x10, block + size);
  }
  return out;
}

interface Case { bytes: Uint8Array; name: string; pattern: number; block: number; rate: number; main?: Uint8Array }

async function compare({ bytes, name, pattern, block, rate, main }: Case) {
  const song = parseSilmarilsFile(bytes.slice().buffer, name);
  const transpose = song.uadePatternLayout!.playTranspose;
  const waits = rowWaits(bytes, block);
  const { channels, length } = song.patterns[pattern];
  expect(length).toBe(waits.length);
  const h = await NuadeHeadless.create(RATE);
  h.clearFiles();
  if (main) h.addFile('silmarils', main);
  h.open(bytes, name, 'silmarils');
  if (!h.start(pattern)) throw new Error(`nuade refused ${name}`);
  const held = channels.map(() => ({ note: -1, instrument: -1 }));
  const mismatches: string[] = [];
  let frame = 0, tick = 0, notes = 0;
  for (let row = 0; row < length; row++) {
    channels.forEach((c, ch) => {
      const cell = c.rows[row];
      if (!cell.note) return;
      held[ch] = { note: cell.note - 1 + (transpose?.(pattern, row, ch) ?? 0), instrument: cell.instrument - 1 };
      notes++;
    });
    const ticks = Math.max(1, Math.ceil(waits[row] * 256 / rate));
    for (let t = 0; t < ticks; t++, tick++) {
      const middle = Math.round((tick + 0.5) * TICK_FRAMES);
      h.render(middle - frame);
      frame = middle;
      const s = h.snapshot(frame)!;
      held.forEach((want, ch) => {
        const v = s.voices[ch];
        if (v.note !== want.note || v.instrument !== want.instrument) mismatches.push(`${row}.${t} ch${ch} grid ${want.note}/${want.instrument} player ${v.note}/${v.instrument}`);
      });
    }
  }
  h.close();
  h.clearFiles();
  console.log(`TICKEXACT silmarils ${name} ${pattern}: ticks=${tick} notes=${notes} mismatches=${mismatches.length}`);
  return { song, notes, mismatches: mismatches.slice(0, 10) };
}

describe('Silmarils grid matches the nuade replayer per tick', () => {
  const boston = () => ({ bytes: songFile('silmarils/bostonbombclub.mok'), name: 'bostonbombclub.mok', pattern: 0, block: 0x5dbc });

  // rate = (tempo << 3) - 7; tempo 32
  it('bostonbombclub.mok', async () => {
    const r = await compare({ ...boston(), rate: 249 });
    expect(r.mismatches).toEqual([]);
    expect(r.notes).toBe(61);
  });

  // tempo 32: the script's music statement passes 0x7F, then 0x20, and choose_music (sil_script.c) takes the second as the tempo
  it.each([[0, 0xee, 1175], [1, 0x1bc2, 699]])('silmarils_smallest.mok music block %i, with a stand-in main file', async (pattern, block, notes) => {
    const r = await compare({ bytes: songFile('silmarils/silmarils_smallest.mok'), name: 'silmarils_smallest.mok', pattern, block, rate: 249, main: standInMainFile(32) });
    expect(r.mismatches).toEqual([]);
    expect(r.notes).toBe(notes);
    // The samples are in the main file: the instruments the notes name exist, and stay empty.
    expect(r.song.instruments.some((i) => i.synthType === 'Sampler')).toBe(false);
    const ids = new Set(r.song.instruments.map((i) => i.id));
    expect(r.song.patterns.every((p) => p.channels.every((c) => c.rows.every((x) => !x.note || ids.has(x.instrument))))).toBe(true);
  });

  it("a slot's note base is a play-time transpose, the cell keeps the typed note", async () => {
    const song = boston();
    const bytes = song.bytes.slice();
    const at = Buffer.from(bytes).indexOf(Buffer.from([0xcd, 0, 0, 0, 0, 0, 0]));
    expect(at).toBeGreaterThan(0);
    bytes[at + 6] = 0xf4; // slot 0: note base -12
    // A note base in any slot takes the 7 off the rate away.
    const r = await compare({ ...song, bytes, rate: 256 });
    expect(r.mismatches).toEqual([]);
    expect(r.song.uadePatternLayout!.playTranspose!(0, 0, 0)).toBe(-12);
    const typed = parseSilmarilsFile(song.bytes.slice().buffer, song.name).patterns[0];
    expect(r.song.patterns[0].channels.map((c) => c.rows.map((x) => x.note))).toEqual(typed.channels.map((c) => c.rows.map((x) => x.note)));
  });
});
