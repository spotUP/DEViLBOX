/**
 * The tour's 303 demo (.dbx) loads with its tempo and a playable TB-303.
 * Every voices song (tools/303-voice-songs) carries its pack samples, has its voice rows where its spec puts them,
 * one effect chain per sound on the instruments, and places voices and scratches by the owner's guide (placementFaults).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { decompressProject } from '@/lib/projectCompression';
import { savedSongToApply } from '../savedSong';
import { decodeWavBytes } from '@/bridge/analysis/SampleSpectrum';
import { samplerSampleGain } from '@/engine/libopenmpt/OpenMPTEditBridge';
import { instrumentOffsetDb } from '@/engine/factories/volumeNormalization';
// Registers the Sampler with its level offset, as the app does; without it the offset reads 0.
import '@/engine/registry/builtin/sampler';
import { PASSED_BEFORE_PLAN_RULES, planFaults, voiceFxLanes, type VoiceSpec } from '../../../../tools/303-voice-lanes';
import { findInstrumentFx, instrumentFxDefs, parseInstrumentFxParam } from '@/engine/automation/InstrumentFxAutomationParams';

const load = (file = '303-Demo.dbx') => {
  const bytes = readFileSync(join(process.cwd(), 'public/data/songs/devilbox', file));
  const text = decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return savedSongToApply(JSON.parse(text));
};
/** The saved project as written, for what savedSongToApply does not pass on in this test's shape (automation curves). */
const raw = (file: string): Record<string, unknown> => {
  const bytes = readFileSync(join(process.cwd(), 'public/data/songs/devilbox', file));
  return JSON.parse(decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer));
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

interface VoiceHit { at: [number, number]; play?: string; vol?: number; pitch?: number; offset?: number; cut?: number; fx?: [number, number] }
interface Voices {
  hook: string; room: number;
  samples: Array<{ name: string; file: string; word?: string; from: number; to: number; sound: string; reverse?: boolean; lanes?: Record<string, Array<[number, number]>> }>;
  lanes: Record<string, VoiceHit[]>;
}
/** A whole play of the hook: its first piece (a chopped phrase has one instrument per word), with no command on it. */
function isHook(voices: Voices, h: VoiceHit): boolean {
  const pieces = voices.samples.filter((s) => s.file === voices.hook);
  const first = Math.min(...pieces.map((s) => s.from));
  return pieces.some((s) => s.name === h.play && s.from === first) && h.offset === undefined && h.cut === undefined && !h.pitch;
}
interface BaseSpec { name: string; bpm?: number; kit: string; drums: { character: string }; sections: Array<{ name: string; bars: number }> }

/**
 * What is wrong with where the voices and scratches of a song sit (docs: the owner's guide, summed up in
 * thoughts/spot/303-voices-report.md). Empty for a song that follows it. From the spec alone, so a new song is held to it.
 */
