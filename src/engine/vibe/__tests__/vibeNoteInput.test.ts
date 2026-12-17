/**
 * VibeCore note input (public/vibe/vibeCore.js): a firmware flagged noteInput 'keys' in vibeFirmwareFlags.json
 * (keybed only, measured by tools/vibe-hub-check.ts) gets tracker notes as VIBE_EV_KEY, every other firmware as MIDI.
 */
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import flags from '../vibeFirmwareFlags.json';

interface Core { noteInput: string; event: (...a: number[]) => void; noteOn(n: number, v: number): void; noteOff(n: number): void; allNotesOff(): void }
const root = resolve(__dirname, '../../../..');

async function fakeCore(noteInput: 'midi' | 'keys') {
  const mod = (await import(/* @vite-ignore */ pathToFileURL(resolve(root, 'public/vibe/vibeCore.js')).href)) as {
    VibeCore: { prototype: object }; VIBE_EV: Record<string, number>;
  };
  const events: number[][] = [];
  const core = Object.assign(Object.create(mod.VibeCore.prototype) as Core, { noteInput, event: (...a: number[]) => events.push(a) });
  return { core, events, EV: mod.VIBE_EV };
}

describe('VibeCore note input', () => {
  it('sends notes as keybed keys for a keys firmware, folding octaves into the 25 keys', async () => {
    const { core, events, EV } = await fakeCore('keys');
    core.noteOn(60, 127); core.noteOff(60); core.noteOn(36, 64); core.noteOn(90, 64);
    expect(events.map((e) => e.slice(0, 3))).toEqual([[EV.KEY, 12, 1], [EV.KEY, 12, 0], [EV.KEY, 0, 1], [EV.KEY, 18, 1]]);
    expect(events[0][3]).toBe(1);
    events.length = 0; core.allNotesOff();
    expect(events).toHaveLength(25);
    expect(events.every((e) => e[0] === EV.KEY && e[2] === 0)).toBe(true);
  });

  it('sends MIDI notes, never keys, for an unflagged firmware', async () => {
    const { core, events, EV } = await fakeCore('midi');
    core.noteOn(60, 100);
    expect(events).toEqual([[EV.MIDI, 0, 1, 0, 0x90 | 60 << 8 | 100 << 16]]);
  });

  it('flags keybed-only firmwares and not note-playing ones', () => {
    const f = flags as Record<string, { noteInput?: string }>;
    expect(f.atek303?.noteInput).toBe('keys');
    expect(f.amb?.noteInput).toBeUndefined();
  });
});
