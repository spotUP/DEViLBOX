/**
 * PreTracker sections are found where `pre_song_init` in pretracker-wasm/src/pretracker/pretracker.c finds them.
 *
 * The version 0x1e bytes below are built by hand from that function. No real 0x1e song has been tried: none is available
 * here, so these tests prove agreement with the C source, not with a file saved by PreTracker 1.5.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PreTrackerEngine, type PreTrackerWaveInfo } from '@/engine/pretracker/PreTrackerEngine';
import { parsePreTrackerFile } from '@/lib/import/formats/PreTrackerParser';
import { exportAsPreTracker } from '../PreTrackerExporter';

const LONG_NAME = 'ABCDEFGHIJKLMNOPQRSTUV'; // 22 characters: the longest a name can be

/** Two subsongs; the first one's patterns are stored after the second one's. */
function version1eSong() {
  const ORDER = 92, PATTERNS = 132, NAMES = 156;
  const names = [...Buffer.from(`Bass\0${LONG_NAME}\0`), ...new Array(62).fill(0)];
  const bytes = new Uint8Array(NAMES + names.length + 2 * 8 + 24);
  const v = new DataView(bytes.buffer);
  bytes.set([0x50, 0x52, 0x54, 0x1e]);
  [ORDER, PATTERNS, NAMES, NAMES + names.length + 16].forEach((o, i) => v.setUint32(4 + i * 4, o));
  bytes.set(Buffer.from('My Song'), 0x14);
  bytes.set(Buffer.from('Me'), 0x28);
  // The older versions' fields hold other values here, so reading them would show.
  bytes.set([9, 9, 9, 9, 2, 0], 0x3c);
  bytes[0x5a] = 2;
  bytes.set([1, 2, 2, 2, 0, 0, 0, 12], ORDER); // restart 1, 2 patterns, 2 steps, 2 positions, patterns at +12
  bytes.set([0, 1, 4, 1, 0, 0, 0, 0], ORDER + 8); // 1 pattern, 4 steps, 1 position, patterns at +0
  bytes.set([1, 0, 0, 0, 0, 0, 0, 0, 2, 5, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], ORDER + 16);
  bytes.set([0x01, 0x10, 0, 0x02, 0x10, 0, 0x03, 0x10, 0, 0x04, 0x10, 0], PATTERNS);
  bytes.set([0x0a, 0x1c, 0x20, 0x0b, 0x20, 0, 0x0c, 0x20, 0, 0x0d, 0x10, 0], PATTERNS + 12);
  bytes.set(names, NAMES);
  return { bytes, firstSubsongPatterns: PATTERNS + 12 };
}

const load = (b: Uint8Array) => parsePreTrackerFile(b.slice().buffer as ArrayBuffer, 'x.prt');

afterEach(() => { vi.restoreAllMocks(); });

describe('PreTracker version 0x1e (hand-built from the C source, no real song)', () => {
  it('reads the first subsong through its own header', async () => {
    const song = await load(version1eSong().bytes);
    expect(song.songLength).toBe(2);
    expect(song.restartPosition).toBe(1);
    expect(song.patterns.map((p) => p.length)).toEqual([2, 2]);
    expect(song.patterns.map((p) => p.channels[0].rows.map((r) => [r.note, r.instrument]))).toEqual([
      [[0x0a + 12, 1], [0x0b + 12, 2]],
      [[0x0c + 12, 2], [0x0d + 12, 1]],
    ]);
    expect(song.patterns[1].importMetadata?.prtTransposeMap?.[0]).toBe(5);
    expect(song.instruments.map((i) => i.name)).toEqual(['Bass', LONG_NAME]);
    expect(song.instruments[0].pretracker).toMatchObject({ title: 'My Song', author: 'Me', subsongCount: 2 });
  });

  it('saves an edit into the pattern the first subsong plays', async () => {
    const { bytes, firstSubsongPatterns } = version1eSong();
    const song = await load(bytes);
    song.patterns[1].channels[0].rows[1].note = 0x15 + 12;
    const out = await exportAsPreTracker('x', song.patterns, song.preTrackerFileData);
    const saved = new Uint8Array(await out.data.arrayBuffer());
    expect([...saved.keys()].filter((i) => saved[i] !== bytes[i])).toEqual([firstSubsongPatterns + 9]);
    expect(saved[firstSubsongPatterns + 9]).toBe(0x15);
  });
});

describe('PreTracker export with a running engine', () => {
  it('writes wave data after the wave names, not over them', async () => {
    const raw = new Uint8Array(readFileSync('public/data/songs/pretracker/the little things.prt'));
    const blank = new Proxy({}, { get: () => 0 }) as PreTrackerWaveInfo;
    const lastWave = raw[0x41] - 1;
    vi.spyOn(PreTrackerEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(PreTrackerEngine, 'getInstance').mockReturnValue({
      requestRawFile: async () => raw,
      requestMetadata: async () => ({ title: 'x' }),
      requestAllWaveInfo: async () => Array.from({ length: lastWave + 1 }, (_, i) => (i === lastWave ? blank : null)),
      requestAllRawInstInfo: async () => [],
    } as unknown as PreTrackerEngine);

    const out = new Uint8Array(await (await exportAsPreTracker('x')).data.arrayBuffer());
    // The last wave's 42 bytes are the last 42 bytes of this file.
    const expected = raw.slice().fill(0, raw.length - 42);
    expect([...out.keys()].filter((i) => out[i] !== expected[i])).toEqual([]);
  });
});
