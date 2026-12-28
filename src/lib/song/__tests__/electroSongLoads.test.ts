/**
 * The electro demo song "Duty Cycle" (tools/build-electro-song.ts): the file is the builder's song, it loads through
 * the song load path with every instrument, note and automation lane the player knows, every speech synth that can
 * sound in the shipped app has a character with lines, one voice speaks at a time, no part stays on one note, and its
 * effects cost no more than the dirty 303 songs. Levels: electroSongLevels.test.ts. Chip voices: electroSongChipsSpeak.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parseVSMDirectory } from '@/engine/speech/VSMROMParser';
import { buildRomWordIndex, lookupRomWord } from '@/engine/speech/romWordLookup';
import { join } from 'node:path';
import { decompressProject } from '@/lib/projectCompression';
import { savedSongToApply } from '../savedSong';
import { FACTORY_PRESETS } from '@/constants/factoryPresets';
import { toneParameterEdit } from '@/engine/tone/toneParameterPath';
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from '@engine/sam/samjs';
import { renderNarrator } from '@/engine/narrator/narratorRender';
import type { EffectConfig, InstrumentConfig } from '@/types/instrument';
import { buildSong, BPM, CAST, LINES, LINE_ROWS, NAME, PARTS, SECTIONS, SLOT_ROWS, THROAT, type Who, HOOK, SUNG, TUTOR_ROM_WORDS } from '../../../../tools/build-electro-song';

const SONGS = join(process.cwd(), 'public/data/songs/devilbox');
const raw = (file: string): ReturnType<typeof buildSong> => {
  const bytes = readFileSync(join(SONGS, file));
  return JSON.parse(decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer));
};
const saved = raw(`${NAME}.dbx`);
const song = savedSongToApply(saved as never);
type Row = { note: number; instrument: number };
const rowsOf = (patterns: unknown): Row[][][] => (patterns as { channels: { rows: Row[] }[] }[]).map((p) => p.channels.map((c) => c.rows.map(({ note, instrument }) => ({ note, instrument }))));
const sounding = (c: Row): boolean => c.note > 0 && c.note < 97;
const idOf = (name: string): number => song.instruments.find((i) => i.name === name)!.id;
/** The text a line instrument holds, wherever its synth keeps it. */
const textOf = (i: InstrumentConfig): string | undefined => {
  const any = i as unknown as Record<string, { text?: string; speechText?: string } | undefined>;
  return any.sam?.text ?? any.v2Speech?.text ?? any.dectalk?.text ?? any.narrator?.text ?? any.plaits?.speechText ?? any.parameters?.speechText;
};
const WHOS = Object.keys(CAST) as Who[];
/** Channels 7 to 15 are the speaking characters, in the order of the cast; 5 and 6 the two singers. */
const SPEECH_FROM = 7, SINGERS = [5, 6];

/** Percent of real time per effect (thoughts/shared/research/effect-cost-2026-12-23.md); a Reverb by its decay. */
const COST: Record<string, number> = { SpaceEcho: 6.28, Phaser: 4.47, TapeDegradation: 1.34, Chorus: 1.16, AutoPanner: 0.69, BitCrusher: 0.64, PingPongDelay: 0.39, TapeSaturation: 0.33, Chebyshev: 0.28, Distortion: 0.26, FeedbackDelay: 0.25, Compressor: 0.25, EQ3: 0.23, Filter: 0.17 };
const costOf = (fx: EffectConfig): number => {
  const decay = Number(fx.parameters.decay);
  const cost = fx.type === 'Reverb' ? (decay <= 1.4 ? 2.3 : Math.min(14.13, 2.3 + (decay - 1.4) * 1.7 / 1.1)) : fx.type === 'MVerb' ? 14.13 : COST[fx.type];
  if (cost === undefined) throw new Error(`no measured cost for ${fx.type}`);
  return cost;
};
const effectsOf = (s: ReturnType<typeof buildSong>): EffectConfig[] => [
  ...s.instruments.flatMap((i) => i.effects ?? []), ...s.mixer.groups.flatMap((g) => g.insertEffects), ...s.mixer.sendBuses.flatMap((b) => b.effects),
  ...(s.mixer.channels as { insertEffects?: EffectConfig[] }[]).flatMap((c) => c.insertEffects ?? []),
];
const songCost = (s: ReturnType<typeof buildSong>): number => Math.round(10 * effectsOf(s).reduce((sum, fx) => sum + costOf(fx), 0)) / 10;

