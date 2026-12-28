/**
 * The hook of "Duty Cycle" as its V2 (Ronan) singer renders it, alone: owner 2026-12-28, "i dont hear any proper
 * singing make v2 sing nicely in the demo song". Every figure here is measured on the real worklet and ronan.cpp
 * through the rig of the V2 tests. A file of its own, so it runs as one test file.
 * DUTY_CYCLE_WAV=<folder> also writes "1 voice alone.wav" there (never over a file that exists).
 * The verse and chorus of 2026-12-28 ("we need more song") are measured the same way, line by line, in song order;
 * DUTY_CYCLE_SECTION_WAV=<folder> writes them as "1 singer alone, verse chorus verse chorus.wav", each line at its place
 * (electroSongLevels.test.ts then adds drums and bass to it as a second file).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => context,
}));
import { cents, context, installRig, now, pitchOf, RATE, render, rms } from '@/engine/v2/__tests__/ronanRig';
import { textSyllables } from '@/engine/speech/sungSyllables';
import { createV2SpeechSynth } from '@/engine/v2/V2RonanSynth';
import { NEW_V2_SPEECH } from '@/types/instrument/defaults';
import type { V2SpeechConfig } from '@/types/instrument';
import { BPM, HOOK, SECTIONS, SINGER_TONE_GAIN, SUNG } from '../../../../tools/build-electro-song';

const ROW = 60 / BPM / 4, LEAD = 0.1;
const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
/** The key the tracker plays for a cell: C-4 is 261.6 Hz. */
const midiOf = (note: string): number => 12 * (Number(note[2]) + 1) + NAMES.indexOf(note.slice(0, 2));
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const dB = (v: number): number => 20 * Math.log10(v);
const cut = (x: Float32Array, from: number, to: number): Float32Array => x.subarray(Math.max(0, Math.round(from * RATE)), Math.round(to * RATE));
/** Cents from `near`, every 20 ms. */
const track = (x: Float32Array, near: number, from: number, to: number): number[] => {
  const out: number[] = [];
  for (let at = from; at + 0.045 <= to; at += 0.02) out.push(cents(pitchOf(cut(x, at, at + 0.045), near), near));
  return out;
};
const mean = (v: number[]): number => v.reduce((a, c) => a + c, 0) / v.length;
const jump = (x: Float32Array): number => { let m = 0; for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };

type Note = { at: number; end: number; midi: number; slurred: boolean };
/** One hook played as its cells play it; `plain` leaves the V2 patch out (the V2's own saw). */
type Part = { text: string; notes: readonly (readonly [number, string])[]; voice: { v2Speech: unknown } };
async function sing(part: Part, plain = false): Promise<{ sound: Float32Array; notes: Note[] }> {
  const config = { ...NEW_V2_SPEECH, ...(part.voice.v2Speech as unknown as V2SpeechConfig) };
  if (plain) delete config.voice;
  const synth = createV2SpeechSynth(config);
  await (synth as unknown as { ready(): Promise<void> }).ready();
  const pieces = [await render(LEAD)], notes: Note[] = [];
  let length = pieces[0].length;
  for (const [k, [row, note]] of part.notes.entries()) {
    const until = part.notes[k + 1]?.[0];
    if (note === 'off') synth.triggerRelease(now());
    else synth.triggerAttack(midiOf(note), now());
    // The block the rig renders decides the true time of the key
    const piece = await render(until === undefined ? 1.2 : (until - row) * ROW);
    if (note !== 'off') notes.push({ at: length / RATE, end: (length + piece.length) / RATE, midi: midiOf(note), slurred: k > 0 && part.notes[k - 1][1] !== 'off' });
    pieces.push(piece);
    length += piece.length;
  }
  synth.dispose();
  const sound = new Float32Array(length);
  let at = 0;
  for (const piece of pieces) { sound.set(piece, at); at += piece.length; }
  return { sound, notes };
}

