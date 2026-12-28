/**
 * Vera (Votrax SC-01) and Mia (MEA8000) of "Duty Cycle" were reported as broken and clicky. Vera's formant table ran
 * the wrong way and muted every s, f, h, v and z; her vowels were picked by phone name instead of the data sheet's
 * example words. Mia ran into the chip's 16 bit limit and buzzed at full level in every pause between words.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { RATE, rms, peak } from '@engine/mame/__tests__/chipPresetRender';
import { VotraxPhoneme, phonemesToVotraxFrames } from '@engine/speech/votraxPhonemeMap';
import { SPOKEN_NOTE, phonemesToMEA8000Frames } from '@engine/speech/mea8000PhonemeMap';
import { textToPhonemes, parsePhonemeString } from '@engine/speech/Reciter';

type Message = Record<string, unknown>;
const start = (stem: string) => startWorklet('mame', stem, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), stem, true);

async function heldPhone(phone: number, f2Code = -1): Promise<Float32Array> {
  const { proc, send } = await start('Votrax');
  const messages: Message[] = [
    { type: 'setParameter', paramId: 4, value: f2Code }, { type: 'writePhone', value: phone },
    { type: 'setParameter', paramId: 7, value: 1 }, { type: 'noteOn', note: 60, velocity: 127 },
  ];
  for (const m of messages) await send(m as never);
  const heard = new Float32Array(200 * 128);
  for (let b = 0; b < 200; b++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    heard.set(out[0][0], b * 128);
  }
  return heard.subarray(heard.length / 2);
}

const STEP_HZ = 4;
/** Hann-windowed power every 4 Hz up to 3.2 kHz: fine enough to miss no harmonic. */
function spectrum(s: Float32Array): number[] {
  return Array.from({ length: 800 }, (_, bin) => {
    let re = 0, im = 0;
    s.forEach((v, i) => {
      const w = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / s.length)), angle = 2 * Math.PI * bin * STEP_HZ * i / RATE;
      re += w * Math.cos(angle); im += w * Math.sin(angle);
    });
    return re * re + im * im;
  });
}

/**
 * The second formant in Hz. The voice pulse and the first formant fall steeply with frequency and hide it in the plain
 * spectrum, so divide them out: the same phone with only the F2 filter moved to its lowest code has the same rest.
 */
async function secondFormant(phone: number): Promise<number> {
  const own = spectrum(await heldPhone(phone)), lowest = spectrum(await heldPhone(phone, 0));
  const around = (p: number[], bin: number) => p.slice(bin - 35, bin + 36).reduce((sum, v) => sum + v, 0); // +-140 Hz
  let best = 0, at = 0;
  for (let bin = 200; bin <= 750; bin++) {
    const gain = around(own, bin) / around(lowest, bin);
    if (gain > best) { best = gain; at = bin * STEP_HZ; }
  }
  return at;
}

describe('Vera, the SC-01', () => {
  it('picks phones by the data sheet example words', () => {
    const phones = (code: string) => phonemesToVotraxFrames([{ code, stress: 0 }]).map((f) => f.phone);
    expect(phones('AA')).toEqual([VotraxPhoneme.AH]); // mop, not "day"
    expect(phones('UW')).toEqual([VotraxPhoneme.U]); // move, not "book"
    expect(phones('CH')).toEqual([VotraxPhoneme.T, VotraxPhoneme.CH]); // T must precede CH
    expect(phonemesToVotraxFrames([{ code: 'IY', stress: 0 }])[0].durationMs).toBe(185);
  });

  it.each(['S', 'F', 'H', 'SH', 'V', 'Z'] as const)('keeps sounding through a held %s', async (name) => {
    expect(rms(await heldPhone(VotraxPhoneme[name]))).toBeGreaterThan(0.002);
  });

  it('closes the mouth on a stop', async () => {
    expect(rms(await heldPhone(VotraxPhoneme.T))).toBeLessThan(0.002);
  });

  it('puts the second formant of "meet" above 2 kHz', async () => {
    expect(await secondFormant(VotraxPhoneme.E)).toBeGreaterThan(2000);
  }, 60000);
});

describe('Mia, the MEA8000', () => {
  it.each(['ONLY THE CLOCK', 'I WANT TO BE WARM', 'PLEASE STAY WITH ME TONIGHT'])('%s stays below the chip limit and is quiet between words', async (text) => {
    const { proc, send } = await start('MEA8000');
    const frames = phonemesToMEA8000Frames(parsePhonemeString(textToPhonemes(text) as string));
    const write = async (frame: (typeof frames)[number]) => {
      const messages: Message[] = [
        ...(frame.ampl === undefined ? [] : [{ type: 'setParameter', paramId: 6, value: frame.ampl }]),
        { type: 'setFormants', f1: frame.f1, f2: frame.f2, f3: frame.f3 },
        { type: 'setNoiseMode', value: frame.noise },
        { type: 'setParameter', paramId: 9, value: frame.bw },
      ];
      for (const m of messages) await send(m as never);
    };
    await send({ type: 'setParameter', paramId: 0, value: 1 } as never);
    await write(frames[0]);
    await send({ type: 'noteOn', note: SPOKEN_NOTE, velocity: 127 } as never);
    const blocks: Float32Array[] = [];
    let due = 0;
    for (const frame of frames) {
      await write(frame);
      due += frame.durationMs;
      while (blocks.length * 128 < due * RATE / 1000) {
        const out = stereoOutputs(1);
        proc.process([], out);
        blocks.push(out[0][0].slice());
      }
    }
    // Voice 1 of 4, stereo width 0.3: the 16 bit limit leaves the left output at cos(0.35 * 90 degrees).
    const limit = Math.cos(0.35 * Math.PI / 2);
    expect(Math.max(...blocks.map(peak))).toBeLessThan(0.99 * limit);
    // The first 100 ms may start in the pause before the line: look between the words only.
    const levels = blocks.slice(40, -12).map(rms);
    expect(Math.min(...levels)).toBeLessThan(0.02 * Math.max(...levels));
  }, 60000);
});
