/**
 * PreTracker export with no running engine writes the song's loaded .prt bytes back byte for byte, and an edited cell
 * lands in its own 3 bytes and reloads as the edit.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsePreTrackerFile } from '@/lib/import/formats/PreTrackerParser';
import { exportAsPreTracker } from '../PreTrackerExporter';

const FIXTURE = 'public/data/songs/pretracker/the little things.prt';

async function load(bytes: Uint8Array) {
  return parsePreTrackerFile(bytes.slice().buffer as ArrayBuffer, 'the little things.prt');
}

async function save(song: Awaited<ReturnType<typeof load>>): Promise<Uint8Array> {
  const out = await exportAsPreTracker('the little things', song.patterns, song.preTrackerFileData);
  return new Uint8Array(await out.data.arrayBuffer());
}

describe('PreTracker export without a live engine', () => {
  it('unedited export is byte-identical', async () => {
    const raw = new Uint8Array(readFileSync(FIXTURE));
    const out = await save(await load(raw));
    expect(out.length).toBe(raw.length);
    expect(out.every((b, i) => b === raw[i])).toBe(true);
  });

  it('one edited cell changes only its 3 bytes and reloads as the edit', async () => {
    const raw = new Uint8Array(readFileSync(FIXTURE));
    const song = await load(raw);
    const p = song.patterns.findIndex((pat) => (pat.importMetadata?.prtTrackMap?.[0] ?? 0) > 0);
    expect(p).toBeGreaterThanOrEqual(0);
    const cell = song.patterns[p].channels[0].rows[1];
    cell.note = cell.note === 49 ? 50 : 49;
    cell.instrument = 2;
    const out = await save(song);
    expect(out.length).toBe(raw.length);
    const diffs = [...out.keys()].filter((i) => out[i] !== raw[i]);
    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs.length).toBeLessThanOrEqual(3);
    const back = (await load(out)).patterns[p].channels[0].rows[1];
    expect([back.note, back.instrument]).toEqual([cell.note, 2]);
  });
});
