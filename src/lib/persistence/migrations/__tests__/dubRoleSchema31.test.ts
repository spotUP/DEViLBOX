import { describe, it, expect } from 'vitest';
import { migrateSavedProject, CURRENT_SCHEMA } from '../index';

type Snap = { schemaVersion: number; mixer: { channels: Array<Record<string, unknown>> } };

const snapshot = (schemaVersion: number): Snap => ({
  schemaVersion,
  mixer: { channels: [
    { volume: 0.8, dubSend: 0.2, dubRole: 'skank' },
    { volume: 1, dubRole: 'skank' },
    { volume: 1, dubRole: 'lead' },
    { volume: 1, dubRole: 'percussion' },
  ] },
});

describe('schema 30 -> 31 (dub role picks belong to their song)', () => {
  it('is schema 31 or later', () => {
    expect(CURRENT_SCHEMA).toBeGreaterThanOrEqual(31);
  });

  it('drops the role picks a v30 recovery snapshot carries, keeps the rest of the channel', () => {
    // sleng teng 2026-12-05: Skank / Skank / Lead / Drums inherited from an earlier song came back on every restore.
    const p = snapshot(30);
    migrateSavedProject(p, 30);
    expect(p.mixer.channels.map((c) => c.dubRole)).toEqual([undefined, undefined, undefined, undefined]);
    expect(p.mixer.channels[0]).toEqual({ volume: 0.8, dubSend: 0.2 });
    expect(p.schemaVersion).toBe(CURRENT_SCHEMA);
  });

  it('keeps picks in a v31 save, made on the song it carries', () => {
    const p = snapshot(31);
    migrateSavedProject(p, 31);
    expect(p.mixer.channels.map((c) => c.dubRole)).toEqual(['skank', 'skank', 'lead', 'percussion']);
  });
});
