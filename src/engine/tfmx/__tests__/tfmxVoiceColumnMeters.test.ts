/**
 * TFMX scopes, VU levels and note-start flashes follow the grid's columns, and a
 * grid column is a Paula voice (the voice a note command names), not a trackstep
 * track. While they followed the tracks, a column with no notes showed a live
 * meter and scope (the voices its same-numbered track drove) and a column full
 * of notes could show a dead one (owner 2026-12-09: "tfmx shows empty channels
 * sometimes but they play audio").
 *
 * The feed stays 8 channels wide, the width of the grid (7V songs use voice 7).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { startWorklet, loadSharedWorkletScripts, songBuffer, stereoOutputs } from '../../__tests__/workletHarness';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { TFMX_NOTE_EFFTYP } from '@/types/tfmxNative';

beforeAll(loadSharedWorkletScripts);

type Feed = { type?: string; step?: number; noteStarts?: number[]; channels?: Int16Array[] };

/** Play `name` to the end of trackstep `step`; note starts gained and scope peak per channel inside that step. */
async function meterStep(name: string, step: number): Promise<{ starts: number[]; peaks: number[]; gridNotes: number[]; scopeChannels?: number }> {
  const mdat = songBuffer(`public/data/songs/tfmx/mdat.${name}`);
  const song = parseTFMXFile(mdat.slice(0), `mdat.${name}`);
  const pattern = song.patterns[song.tfmxNative!.gridSteps.indexOf(step)];
  // A row is the song's step (owner 2026-12-17): notes of one voice in one row stack, the note column holds one and
  // each other one shows as a K effect column. Nothing is dropped, so both count.
  const typs = ['effTyp', 'effTyp2', 'effTyp3', 'effTyp4', 'effTyp5', 'effTyp6', 'effTyp7', 'effTyp8'] as const;
  const gridNotes = pattern.channels.map((c) => c.rows.reduce((n, r) => n + (r.note > 0 && r.note < 97 ? 1 : 0) + typs.filter((k) => r[k] === TFMX_NOTE_EFFTYP).length, 0));

  const { proc, send, posted } = await startWorklet('tfmx', 'TFMX');
  await send({ type: 'loadModule', mdatBuffer: mdat, smplBuffer: songBuffer(`public/data/songs/tfmx/smpl.${name}`), subsong: 0 });
  const loaded = posted.find((m) => m.type === 'moduleLoaded') as { scopeChannels?: number } | undefined;
  await send({ type: 'modulePlay' });

  let at = -1;
  let first: number[] | undefined;
  let last: number[] = [];
  const peaks = new Array<number>(8).fill(0);
  for (let block = 0; block < 42000 && at <= step; block++) {
    const from = posted.length;
    proc.process([], stereoOutputs(37));
    for (const m of posted.slice(from) as Feed[]) {
      if (m.type === 'modulePosition') at = m.step ?? at;
      if (at !== step) continue;
      if (m.type === 'chLevels' && m.noteStarts) { first ??= [...m.noteStarts]; last = [...m.noteStarts]; }
      m.channels?.forEach((ch, c) => { for (const s of ch) peaks[c] = Math.max(peaks[c], Math.abs(s)); });
    }
  }
  expect(at).toBeGreaterThan(step);
  return { starts: last.map((s, c) => s - first![c]), peaks, gridNotes, scopeChannels: loaded?.scopeChannels };
}

describe('TFMX channel meters and scopes per grid voice column', () => {
  it('hbtitle step 4: the empty third column gets no note starts, the fourth gets its drums', async () => {
    const { starts, gridNotes, scopeChannels } = await meterStep('hbtitle', 4);
    expect(scopeChannels).toBe(8);
    // The tracks of the first and fourth column loop: the decoder plays four passes in this step and the grid shows
    // each pass (owner 2026-12-18), so 4 x 4 and 4 x 7 notes. The seven drum notes of a pass hold two on one tick:
    // nothing is dropped (owner 2026-12-17), one is in the note column and one in a K effect column.
    expect(gridNotes.slice(0, 4)).toEqual([16, 6, 0, 28]);
    // The real decoder starts the first column's notes that often in the step (measured: starts 16, 3, 0, 16).
    expect(starts[0]).toBe(gridNotes[0]);
    expect(starts[2]).toBe(0);
    expect(starts[3]).toBeGreaterThan(0);
  }, 120000);

  it('turrican_bonus step 17: the fourth column holds 18 notes and its meter and scope are live', async () => {
    const { starts, peaks, gridNotes } = await meterStep('turrican_bonus', 17);
    expect(gridNotes[3]).toBe(18);
    expect(starts[3]).toBeGreaterThan(0);
    expect(peaks[3]).toBeGreaterThan(0);
    // Four voices: columns 4-7 hold no notes and stay silent.
    expect(Math.max(...peaks.slice(4))).toBe(0);
  }, 120000);
});
