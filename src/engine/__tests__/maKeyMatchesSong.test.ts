/**
 * 2026-12-25: a key on a synthesis-wave instrument of a Music Assembler song was silent. It now plays a copy of the song
 * with one note in it (maKeyModule). The walk, held to the 68k player by musicAssemblerWalkMatchesPlayer.test.ts, writes
 * the same periods and volumes for the key as for the song's own note, tick by tick, until the song's next event.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { maKeyModule } from '@/lib/export/MusicAssemblerExporter';
import { loadMaModule } from '@/lib/import/formats/maModule';
import { walkMusicAssembler, MA_WALK } from '@/lib/import/formats/maWalk';
import { MA_FILES } from './maOracle';

const open = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
let compared = 0;

describe('Music Assembler: a key is the note the song plays', () => {
  it.each(MA_FILES.map((f) => [basename(f), f]))('%s', (_name, path) => {
    const file = open(path);
    const song = loadMaModule(new Uint8Array(file))!;
    const walk = walkMusicAssembler(song, 0)!;
    const done = new Set<string>();
    const wrong: string[] = [];
    for (const [i, e] of walk.events.entries()) {
      const id = `${e.instr}:${e.played}`;
      if (e.kind !== MA_WALK.note || !e.synth || !e.envelope || e.pv !== 0 || e.played > 47 || done.has(id)) continue;
      done.add(id);
      const copy = loadMaModule(new Uint8Array(maKeyModule(file, e.instr, e.played + 1)!))!;
      expect(copy.instruments).toEqual(song.instruments);
      expect(copy.samples).toEqual(song.samples);
      const next = walk.events.slice(i + 1).find((n) => n.voice === e.voice && n.kind !== MA_WALK.trackStart)?.tick ?? walk.ticks;
      const asPlayed = walk.writes[e.voice].filter((w) => w.tick > e.tick && w.tick < next).map((w) => `${w.period}/${w.volume}`);
      const key = walkMusicAssembler(copy, 0)!;
      const asKey = key.writes[0].slice(0, asPlayed.length).map((w) => `${w.period}/${w.volume}`);
      compared++;
      const at = asPlayed.findIndex((v, t) => v !== asKey[t]);
      if (at >= 0) wrong.push(`instrument ${e.instr} note ${e.played} tick ${at} of ${asPlayed.length}: song ${asPlayed.slice(at, at + 4)}, key ${asKey.slice(at, at + 4)}`);
      if (!key.events.every((k) => k.voice === 0 && k.tick === 1)) wrong.push(`${id}: the copy plays more than the key`);
    }
    expect(wrong).toEqual([]);
  });

  it('compared notes of the corpus', () => {
    console.log(`[ma] ${compared} notes compared`);
    expect(compared).toBeGreaterThan(0);
  });

  it('refuses the notes and instruments the player does not have', () => {
    const file = open(MA_FILES[0]);
    expect(maKeyModule(file, 0, 0)).toBeNull();
    expect(maKeyModule(file, 0, 48)).not.toBeNull();
    expect(maKeyModule(file, 0, 49)).toBeNull();
    expect(maKeyModule(file, 200, 25)).toBeNull();
  });
});
