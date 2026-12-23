/**
 * The 303 demo songs (tools/build-303-demo-songs.ts, one spec per tune in tools/303-demo-songs): each loads,
 * plays the .seq's own steps wherever its bassline plays, and moves only knobs the player applies.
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
import { DRUM_CURVE, expectFatDrums } from './demo303Drums';

interface Spec {
  name: string;
  source: string;
  bpm?: number;
  kit: string;
  drums?: { character: string };
  /** The owner's words for a song whose parts stay as they are, outside the rules for a lead. */
  keepParts?: string;
  parts: Array<{ kind: 'bass' | 'chord' | 'melody' | 'riser'; sound: string; steps?: string; play?: Record<string, string[]> }>;
  lines: Array<{ source?: string; sheet?: string; tb303?: Record<string, unknown>; effects?: Array<{ type: string; parameters: unknown }> }>;
  sections: Array<{ name: string; bars: number; line: number | null; transpose?: number }>;
}

const root = process.cwd();
const specDir = join(root, 'tools/303-demo-songs');
const specs = readdirSync(specDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(specDir, f), 'utf8')) as Spec);
const synthSource = readFileSync(join(root, 'src/engine/db303/DB303Synth.ts'), 'utf8');

/** A step as text: note, A accent, S slide, T tie into the next step; "." for a rest. */
type Step = { note: number; flag1?: number; flag2?: number; flag3?: number };
const stepText = (cell: Step, transpose = 0): string => (cell.note
  ? xmNoteToString(cell.note - transpose) + (cellHasTd3Flag(cell, 1) ? 'A' : '') + (cellHasTd3Flag(cell, 2) ? 'S' : '') + (cellHasTd3Flag(cell, 5) ? 'T' : '')
  : '.');
/** The owner's sheet has no octave row: every step is in octave 2. */
const sheetText = (sheet: string): string[] => sheet.split(' ').map((cell) => {
  const [note, flags = ''] = cell.split('/');
  return note === '.' ? '.' : `${note.padEnd(2, '-')}2${flags}`;
});

