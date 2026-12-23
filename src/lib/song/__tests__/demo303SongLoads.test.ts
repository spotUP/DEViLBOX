/**
 * The tour's 303 demo (.dbx) loads with its tempo and a playable TB-303.
 * The voices test song carries its pack samples and has its voice rows where its spec puts them,
 * with one effect chain per sound on the instruments.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decompressProject } from '@/lib/projectCompression';
import { savedSongToApply } from '../savedSong';
import { decodeWavBytes } from '@/bridge/analysis/SampleSpectrum';
import { samplerSampleGain } from '@/engine/libopenmpt/OpenMPTEditBridge';
import { instrumentOffsetDb } from '@/engine/factories/volumeNormalization';
// Registers the Sampler with its level offset, as the app does; without it the offset reads 0.
import '@/engine/registry/builtin/sampler';

const load = (file = '303-Demo.dbx') => {
  const bytes = readFileSync(join(process.cwd(), 'public/data/songs/devilbox', file));
  const text = decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return savedSongToApply(JSON.parse(text));
};

describe('303-Demo.dbx', () => {
  it('loads at 120 BPM speed 6 with one db303-engine TB-303 and two TR-909s', () => {
    const song = load();
    expect(song.bpm).toBe(120);
    expect(song.speed).toBe(6);
    expect(song.order).toEqual([0]);
    const tb = song.instruments.filter((i) => i.synthType === 'TB303');
    expect(tb).toHaveLength(1);
    expect(tb[0].tb303?.engineType).toBe('db303');
    expect(song.instruments.filter((i) => i.synthType === 'TR909')).toHaveLength(2);
  });
});

describe('303-alt/Phuture - Acid Traxx (Voices).dbx', () => {
  const spec = JSON.parse(readFileSync(join(process.cwd(), 'tools/303-voice-songs/acid-traxx-voices.json'), 'utf8')) as {
    voices: {
      samples: Array<{ name: string; file: string; from: number; to: number; sound: string; reverse?: boolean }>;
      lanes: Record<string, Array<{ at: [number, number]; play?: string; vol?: number; offset?: number; cut?: number; fx?: [number, number] }>>;
    };
  };
  /** An effect chain without its ids: instruments with equal chains share one output in the song. */
  const chainOf = (inst: { effects: Array<{ id: string; enabled: boolean }> }) => JSON.stringify(inst.effects.filter((e) => e.enabled).map(({ id: _id, ...rest }) => rest));
  const song = load('303-alt/Phuture - Acid Traxx (Voices).dbx');
  const alt = load('303-alt/Phuture - Acid Traxx (Alt).dbx');
  const samplers = song.instruments.filter((i) => i.synthType === 'Sampler');
  const pcm = (url: string) => decodeWavBytes(new Uint8Array(Buffer.from(url.split(',')[1], 'base64')));

  it('carries every sample of its spec as a WAV that decodes, with the pack name and effects on the instrument', () => {
    expect(samplers.map((i) => i.name)).toEqual(spec.voices.samples.map((s) => s.name));
    for (const [n, inst] of samplers.entries()) {
      const wav = pcm(inst.sample!.url!);
      expect(wav?.sampleRate, inst.name).toBe(22050);
      expect(Math.abs(wav!.pcm.length / 22.05 - (spec.voices.samples[n].to - spec.voices.samples[n].from)), inst.name).toBeLessThan(2);
      // The pack file's own name, then what was done to it.
      const { file, sound, reverse } = spec.voices.samples[n];
      expect(inst.name).toBe(`${file.replace('.wav', '')}${reverse ? ' reversed' : ''}${sound === 'room' ? '' : ` ${sound}`}`);
      expect(inst.effects[0].type, inst.name).toBe('Filter');
      // tone is in Hz: under 2000 the saturation's low-pass would close on the voice.
      for (const e of inst.effects) if (e.type === 'TapeSaturation') expect(Number(e.parameters.tone), inst.name).toBeGreaterThanOrEqual(2000);
    }
    expect(song.extras?.masterEffects ?? []).toEqual([]);
  });

  it('has one effect chain per sound: more than three, and few enough for the outputs of a song', () => {
    const bySound = new Map<string, Set<string>>();
    samplers.forEach((inst, n) => bySound.set(spec.voices.samples[n].sound, (bySound.get(spec.voices.samples[n].sound) ?? new Set()).add(chainOf(inst))));
    for (const [sound, chains] of bySound) expect(chains.size, sound).toBe(1);
    const chains = new Set(samplers.map(chainOf));
    expect(chains.size).toBe(bySound.size);
    expect(chains.size).toBeGreaterThanOrEqual(3);
    expect(chains.size).toBeLessThanOrEqual(10);
    const types = new Set<string>(samplers.flatMap((i) => i.effects.map((e) => e.type)));
    for (const type of ['FeedbackDelay', 'Reverb', 'Distortion', 'Phaser', 'FrequencyShifter', 'AutoFilter']) expect(types.has(type), type).toBe(true);
    // Echo times are seconds, not synced: a synced time only follows the tempo on a rebuild.
    for (const e of samplers.flatMap((i) => i.effects)) if (e.type === 'FeedbackDelay') expect(e.parameters.bpmSync ?? 0, e.id).toBe(0);
  });

  it('carries a reversed sample backwards', () => {
    const at = (name: string) => pcm(samplers.find((i) => i.name === name)!.sample!.url!)!.pcm;
    const forward = at('scratch_022 wah'), backward = at('scratch_022 reversed hall');
    expect(backward.length).toBe(forward.length);
    // Away from the fades at both ends.
    for (let i = 2000; i < forward.length - 2000; i += 97) expect(backward[i]).toBeCloseTo(forward[forward.length - 1 - i], 3);
  });

  it('plays no sample above the kick: peak at the level the module plays it under -8.7 dBFS', () => {
    for (const inst of samplers) {
      const peak = pcm(inst.sample!.url!)!.pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const db = 20 * Math.log10(peak * samplerSampleGain(inst)) + instrumentOffsetDb('Sampler');
      expect(db, inst.name).toBeLessThan(-8.7);
      expect(db, inst.name).toBeGreaterThan(-20);
    }
  });

  it('has each hit of the spec on its row, and no other cell on the voice lanes', () => {
    const base = alt.patterns[0].channels.length;
    expect(song.patterns[0].channels.slice(base).map((c) => c.name)).toEqual(Object.keys(spec.voices.lanes));
    Object.values(spec.voices.lanes).forEach((hits, lane) => {
      const cells = song.patterns.flatMap((p) => p.channels[base + lane].rows);
      const rows = new Map(hits.map((h) => [(h.at[0] - 1) * 16 + h.at[1], h]));
      cells.forEach((cell, row) => {
        const hit = rows.get(row);
        expect(cell.note > 0 ? samplers.find((i) => i.id === cell.instrument)?.name : undefined, `row ${row}`).toBe(hit?.play);
        expect(cell.volume, `row ${row}`).toBe(hit?.vol === undefined ? 0 : 0x10 + hit.vol);
        // One command per cell: the play-time module is an XM.
        const command = hit?.offset !== undefined ? [9, hit.offset] : hit?.cut !== undefined ? [0xe, 0xc0 + hit.cut] : hit?.fx ?? [0, 0];
        expect([cell.effTyp, cell.eff, cell.effTyp2 ?? 0, cell.eff2 ?? 0], `row ${row}`).toEqual([...command, 0, 0]);
      });
    });
  });

  it('leaves the 303, the drums and their curves as the Alt version has them', () => {
    const base = alt.patterns[0].channels.length;
    expect(song.patterns.map((p) => p.channels.slice(0, base).map((c) => c.rows))).toEqual(alt.patterns.map((p) => p.channels.map((c) => c.rows)));
    expect(song.instruments.filter((i) => i.synthType !== 'Sampler')).toEqual(alt.instruments);
  });

  it('does something with the voice in every 8 bars, and is silent in the bar before the drop', () => {
    const starts = Object.values(spec.voices.lanes).flat().filter((h) => h.play);
    for (let block = 0; block < 19; block++) expect(starts.some((h) => Math.floor((h.at[0] - 1) / 8) === block), `bars ${block * 8 + 1}-${block * 8 + 8}`).toBe(true);
    const cells = Object.values(spec.voices.lanes).flat();
    // Bar 81 (the kick has just gone) and bar 88 (before the drop) hold no cell but the one that closes the lane.
    expect(cells.filter((h) => h.at[0] === 81)).toEqual([]);
    expect(cells.filter((h) => h.at[0] === 88)).toEqual([{ at: [88, 0], vol: 0 }]);
    // The run into the silence is on a sound without a tail.
    expect(starts.filter((h) => h.at[0] === 87).every((h) => h.play === 'scratch_034 phone')).toBe(true);
  });

  it('cuts the phrase short until the drop, where it plays whole', () => {
    const voices = spec.voices.lanes.Voices;
    const phrase = voices.filter((h) => h.play?.startsWith('scratch_014') && h.offset === undefined);
    const cut = (h: { at: [number, number] }) => voices.some((o) => o.at[0] === h.at[0] && o.at[1] === h.at[1] + 6 && o.vol === 0 && !o.play);
    expect(phrase.filter((h) => h.at[0] < 89).map((h) => [h.at[0], cut(h)])).toEqual([[8, true], [32, true]]);
    expect(phrase.find((h) => h.at[0] === 89)).toEqual({ at: [89, 0], play: 'scratch_014 hall' });
    expect(voices.some((h) => h.at[0] === 89 && h.at[1] > 0)).toBe(false);
  });
});
