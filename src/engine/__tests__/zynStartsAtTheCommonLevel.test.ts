// @vitest-environment node
/**
 * ZynAddSubFX started 13 dB louder than the other synths: its offset was a guess of +5 dB.
 * Level = the loudest 100 ms of C-4 at velocity 0.8, as in the level sweep; the median of all synths there is -14.7 dB.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { instrumentOffsetDb } from '@engine/factories/volumeNormalization';

beforeAll(() => { installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch(); });

const RATE = 44100;

async function level(config: Record<string, number>, preset?: string): Promise<number> {
  const context = new OfflineAudioContext(2, RATE * 1.5, RATE);
  setDevilboxAudioContext(context as unknown as AudioContext);
  const { ZynAddSubFXSynthEngine } = await import('../zynaddsubfx/ZynAddSubFXSynth');
  const synth = new ZynAddSubFXSynthEngine(config);
  synth.output.connect(context.destination);
  await synth.ensureInitialized();
  const at = (time: number, act: () => unknown) => void context.suspend(time).then(async () => { await act(); await new Promise((r) => setTimeout(r, 20)); await context.resume(); });
  at(0.02, () => expect.poll(() => Reflect.get(synth, 'isInitialized'), { timeout: 10000 }).toBe(true));
  if (preset) at(0.03, () => synth.loadXmlText(readFileSync(`public/zynaddsubfx/presets/${preset}.xml`, 'utf8')));
  at(0.25, () => synth.triggerAttack('C4', undefined, 0.8));
  const buffer = await context.startRendering();
  synth.dispose();
  const [l, r] = [buffer.getChannelData(0), buffer.getChannelData(1)];
  const step = RATE / 10;
  let best = 0;
  for (let from = 0; from + step <= l.length; from += step / 2) {
    let sum = 0;
    for (let i = from; i < from + step; i++) sum += (l[i] ** 2 + r[i] ** 2) / 2;
    best = Math.max(best, sum / step);
  }
  return 10 * Math.log10(best + 1e-14) + instrumentOffsetDb('ZynAddSubFX');
}

it('the start sound is as loud as the median synth', async () => {
  const table: Record<string, number> = { start: await level({}) };
  if (process.env.ZYN_TABLE) {
    table.pad = await level({ addEnable: 0, padEnable: 1 });
    table.sub = await level({ addEnable: 0, subEnable: 1 });
    for (const p of ['saw-lead', 'strings-saw', 'organ-1']) table[p] = await level({}, p);
    console.log('ZYN', JSON.stringify(table));
  }
  expect(Math.abs(table.start + 14.7)).toBeLessThan(1.5);
}, 120000);
