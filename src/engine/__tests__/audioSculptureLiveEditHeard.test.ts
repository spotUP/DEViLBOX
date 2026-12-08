/**
 * An AM knob turned on an Audio Sculpture song is heard in the running song (AS-4, 2026-12-08).
 *
 * The song (.adsc + .as bank) plays on UADE, whose 68k player reads each AM instrument's 120-byte
 * block of the .as bank from chip RAM. The knob's edit goes through writeAMBlock (the one writer
 * of the layout) and writeAMBlockToChipRam, the path StartrekkerAMControls takes, into the real
 * UADE wasm mid-play. Two players of the same song: untouched, and edited after 2 s. Their Paula
 * write streams are equal up to the edit and differ after it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openUade, PaulaSession, chipRamEngine, type PaulaWrite } from './gridOracle';
import { addUadeCompanion, type UadeWasm } from '@/engine/uade/uadeWasmInstance';
import { parseStartrekkerAMFile } from '@/lib/import/formats/StartrekkerAMParser';
import { writeAMBlock } from '@/engine/startrekker-am/stamNtBlock';
import { writeAMBlockToChipRam } from '@/engine/startrekker-am/amLiveEdit';
import { DEFAULT_STARTREKKER_AM } from '@/types/instrument/defaults';

const dir = resolve(__dirname, '../../../public/data/songs/audio-sculpture/_unknown');
const file = (f: string): Uint8Array => new Uint8Array(readFileSync(resolve(dir, f)));
const adsc = file('turtle-ready.adsc');
const bank = file('turtle-ready.adsc.as');
const EDIT_AT = 200; // 10 ms chunks: 2 s
const CHUNKS = 800;

/** Play the pair; at EDIT_AT run `edit` on the live chip RAM. One string per chunk of Paula writes. */
async function play(edit?: (session: PaulaSession) => Promise<void>): Promise<string[]> {
  const mod = await openUade();
  expect(addUadeCompanion(mod as unknown as UadeWasm, 'turtle-ready.adsc.as', bank.slice().buffer, 'test')).toBe(true);
  const session = new PaulaSession(mod, adsc, 'turtle-ready.adsc');
  const fmt = (w: PaulaWrite[]) => w.filter((x) => x.voice < 4).map((x) => `${x.voice}:${x.reg}:${x.value}`).join(',');
  const out = [fmt(session.drain())];
  for (let c = 1; c <= CHUNKS; c++) {
    if (c === EDIT_AT && edit) await edit(session);
    const w = session.step();
    if (!w) break;
    out.push(fmt(w));
  }
  session.close();
  return out;
}

describe('an AM knob edit on an Audio Sculpture song is heard in the running song', () => {
  it('changes the Paula output from the edit on, and only from the edit on', async () => {
    const song = parseStartrekkerAMFile(adsc.slice().buffer, 'turtle-ready.adsc', bank.slice().buffer);
    const am = song.instruments.map((inst, i) => ({ inst, n: i + 1 })).filter(({ inst }) => inst.synthType === 'StartrekkerAMSynth');
    expect(am.length).toBeGreaterThan(0);

    const before = await play();
    let placed = 0;
    const after = await play(async (session) => {
      const edited = bank.slice();
      for (const { inst, n } of am) {
        // Start level and attack target to full and attack instant: every AM note's volume changes.
        writeAMBlock(edited, n, { ...DEFAULT_STARTREKKER_AM, ...inst.startrekkerAM, basePeriod: 0, attackTarget: 0x7fff, attackRate: 0x7fff });
        if (await writeAMBlockToChipRam(edited, n, chipRamEngine(session.mod))) placed++;
      }
    });

    expect(placed).toBe(am.length);
    expect(before.length).toBe(CHUNKS + 1); // the song played the whole window
    expect(after.length).toBe(before.length);
    expect(after.slice(0, EDIT_AT)).toEqual(before.slice(0, EDIT_AT));
    const differing = after.slice(EDIT_AT).filter((c, i) => c !== before[EDIT_AT + i]).length;
    expect(differing).toBeGreaterThan(0);
  }, 60_000);
});
