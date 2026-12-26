/**
 * "it's important that all our synths have presets that shows the full potential of the synth" (owner, 2026-12-25).
 * The yardstick is the Apple Sound Chip set (engine/asc/__tests__/ascPresetsDiffer.test.ts): every preset of a synth
 * in the table is played from the list the preset dropdown reads, through the real synth, real Tone, rendered offline
 * (no device opened). Each must sound, none may clip, alone or as a chord, and no two may sound alike.
 * One row per finished synth; add a synth here when its set is done.
 *
 * With PRESET_LISTEN_DIR set, the run also writes "<synth> - all presets.wav" and ".txt" there: a phrase per preset,
 * for the owner's ear. With PRESET_REPORT_DIR set, the measured levels and closest pairs go to "<synth>.json".
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { installRealWebAudio, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import { FACTORY_PRESETS, SOFT_SYNTH_PRESET_TYPES, getFactoryPresetGroupKey } from '@constants/factoryPresets';
import { getPresetsForSynthType } from '@constants/synthPresets/allPresets';
import type { InstrumentConfig, SynthType } from '@/types/instrument';
import { APART, PHRASES, PHRASE_SECONDS, dB, distance, envelope, loudest, peak, spectrum, writeWav, type Note } from '@/test/audio/presetMeasures';

const RATE = 44100;
/**
 * Synth, the name its listening file carries, the fewest presets its set holds, and whether no two presets may sound
 * alike. String Machine holds 16: its five sound parameters did not carry 21 different sounds (13 pairs measured closer
 * than APART), so five names went (thoughts/shared/research/preset-potential-softs-2026-12-25.md).
 */
const TABLE: Array<{ synthType: SynthType; title: string; atLeast: number; differ: boolean }> = [
  { synthType: 'SuperSaw', title: 'SuperSaw', atLeast: 20, differ: true },
  { synthType: 'StringMachine', title: 'String Machine', atLeast: 16, differ: true },
  { synthType: 'PWMSynth', title: 'PWM Synth', atLeast: 20, differ: true },
  { synthType: 'PolySynth', title: 'PolySynth', atLeast: 20, differ: true },
  { synthType: 'Organ', title: 'Organ', atLeast: 20, differ: true },
  { synthType: 'FormantSynth', title: 'Formant Synth', atLeast: 20, differ: true },
  { synthType: 'FMSynth', title: 'FM Synth', atLeast: 16, differ: true },
  { synthType: 'MonoSynth', title: 'Mono Synth', atLeast: 12, differ: true },
  { synthType: 'Wavetable', title: 'Wavetable', atLeast: 12, differ: true },
  { synthType: 'HarmonicSynth', title: 'Harmonic Synth', atLeast: 20, differ: true },
];

let Tone: typeof import('tone');
let createToneJSSynth: typeof import('@engine/factories/ToneJSSynthFactory')['createToneJSSynth'];
let createFormantSynth: typeof import('@engine/factories/CommunitySynthFactory')['createFormantSynth'];
let createWavetable: typeof import('@engine/factories/CommunitySynthFactory')['createWavetable'];
let HarmonicSynth: typeof import('@engine/harmonic/HarmonicSynth')['HarmonicSynth'];
let setDevilboxAudioContext: typeof import('@/utils/audio-context')['setDevilboxAudioContext'];
let getNormalizedVolume: typeof import('@engine/factories/volumeNormalization')['getNormalizedVolume'];
let DEFAULT_HARMONIC_SYNTH: typeof import('@/types/instrument')['DEFAULT_HARMONIC_SYNTH'];

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  Tone = await import('tone');
  ({ createToneJSSynth } = await import('@engine/factories/ToneJSSynthFactory'));
  ({ createFormantSynth, createWavetable } = await import('@engine/factories/CommunitySynthFactory'));
  ({ HarmonicSynth } = await import('@engine/harmonic/HarmonicSynth'));
  ({ setDevilboxAudioContext } = await import('@/utils/audio-context'));
  ({ getNormalizedVolume } = await import('@engine/factories/volumeNormalization'));
  ({ DEFAULT_HARMONIC_SYNTH } = await import('@/types/instrument'));
}, 300000);

interface Live {
  connect(to: unknown): void;
  triggerAttack(note: string, time: number, velocity: number): void;
  triggerRelease(note: string, time: number): void;
}
type Preset = Partial<InstrumentConfig> & { name: string };

/** The notes through the preset's own synth, at the preset's own volume; left channel. */
async function play(preset: Preset, notes: Note[], seconds: number): Promise<Float32Array> {
  const native: Array<{ dispose(): void }> = [];
  const buffer = await Tone.Offline((context) => {
    const config = { id: 1, ...preset } as InstrumentConfig;
    // Wavetable and Harmonic are plain Web Audio synths on the app's context; their level is set where the engine sets it.
    if (preset.synthType === 'Wavetable' || preset.synthType === 'HarmonicSynth') {
      setDevilboxAudioContext(context.rawContext as unknown as AudioContext);
      const synth = preset.synthType === 'Wavetable' ? createWavetable(config) : new HarmonicSynth(config.harmonicSynth ?? DEFAULT_HARMONIC_SYNTH);
      if (preset.synthType === 'HarmonicSynth') synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('HarmonicSynth', config.volume));
      Tone.connect(synth.output, Tone.getDestination());
      native.push(synth);
      for (const [note, start, length] of notes) {
        synth.triggerAttack(note, 0.02 + start, 1);
        synth.triggerRelease(note, 0.02 + start + length);
      }
      return;
    }
    const synth = (preset.synthType === 'FormantSynth' ? createFormantSynth(config) : createToneJSSynth(config)) as unknown as Live;
    synth.connect(Tone.getDestination());
    // A MonoSynth plays one note: its release takes the time alone (ToneEngine releases it the same way).
    const mono = preset.synthType === 'MonoSynth';
    for (const [note, start, length] of notes) {
      synth.triggerAttack(note, 0.02 + start, 1);
      if (mono) (synth as unknown as { triggerRelease(time: number): void }).triggerRelease(0.02 + start + length);
      else synth.triggerRelease(note, 0.02 + start + length);
    }
  }, seconds, 2, RATE);
  // their voice timers run on the wall clock: left alive they build voices on the next render's context
  for (const synth of native) synth.dispose();
  return buffer.getChannelData(0).slice();
}