function placementFaults(voices: Voices, sections: BaseSpec['sections'], bpm: number): string[] {
  const faults: string[] = [];
  const rowOf = (h: VoiceHit) => (h.at[0] - 1) * 16 + h.at[1];
  const share = (n: number, of: number) => (of === 0 ? 0 : n / of);
  const top = (values: number[]) => Math.max(0, ...[...values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<number, number>()).values()]);
  const starts = (lane: string) => (voices.lanes[lane] ?? []).filter((h) => h.play);
  const voice = starts('Voices'), scratch = starts('Scratches');
  const bars = sections.reduce((n, s) => n + s.bars, 0);

  // The fault of round 2: most onsets on the same step. One step may hold the hook, not everything.
  const steps = voice.map((h) => h.at[1]);
  if (share(top(steps), voice.length) > 0.5) faults.push(`one step holds ${Math.round(100 * share(top(steps), voice.length))}% of the voice onsets (limit 50%)`);
  if (new Set(steps).size < 5) faults.push(`voice onsets use ${new Set(steps).size} steps of the bar (at least 5)`);
  // Not every voice on beat 1: a downbeat is for the one phrase that opens a section.
  if (share(steps.filter((s) => s === 0).length, voice.length) > 0.1) faults.push('more than 10% of the voice onsets are on beat 1');

  // One hook, whole, on one step, at an interval that is a multiple of the 4-bar phrase, after the groove has started.
  const hook = voice.filter((h) => isHook(voices, h));
  if (hook.length < 4) faults.push(`the hook plays whole ${hook.length} times (at least 4)`);
  if (new Set(hook.map((h) => h.at[1])).size > 1) faults.push('the hook does not return on one step');
  if (hook.some((h, i) => i > 0 && (h.at[0] - hook[i - 1].at[0]) % 4 !== 0)) faults.push('the hook does not return at a multiple of 4 bars');
  if (hook.length > 0 && hook[0].at[0] <= 8) faults.push('the hook plays in the first 8 bars');

  // Real silence, and a density that changes with the section; the intro is never the busiest.
  const used = new Set(Object.values(voices.lanes).flat().map((h) => h.at[0]));
  if (share(bars - used.size, bars) < 0.4) faults.push(`${Math.round(100 * share(bars - used.size, bars))}% of the bars are empty (at least 40%)`);
  let bar = 1;
  const density = sections.map((s) => { const n = [...voice, ...scratch].filter((h) => h.at[0] >= bar && h.at[0] < bar + s.bars).length; bar += s.bars; return Math.round(100 * n / s.bars); });
  if (new Set(density).size < 3) faults.push('the density is the same in nearly every section');
  if (density[0] >= Math.max(...density)) faults.push('the first section is the busiest');

  // Scratches are phrases that answer at the end of a 4-bar phrase. A phrase: onsets no more than 4 steps apart.
  const phrases = scratch.map(rowOf).sort((a, b) => a - b).filter((row, i, all) => i === 0 || row - all[i - 1] > 4);
  const ends = phrases.filter((row) => Math.floor(row / 16) % 4 === 3 && row % 16 >= 8);
  if (share(ends.length, phrases.length) < 0.5) faults.push(`${Math.round(100 * share(ends.length, phrases.length))}% of the scratch phrases are at a phrase end (at least 50%)`);

  // Never two at once: no sample of one lane sounds dry when the other lane starts one.
  const rowSeconds = 60 / bpm / 4;
  const length = new Map(voices.samples.map((s) => [s.name, (s.to - s.from) / 1000]));
  const sounding = Object.entries(voices.lanes).flatMap(([lane, hits]) => hits.filter((h) => h.play).map((h) => {
    const seconds = (length.get(h.play!)! - (h.offset ?? 0) * 256 / 22050) / Math.pow(2, (h.pitch ?? 0) / 12);
    return { lane, row: rowOf(h), end: rowOf(h) + Math.min(seconds, h.cut === undefined ? Infinity : h.cut * rowSeconds / 6) / rowSeconds };
  })).sort((a, b) => a.row - b.row);
  sounding.forEach((s, i) => {
    const next = sounding.slice(i + 1).find((o) => o.lane !== s.lane);
    if (next && next.row < s.end) faults.push(`two lanes sound at once at bar ${Math.floor(next.row / 16) + 1}`);
  });
  return faults;
}

// RMS in dBFS of drums plus 303 over the beats where a voice plays, per kit and drum character: tools/303-voice-level-measure.ts
// (offline render, 2026-12-23). The kick peak was the anchor before; a 909 kick peaks 9.6 dB under an 808 kick while the music is
// only 3 dB lower, so the voices of the 909 songs came out too low (owner on Downfall: "the voices are a bit too low").
// london909: mean of six lanes in three songs (I Feel Love -15.2 / -14.4, Mercury Stairs -17.8 / -14.9, Acperience -17.3 / -16.4);
// distorted: Kiln Fever -16.6 / -16.5 (tools/303-voice-level-measure.ts, wetRms - overMusic, 2026-12-24).
const MUSIC_RMS: Record<string, number> = { 'TR808/chicago808': -15.4, 'TR808/dubby': -14.0, 'TR909/warehouse': -17.1, 'TR909/dubby': -18.1, 'TR909/london909': -16.0, 'TR909/distorted': -16.6 };
const VOICE_SPECS = join(process.cwd(), 'tools/303-voice-songs');

