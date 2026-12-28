/**
 * Levels of the parts beside the 303 in the 303 demo songs (tools/303-demo-songs), offline, no sound made.
 * A measurement, not a test: it runs only with LEVELS_303=303|parts and LEVELS_303_OUT=<json file>, and writes the
 * mean power of every beat (4 rows) of every pattern in song order. thoughts/spot/briefs/303-demo-songs-howto.md, "Levels".
 * Resumable: a song already in the out file is skipped. LEVELS_303_ONLY=<part of the spec file name> takes fewer songs.
 *
 *  - 303: tools/303-song-balance-measure.ts `line` (the real DB303 under the song's knob lanes, headroom gain, instrument
 *    volume, Distortion), all lines summed. Key "@calibration" holds one 303 pattern without knob lanes through `line`
 *    and through the real ToneEngine (offlineEngineRender), so the two scales can be tied.
 *  - parts: every different pattern of a part through the real ToneEngine with the instrument as the song holds it.
 *    `onNotes` is the share of the energy in beats where a note is written (or the beat after); a synth that does not
 *    place its notes in an offline render shows a low share and counts as not measured.
 * shortcut: no SpaceEcho on the 303; tails end at the pattern edge; a volume column on a synth that takes no velocity is
 * applied as a flat gain of the first voice. Upgrade to a render of the whole song in the app when one exists.
 */
import { describe, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { InstrumentConfig } from '@typedefs/instrument';

const MODE = process.env.LEVELS_303, OUT = process.env.LEVELS_303_OUT ?? '', ONLY = process.env.LEVELS_303_ONLY ?? '';
const ROOT = path.resolve(__dirname, '../../../..');
const SPECS = path.join(ROOT, 'tools/303-demo-songs'), SONGS = path.join(ROOT, 'public/data/songs/devilbox');
const SR = 48000, HOUR = 3_600_000;

interface Cell { note?: number; instrument?: number; volume?: number; flag1?: number; flag2?: number; flag3?: number; flag4?: number }
interface Song {
  bpm: number; sequence: string[]; automationCurves: unknown[];
  instruments: (InstrumentConfig & { synthType: string })[];
  patterns: { id: string; name: string; channels: { rows: Cell[] }[] }[];
}
interface Spec { name: string; parts: { kind: string; sound: string; volume: number }[] }

const specs = (): [string, Spec][] => readdirSync(SPECS).filter((f) => f.endsWith('.json') && f.includes(ONLY)).sort()
  .map((f) => [f, JSON.parse(readFileSync(path.join(SPECS, f), 'utf8')) as Spec]);
const saved = (): Record<string, unknown> => (existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) as Record<string, unknown> : {});
const beats = (x: Float32Array, y: Float32Array, frames: number, gain: (row: number) => number = () => 1): number[] => Array.from({ length: 16 }, (_, b) => {
  let s = 0;
  const from = Math.round(b * frames / 16), to = Math.round((b + 1) * frames / 16);
  for (let i = from; i < to; i++) { const g = gain(Math.min(63, Math.floor(i * 64 / frames))); s += g * g * ((x[i] ?? 0) ** 2 + (y[i] ?? 0) ** 2) / 2; }
  return s / (to - from);
});
const has = (c: Cell | undefined, flag: number): boolean => !!c && [c.flag1, c.flag2, c.flag3, c.flag4].includes(flag);

describe.skipIf(MODE !== '303')('303 demo songs: level of the 303', () => {
  it('writes the 303 beat powers', async () => {
    const { renderChain } = await import('@/test/audio/masterChainRig');
    const { decompressProject } = await import('@/lib/projectCompression');
    const { line } = await import('../../../../tools/303-song-balance-measure');
    await renderChain(null, new Float32Array(64)); // installs Web Audio for Node
    const result = saved();
    let calibrate: { song: Song; ci: number; at: number } | undefined;
    for (const [file, spec] of specs()) {
      const song = JSON.parse(decompressProject(new Uint8Array(readFileSync(path.join(SONGS, `${spec.name}.dbx`))).buffer)) as Song;
      const is303 = new Set(song.instruments.filter((i) => i.synthType === 'TB303').map((i) => i.id));
      const lines = song.patterns[0].channels.map((_, ci) => ci).filter((ci) => song.patterns.some((p) => p.channels[ci].rows.some((c) => is303.has(c.instrument ?? -1))));
      const frames = Math.round(64 * 60 / song.bpm / 4 * SR);
      const at = song.sequence.findIndex((id) => song.patterns.find((p) => p.id === id)!.channels[lines[0]].rows.filter((c) => c.note && c.note < 97).length > 8);
      calibrate ??= { song, ci: lines[0], at };
      if (result[file]) continue;
      const sum = song.sequence.map(() => new Array<number>(16).fill(0));
      for (const ci of lines) (await line(song as never, ci)).forEach((x, p) => beats(x, x, frames).forEach((v, b) => { sum[p][b] += v; }));
      result[file] = sum;
      writeFileSync(OUT, JSON.stringify(result));
    }
    // One pattern without knob lanes on both rigs: the 303 as `line` renders it against the app's engine.
    if (calibrate && !result['@calibration']) {
      const { song, ci, at } = calibrate, id = song.sequence[at];
      const bare = { ...song, automationCurves: [], sequence: [id] };
      const frames = Math.round(64 * 60 / song.bpm / 4 * SR), step = 60 / song.bpm / 4;
      const rig = (await line(bare as never, ci))[0];
      const rows = song.patterns.find((p) => p.id === id)!.channels[ci].rows;
      const instrument = song.instruments.find((i) => i.id === rows.find((c) => c.instrument)!.instrument)!;
      const { renderOnEngine, warmEngineModules } = await import('@/engine/__tests__/offlineEngineRender');
      const { xmNoteToToneJS } = await import('@/lib/xmConversions');
      await warmEngineModules();
      const config = { ...instrument, effects: (instrument.effects ?? []).filter((e) => e.type === 'Distortion') } as InstrumentConfig;
      const [l, r] = await renderOnEngine(config, (engine, cfg) => {
        rows.forEach((cell, row) => {
          if (!cell.note || cell.note > 96 || has(cell, 3)) return;
          let end = row; // held into a slide or over a tie, as `line` holds it
          while (end < 63 && (has(rows[end + 1], 2) || has(rows[end], 5))) end++;
          engine.triggerNote(cfg.id, xmNoteToToneJS(cell.note)!, (end - row + 0.6) * step, 0.01 + row * step, 1, cfg, has(cell, 1), has(cell, 2), 0);
        });
      }, 64 * step, SR);
      const mean = (b: number[]): number => b.reduce((s, v) => s + v, 0) / b.length;
      const lineDb = 10 * Math.log10(mean(beats(rig, rig, frames)) + 1e-12), engineDb = 10 * Math.log10(mean(beats(l, r, frames)) + 1e-12);
      result['@calibration'] = { pattern: id, lineDb, engineDb, leftDb: 10 * Math.log10(mean(beats(l, l, frames)) + 1e-12) };
      writeFileSync(OUT, JSON.stringify(result));
    }
  }, HOUR);
});

