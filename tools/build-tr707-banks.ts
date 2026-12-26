/**
 * Records the TR-707 sound banks from our own TR-808 and TR-909 (src/engine/io808, src/engine/tr909) in the format of the
 * 707's voice ROM; that format and the list of sounds are in src/engine/tr707/soundBanks.ts. Renders in memory, no sound
 * made; the noise is seeded, so two runs write the same files.
 * Usage: npx tsx tools/build-tr707-banks.ts    writes public/tr707/bank-808.raw and bank-909.raw
 * Needs public/roms/tr707/tr707.zip to match the loudness of each sound to the 707's; none of its bytes are written.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { kWeightingBiquads } from '../src/lib/audio/loudnessMeter';
import { installRealWebAudio, servePublicToFetch } from '../src/test/audio/realWebAudio';
import { createTR707Chip, readTR707ROM } from '../src/test/audio/tr707Chip';
import { TR707_SOUND_BANKS, TR707_VOICES_SIZE, TR707_VOICE_SLOTS, overlayBank, slotAddresses, type TR707SoundBank, type TR707Voice } from '../src/engine/tr707/soundBanks';

const SR = 48000, LEAD = 0.01, SECONDS = 1, FADE = 0.04;
const peak = (x: Float32Array): number => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);

function seedNoise(): void {
  let s = 0x2545f491;
  Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

/** Loudest 100 ms, K-weighted, in dB: how loud a drum hit sounds. */
export function hitLoudness(x: Float32Array): number {
  let y = Float64Array.from(x);
  for (const { b0, b1, b2, a1, a2 } of kWeightingBiquads(SR)) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    y = y.map((v) => {
      const out = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = out;
      return out;
    });
  }
  const n = SR / 10;
  let sum = 0, most = 0;
  y.forEach((v, i) => { sum += v * v - (i >= n ? y[i - n] ** 2 : 0); most = Math.max(most, sum); });
  return 10 * Math.log10(most / n + 1e-12);
}

/** Windowed sinc: `count` samples at `rate`, from input sample `start`. */
function resample(x: Float32Array, start: number, rate: number, count: number): Float32Array {
  const step = SR / rate, cut = 0.95 / step, taps = 24;
  return Float32Array.from({ length: count }, (_, i) => {
    const at = start + i * step;
    let sum = 0;
    for (let k = Math.max(0, Math.ceil(at - taps / cut)); k <= at + taps / cut && k < x.length; k++) {
      const d = (k - at) * cut;
      sum += x[k] * (0.5 + 0.5 * Math.cos(Math.PI * d / taps)) * cut * (d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d));
    }
    return sum;
  });
}

/** One dry hit of our drum machine at the rate and length of the slot, peak 1. */
async function record(kit: 808 | 909, voice: TR707Voice, bank: TR707SoundBank): Promise<Float32Array> {
  const { IO808Synth } = await import('../src/engine/io808/IO808Synth');
  const { TR909Synth } = await import('../src/engine/tr909/TR909Synth');
  seedNoise();
  const ctx = new OfflineAudioContext(1, SECONDS * SR, SR);
  const machine = kit === 808 ? new IO808Synth(ctx as never, ctx.destination as never) : new TR909Synth(ctx as never, ctx.destination as never);
  if (machine instanceof TR909Synth) await machine.ensureLoaded();
  const { type, ...settings } = bank.voices[voice]!;
  machine.trigger(type as never, LEAD, settings);
  const hit = (await ctx.startRendering()).getChannelData(0).slice();
  const top = peak(hit);
  if (top < 1e-4) throw new Error(`${bank.label} ${voice} rendered silence`);
  const first = hit.findIndex((v) => Math.abs(v) > top * 0.002);
  const { step } = TR707_VOICE_SLOTS[voice];
  const rate = 25000 / step, count = slotAddresses(voice).length;
  const out = resample(hit, Math.max(0, first - SR / rate), rate, count);
  const fade = Math.round(FADE * rate);
  for (let i = 0; i < fade; i++) out[count - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fade);
  out[0] = 0;
  const level = 1 / peak(out);
  return out.map((v) => v * level);
}

/** Straight up to 0.6, then bent to stay under 1: some of our sounds have sharper peaks than the 707's and would be quieter. */
const limit = (v: number): number => {
  const a = Math.abs(v);
  return a <= 0.6 ? v : Math.sign(v) * (0.6 + 0.4 * Math.tanh((a - 0.6) / 0.4));
};

function write(image: Uint8Array, voice: TR707Voice, x: Float32Array, gain: number): void {
  slotAddresses(voice).forEach((at, i) => { image[at] = 128 - Math.round(limit(x[i] * gain) * 127); });
}

async function main(): Promise<void> {
  installRealWebAudio();
  servePublicToFetch();
  const rom = await readTR707ROM();
  const played = async (voices: Uint8Array, note: number): Promise<Float32Array> => {
    const chip = await createTR707Chip(SR);
    chip.loadROM(0, rom);
    chip.loadROM(0, voices);
    const [l, r] = chip.render(note, 100, 0.6);
    return l.map((v, i) => (v + r[i]) / 2);
  };
  mkdirSync('public/tr707', { recursive: true });
  for (const [bank, kit] of [[TR707_SOUND_BANKS[1], 808], [TR707_SOUND_BANKS[2], 909]] as const) {
    const image = new Uint8Array(TR707_VOICES_SIZE).fill(0x80);
    for (const voice of Object.keys(bank.voices) as TR707Voice[]) {
      const { note } = TR707_VOICE_SLOTS[voice];
      const own = await played(rom.slice(0, TR707_VOICES_SIZE), note);
      const x = await record(kit, voice, bank);
      // The output stage bends loud sounds, so the gain is corrected on what the chip plays
      let gain = 0.5, now = own;
      for (let pass = 0; pass < 6; pass++) {
        write(image, voice, x, gain);
        now = await played(overlayBank(rom, bank, image), note);
        if (pass < 5) gain = Math.min(2, gain * 10 ** ((hitLoudness(own) - hitLoudness(now)) / 20));
      }
      const db = (v: number): string => (20 * Math.log10(v)).toFixed(1).padStart(6);
      console.log(`${kit} ${voice.padEnd(10)} gain ${gain.toFixed(2)}  loudness ${(hitLoudness(now) - hitLoudness(own)).toFixed(1).padStart(5)} dB, peak ${db(peak(now) / peak(own))} dB against the 707 (707 peak ${db(peak(own))} dBFS)`);
    }
    writeFileSync(path.join('public', bank.file), image);
  }
}

if (process.argv[1]?.endsWith('build-tr707-banks.ts')) await main();