describe('placementFaults', () => {
  const spec = JSON.parse(readFileSync(join(VOICE_SPECS, 'acid-traxx-voices.json'), 'utf8')) as { base: string; voices: Voices };
  const base = JSON.parse(readFileSync(join(process.cwd(), 'tools', spec.base), 'utf8')) as BaseSpec;
  const moved = (lane: string, at: (h: VoiceHit, i: number) => [number, number]): Voices => ({ ...spec.voices, lanes: { ...spec.voices.lanes, [lane]: spec.voices.lanes[lane].filter((h) => h.play).map((h, i) => ({ ...h, at: at(h, i) })) } });

  it('fails a song with every voice on one step', () => {
    expect(placementFaults(moved('Voices', (h) => [h.at[0], 8]), base.sections, base.bpm!).join('; ')).toMatch(/one step holds 100% of the voice onsets.*use 1 steps/);
  });

  it('fails a song with every voice on beat 1, a hook that wanders, and scratches away from the phrase ends', () => {
    expect(placementFaults(moved('Voices', (h) => [h.at[0], 0]), base.sections, base.bpm!).join('; ')).toMatch(/on beat 1/);
    expect(placementFaults(moved('Voices', (h, i) => [h.at[0], (h.at[1] + i) % 16]), base.sections, base.bpm!).join('; ')).toMatch(/hook does not return on one step/);
    expect(placementFaults(moved('Scratches', (h) => [h.at[0] - 1, h.at[1]]), base.sections, base.bpm!).join('; ')).toMatch(/scratch phrases are at a phrase end/);
  });
});

/**
 * The owner's three rules of 2026-12-24 (planFaults, tools/303-voice-lanes.ts; the builder refuses a song that breaks them):
 * no raw sample, a phrase of several words chopped with each piece on the beat grid, and a call with its answer through the
 * song. Chicago On Acid and Downfall were passed by ear before the rules and are not held to them.
 */
describe('planFaults', () => {
  const read = (f: string) => JSON.parse(readFileSync(join(VOICE_SPECS, f), 'utf8')) as { base: string; name: string; voices: VoiceSpec };
  const bpmOf = (base: string) => (JSON.parse(readFileSync(join(process.cwd(), 'tools', base), 'utf8')) as BaseSpec).bpm ?? 127;
  const files = readdirSync(VOICE_SPECS).filter((f) => f.endsWith('.json'));
  const held = files.filter((f) => !PASSED_BEFORE_PLAN_RULES.includes(read(f).name));

  it('holds every voices song but the two passed before the rules', () => {
    expect(files.length - held.length).toBe(PASSED_BEFORE_PLAN_RULES.length);
    expect(held.length).toBeGreaterThanOrEqual(3);
  });

  it.each(held)('%s: no raw sample, phrases chopped on the grid, each call answered', (f) => {
    expect(planFaults(read(f).voices, bpmOf(read(f).base))).toEqual([]);
  });

  const acid = read('acid-traxx-voices.json').voices;
  const faults = (v: VoiceSpec) => planFaults(v, 120).join('; ');
  const samples = (change: (s: VoiceSpec['samples'][number]) => VoiceSpec['samples'][number]): VoiceSpec => ({ ...acid, samples: acid.samples.map(change) });
  const voices = (change: (h: VoiceSpec['lanes'][string][number]) => VoiceSpec['lanes'][string][number]): VoiceSpec => ({ ...acid, lanes: { ...acid.lanes, Voices: acid.lanes.Voices.map(change) } });

  it('fails a sample in the light room or the bare phone filter', () => {
    expect(faults(samples((s) => (s.word === 'do' ? { ...s, sound: 'room' } : s)))).toMatch(/the sound "room" is too dry \(raw sample\)/);
    expect(faults(samples((s) => (s.word === 'say' ? { ...s, sound: 'phone' } : s)))).toMatch(/the sound "phone" is too dry/);
  });

  it('fails a phrase of several words in one piece, and a piece cut inside a word', () => {
    expect(faults(samples((s) => (s.word === 'do' ? { ...s, word: undefined, to: 789 } : s)))).toMatch(/"do it again" has 3 words and is not chopped/);
    expect(faults(samples((s) => (s.word === 'do' ? { ...s, word: 'do it again', to: 789 } : s)))).toMatch(/is no piece of one or two words/);
    expect(faults(samples((s) => (s.word === 'again' ? { ...s, from: 520 } : s)))).toMatch(/"again" starts at 520 ms inside a sound, not at a word start/);
  });

  it('fails a piece off the beat grid', () => {
    expect(faults(voices((h) => (h.play?.includes(' it ') && h.at[1] === 6 ? { ...h, at: [h.at[0], 7] } : h)))).not.toBe('');
    expect(faults(voices((h) => (h.play?.includes(' it ') ? { ...h, fx: [0x0e, 0xd3] } : h)))).not.toBe('');
  });

  // Owner, 2026-12-24, on I Feel Love: "the pitched up say yeah samples sound weird keep the original pitch".
  it('fails a word of the vocal packs that is moved in pitch, and counts an answer that changes by its cuts alone', () => {
    const love = read('i-feel-love-voices.json').voices;
    const scratches = (change: (h: VoiceSpec['lanes'][string][number]) => VoiceSpec['lanes'][string][number]): VoiceSpec => ({ ...love, lanes: { ...love.lanes, Scratches: love.lanes.Scratches.map(change) } });
    expect(Object.values(love.lanes).flat().some((h) => h.pitch !== undefined)).toBe(false);
    expect(faults(scratches((h) => (h.at[0] === 24 ? { ...h, pitch: 3 } : h)))).toMatch(/lane Scratches, bar 24 step 14: a word of a vocal pack is moved in pitch/);
    expect(faults(scratches((h) => (h.at[0] === 20 ? { ...h, fx: [2, 0x10] } : h)))).toMatch(/moved in pitch/);
    // The scratch pack keeps its pitches: Slag Hammer's answer moves in pitch and passes.
    const slag = read('slag-hammer-voices.json').voices;
    expect(Object.values(slag.lanes).flat().some((h) => h.pitch !== undefined)).toBe(true);
    expect(faults(slag)).toBe('');
    // One plain "yeah" per call never changes; a clipped start before one of them does.
    const plain: VoiceSpec = { ...love, lanes: { ...love.lanes, Scratches: love.lanes.Scratches.filter((h) => h.cut === undefined && h.vol === undefined) } };
    expect(faults(plain)).toMatch(/the answer to .*Feel Good.wav never changes/);
    expect(faults({ ...plain, lanes: { ...plain.lanes, Scratches: [...plain.lanes.Scratches, { at: [20, 10], play: 'chicago-house-vocals-female/Yeah hall', cut: 6 }] } })).not.toMatch(/Feel Good.wav never changes/);
  });

  it('fails a song with no call and answer, a call left unanswered, and an answer that never changes', () => {
    expect(faults({ ...acid, answers: undefined })).toMatch(/no call and answer/);
    expect(faults({ ...acid, lanes: { ...acid.lanes, Scratches: acid.lanes.Scratches.filter((h) => h.at[0] !== 44) } })).not.toBe('');
    expect(faults({ ...acid, lanes: { ...acid.lanes, Scratches: acid.lanes.Scratches.filter((h) => h.at[1] === 12).map((h) => ({ at: h.at, play: h.play, cut: 5 })) } })).toMatch(/never changes/);
  });
});

