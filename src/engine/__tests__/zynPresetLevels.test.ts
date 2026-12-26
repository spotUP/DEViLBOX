// @vitest-environment node
/**
 * DEViLBOX's own ZynAddSubFX sounds (ledger ZYN-MORE-PRESETS): every one within 3 dB of the others at C-4, none silent
 * from C-2 to C-6, none clipping. Level = the loudest 100 ms of the note at velocity 0.8, as in zynStartsAtTheCommonLevel.
 * ZYN_PRESET_TABLE=<file> writes the measured table (the source of the trims in ZYNADDSUBFX_PRESETS).
 */
import { writeFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { instrumentOffsetDb } from '@engine/factories/volumeNormalization';
import { ZYNADDSUBFX_PRESETS, type ZynAddSubFXConfig } from '../zynaddsubfx/ZynAddSubFXSynth';

beforeAll(() => { installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch(); });

const RATE = 44100;
const NOTES = ['C2', 'C3', 'C4', 'C5', 'C6'] as const;
const FIRST = 0.3;
const HELD = 1.4;
const SPACING = 2;

interface Row { levels: number[]; peak: number }

async function measure(config: ZynAddSubFXConfig): Promise<Row> {
  const context = new OfflineAudioContext(2, RATE * (FIRST + NOTES.length * SPACING), RATE);
  setDevilboxAudioContext(context as unknown as AudioContext);
  const { ZynAddSubFXSynthEngine } = await import('../zynaddsubfx/ZynAddSubFXSynth');
  const synth = new ZynAddSubFXSynthEngine(config);
  synth.output.connect(context.destination);
  await synth.ensureInitialized();
  const at = (time: number, act: () => unknown) => void context.suspend(time).then(async () => { await act(); await new Promise((r) => setTimeout(r, 20)); await context.resume(); });
  at(0.02, () => expect.poll(() => Reflect.get(synth, 'isInitialized'), { timeout: 10000 }).toBe(true));
  NOTES.forEach((note, i) => {
    at(FIRST + i * SPACING, () => synth.triggerAttack(note, undefined, 0.8));
    at(FIRST + i * SPACING + HELD, () => synth.triggerRelease(note));
  });
  const buffer = await context.startRendering();
  synth.dispose();
  const [l, r] = [buffer.getChannelData(0), buffer.getChannelData(1)];
  const step = RATE / 10;
  const levels = NOTES.map((_, n) => {
    const start = Math.floor((FIRST + n * SPACING) * RATE);
    let best = 0;
    for (let from = start; from + step <= start + HELD * RATE; from += step / 2) {
      let sum = 0;
      for (let i = from; i < from + step; i++) sum += (l[i] ** 2 + r[i] ** 2) / 2;
      best = Math.max(best, sum / step);
    }
    return 10 * Math.log10(best + 1e-14) + instrumentOffsetDb('ZynAddSubFX');
  });
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  // the peak after the synth's level offset: what leaves the instrument at 0 dB instrument volume
  return { levels, peak: peak * Math.pow(10, instrumentOffsetDb('ZynAddSubFX') / 20) };
}

it('own sounds: within 3 dB at C-4, sounding from C-2 to C-6, not clipping', async () => {
  const names = Object.keys(ZYNADDSUBFX_PRESETS).filter((name) => name !== 'Init');
  expect(names.length).toBeGreaterThanOrEqual(24);
  const table: Record<string, Row> = {};
  for (const name of names) table[name] = await measure(ZYNADDSUBFX_PRESETS[name]);
  const middle = names.map((name) => table[name].levels[2]);
  const centre = (Math.max(...middle) + Math.min(...middle)) / 2;
  const lines = names.map((name) => `${name.padEnd(16)} ${table[name].levels.map((v) => v.toFixed(1).padStart(6)).join(' ')}  peak ${table[name].peak.toFixed(2)}  trim ${(centre - table[name].levels[2]).toFixed(1)}`);
  console.log(`ZYN PRESET LEVELS dB (C-2 C-3 C-4 C-5 C-6), spread at C-4 ${(Math.max(...middle) - Math.min(...middle)).toFixed(1)} dB\n${lines.join('\n')}`);
  if (process.env.ZYN_PRESET_TABLE) writeFileSync(process.env.ZYN_PRESET_TABLE, `${lines.join('\n')}\n`);
  for (const name of names) {
    expect(table[name].peak, `${name} clips`).toBeLessThan(1);
    for (const [i, value] of table[name].levels.entries()) expect(value, `${name} is silent at ${NOTES[i]}`).toBeGreaterThan(-45);
  }
  expect(Math.max(...middle) - Math.min(...middle)).toBeLessThanOrEqual(3);
}, 900000);