describe.skipIf(MODE !== 'parts')('303 demo songs: level of the parts beside the 303', () => {
  it('writes the part beat powers', async () => {
    const { renderOnEngine, warmEngineModules } = await import('@/engine/__tests__/offlineEngineRender');
    await warmEngineModules();
    const { decompressProject } = await import('@/lib/projectCompression');
    const { xmNoteToToneJS } = await import('@/lib/xmConversions');
    const { noteVolumeIsVelocity } = await import('@/engine/replayer/hybridInstruments');
    const result = saved();
    for (const [file, spec] of specs()) {
      if (result[file]) continue;
      const song = JSON.parse(decompressProject(new Uint8Array(readFileSync(path.join(SONGS, `${spec.name}.dbx`))).buffer)) as Song;
      const own = song.instruments.filter((i) => !['TB303', 'TR909', 'TR808'].includes(i.synthType)).slice(0, spec.parts.length);
      const step = 60 / song.bpm / 4, frames = Math.round(64 * step * SR);
      const patterns = song.sequence.map((id) => song.patterns.find((p) => p.id === id)!);
      const parts: unknown[] = [];
      for (const [n, part] of spec.parts.entries()) {
        const instrument = own[n];
        if (!instrument || !part.sound.startsWith(`${instrument.synthType}/`)) throw new Error(`${file}: part ${n} (${part.sound}) is not instrument ${instrument?.synthType}`);
        const voices = patterns[0].channels.map((_, ci) => ci).filter((ci) => song.patterns.some((p) => p.channels[ci].rows.some((c) => c.instrument === instrument.id)));
        const velocity = noteVolumeIsVelocity(instrument.synthType);
        const done = new Map<string, { power: number[]; onNotes: number } | { error: string }>();
        const seq: (number[] | null)[] = [];
        let error = '', inside = 0, all = 0;
        for (const pattern of patterns) {
          const lanes = voices.map((ci) => pattern.channels[ci].rows), key = JSON.stringify(lanes.map((rows) => rows.map((c) => [c.note ?? 0, c.volume ?? 0])));
          if (!lanes.some((rows) => rows.some((c) => c.note && c.note < 97))) { seq.push(null); continue; }
          if (!done.has(key)) {
            const written = new Array<boolean>(17).fill(false), level = new Array<number>(64).fill(1);
            try {
              const [l, r] = await renderOnEngine(instrument, (engine, cfg) => {
                lanes.forEach((rows, v) => {
                  let g = 1;
                  rows.forEach((cell, row) => {
                    if (cell.note && cell.note < 97) {
                      let end = row + 1;
                      while (end < 64 && !rows[end].note) end++;
                      g = cell.volume ? Math.min(1, (cell.volume - 0x10) / 64) : 1;
                      for (let b = row >> 2; b <= Math.min(16, ((end - 1) >> 2) + 1); b++) written[b] = true;
                      engine.triggerNote(cfg.id, xmNoteToToneJS(cell.note)!, (end - row) * step, 0.01 + row * step, velocity ? g : 1, cfg, false, false, v);
                    }
                    if (v === 0 && !velocity) level[row] = g;
                  });
                });
              }, 64 * step, SR);
              const power = beats(l, r, frames, (row) => level[row]), total = power.reduce((s, x) => s + x, 0);
              done.set(key, total < 1e-10 ? { error: 'silent' } : { power, onNotes: power.reduce((s, x, b) => s + (written[b] ? x : 0), 0) / total });
            } catch (e) { done.set(key, { error: String((e as Error).message ?? e).slice(0, 160) }); }
          }
          const got = done.get(key)!;
          if ('error' in got) { error ||= got.error; seq.push(null); continue; }
          const total = got.power.reduce((s, x) => s + x, 0);
          inside += got.onNotes * total; all += total;
          seq.push(got.power);
        }
        parts.push({ kind: part.kind, sound: part.sound, volume: instrument.volume, renders: done.size, onNotes: all ? inside / all : 0, error, seq });
      }
      result[file] = { name: spec.name, parts };
      writeFileSync(OUT, JSON.stringify(result));
    }
  }, HOUR);
});
