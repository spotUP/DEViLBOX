/**
 * Clearing a note of a Ron Klaren song and saving: the note is gone and nothing else moves. The player has no empty row (a note byte
 * below 0x80 always starts a note, index 0 is period 6848), so the time goes to the event before it, or to a hold (portamento by 0).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRonKlarenFile } from '@/lib/import/formats/RonKlarenParser';
import { RK_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { exportRonKlaren } from '@/lib/export/RonKlarenExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const read = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/ron-klaren', name)));
/** The module with the instruction that restarts the envelope on a portamento (clr.w x(a0)) replaced by a test: a module of the other kind. */
function withoutEnvelopeRestart(file: Uint8Array): Uint8Array {
  const out = file.slice();
  let changed = 0;
  for (let i = 32; i + 12 < out.length; i += 2) {
    if (out[i] === 0x0c && out[i + 1] === 0x12 && out[i + 2] === 0 && out[i + 3] === 0x81 && out[i + 8] === 0x42 && out[i + 9] === 0x68) { out[i + 8] = 0x4a; changed++; }
  }
  if (!changed) throw new Error('no envelope restart found');
  return out;
}
type At = { p: number; c: number; r: number };
const key = (song: TrackerSong, { p, c, r }: At) => song.uadePatternLayout!.getCellFileOffset!(p, r, c);
const noteCells = (song: TrackerSong): At[] => song.patterns.flatMap((pat, p) => pat.channels.flatMap((ch, c) => ch.rows.flatMap((x, r) => (x.note && key(song, { p, c, r }) >= 0 ? [{ p, c, r }] : []))));
const heard = (song: TrackerSong) => song.patterns.map((p) => p.channels.map((c) => c.rows.map((x) => [x.note, x.note ? x.instrument : 0, x.effTyp, x.eff, x.effTyp2, x.eff2])));

async function clear(file: Uint8Array, name: string, pick: number) {
  const song = parseRonKlarenFile(file, name)!;
  const at = noteCells(song)[pick];
  const offset = key(song, at);
  setGridBaseline(baselineOf(song.patterns));
  const want = heard(song);
  const places = noteCells(song).filter((same) => key(song, same) === offset);
  for (const same of places) want[same.p][same.c][same.r] = [0, 0, 0, 0, 0, 0];
  song.patterns[at.p].channels[at.c].rows[at.r] = { ...song.patterns[at.p].channels[at.c].rows[at.r], note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const res = await exportRonKlaren(song);
  setGridBaseline(null);
  const back = parseRonKlarenFile(res.data, name)!;
  const got = heard(back);
  // A hold is a portamento command and shows as one, by 0 per tick: no note, and no slide.
  let holds = 0;
  for (const { p, c, r } of places) {
    const [note, , effect, , step, by] = got[p][c][r];
    if (note === 0 && effect === RK_FX.portamentoEnd && step === RK_FX.portamentoIncrement && by === 0) { got[p][c][r] = [0, 0, 0, 0, 0, 0]; holds++; }
  }
  return { want, got, holds, warnings: res.warnings, data: res.data, back };
}

afterEach(() => setGridBaseline(null));

describe('Ron Klaren: a cleared note is gone from the saved song', () => {
  it.each(['astra 2.rk', 'astra_2.rk', 'rk.journey'])('%s: every 40th note, each on its own', async (name) => {
    for (const [kind, file] of [['restarts', read(name)], ['holds', withoutEnvelopeRestart(read(name))]] as const) {
      const count = noteCells(parseRonKlarenFile(file, name)!).length;
      let cleared = 0, refused = 0;
      for (let pick = 0; pick < count; pick += 40) {
        const { want, got, warnings, data } = await clear(file, name, pick);
        if (warnings.length > 0) {
          refused++;
          expect(warnings.join()).toContain('restarts the envelope');
          expect(Buffer.from(data).equals(Buffer.from(file)), 'a refused edit leaves the file alone').toBe(true);
          continue;
        }
        cleared++;
        expect(got, `${kind} note ${pick}`).toEqual(want);
      }
      console.log(`${name} (${kind}): ${cleared} cleared, ${refused} refused`);
      expect(cleared).toBeGreaterThan(0);
      if (kind === 'holds') expect(refused).toBe(0);
    }
  }, 120_000);

  it('a note typed where one was cleared to a hold replaces the hold', async () => {
    const file = withoutEnvelopeRestart(read('astra 2.rk'));
    const first = await clear(file, 'astra 2.rk', 0);
    const song = first.back;
    expect(first.holds).toBeGreaterThan(0);
    const original = parseRonKlarenFile(file, 'astra 2.rk')!;
    const at = noteCells(original)[0];
    setGridBaseline(baselineOf(song.patterns));
    const cell = original.patterns[at.p].channels[at.c].rows[at.r];
    song.patterns[at.p].channels[at.c].rows[at.r] = { ...song.patterns[at.p].channels[at.c].rows[at.r], note: cell.note, instrument: cell.instrument };
    const res = await exportRonKlaren(song);
    expect(res.warnings).toEqual([]);
    const again = parseRonKlarenFile(res.data, 'astra 2.rk')!;
    expect(again.patterns.map((p) => p.channels.map((c) => c.rows.map((x) => [x.note, x.note ? x.instrument : 0]))))
      .toEqual(original.patterns.map((p) => p.channels.map((c) => c.rows.map((x) => [x.note, x.note ? x.instrument : 0]))));
  });
});