describe('voiceFxLanes', () => {
  const spec = JSON.parse(readFileSync(join(VOICE_SPECS, 'kiln-fever-voices.json'), 'utf8')) as { voices: VoiceSpec };
  const instruments = load('303-own/Kiln Fever (Voices).dbx').instruments.filter((i) => i.synthType === 'Sampler');
  const withLane = (lanes: Record<string, Array<[number, number]>>): VoiceSpec => ({ ...spec.voices, samples: spec.voices.samples.map((s) => (s.lanes ? { ...s, lanes } : s)) });

  it('refuses a knob the player cannot move, and a value outside the knob', () => {
    expect(voiceFxLanes(spec.voices, instruments as never).length).toBe(3);
    expect(() => voiceFxLanes(withLane({ 'Reverb.decay': [[1, 2], [9, 6]] }), instruments as never)).toThrow(/no effect knob/);
    expect(() => voiceFxLanes(withLane({ 'FeedbackDelay.feedback': [[1, 0.4], [9, 4]] }), instruments as never)).toThrow();
  });
});

describe.each(readdirSync(VOICE_SPECS).filter((f) => f.endsWith('.json')))('voices song %s', (specFile) => {
  const spec = JSON.parse(readFileSync(join(VOICE_SPECS, specFile), 'utf8')) as { base: string; name: string; voices: Voices };
  const baseSpec = JSON.parse(readFileSync(join(process.cwd(), 'tools', spec.base), 'utf8')) as BaseSpec;
  // A voices version is written next to its base song.
  const folder = spec.base.startsWith('303-own-songs/') ? '303-own' : '303-alt';
  /** An effect chain without its ids: instruments with equal chains share one output in the song. */
  const chainOf = (inst: { effects: Array<{ id: string; enabled: boolean }> }) => JSON.stringify(inst.effects.filter((e) => e.enabled).map(({ id: _id, ...rest }) => rest));
  const song = load(`${folder}/${spec.name}.dbx`);
  const alt = load(`${folder}/${baseSpec.name}.dbx`);
  const samplers = song.instruments.filter((i) => i.synthType === 'Sampler');
  const pcm = (url: string) => decodeWavBytes(new Uint8Array(Buffer.from(url.split(',')[1], 'base64')));
  const music = MUSIC_RMS[`${baseSpec.kit}/${baseSpec.drums.character}`];

  it('places voices and scratches by the guide', () => {
    expect(placementFaults(spec.voices, baseSpec.sections, song.bpm)).toEqual([]);
  });

  it('carries every sample of its spec as a WAV that decodes, with the pack name and effects on the instrument', () => {
    expect(samplers.map((i) => i.name)).toEqual(spec.voices.samples.map((s) => s.name));
    for (const [n, inst] of samplers.entries()) {
      const wav = pcm(inst.sample!.url!);
      expect(wav?.sampleRate, inst.name).toBe(22050);
      expect(Math.abs(wav!.pcm.length / 22.05 - (spec.voices.samples[n].to - spec.voices.samples[n].from)), inst.name).toBeLessThan(2);
      // The pack file's own name, then what was done to it.
      const { file, word, sound, reverse } = spec.voices.samples[n];
      expect(inst.name).toBe(`${file.replace('.wav', '')}${word ? ` ${word}` : ''}${reverse ? ' reversed' : ''}${sound === 'room' ? '' : ` ${sound}`}`);
      expect(inst.effects[0].type, inst.name).toBe('Filter');
      // tone is in Hz: under 2000 the saturation's low-pass would close on the voice.
      for (const e of inst.effects) if (e.type === 'TapeSaturation') expect(Number(e.parameters.tone), inst.name).toBeGreaterThanOrEqual(2000);
    }
    expect(song.extras?.masterEffects ?? []).toEqual([]);
  });

  it('has one effect chain per sound: at least three, few enough for the outputs of a song, and none of the heavy ones', () => {
    const bySound = new Map<string, Set<string>>();
    samplers.forEach((inst, n) => bySound.set(spec.voices.samples[n].sound, (bySound.get(spec.voices.samples[n].sound) ?? new Set()).add(chainOf(inst))));
    for (const [sound, chains] of bySound) expect(chains.size, sound).toBe(1);
    const chains = new Set(samplers.map(chainOf));
    expect(chains.size).toBe(bySound.size);
    expect(chains.size).toBeGreaterThanOrEqual(3);
    expect(chains.size).toBeLessThanOrEqual(10);
    const types = new Set<string>(samplers.flatMap((i) => i.effects.map((e) => e.type)));
    for (const type of ['FeedbackDelay', 'Reverb']) expect(types.has(type), type).toBe(true);
    // The first voices song was too heavy to play: no phaser on a voice.
    expect(types.has('Phaser')).toBe(false);
    // Echo times are seconds, not synced: a synced time only follows the tempo on a rebuild.
    for (const e of samplers.flatMap((i) => i.effects)) if (e.type === 'FeedbackDelay') expect(e.parameters.bpmSync ?? 0, e.id).toBe(0);
  });

  // The player ignores a lane it cannot resolve without a word (AutomationPlayer.applyParameter): prove every name here.
  it('moves only effect knobs the player knows, on the lane channel of their sample, and keeps to four outputs when it has effect lanes', () => {
    const curves = (raw(`${folder}/${spec.name}.dbx`).automationCurves as Array<{ parameter: string; channelIndex: number; points: Array<{ value: number }> }>).filter((c) => c.parameter.startsWith('instrumentFx.'));
    const laned = spec.voices.samples.filter((s) => s.lanes);
    expect(curves.length > 0).toBe(laned.length > 0);
    const moving = new Set<string>();
    for (const curve of curves) {
      const { effectId, key } = parseInstrumentFxParam(curve.parameter)!;
      const found = findInstrumentFx(song.instruments as never, effectId);
      expect(found, curve.parameter).not.toBeNull();
      expect(instrumentFxDefs(found!.effect).some((d) => d.key === key), curve.parameter).toBe(true);
      const hits = Object.values(spec.voices.lanes)[curve.channelIndex - alt.patterns[0].channels.length];
      expect(hits.some((h) => h.play === found!.instrument.name), `${curve.parameter} is not on the channel that plays ${found!.instrument.name}`).toBe(true);
      for (const p of curve.points) { expect(p.value).toBeGreaterThanOrEqual(0); expect(p.value).toBeLessThanOrEqual(1); }
      if (new Set(curve.points.map((p) => p.value)).size > 1) moving.add(curve.parameter);
    }
    // Every lane of the spec is in the song and moves somewhere.
    expect(moving.size).toBe(laned.reduce((n, s) => n + Object.keys(s.lanes!).length, 0));
    // Lane bars are song bars: at the first row of the bar of each point the curve holds that point's value (a lane read from
    // bar 1 again in every section stayed flat).
    const all = raw(`${folder}/${spec.name}.dbx`) as { patternOrder?: number[]; patterns: Array<{ id: string }>; automationCurves: Array<{ patternId: string; parameter: string; points: Array<{ row: number; value: number }> }> };
    for (const lane of voiceFxLanes(spec.voices as VoiceSpec, samplers as never)) for (const row of lane.turns) {
      const curve = all.automationCurves.find((c) => c.parameter === lane.parameter && c.patternId === song.patterns[Math.floor(row / 64)].id);
      expect(curve?.points.find((p) => p.row === row % 64)?.value, `${lane.parameter} at bar ${row / 16 + 1}`).toBeCloseTo(lane.value(row), 3);
    }
    if (!laned.length) return;
    // An instrument with a laned effect gets an output of its own (groupInstrumentEffects).
    const sounds = spec.voices.samples.map((s) => s.sound);
    expect(new Set(sounds).size + laned.filter((s) => sounds.filter((x) => x === s.sound).length > 1).length).toBeLessThanOrEqual(4);
  });

  it('carries a reversed sample backwards', () => {
    const at = (name: string) => pcm(samplers.find((i) => i.name === name)!.sample!.url!)!.pcm;
    for (const s of spec.voices.samples.filter((x) => x.reverse)) {
      const same = spec.voices.samples.find((o) => !o.reverse && o.file === s.file && o.from === s.from && o.to === s.to);
      expect(same, `${s.name} has no forward twin to compare with`).toBeDefined();
      const forward = at(same!.name), backward = at(s.name);
      expect(backward.length).toBe(forward.length);
      // Away from the fades at both ends.
      for (let i = 2000; i < forward.length - 2000; i += 97) expect(backward[i]).toBeCloseTo(forward[forward.length - 1 - i], 3);
    }
  });

  it('plays every sample at the level of its music: dry peak, as the module plays it, within 5 dB under and 7 dB over the RMS of drums plus 303', () => {
    expect(music, `${baseSpec.kit}/${baseSpec.drums.character} has no measured music level in this test`).toBeDefined();
    for (const inst of samplers) {
      const peak = pcm(inst.sample!.url!)!.pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const db = 20 * Math.log10(peak * samplerSampleGain(inst)) + instrumentOffsetDb('Sampler');
      expect(db, inst.name).toBeLessThan(music + 7);
      expect(db, inst.name).toBeGreaterThan(music - 5);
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

  it('leaves the 303 notes, the drums and the instruments as the base song has them', () => {
    const base = alt.patterns[0].channels.length;
    expect(song.patterns.map((p) => p.channels.slice(0, base).map((c) => c.rows))).toEqual(alt.patterns.map((p) => p.channels.map((c) => c.rows)));
    expect(song.instruments.filter((i) => i.synthType !== 'Sampler')).toEqual(alt.instruments);
  });

  it('turns the 303 down to make room while the hook plays, and nowhere else', () => {
    const curves = (file: string) => (raw(file).automationCurves as Array<{ patternId: string; parameter: string; points: Array<{ row: number; value: number }> }>).filter((c) => c.parameter === 'tb303.volume');
    const mine = curves(`${folder}/${spec.name}.dbx`);
    const hooks = spec.voices.lanes.Voices.filter((h) => h.play && isHook(spec.voices, h));
    const hookPatterns = new Set(hooks.map((h) => song.patterns[Math.floor((h.at[0] - 1) / 4)].id));
    expect(hookPatterns.size).toBeGreaterThan(0);
    for (const curve of mine) {
      const values = curve.points.map((p) => p.value), high = Math.max(...values), low = Math.min(...values);
      if (!hookPatterns.has(curve.patternId)) continue;
      if (high === 0) continue; // a 303 that is off in this pattern
      expect(low / high, curve.patternId).toBeLessThanOrEqual(spec.voices.room + 0.01);
      // Down on the hook's own row.
      const starts = hooks.filter((h) => song.patterns[Math.floor((h.at[0] - 1) / 4)].id === curve.patternId).map((h) => ((h.at[0] - 1) % 4) * 16 + h.at[1]);
      for (const row of starts) expect(curve.points.find((p) => p.row === row)?.value, `${curve.patternId} row ${row}`).toBeLessThan(high);
    }
  });
});
