/**
 * The electro demo song "Duty Cycle" (tools/build-electro-song.ts): the file is the builder's song, it loads through
 * the song load path with every instrument, note and automation lane the player knows, its WobbleBass sound is the
 * factory preset untouched, every part stays on one root note, and its effects cost no more than the dirty 303 songs. Levels: electroSongLevels.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { decompressProject } from '@/lib/projectCompression';
import { savedSongToApply } from '../savedSong';
import { FACTORY_PRESETS } from '@/constants/factoryPresets';
import { toneParameterEdit } from '@/engine/tone/toneParameterPath';
import type { EffectConfig, InstrumentConfig } from '@/types/instrument';
import { buildSong, NAME, PARTS, SECTIONS } from '../../../../tools/build-electro-song';

const SONGS = join(process.cwd(), 'public/data/songs/devilbox');
const raw = (file: string): ReturnType<typeof buildSong> => {
  const bytes = readFileSync(join(SONGS, file));
  return JSON.parse(decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer));
};
const saved = raw(`${NAME}.dbx`);
const song = savedSongToApply(saved as never);
type Row = { note: number; instrument: number };
const rowsOf = (patterns: unknown): Row[][][] => (patterns as { channels: { rows: Row[] }[] }[]).map((p) => p.channels.map((c) => c.rows.map(({ note, instrument }) => ({ note, instrument }))));

/** Percent of real time per effect (thoughts/shared/research/effect-cost-2026-12-23.md); a Reverb by its decay. */
const COST: Record<string, number> = { SpaceEcho: 6.28, Phaser: 4.47, TapeDegradation: 1.34, Chorus: 1.16, AutoPanner: 0.69, BitCrusher: 0.64, PingPongDelay: 0.39, TapeSaturation: 0.33, Chebyshev: 0.28, Distortion: 0.26, FeedbackDelay: 0.25, Compressor: 0.25, EQ3: 0.23, Filter: 0.17 };
const costOf = (fx: EffectConfig): number => {
  const decay = Number(fx.parameters.decay);
  const cost = fx.type === 'Reverb' ? (decay <= 1.4 ? 2.3 : Math.min(14.13, 2.3 + (decay - 1.4) * 1.7 / 1.1)) : fx.type === 'MVerb' ? 14.13 : COST[fx.type];
  if (cost === undefined) throw new Error(`no measured cost for ${fx.type}`);
  return cost;
};
const effectsOf = (s: ReturnType<typeof buildSong>): EffectConfig[] => [...s.instruments.flatMap((i) => i.effects ?? []), ...s.mixer.groups.flatMap((g) => g.insertEffects), ...s.mixer.sendBuses.flatMap((b) => b.effects)];
const songCost = (s: ReturnType<typeof buildSong>): number => Math.round(10 * effectsOf(s).reduce((sum, fx) => sum + costOf(fx), 0)) / 10;

