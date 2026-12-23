/**
 * The alternative versions of the 303 demo songs (tools/303-demo-songs-alt, built with --alt): the file's steps with
 * the spec's named changes and no others, several 303s at a time, hand-played knob points, drum volume and swing.
 * Our own songs (tools/303-own-songs, built with --own) play the lines written in their spec.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AutomationCurve } from '@typedefs/automation';
import type { InstrumentExport } from '@/lib/export/exporters';
import { decompressProject } from '@/lib/projectCompression';
import { parseTD3File, TD3_FILE_BASE_OCTAVE } from '@/lib/import/TD3PatternLoader';
import { td3StepsToTrackerCells } from '@/midi/sysex/TD3PatternTranslator';
import { xmNoteToString } from '@/lib/xmConversions';
import { cellHasTd3Flag } from '@engine/td3Step';
import { savedSongToApply } from '../savedSong';
import { DRUM_CURVE, drumNotes, expectFatDrums } from './demo303Drums';

interface Voice { line: number; vary?: string; transpose?: number }
interface Spec {
  name: string; source?: string; own: boolean; bpm?: number; kit: string; drums?: { character: string };
  parts: unknown[];
  lines: Array<{ source?: string; sheet?: string; variations?: Record<string, { repeat: number; steps: Record<string, string> }> }>;
  drumSwing?: number[];
  sections: Array<{ name: string; bars: number; voices: Voice[] }>;
}
const root = process.cwd();
const specsIn = (dir: string, own: boolean): Spec[] => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)) : [])
  .filter((f) => f.endsWith('.json')).map((f) => ({ ...JSON.parse(readFileSync(join(root, dir, f), 'utf8')) as Spec, own }));
const specs = [...specsIn('tools/303-demo-songs-alt', false), ...specsIn('tools/303-own-songs', true)];

type Step = { note: number; flag1?: number; flag2?: number; flag3?: number };
const stepText = (cell: Step, transpose = 0): string => (cell.note
  ? `${xmNoteToString(cell.note - transpose).replace('-', '')}/${cellHasTd3Flag(cell, 1) ? 'A' : ''}${cellHasTd3Flag(cell, 2) ? 'S' : ''}${cellHasTd3Flag(cell, 5) ? 'T' : ''}`
  : '.');
const written = (text: string): string => {
  const [note, flags = ''] = text.split('/');
  return note === '.' ? '.' : `${note.replace('-', '')}/${[...'AST'].filter((f) => flags.includes(f)).join('')}`;
};

describe.each(specs)('303 demo song $name', (spec) => {
  it('plays the file\'s steps with only the changes the spec names, and knob moves the player applies', async () => {
    const song = savedSongToApply(JSON.parse(decompressProject(new Uint8Array(readFileSync(join(root, 'public/data/songs/devilbox', spec.own ? '303-own' : '303-alt', `${spec.name}.dbx`))).buffer)));
    if (spec.own) expect([spec.source, ...spec.lines.map((line) => line.source)].filter(Boolean)).toEqual([]);
    const source = spec.source && join(root, 'public/data/songs/behringer-td-3', spec.source);
    const dbi = source && existsSync(`${source}.dbi`) ? JSON.parse(readFileSync(`${source}.dbi`, 'utf8')) as InstrumentExport : null;
    const lines = await Promise.all(spec.lines.map(async (line) => {
      if (line.sheet) return line.sheet.split(' ').map((cell) => (cell === '.' ? '.' : written(cell.replace(/^([A-G]#?)(?![#1-9])/, '$12'))));
      const { patterns } = await parseTD3File(new Uint8Array(readFileSync(join(root, 'public/data/songs/behringer-td-3', `${line.source ?? spec.source}.seq`))).buffer);
      return td3StepsToTrackerCells(patterns.flatMap((p) => p.steps.slice(0, p.length)), TD3_FILE_BASE_OCTAVE).map((c) => stepText(c));
    }));

    expect(/ \(Alt\)$/.test(spec.name)).toBe(!spec.own);
    if (!spec.own) expect(existsSync(join(root, 'public/data/songs/devilbox', `${spec.name.replace(/ \(Alt\)$/, '')}.dbx`)), 'the original stays').toBe(true);
    const bpm = spec.bpm ?? dbi?.song?.bpm;
    expect([song.bpm, song.speed]).toEqual([bpm, 6]);
    const bars = spec.sections.reduce((sum, s) => sum + s.bars, 0);
    expect(song.order).toEqual(Array.from({ length: bars / 4 }, (_, i) => i));
    expect(bars * 240 / bpm!).toBeGreaterThanOrEqual(110);
    expect(song.extras!.masterEffects).toEqual([]);
    expect(song.instruments.slice(0, lines.length + 1).map((i) => i.synthType)).toEqual([...lines.map(() => 'TB303'), spec.kit]);
    expect(spec.parts.length).toBeLessThanOrEqual(3);
    expectFatDrums(song, spec, lines.length);

    let steps = 0;
    let changed = 0;
    let p = 0;
    for (const section of spec.sections) {
      const start = p * 64;
      for (const end = p + section.bars / 4; p < end; p++) {
        lines.forEach((line, i) => {
          const voice = section.voices.find((v) => v.line === i);
          const variation = voice?.vary ? spec.lines[i].variations![voice.vary] : undefined;
          const rows = song.patterns[p].channels[i].rows.map((r) => stepText(r, voice?.transpose));
          expect(rows, `${section.name}, 303 ${i + 1}`).toEqual(rows.map((_, row) => {
            if (!voice) return '.';
            const at = p * 64 + row;
            const time = (Math.floor(at / line.length) - Math.floor(start / line.length)) % (variation?.repeat ?? 1);
            const plain = line[at % line.length];
            const text = variation?.steps[`${time + 1}.${at % line.length + 1}`];
            const step = text === undefined ? plain : written(text);
            steps++;
            if (step !== plain) changed++;
            return step;
          }));
          // A tie holds into the next step, so that step has no note of its own.
          rows.forEach((step, row) => { if (step.endsWith('T') && row < 63) expect(rows[row + 1], `${section.name}, 303 ${i + 1}, step ${row + 2} after a tie`).toBe('.'); });
        });
        // Swing and volume are the drums' own: no drum starts late on an even step.
        song.patterns[p].channels.slice(lines.length, lines.length + 4).forEach((channel, lane) => channel.rows.forEach((r, row) => {
          if (!r.note) return;
          expect(r.effTyp === 0xe ? r.eff - 0xd0 : 0).toBe(row % 2 ? spec.drumSwing?.[lane] ?? 0 : 0);
          expect(r.volume === 0 || (r.volume > 0x10 && r.volume <= 0x50)).toBe(true);
        }));
      }
    }
    // The tune stays the tune: at most a quarter of what the 303s play is ours.
    expect(changed / steps).toBeLessThanOrEqual(0.25);

    for (const curve of (song.extras!.automation as AutomationCurve[]).filter((c) => !DRUM_CURVE.test(c.parameter))) {
      expect(curve.parameter).toMatch(/^tb303\.(cutoff|resonance|envMod|decay|accent|volume|delayMix)$/);
      expect(curve.channelIndex).toBeLessThan(lines.length);
      const at = curve.points.map((point) => point.row);
      expect([at[0], at[at.length - 1]]).toEqual([0, 63]);
      expect(at).toEqual([...new Set(at)].sort((a, b) => a - b));
      for (const point of curve.points) expect(point.value >= 0 && point.value <= 1).toBe(true);
    }
  });
});

// The dirty drum test versions (tools/303-dirty-songs, built with --dirty): the base song with other drums only.
describe('303 songs with dirty drums', () => {
  const dir = 'tools/303-dirty-songs';
  const dirty = (existsSync(join(root, dir)) ? readdirSync(join(root, dir)) : []).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(root, dir, f), 'utf8')) as { name: string; base: string; drums: { kits?: Record<string, string> } });
  const load = (folder: string, name: string) => savedSongToApply(JSON.parse(decompressProject(new Uint8Array(readFileSync(join(root, 'public/data/songs/devilbox', folder, `${name}.dbx`))).buffer)));

  it.each(dirty.map((spec) => [spec.name, spec] as const))('%s keeps the 303s and routes the drums through a group and a parallel send', (_name, spec) => {
    const base = JSON.parse(readFileSync(join(root, 'tools', spec.base), 'utf8')) as Spec;
    const was = load(spec.base.startsWith('303-own-songs') ? '303-own' : '', base.name);
    const song = load('303-dirty', spec.name);
    const lines = base.lines.length;
    expect(song.instruments.slice(0, lines)).toEqual(was.instruments.slice(0, lines));
    expect(song.patterns.length).toBe(was.patterns.length);
    song.patterns.forEach((pattern, p) => {
      expect(pattern.channels.slice(0, lines).map((c) => c.rows)).toEqual(was.patterns[p].channels.slice(0, lines).map((c) => c.rows));
      // The drums play the same steps; only the lane's chain, its wet hits and the send A column differ.
      expect(drumNotes(pattern, lines)).toEqual(drumNotes(was.patterns[p], lines));
    });
    // Curve and pattern ids carry the song id; the place, target and points are what the player reads.
    const tb303 = (curves: AutomationCurve[]) => curves.filter((c) => c.parameter.startsWith('tb303.')).map((c) => [c.channelIndex, c.parameter, c.points]);
    expect(tb303(song.extras!.automation as AutomationCurve[])).toEqual(tb303(was.extras!.automation as AutomationCurve[]));
    expect(song.extras!.masterEffects).toEqual([]);

    const pattern0 = song.patterns[0].channels.map((c) => c.name);
    const DRUM_CHANNEL = /^(Kick|Snare|Hats|Percussion)( wet)?$/;
    const mixer = song.extras!.mixer as { channels: Array<{ outputGroup?: number; sendLevels?: number[]; insertEffects?: unknown[] }>; groups: Array<{ id: number; insertEffects: unknown[] }>; sendBuses: Array<{ effects: unknown[] }> };
    expect(mixer.groups.map((g) => g.id)).toEqual([1]);
    expect(mixer.groups[0].insertEffects.length).toBeGreaterThan(1);
    expect(mixer.sendBuses[0].effects.length).toBeGreaterThan(1);
    expect(mixer.channels.map((c) => c.outputGroup ?? null)).toEqual([...Array.from({ length: lines }, () => null), ...pattern0.slice(lines).map((name) => (DRUM_CHANNEL.test(name) ? 1 : null))].slice(0, mixer.channels.length));
    const sends = song.patterns.flatMap((pattern) => pattern.channels[lines].rows.map((r) => (r as { sendA?: number }).sendA)).filter((v) => v !== undefined);
    expect(new Set(sends).size).toBeGreaterThan(2); // the parallel dirt follows the sections
    const drums = (s: typeof song) => s.instruments.filter((i) => i.synthType === 'TR909' || i.synthType === 'TR808');
    const chains = (s: typeof song) => (s.extras!.mixer as typeof mixer).channels.slice(lines, lines + 4).map((c) => c.insertEffects);
    expect(chains(song)).not.toEqual(chains(was));
    // One instrument per drum machine: the song's, and the other one when a lane plays it.
    expect(drums(song).map((i) => i.synthType).sort()).toEqual([...new Set([base.kit, ...Object.values(spec.drums.kits ?? {})])].sort());
    for (const [lane, kit] of Object.entries(spec.drums.kits ?? {})) {
      const channel = lines + ['kick', 'snare', 'hats', 'perc'].indexOf(lane);
      const ids = new Set(song.patterns.flatMap((p) => p.channels[channel].rows.filter((r) => r.note).map((r) => r.instrument)));
      expect([...ids].map((id) => song.instruments.find((i) => i.id === id)!.synthType)).toEqual([kit]);
    }
  });
});