function writeWav(file: string, all: Float32Array): void {
  if (existsSync(file)) return;
  const wav = Buffer.alloc(44 + all.length * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + all.length * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(all.length * 2, 40);
  all.forEach((v, i) => wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, wav);
}

/** Every sung note of one line, measured; the limits are those of the hook. `rowsLate`: rows a vowel may come after its cell. */
function measure(part: Part, sound: Float32Array, notes: Note[], lines: string[], rowsLate = 1): { level: number; peak: number } {
  expect(notes.length, part.text).toBe(part.text.split(/[ -]/).length + part.text.split('_').length - 1);
  expect(rms(cut(sound, 0, LEAD - 0.01)), 'silent before the first key').toBeLessThan(0.001);
  // What the voice itself does from sample to sample while it holds a note: a click is a step beyond that
  // A syllable that starts with a stop or a hiss starts with its burst of noise: that is the consonant, not a click
  const noisy = textSyllables(part.text).flatMap((s) => [/^(?:[BDGPTK][*X]|CH|J\*|DH|TH|S\*|SH|F\*|V\*|Z\*)$/.test(s.onset[0] ?? ''), ...Array<boolean>(s.holds).fill(false)]);
  const steady = Math.max(...notes.map((n) => jump(cut(sound, (n.at + n.end) / 2, n.end))));
  for (const [k, n] of notes.entries()) {
    const f = hz(n.midi), long = n.end - n.at, label = `${part.text} key ${n.midi} at ${n.at.toFixed(2)} s`;
    // Held part: the second half of the note
    const held = track(sound, f, n.at + long * 0.45, n.end - 0.01), level = rms(cut(sound, n.at + long / 2, n.end));
    const depth = (Math.max(...held) - Math.min(...held)) / 2;
    // The vowel sounds within one row of its cell; a slurred note is on its new pitch at once (the V2 has no glide)
    let onset = n.at;
    while (onset < n.end && rms(cut(sound, onset, onset + 0.01)) < 0.3 * level) onset += 0.005;
    const first = n.slurred ? mean(track(sound, f, n.at + 0.03, n.at + 0.12)) : 0;
    const step = jump(cut(sound, n.at - 0.005, n.at + 0.02)) / steady;
    lines.push(`${label}: ${mean(held).toFixed(1)} c, vibrato +-${depth.toFixed(1)} c, vowel after ${(1000 * (onset - n.at)).toFixed(0)} ms, step ${step.toFixed(2)}, slur ${first.toFixed(1)} c`);
    expect(Math.abs(mean(held)), `${label}: cents off on the held part`).toBeLessThan(20);
    expect(depth, `${label}: vibrato, cents each way`).toBeLessThan(25);
    expect(onset - n.at, `${label}: seconds until the vowel sounds`).toBeLessThan(ROW * rowsLate);
    expect(Math.abs(first), `${label}: cents off right after the change`).toBeLessThan(30);
    expect(step, `${label}: step at the key against the steady voice`).toBeLessThan(noisy[k] ? 4 : 1.5);
  }
  const peak = sound.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  expect(peak, 'peak of the voice alone').toBeLessThan(0.9);
  // The level of the sung part: every note from its key to its end, without the rests between them
  let power = 0, samples = 0;
  for (const n of notes) { const x = cut(sound, n.at, n.end); power += rms(x) ** 2 * x.length; samples += x.length; }
  const level = dB(Math.sqrt(power / samples));
  lines.push(`${part.text}: rms ${dB(rms(sound)).toFixed(1)} dB, sung part ${level.toFixed(1)} dB, peak ${dB(peak).toFixed(1)} dB`);
  return { level, peak };
}

beforeAll(installRig);

describe('Duty Cycle: the V2 voice sings the hook', () => {
  it('holds every note in tune, starts every syllable on its note, changes notes without a click, and does not clip', async () => {
    const lines: string[] = [], sounds: Float32Array[] = [];
    let gain = 0;
    for (const part of HOOK) {
      const { sound, notes } = await sing(part);
      sounds.push(sound);
      gain += dB(rms(sound)) - dB(rms((await sing(part, true)).sound)) ;
      measure(part, sound, notes, lines);
      // The longest note shows the vibrato open
      const longest = notes.reduce((a, n) => (n.end - n.at > a.end - a.at ? n : a));
      const late = track(sound, hz(longest.midi), longest.end - 0.4, longest.end - 0.01);
      expect((Math.max(...late) - Math.min(...late)) / 2, `${part.text}: vibrato at the end of the longest note`).toBeGreaterThan(5);
    }
    lines.push(`tone against the plain saw: ${(gain / HOOK.length).toFixed(1)} dB`);
    console.log(lines.join('\n'));
    // The builder takes this off the singer's volume
    expect(Math.abs(gain / HOOK.length - SINGER_TONE_GAIN)).toBeLessThan(1);

    const folder = process.env.DUTY_CYCLE_WAV;
    if (folder) {
      const all = new Float32Array(sounds.reduce((sum, x) => sum + x.length, 0));
      let at = 0;
      for (const x of sounds) { all.set(x, at); at += x.length; }
      writeWav(join(folder, '1 voice alone.wav'), all);
    }
  }, 300000);

  it('sings two verses and two choruses alone: every syllable on its note and in tune, no click, every line as loud as the hook', async () => {
    const lines: string[] = [];
    // The lines in song order: a slot of a sung section holds its line, or the hook
    const order = SECTIONS.filter((s) => s.sing).flatMap((s) => s.sing!.map((key, slot) => {
      if (!key) expect(s.hook, `${s.name} slot ${slot}`).toContain(slot);
      return key || 'hook';
    }));
    expect(order).toHaveLength(16);
    const parts: Record<string, Part> = { ...SUNG, hook: HOOK[0] };
    const done = new Map<string, { sound: Float32Array; level: number }>();
    for (const key of new Set(order)) {
      const { sound, notes } = await sing(parts[key]);
      if (process.env.DUTY_CYCLE_NUMBERS) { try { measure(parts[key], sound, notes, lines, 2); } catch { lines.push('  ^ over a limit'); } continue; }
      // A syllable that starts with s + consonant has its vowel later than one row; the limit is two rows (0.23 s)
      const { level } = measure(parts[key], sound, notes, lines, 2);
      done.set(key, { sound, level });
      // The tune moves: no line stays on one note, and the whole part lies inside one octave and a note
      expect(new Set(notes.map((n) => n.midi)).size, `${key}: different notes`).toBeGreaterThanOrEqual(4);
      for (const n of notes) { expect(n.midi).toBeGreaterThanOrEqual(midiOf('E-3')); expect(n.midi).toBeLessThanOrEqual(midiOf('D-4')); }
      // A breath: at least two rows without a key before the next line
      const last = parts[key].notes[parts[key].notes.length - 1];
      expect(last[1]).toBe('off');
      expect(32 - last[0], `${key}: rows of rest at the end`).toBeGreaterThanOrEqual(2);
    }
    if (process.env.DUTY_CYCLE_NUMBERS) console.log(lines.join('\n'));
    const hook = done.get('hook')!.level;
    lines.push(`sung level against the hook, dB: ${[...done].map(([key, { level }]) => `${key} ${(level - hook).toFixed(1)}`).join(', ')}`);
    console.log(lines.join('\n'));
    for (const [key, { level }] of done) expect(Math.abs(level - hook), `${key}: dB against the hook`).toBeLessThan(4);

    const folder = process.env.DUTY_CYCLE_SECTION_WAV;
    if (folder) {
      const slot = Math.round(32 * ROW * RATE), all = new Float32Array(order.length * slot + RATE * 2);
      order.forEach((key, n) => done.get(key)!.sound.forEach((v, i) => { all[n * slot + i] += v; }));
      writeWav(join(folder, '1 singer alone, verse chorus verse chorus.wav'), all);
    }
  }, 600000);
});