describe('Duty Cycle.dbx', () => {
  it('is the song the builder writes', () => {
    // The file names the app version that wrote it; every build has its own.
    expect({ ...saved, version: '' }).toEqual({ ...JSON.parse(JSON.stringify(buildSong())), version: '' });
  });

  it('loads at 128 BPM with its planned length, no master effects, and every note it was written with', () => {
    const patterns = SECTIONS.reduce((sum, s) => sum + s.patterns, 0);
    expect(song.bpm).toBe(128);
    expect(song.speed).toBe(6);
    expect(patterns).toBe(28); // 112 bars, 3:30
    expect(song.order).toEqual(Array.from({ length: patterns }, (_, i) => i));
    expect(song.extras?.masterEffects ?? []).toEqual([]);
    expect(rowsOf(song.patterns)).toEqual(rowsOf(saved.patterns));
    expect(rowsOf(song.patterns).flat(2).filter((c) => c.note > 0 && c.note < 97).length).toBeGreaterThan(3000);
  });

  it('plays only instruments it has, and has none it does not play', () => {
    const played = new Set(rowsOf(song.patterns).flat(2).filter((c) => c.note > 0 && c.note < 97).map((c) => c.instrument));
    expect([...played].sort((a, b) => a - b)).toEqual(song.instruments.map((i) => i.id).sort((a, b) => a - b));
  });

  it('keeps the Electro Zap preset as the factory has it', () => {
    const preset = FACTORY_PRESETS.find((p) => `${p.synthType}/${p.name}` === PARTS.zap.sound) as InstrumentConfig;
    const instrument = song.instruments.find((i) => i.name === PARTS.zap.name)!;
    expect(instrument.synthType).toBe('WobbleBass');
    expect(instrument.wobbleBass).toEqual(preset.wobbleBass);
  });

  it('is monotonic: every pitched part plays D, the bass also its octave and one C, on a strict sixteenth grid', () => {
    const pitches = new Map<number, Set<number>>();
    for (const cell of rowsOf(song.patterns).flat(2)) {
      if (cell.note > 0 && cell.note < 97) pitches.set(cell.instrument, new Set([...(pitches.get(cell.instrument) ?? []), cell.note]));
    }
    const of = (key: keyof typeof PARTS): number[] => [...pitches.get(song.instruments.find((i) => i.name === PARTS[key].name)!.id)!].sort((a, b) => a - b);
    expect(of('zap')).toEqual([37, 39, 51]); // C-3, D-3, D-4
    expect(of('robot')).toEqual([51]); // D-4
    expect(of('blip')).toEqual([75]); // D-6
    expect(of('laser')).toEqual([75]);
    expect(song.speed).toBe(6); // no swing: every row is one sixteenth
  });

  it('automates only lanes the player knows, moves the Electro Zap filter, FM and wobble, and opens and closes both sends', () => {
    const curves = saved.automationCurves as { patternId: string; channelIndex: number; parameter: string; points: { row: number; value: number }[] }[];
    const moved = new Map<string, Set<number>>();
    for (const curve of curves) {
      const pattern = saved.patterns.find((p) => p.id === curve.patternId)!;
      const channel = pattern.channels[curve.channelIndex] as { instrumentId: number };
      for (const point of curve.points) expect(point.value >= 0 && point.value <= 1, `${curve.parameter} ${point.value}`).toBe(true);
      if (curve.parameter === 'mixer.filterPosition' || curve.parameter === 'mixer.filterResonance') continue;
      const instrument = song.instruments.find((i) => i.id === channel.instrumentId)!;
      // Null is a name the player ignores without a word.
      expect(toneParameterEdit(instrument, curve.parameter, curve.points[0].value), `${instrument.name} ${curve.parameter}`).not.toBeNull();
      const key = `${curve.channelIndex} ${curve.parameter}`;
      moved.set(key, new Set([...(moved.get(key) ?? []), ...curve.points.map((p) => p.value)]));
    }
    expect(curves).toHaveLength(28 * 8);
    const sendValues = (column: 'sendA' | 'sendB'): Set<number> => new Set((saved.patterns as { channels: { rows: Record<string, number | undefined>[] }[] }[]).flatMap((p) => p.channels[2].rows.flatMap((r) => (r[column] === undefined ? [] : [r[column] as number]))));
    expect(sendValues('sendA').size).toBeGreaterThan(4);
    expect(sendValues('sendB').size).toBeGreaterThan(4);
    expect(saved.mixer.sendBuses).toHaveLength(2);
    for (const key of ['0 wobblebass.filter.cutoff', '0 wobblebass.fm.amount', '0 wobblebass.lfo.depth']) expect(moved.get(key)!.size, key).toBeGreaterThan(4);
  });

  it('routes the drums as the dirty 303 songs do, at no more effect cost than they have', () => {
    const { groups, sendBuses, channels } = saved.mixer;
    expect(groups[0].insertEffects.filter((fx) => fx.type === 'Compressor')).toHaveLength(1);
    expect(sendBuses[0].effects.filter((fx) => fx.type === 'Compressor')).toHaveLength(1);
    const sends = channels.flatMap((c) => ('sendLevels' in c ? [(c.sendLevels as number[])[0]] : []));
    expect(sends).toHaveLength(4);
    expect(Math.min(...sends)).toBe(sends[0]); // the kick gets the least dirt
    const low = saved.instruments.filter((i) => /Kick|bass/.test(i.name));
    expect(low).toHaveLength(2);
    expect(low.flatMap((i) => i.effects ?? []).filter((fx) => /Reverb|Delay|Echo/.test(fx.type))).toEqual([]);
    const dirty = readdirSync(join(SONGS, '303-dirty')).filter((f) => f.endsWith('.dbx')).map((f) => [f, songCost(raw(join('303-dirty', f)))] as const);
    const own = songCost(saved);
    console.log(`effect cost, percent of real time: ${NAME} ${own} (${effectsOf(saved).length} effects); ${dirty.map(([f, c]) => `${f} ${c}`).join(', ')}`);
    expect(dirty).toHaveLength(6);
    expect(own).toBeLessThanOrEqual(Math.max(...dirty.map(([, c]) => c)));
  });
});