/** A held key's loudest moment lies in this window (dB below full scale) for every preset of a synth */
const QUIET = -36;

/** A MonoSynth has one voice: of notes that start together it plays the first. */
const oneVoice = (notes: Note[]): Note[] => notes.filter((n, i) => notes.findIndex((m) => m[1] === n[1]) === i);
describe.each(TABLE)('the $title presets', ({ synthType, title, atLeast, differ }) => {
  const presets = FACTORY_PRESETS.filter((p) => p.synthType === synthType) as Preset[];
  const folder = (p: Preset) => getFactoryPresetGroupKey(p)?.category ?? 'Lead';

  it('are all in the preset dropdown, each name once', () => {
    const names = presets.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThanOrEqual(atLeast);
    if ((SOFT_SYNTH_PRESET_TYPES as readonly string[]).includes(synthType)) {
      for (const p of getPresetsForSynthType(synthType)) expect(names, p.name).toContain(p.name);
    }
  });

  it('all sound, none clips, and no two sound alike', async () => {
    const heard: Array<{ name: string; level: number; peak: number; chord: number; spectrum: number[]; envelope: number[] }> = [];
    for (const preset of presets) {
      const key = await play(preset, [['C4', 0, 1]], 2);
      // A MonoSynth plays no chord: its hardest case is a phrase, where a new note meets the last one's filter sweep.
      const chord = synthType === 'MonoSynth' ? await play(preset, oneVoice(PHRASES[folder(preset)] ?? PHRASES.Lead), PHRASE_SECONDS)
        : await play(preset, [['C4', 0, 1], ['E4', 0, 1], ['G4', 0, 1], ['C3', 0, 1]], 2);
      heard.push({ name: preset.name, level: dB(loudest(key).level), peak: dB(peak(key)), chord: dB(peak(chord)), spectrum: spectrum(key, RATE), envelope: envelope(key) });
    }
    const pairs = heard.flatMap((a, i) => heard.slice(i + 1).map((b) => ({
      pair: `${a.name} / ${b.name}`, spectrum: distance(a.spectrum, b.spectrum), envelope: distance(a.envelope, b.envelope),
    }))).sort((a, b) => Math.max(a.spectrum, a.envelope) - Math.max(b.spectrum, b.envelope));
    if (process.env.PRESET_REPORT_DIR) {
      mkdirSync(process.env.PRESET_REPORT_DIR, { recursive: true });
      writeFileSync(join(process.env.PRESET_REPORT_DIR, `${synthType}.json`), JSON.stringify({
        presets: heard.map(({ name, level, peak: p, chord }) => ({ name, level: +level.toFixed(1), peak: +p.toFixed(1), chord: +chord.toFixed(1) })),
        closest: pairs.slice(0, 40).map((p) => `${p.pair} ${p.spectrum.toFixed(2)} ${p.envelope.toFixed(2)}`),
      }, null, 1));
    }
    for (const h of heard) {
      expect(h.level, `${h.name} sounds`).toBeGreaterThan(QUIET);
      expect(h.peak, `${h.name} clips`).toBeLessThan(0);
      expect(h.chord, `${h.name} clips in ${synthType === 'MonoSynth' ? 'a phrase' : 'a four-note chord'}`).toBeLessThan(0);
    }
    if (differ) expect(pairs.filter((p) => Math.max(p.spectrum, p.envelope) < APART).map((p) => `${p.pair} ${p.spectrum.toFixed(2)} ${p.envelope.toFixed(2)}`)).toEqual([]);
  }, 900000);

  it.runIf(!!process.env.PRESET_LISTEN_DIR)('writes the listening file', async () => {
    const dir = process.env.PRESET_LISTEN_DIR!;
    mkdirSync(dir, { recursive: true });
    const all = new Float32Array(presets.length * PHRASE_SECONDS * RATE);
    const lines: string[] = [];
    for (const [i, preset] of presets.entries()) {
      const notes = PHRASES[folder(preset)] ?? PHRASES.Lead;
      const phrase = await play(preset, synthType === 'MonoSynth' ? oneVoice(notes) : notes, PHRASE_SECONDS);
      expect(dB(loudest(phrase).level), `${preset.name} is heard`).toBeGreaterThan(QUIET);
      expect(dB(peak(phrase)), `${preset.name} below full scale`).toBeLessThan(0);
      all.set(phrase.subarray(0, PHRASE_SECONDS * RATE), i * PHRASE_SECONDS * RATE);
      const at = i * PHRASE_SECONDS;
      lines.push(`${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}  ${preset.name}  (${folder(preset)})`);
    }
    writeWav(join(dir, `${title} - all presets.wav`), all, RATE);
    writeFileSync(join(dir, `${title} - all presets.txt`), `${title}: ${presets.length} presets, ${PHRASE_SECONDS} seconds each\n\n${lines.join('\n')}\n`);
  }, 900000);
});
