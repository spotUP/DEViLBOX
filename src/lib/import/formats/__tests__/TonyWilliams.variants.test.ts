/**
 * Player variants beyond future basketball. chuckie egg 2 (header 6000 008c, same player family) goes through the
 * product's top-level import (parseModuleToSong) into the native TW parser, gives notes on all 4 voices, and
 * exports unedited byte-identical to the input.
 *
 * warinthegulf (header b27a 003c) is the "Sound Images Generation 2 sound drivers (c) 1993" player: one song, three
 * voices, other opcodes (thoughts/spot/2026-11-24-tw-gen2.md). The walker detects it as dialect 2; the grid has notes
 * on all 3 voices, the unedited export is byte-identical, and a one-cell note edit changes exactly that note byte.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@lib/import/formats/TonyWilliamsParser', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@lib/import/formats/TonyWilliamsParser')>();
  return { ...mod, parseTonyWilliamsFile: vi.fn(mod.parseTonyWilliamsFile) };
});

import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { parseTonyWilliamsFile, isTonyWilliamsFormat } from '@lib/import/formats/TonyWilliamsParser';
import { walkTonyWilliams, twCmd87, twCmdProfile } from '@lib/import/formats/tonyWilliamsWalk';
import { twCommandEffect } from '@lib/import/formats/tonyWilliamsGrid';
import { TW_FX } from '@lib/import/formats/tonyWilliamsEffectGlyphs';
import { exportNativeSong } from '@lib/export/nativeExportRouter';

const SONGS = ['public/data/songs/sound-images/Tony Williams/chuckie egg 2.tw'];
const GEN2 = 'public/data/songs/sound-images/- unknown/warinthegulf.tw';

describe('Tony Williams player variants', () => {
  it.each(SONGS)('%s: TW parser grid has notes on all 4 voices; native export is byte-exact', async (path) => {
    vi.mocked(parseTonyWilliamsFile).mockClear();
    const raw = readFileSync(path);
    const song = await parseModuleToSong(new File([new Uint8Array(raw)], path.split('/').pop()!));
    expect(vi.mocked(parseTonyWilliamsFile)).toHaveBeenCalledTimes(1);
    const pats = song.patterns;
    expect(pats.length).toBeGreaterThan(0);
    for (const p of pats) expect(p.channels.length).toBe(4);
    const counts = [0, 1, 2, 3].map((c) => pats.reduce((n, p) => n + p.channels[c]!.rows.filter((r) => r.note > 0).length, 0));
    expect(counts.every((n) => n > 0)).toBe(true);
    const out = new Uint8Array((await exportNativeSong(song))!.data as Uint8Array);
    expect(Buffer.from(out).equals(raw)).toBe(true);
  });

  it('warinthegulf (Generation 2 driver): 3-voice grid, byte-exact export, a note edit changes one byte', async () => {
    const raw = readFileSync(GEN2);
    expect(new TextDecoder().decode(raw.subarray(0x54, 0x8a))).toContain('Generation 2 sound drivers');
    expect(isTonyWilliamsFormat(raw)).toBe(true);
    expect(walkTonyWilliams(raw, 0)?.info.dialect).toBe(2);
    vi.mocked(parseTonyWilliamsFile).mockClear();
    const song = await parseModuleToSong(new File([new Uint8Array(raw)], 'warinthegulf.tw'));
    expect(vi.mocked(parseTonyWilliamsFile)).toHaveBeenCalledTimes(1);
    for (const p of song.patterns) expect(p.channels.length).toBe(3);
    const counts = [0, 1, 2].map((c) => song.patterns.reduce((n, p) => n + p.channels[c]!.rows.filter((r) => r.note > 0).length, 0));
    expect(counts.every((n) => n > 0)).toBe(true);
    const out = new Uint8Array((await exportNativeSong(song))!.data as Uint8Array);
    expect(Buffer.from(out).equals(raw)).toBe(true);

    const cell = song.patterns.flatMap((p) => p.channels[1]!.rows).find((r) => r.note > 13 && r.note < 40)!;
    cell.note += 1;
    const edited = new Uint8Array((await exportNativeSong(song))!.data as Uint8Array);
    expect(edited.length).toBe(raw.length);
    const diff = [...edited].flatMap((v, i) => (v === raw[i] ? [] : [i]));
    expect(diff.length).toBe(1);
    expect(edited[diff[0]!]).toBe(raw[diff[0]!]! + 1);
  });
  it('warinthegulf: the instruments the song plays have their samples at the driver\'s pitch, with the transpose of their entry', async () => {
    const raw = new Uint8Array(readFileSync(GEN2));
    const song = await parseTonyWilliamsFile(raw.slice().buffer, 'warinthegulf.tw');
    // select at 0xe4a: entries of 16 bytes at 0xe7c, sample pointers from a5 = 0x28
    const loops: Record<number, [number, number]> = { 10: [0x9c84 - 0x7568, 0x58f * 2], 13: [0xbd76 - 0xa7a2, 0xa60 * 2] };
    expect(song.instruments.map((i) => i.id)).toEqual([1, 2, 4, 5, 7, 8, 9, 10, 13]);
    for (const inst of song.instruments) {
      const e = new DataView(raw.buffer, 0xe7c + (inst.id - 1) * 16);
      const wav = new Uint8Array(inst.sample!.audioBuffer!);
      const at = 0x28 + e.getUint32(0), len = Math.min(64, e.getUint16(4) * 2);
      // the WAV holds the signed bytes as 16-bit frames behind its 44-byte header
      expect([...wav.subarray(44, 44 + len * 2)].filter((_, i) => i & 1), `instrument ${inst.id}`).toEqual([...raw.subarray(at, at + len)]);
      expect(new DataView(wav.buffer).getUint32(24, true)).toBe(8287);
      // note byte 12 (grid C-2, 428) reads period 448 from the driver's table at 0x4de
      expect(new DataView(raw.buffer).getUint16(0x4de + 12 * 16 * 2)).toBe(448);
      expect(inst.sample!.detune).toBeCloseTo(1200 * Math.log2(428 / 448), 3);
      const loop = loops[inst.id];
      expect([inst.sample!.loopStart, inst.sample!.loopEnd]).toEqual(loop ? [loop[0], loop[0] + loop[1]] : [0, e.getUint16(4) * 2]);
      expect(inst.sample!.loop).toBe(!!loop);
    }
    const walk = walkTonyWilliams(raw)!;
    const inForce = new Map<number, number>();
    const heard = new Map<number, Set<number>>();
    for (const e of walk.events) {
      if (e.cmd.op >= 0xc0 && e.cmd.op <= 0xdf) inForce.set(e.channel, e.cmd.op - 0xc0 + 1);
      else if (e.cmd.op === 0x85) inForce.delete(e.channel);
      else if (e.pitch >= 0 && inForce.has(e.channel)) heard.set(inForce.get(e.channel)!, (heard.get(inForce.get(e.channel)!) ?? new Set()).add(e.transpose));
    }
    for (const [id, transposes] of heard) expect([...transposes], `instrument ${id}`).toEqual([(raw[0xe7c + (id - 1) * 16 + 13]! << 24) >> 24]);
    expect(heard.size).toBeGreaterThan(3);
  });
  it('narc-ingame1 song 1: an instrument selected only behind a loop has its sample', async () => {
    const raw = new Uint8Array(readFileSync('public/data/songs/sound-images/Tony Williams/narc-ingame1.tw'));
    const song = await parseTonyWilliamsFile(raw.slice().buffer, 'narc-ingame1.tw', 1);
    const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note > 0 && r.instrument > 0).map((r) => r.instrument))));
    expect(used.has(5)).toBe(true);
    expect([...used].filter((id) => !song.instruments.some((i) => i.id === id && i.sample?.audioBuffer))).toEqual([]);
  });
  it('nevermind (dialect 3): 0x87 is one transpose for every voice, building site keeps it per voice', () => {
    const D = 'public/data/songs/sound-images/Tony Williams/';
    const nev = new Uint8Array(readFileSync(D + 'nevermind title.tw'));
    // voice 0 at tick 4: 8b 0a -> 87 0c (both one operand in dialect 3); player 0x202 writes a5@(23), 0x6d0 adds it to every voice
    expect([nev[0xad7], nev[0xad8]]).toEqual([0x8b, 10]);
    nev[0xad7] = 0x87; nev[0xad8] = 12;
    const w = walkTonyWilliams(nev)!;
    const v1 = w.events.find((e) => e.channel === 1 && e.pitch >= 0)!;
    expect(v1.tick).toBeGreaterThan(4);
    expect(v1.transpose).toBe(12);
    expect(v1.pitch).toBe((v1.cmd.op + 12) & 0x3f);
    // building site's 0x87 handler (0x1aa) writes the voice record a0@(70): voice 0 sets -36 at tick 128, voice 1 never does
    const viz = walkTonyWilliams(readFileSync(D + 'viz-the game - building site.tw'))!;
    expect(viz.events.filter((e) => e.channel === 1 && e.pitch >= 0).every((e) => e.transpose === 0)).toBe(true);
  });
  it('chuckie egg 2: 0x87 is a one-duration rest with no operand, not a transpose', () => {
    // handler table entry 7 = 0x290 `moveb a0@(55),a0@(23); movel a1,a0@(18); rts`: reload the duration and yield
    const b = new Uint8Array(readFileSync('public/data/songs/sound-images/Tony Williams/chuckie egg 2.tw'));
    expect(twCmd87(b)).toBe('rest');
    const w = walkTonyWilliams(b)!;
    // block 0xae5: e1 21 1c 87 15 21 1c 87 15 ...
    const evs = w.events.filter((e) => e.block === 0xae5);
    const i = evs.findIndex((e) => e.cmd.op === 0x87);
    const [rest, next] = [evs[i]!, evs[i + 1]!];
    expect(rest.cmd.length).toBe(1);
    expect(next.cmd.op).toBe(0x15);
    expect(next.tick).toBe(rest.tick + 2); // e1 = duration 2
    expect(next.pitch).toBe(0x15);
    expect(w.events.every((e) => e.transpose === 0)).toBe(true);
    expect(twCommandEffect(rest, w.info.dialect, w.info.op87)).toEqual([TW_FX.rest, 7]);
  });
});

describe('Tony Williams per-player command table', () => {
  const dir = 'public/data/songs/sound-images/Tony Williams/';
  const load = (f: string): Uint8Array => new Uint8Array(readFileSync(dir + f));

  it('reads chuckie egg 2 commands from its handler table at 0x2d6, not the dialect 1 numbering', () => {
    const b = load('chuckie egg 2.tw');
    const p = twCmdProfile(b)!;
    expect(p.get(0x84)).toEqual({ len: 0, end: 'stop', tr: null });
    expect(p.get(0x88)).toEqual({ len: 0, end: 'time', tr: null });
    expect(p.get(0x89)).toEqual({ len: 1, end: 'next', tr: 'globalTranspose' });
    expect(p.get(0x86)?.len).toBe(7);
    const w = walkTonyWilliams(b, 0)!;
    // before the table dispatch voice 3 ran to tick 6584 while the others stopped earlier; all four now end at 2368
    expect(w.ticks).toBe(2368);
    expect(w.info.songs).toBe(6);
  });

  it('keeps the dialect 1 numbering for a player whose table matches it (smash tv)', () => {
    const p = twCmdProfile(load('smash tv.tw'))!;
    expect(p.get(0x87)).toEqual({ len: 1, end: 'next', tr: 'transpose' });
    expect(p.get(0x89)?.len).toBe(5);
    expect(p.get(0x94)?.end).toBe('stop');
  });

  it('walks future basketball-3 (4 records: the third names the list at 0x28, right behind the fourth) and shinobi (8-byte records, 3 voices)', () => {
    const fb = walkTonyWilliams(load('future basketball-3.tw'), 0)!;
    expect(fb.info.songs).toBe(4);
    expect(fb.ticks).toBe(2048);
    const sh = walkTonyWilliams(load('shinobi.tw'), 0)!;
    expect(sh.info.songs).toBe(10);
    expect(sh.channels).toBe(3);
    expect(sh.ticks).toBe(576);
    expect(sh.events.some((e) => e.cmd.op < 0x80)).toBe(true);
  });
});