describe.each(specs)('303 demo song $name', (spec) => {
  it('is a full song with the bassline as in the file, drums, and knob sweeps the player applies', async () => {
    const bytes = readFileSync(join(root, 'public/data/songs/devilbox', `${spec.name}.dbx`));
    const song = savedSongToApply(JSON.parse(decompressProject(new Uint8Array(bytes).buffer)));
    const source = join(root, 'public/data/songs/behringer-td-3', spec.source);
    const dbi = existsSync(`${source}.dbi`) ? JSON.parse(readFileSync(`${source}.dbi`, 'utf8')) as InstrumentExport : null;
    // A line's own "source" names its .seq; else the spec's.
    const seqLine = async (name: string): Promise<string[]> => {
      const { patterns } = await parseTD3File(new Uint8Array(readFileSync(join(root, 'public/data/songs/behringer-td-3', `${name}.seq`))).buffer);
      return td3StepsToTrackerCells(patterns.flatMap((p) => p.steps.slice(0, p.length)), TD3_FILE_BASE_OCTAVE).map((c) => stepText(c));
    };
    const lines = await Promise.all(spec.lines.map(async (line) => (line.sheet ? sheetText(line.sheet) : seqLine(line.source ?? spec.source))));

    // Tempo, length, no master effects.
    const bpm = spec.bpm ?? dbi?.song?.bpm;
    expect([song.bpm, song.speed]).toEqual([bpm, 6]);
    const bars = spec.sections.reduce((sum, s) => sum + s.bars, 0);
    expect(song.order).toEqual(Array.from({ length: bars / 4 }, (_, i) => i));
    expect(bars).toBeGreaterThanOrEqual(32);
    expect(bars * 240 / bpm!).toBeGreaterThanOrEqual(110);
    expect(song.extras!.masterEffects).toEqual([]);
    expect(song.metadata.description).toContain("Arrangement, drums and all other parts by DEViLBOX, not the record's");

    // One 303 per line with the .dbi's knobs, then the drum machine, then the song's own parts.
    const drumId = lines.length + 1;
    expect(song.instruments.slice(0, drumId).map((i) => i.synthType)).toEqual([...lines.map(() => 'TB303'), spec.kit]);
    expect(song.instruments.map((i) => i.id)).toEqual(Array.from({ length: spec.drums ? song.instruments.length : drumId + spec.parts.length }, (_, i) => i + 1));
    expectFatDrums(song, spec, lines.length);
    // Every 303 is driven and has an echo, and keeps the effects its spec or .dbi names, in order.
    spec.lines.forEach((line, i) => {
      const chain = song.instruments[i].effects;
      expect(chain.some((e) => e.type === 'Distortion')).toBe(true);
      expect(chain.some((e) => ['SpaceEcho', 'FeedbackDelay', 'PingPongDelay'].includes(e.type))).toBe(true);
      const named = line.effects ?? dbi?.instrument.effects ?? [];
      expect(chain.filter((e) => named.some((n) => n.type === e.type)).map((e) => [e.type, e.parameters])).toEqual(named.map((e) => [e.type, e.parameters]));
    });
    if (dbi) {
      spec.lines.forEach((line, i) => {
        if (!line.tb303) expect(song.instruments[i].tb303).toEqual(dbi.instrument.tb303);
      });
    }

    // Every 303 step, section by section; only the section's line plays.
    const sectionOf = spec.sections.flatMap((s) => Array.from({ length: s.bars / 4 }, () => s));
    let drumPatterns = 0;
    const held = spec.parts.map(() => 0);
    const heard = spec.parts.map(() => 0);
    const partOfLane = spec.parts.flatMap((part, i) => Array.from({ length: part.play ? Math.max(...Object.values(part.play).map((v) => v.length)) : part.kind === 'chord' ? 3 : 1 }, () => i));
    song.patterns.forEach((pattern, p) => {
      const section = sectionOf[p];
      lines.forEach((line, i) => {
        const rows = pattern.channels[i].rows;
        expect(rows).toHaveLength(64);
        expect(rows.map((r) => stepText(r, section.transpose)), `${pattern.name}, 303 ${i + 1}`)
          .toEqual(rows.map((_, row) => (i === section.line ? line[(p * 64 + row) % line.length] : '.')));
        expect(new Set(rows.filter((r) => r.note).map((r) => r.instrument)).size).toBeLessThanOrEqual(1);
        for (const r of rows) if (r.note) expect(r.instrument).toBe(i + 1);
      });
      const drumNotes = pattern.channels.slice(lines.length, lines.length + 4).flatMap((c) => c.rows.filter((r) => r.note));
      if (drumNotes.length > 0) drumPatterns++;
      // After the four drum lanes come their wet channels (demo303Drums.ts), then the parts.
      const partLanes = pattern.channels.slice(lines.length + 4).filter((c) => !/ wet$/.test(c.name));
      expect(partLanes).toHaveLength(partOfLane.length);
      partLanes.forEach((channel, lane) => {
        const part = partOfLane[lane];
        let sounding = false;
        let rowsHeld = 0;
        for (const r of channel.rows) {
          if (r.note === 97) sounding = false;
          else if (r.note) {
            sounding = true;
            expect(r.instrument).toBe(drumId + 1 + part);
            expect(r.note >= 13 && r.note <= 96).toBe(true);
          }
          if (sounding) rowsHeld++;
        }
        expect(sounding, `${pattern.name}, ${spec.parts[part].sound} is still held at the pattern's end`).toBe(false);
        if (lane === partOfLane.indexOf(part)) {
          held[part] += rowsHeld;
          if (rowsHeld) heard[part]++;
        }
      });
    });
    expect(drumPatterns).toBeGreaterThanOrEqual(song.patterns.length * 0.75);
    // A chord never lies over the whole song: it sounds in at most half the patterns and a third of the rows.
    spec.parts.forEach((part, i) => {
      expect(heard[i], `${part.sound} is heard`).toBeGreaterThan(0);
      if (part.kind !== 'chord') return;
      expect(heard[i], part.sound).toBeLessThanOrEqual(song.patterns.length / 2);
      expect(held[i], part.sound).toBeLessThanOrEqual(song.patterns.length * 64 / 3);
    });
    expect(spec.parts.some((part) => part.kind === 'bass')).toBe(true);
    // Acid is rhythm: a lead is monotonic and repetitive, one or two notes and at most two different bars a section (owner, 2026-12-22).
    expect(spec.parts.length).toBeLessThanOrEqual(3);
    for (const part of spec.parts) {
      if (spec.keepParts || (part.kind !== 'bass' && part.kind !== 'melody')) continue;
      for (const [section, voices] of Object.entries(part.play ?? {})) {
        const steps = voices.map((voice) => voice.split(/[\s|]+/).filter(Boolean));
        const pitches = new Set(steps.flat().filter((step) => /^[A-G]/.test(step)).map((step) => step.split(':')[0]));
        expect(pitches.size, `${part.sound} plays a tune in ${section}`).toBeLessThanOrEqual(part.kind === 'bass' ? 4 : 2);
        if (part.kind !== 'melody') continue;
        const bars = new Set(steps.flatMap((voice) => voice.flatMap((_, k) => (k % 16 ? [] : [voice.slice(k, k + 16).join(' ')]))));
        expect([...bars].filter((bar) => /[A-G]/.test(bar)).length, `${part.sound} does not repeat in ${section}`).toBeLessThanOrEqual(2);
      }
    }
    // Each line gets at least 16 bars at a stretch.
    lines.forEach((_, i) => expect(Math.max(...spec.sections.filter((s) => s.line === i).map((s) => s.bars))).toBeGreaterThanOrEqual(16));

    // Knob sweeps: 303 knobs DB303Synth.set() handles (AutomationPlayer strips "tb303." and calls it), 0 to 1,
    // on a 303 channel, and joined from one pattern to the next inside a section.
    const curves = song.extras!.automation as AutomationCurve[];
    const patternIndex = new Map(song.patterns.map((pattern, i) => [pattern.id, i]));
    const ends = new Map<string, number>();
    let moving = 0;
    for (const curve of curves.filter((c) => !DRUM_CURVE.test(c.parameter))) {
      const [prefix, knob] = curve.parameter.split('.');
      expect(prefix).toBe('tb303');
      expect(['cutoff', 'resonance', 'envMod', 'decay', 'accent', 'volume']).toContain(knob);
      expect(synthSource).toContain(`case '${knob}':`);
      expect(curve.enabled && curve.channelIndex < lines.length).toBe(true);
      const p = patternIndex.get(curve.patternId)!;
      expect(p).toBeDefined();
      const [first, last] = curve.points;
      expect([first.row, last.row]).toEqual([0, 63]);
      for (const point of curve.points) expect(point.value >= 0 && point.value <= 1).toBe(true);
      if (first.value !== last.value) moving++;
      const key = `${curve.channelIndex} ${curve.parameter}`;
      const before = ends.get(`${p - 1} ${key}`);
      if (before !== undefined && sectionOf[p - 1] === sectionOf[p]) expect(Math.abs(first.value - before)).toBeLessThan(0.02);
      ends.set(`${p} ${key}`, last.value);
    }
    expect(moving).toBeGreaterThanOrEqual(8);
  });
});

it('no two 303 demo songs share a figure', () => {
  const parts = specs.flatMap((spec) => spec.parts);
  const figures = parts.flatMap((part) => (part.play ? [Object.values(part.play).flat().join('/')] : part.steps ?? []));
  expect(figures.filter((x, i) => figures.indexOf(x) !== i)).toEqual([]);
});