/** The sung hook's instruments follow the spoken lines. */
const HOOK_FROM = 9 + Object.keys(LINES).length;

describe('Duty Cycle.dbx', () => {
  it('is the song the builder writes', () => {
    // The file names the app version that wrote it; every build has its own.
    expect({ ...saved, version: '' }).toEqual({ ...JSON.parse(JSON.stringify(buildSong())), version: '' });
  });

  it('loads at 128 BPM with its planned length, no master effects, and every note it was written with', () => {
    const patterns = SECTIONS.reduce((sum, s) => sum + s.patterns, 0);
    expect(song.bpm).toBe(128);
    expect(song.speed).toBe(6);
    expect(patterns).toBe(27); // 108 bars, 3:22
    expect(song.order).toEqual(Array.from({ length: patterns }, (_, i) => i));
    expect(song.extras?.masterEffects ?? []).toEqual([]);
    expect(rowsOf(song.patterns)).toEqual(rowsOf(saved.patterns));
    // The mixer loads chains for the first sixteen channels only.
    for (const pattern of saved.patterns) expect(pattern.channels).toHaveLength(16);
    expect(saved.mixer.channels).toHaveLength(16);
  });

  it('plays only instruments it has, and has none it does not play', () => {
    const played = new Set(rowsOf(song.patterns).flat(2).filter(sounding).map((c) => c.instrument));
    expect([...played].sort((a, b) => a - b)).toEqual(song.instruments.map((i) => i.id).sort((a, b) => a - b));
  });

  it('keeps the Electro Zap preset as the factory has it, and has a Robot Talk whose vowel moves by itself', () => {
    const preset = FACTORY_PRESETS.find((p) => `${p.synthType}/${p.name}` === PARTS.zap.sound) as InstrumentConfig;
    const instrument = song.instruments.find((i) => i.name === PARTS.zap.name)!;
    expect(instrument.synthType).toBe('WobbleBass');
    expect(instrument.wobbleBass).toEqual(preset.wobbleBass);
    const vox = song.instruments.find((i) => i.name === PARTS.vox.name) as unknown as { formantSynth: { vowelMorph: { amount: number; rate: number; mode: string } } };
    expect(vox.formantSynth.vowelMorph.mode).toBe('lfo');
    expect(vox.formantSynth.vowelMorph.amount).toBeGreaterThan(0);
    expect(vox.formantSynth.vowelMorph.rate).toBeGreaterThan(0);
  });

  it('gives every speech synth a character, and every character says each of its lines', () => {
    const lineInstruments = song.instruments.filter((i) => textOf(i) !== undefined && i.synthType !== 'PinkTrombone');
    expect(new Set(lineInstruments.map((i) => i.synthType))).toEqual(new Set(WHOS.map((who) => CAST[who].synth)));
    expect(new Set(WHOS.map((who) => CAST[who].synth)).size).toBe(WHOS.length);
    for (const [who, text] of Object.values(LINES)) {
      const instrument = song.instruments.find((i) => i.name === `${CAST[who].name}: ${text}`)!;
      expect(instrument.synthType, text).toBe(CAST[who].synth);
      expect(textOf(instrument), instrument.name).toBe(text);
    }
    expect(song.instruments.find((i) => i.name === THROAT.name)!.synthType).toBe('PinkTrombone');
    expect(song.instruments.find((i) => i.name === PARTS.vox.name)!.synthType).toBe('FormantSynth');
  });

  it('has no part on one note: bass, clockwork and both singers move, in a key without sharps', () => {
    const pitches = new Map<number, Set<number>>();
    for (const cell of rowsOf(song.patterns).flat(2)) {
      if (sounding(cell)) pitches.set(cell.instrument, new Set([...(pitches.get(cell.instrument) ?? []), cell.note]));
    }
    const naturals = [0, 2, 4, 5, 7, 9, 11];
    for (const name of [PARTS.zap.name, PARTS.arp.name, PARTS.vox.name, THROAT.name]) {
      const own = [...pitches.get(idOf(name))!];
      expect(own.length, name).toBeGreaterThanOrEqual(4);
      for (const note of own) expect(naturals, `${name} note ${note}`).toContain((note - 1) % 12);
    }
    // Robot Talk sings low, where its vowels stand out over the fundamental: A-2 to G-3.
    for (const note of pitches.get(idOf(PARTS.vox.name))!) expect(note).toBeLessThanOrEqual(44);
    // No bar of the bass or the clockwork repeats one pitch only.
    for (const [pi, pattern] of rowsOf(song.patterns).entries()) {
      for (const ci of [0, 4]) {
        for (let bar = 0; bar < 4; bar++) {
          const notes = pattern[ci].slice(bar * 16, bar * 16 + 16).filter(sounding).map((c) => c.note);
          if (notes.length > 2) expect(new Set(notes).size, `pattern ${pi + 1} channel ${ci + 1} bar ${bar + 1}`).toBeGreaterThan(1);
        }
      }
    }
  });

  it('lets one voice speak at a time, on the first beat of a bar, with one chorus, and never under a singer', () => {
    let choruses = 0;
    for (const [pi, pattern] of rowsOf(song.patterns).entries()) {
      for (const slot of [0, 1]) {
        // The sung hook is not speech: its notes are a melody, and the last one has Vox and Throat under it on purpose.
        const starts = pattern.slice(SPEECH_FROM).flatMap((rows) => rows.flatMap((c, row) => (sounding(c) && c.instrument < HOOK_FROM && Math.floor(row / SLOT_ROWS) === slot ? [row] : [])));
        for (const row of starts) expect(row % 16, `pattern ${pi + 1}`).toBe(0);
        const sung = SINGERS.some((ci) => pattern[ci].slice(slot * SLOT_ROWS, (slot + 1) * SLOT_ROWS).some(sounding));
        if (sung) expect(starts, `pattern ${pi + 1} slot ${slot + 1}: words under a singer`).toEqual([]);
        // Two lines in one slot have a bar each; more than one line on one row is the chorus.
        if (new Set(starts).size < starts.length) choruses++;
      }
    }
    expect(choruses).toBe(1);
  });

  it('sings the hook three times and in both choruses on the V2 voice of Sam Two: a syllable a note, the last time the highest, the arpeggio thinned under it', () => {
    // The sound itself is rendered and measured in dutyCycleV2Sings.test.ts
    const COPY = SPEECH_FROM + WHOS.indexOf('copy');
    const patterns = rowsOf(song.patterns);
    const tops = HOOK.map((part, n) => {
      const instrument = song.instruments.find((i) => i.id === HOOK_FROM + n)! as unknown as { name: string; v2Speech: { engine?: string; singMode: boolean; text: string } };
      expect(instrument.v2Speech, instrument.name).toMatchObject({ engine: 'ronan', singMode: true, text: part.text });
      const cells = patterns.flatMap((pattern) => pattern.flatMap((rows, channel) => rows.filter((c) => c.instrument === HOOK_FROM + n).map((c) => ({ ...c, channel }))));
      const notes = part.notes.filter(([, note]) => note !== 'off');
      // Twice alone and twice in each chorus; the climbing one once
      expect(cells.length, instrument.name).toBe(notes.length * (part.last ? 1 : 6));
      expect(new Set(cells.map((c) => c.channel)), 'one mouth, on his own channel').toEqual(new Set([COPY]));
      // Four words; every "_" is one more note on HEART
      expect(notes.length).toBe(4 + part.text.split('_').length - 1);
      return Math.max(...cells.map((c) => c.note));
    });
    expect(HOOK.map((part) => part.last)).toEqual([false, true]);
    expect(tops[1]).toBeGreaterThan(tops[0]);
    // Nobody speaks in a hook slot, and the arpeggio plays its thin form there
    let at = 0, hooks = 0;
    for (const section of SECTIONS) {
      for (const slot of section.hook ?? []) {
        hooks++;
        expect(section.say[slot], section.name).toEqual([]);
        expect(typeof section.arp === 'string' ? section.arp : section.arp[slot], section.name).toBe('sparse');
        const rows = patterns[at + Math.floor(slot / 2)][COPY].slice((slot % 2) * SLOT_ROWS, (slot % 2 + 1) * SLOT_ROWS);
        expect(rows.filter(sounding).every((c) => c.instrument >= HOOK_FROM), section.name).toBe(true);
        expect(rows.filter(sounding).length).toBeGreaterThan(5);
      }
      at += section.patterns;
    }
    expect(hooks).toBe(7);
  });

  it('has two verses and two choruses sung by that one voice alone, the chorus built on the hook, with drums that lift in the chorus', () => {
    const COPY = SPEECH_FROM + WHOS.indexOf('copy'), FIRST = HOOK_FROM + HOOK.length, keys = Object.keys(SUNG);
    const patterns = rowsOf(song.patterns);
    const sections: string[] = [];
    let at = 0;
    for (const section of SECTIONS) {
      if (section.sing) {
        sections.push(`${section.beat} ${section.sing.map((key) => key || 'hook').join(' ')}`);
        section.sing.forEach((key, slot) => {
          const cut = (channel: number) => patterns[at + Math.floor(slot / 2)][channel].slice((slot % 2) * SLOT_ROWS, (slot % 2 + 1) * SLOT_ROWS).filter(sounding);
          // One voice: no other speech channel, and neither wordless singer, has a note in the slot
          for (let channel = SPEECH_FROM - 2; channel < 16; channel++) if (channel !== COPY) expect(cut(channel), `${section.name} slot ${slot} channel ${channel + 1}`).toEqual([]);
          const sung = cut(COPY);
          expect(sung.every((c) => c.instrument === (key ? FIRST + keys.indexOf(key) : HOOK_FROM)), `${section.name} slot ${slot}`).toBe(true);
          expect(sung.length, `${section.name} slot ${slot}: notes`).toBeGreaterThanOrEqual(6);
          expect(new Set(sung.map((c) => c.note)).size, `${section.name} slot ${slot}: different notes`).toBeGreaterThanOrEqual(4);
          expect(typeof section.arp === 'string' ? section.arp : section.arp[slot], section.name).toBe('sparse');
        });
      }
      at += section.patterns;
    }
    expect(sections).toEqual(['half steel feel clock beat', 'full hook gave hook want', 'half vera stay name wake', 'full hook gave hook wantLast']);
    for (const key of keys) {
      const instrument = song.instruments.find((i) => i.id === FIRST + keys.indexOf(key))! as unknown as { v2Speech: { engine?: string; singMode: boolean; text: string } };
      expect(instrument.v2Speech).toMatchObject({ engine: 'ronan', singMode: true, text: SUNG[key as keyof typeof SUNG].text });
    }
  });

  it('gives the Tutor only words the Speak & Spell ROMs hold as recordings, and does not let it sing the hook', () => {
    const said = Object.values(LINES).filter(([who]) => who === 'tutor').flatMap(([, text]) => text.split(' '));
    expect(said.length).toBeGreaterThan(0);
    for (const word of said) expect(TUTOR_ROM_WORDS, word).toContain(word);
    expect(HOOK.map((part) => part.who)).not.toContain('tutor');
    // The ROM files are the owner's and are not in the repository: with them on disk, ask the app's own lookup.
    const files = ['tmc0351n2l.vsm', 'tmc0352n2l.vsm'].map((name) => join(process.cwd(), 'public/roms/snspell', name));
    if (!files.every((file) => existsSync(file))) return;
    const index = buildRomWordIndex(parseVSMDirectory(new Uint8Array(Buffer.concat(files.map((file) => readFileSync(file))))));
    for (const word of TUTOR_ROM_WORDS) expect(lookupRomWord(index, word), word).toBeGreaterThanOrEqual(0);
  });

  it('ends on the Tutor, with two bars of nothing after the line', () => {
    const last = rowsOf(song.patterns).at(-1)!;
    const notes = last.flatMap((rows) => rows.flatMap((c, row) => (sounding(c) ? [{ row, instrument: c.instrument }] : [])));
    expect(Math.max(...notes.map((n) => n.row))).toBeLessThan(SLOT_ROWS);
    const spoken = last.slice(SPEECH_FROM).flatMap((rows) => rows.filter(sounding));
    expect(spoken.map((c) => song.instruments.find((i) => i.id === c.instrument)!.synthType)).toEqual([CAST.tutor.synth]);
  });

  it('renders each line of Sam and of the Reader offline with sound, shorter than its slot', () => {
    const slot = LINE_ROWS * 60 / BPM / 4;
    const rmsDb = (pcm: Float32Array): number => 20 * Math.log10(Math.sqrt(pcm.reduce((s, v) => s + v * v, 0) / pcm.length) + 1e-12);
    const report: string[] = [];
    for (const instrument of song.instruments) {
      const config = instrument as unknown as { sam?: Record<string, unknown> & { text: string }; narrator?: Parameters<typeof renderNarrator>[0] };
      let pcm: Float32Array, rate: number;
      if (instrument.synthType === 'Sam') [pcm, rate] = [new (SamJs as unknown as new (o: object) => { buf32(text: string, phonetic: boolean): Float32Array })(config.sam!).buf32(config.sam!.text, false), 22050];
      else if (instrument.synthType === 'Narrator') { const out = renderNarrator(config.narrator!, null as never); if (!out) throw new Error(`${instrument.name}: Narrator rendered nothing`); [pcm, rate] = [out.pcm, out.sampleRate]; }
      else continue;
      report.push(`${instrument.name}: ${(pcm.length / rate).toFixed(2)} s, ${rmsDb(pcm).toFixed(1)} dBFS RMS`);
      expect(pcm.length / rate, instrument.name).toBeLessThan(slot);
      expect(rmsDb(pcm), instrument.name).toBeGreaterThan(-30);
    }
    console.log(report.join('\n'));
    expect(report).toHaveLength(8);   // the hook is no longer Sam: it is rendered in dutyCycleV2Sings.test.ts
  });

  it('automates only lanes the player knows, moves the Electro Zap filter, FM and wobble, and opens and closes both drum sends', () => {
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
    expect(curves).toHaveLength(27 * 7);
    const sendValues = (column: 'sendA' | 'sendB'): Set<number> => new Set((saved.patterns as { channels: { rows: Record<string, number | undefined>[] }[] }[]).flatMap((p) => p.channels[2].rows.flatMap((r) => (r[column] === undefined ? [] : [r[column] as number]))));
    expect(sendValues('sendA').size).toBeGreaterThan(4);
    expect(sendValues('sendB').size).toBeGreaterThan(4);
    expect(saved.mixer.sendBuses).toHaveLength(3);
    for (const key of ['0 wobblebass.filter.cutoff', '0 wobblebass.fm.amount', '0 wobblebass.lfo.depth']) expect(moved.get(key)!.size, key).toBeGreaterThan(4);
  });

  it('routes the drums as the dirty 303 songs do, gives every voice its own chain and room, at no more effect cost than they have', () => {
    const { groups, sendBuses } = saved.mixer;
    const channels = saved.mixer.channels as { outputGroup?: number; sendLevels?: number[]; insertEffects?: EffectConfig[] }[];
    expect(groups[0].insertEffects.filter((fx) => fx.type === 'Compressor')).toHaveLength(1);
    expect(sendBuses[0].effects.filter((fx) => fx.type === 'Compressor')).toHaveLength(1);
    const sends = channels.flatMap((c) => (c.outputGroup === 1 ? [c.sendLevels![0]] : []));
    expect(sends).toHaveLength(3);
    expect(Math.min(...sends)).toBe(sends[0]); // the kick gets the least dirt
    const low = saved.instruments.filter((i) => /Kick|bass/.test(i.name));
    expect(low).toHaveLength(2);
    expect(low.flatMap((i) => i.effects ?? []).filter((fx) => /Reverb|Delay|Echo/.test(fx.type))).toEqual([]);
    // No voice is raw: each has a chain of its own, no two alike, and a place in the echo or the room.
    const voices = channels.slice(4);
    for (const [n, strip] of voices.entries()) {
      expect(strip.insertEffects!.length, `voice channel ${n + 5}`).toBeGreaterThanOrEqual(2);
      expect(strip.sendLevels![1] + strip.sendLevels![2], `voice channel ${n + 5}`).toBeGreaterThan(0);
    }
    expect(new Set(voices.map((s) => JSON.stringify(s.insertEffects!.map((fx) => [fx.type, fx.parameters])))).size).toBe(voices.length);
    const dirty = readdirSync(join(SONGS, '303-dirty')).filter((f) => f.endsWith('.dbx')).map((f) => [f, songCost(raw(join('303-dirty', f)))] as const);
    const own = songCost(saved);
    console.log(`effect cost, percent of real time: ${NAME} ${own} (${effectsOf(saved).length} effects); ${dirty.map(([f, c]) => `${f} ${c}`).join(', ')}`);
    expect(dirty).toHaveLength(6);
    expect(own).toBeLessThanOrEqual(Math.max(...dirty.map(([, c]) => c)));
  });
});
