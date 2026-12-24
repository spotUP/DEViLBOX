/**
 * Owner's page, 2026-12-24: of the 19 instruments of "warp (ingame 2).hip" only instrument 1 sounded from the
 * keyboard. The app makes instrument 1 when the song loads and every other one when its first key comes, and that
 * key was dropped; loading or stopping the song also took every instrument's player away for good, and the 17th
 * instrument never got one. Real TFMXSynth, worklet and WASM; a fake engine only carries the messages.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { startWorklet, songBuffer, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { hippelPlayedForTest, parseHippel7VPlayed } from '@/engine/__tests__/helpers/tfmxWalkHost';
import { parseJochenHippelAmigaSogFile } from '@/lib/import/formats/JochenHippelSTParser';
import { noteValueToMidi } from '@/lib/tracker/noteValue';
import type { InstrumentConfig } from '@/types/instrument';
import { TFMXEngine } from '../TFMXEngine';
import { TFMXSynth } from '../TFMXSynth';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...await orig<typeof import('@/utils/audio-context')>(),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }),
}));
afterEach(() => vi.restoreAllMocks());

async function song(rel: string) {
  const ab = songBuffer(`public/data/songs/${rel}`);
  const name = rel.split('/')[1];
  const parsed = rel.endsWith('.hip7')
    ? await parseHippel7VPlayed(ab, name)
    : parseJochenHippelAmigaSogFile(ab, name, await hippelPlayedForTest(ab));
  const noteOf = new Map<number, number>();
  for (const p of parsed.patterns) for (const c of p.channels) for (const r of c.rows) {
    const midi = r.instrument ? noteValueToMidi(r.note) : null;
    if (midi !== null && !noteOf.has(r.instrument)) noteOf.set(r.instrument, midi);
  }
  return { ab, instruments: parsed.instruments, keyOf: (i: InstrumentConfig) => noteOf.get(i.id) ?? 48 };
}

/**
 * Silent on a voice of its own by the player's rules (Jochen/Instrument.cpp setInstrument): an envelope that holds
 * no volume but 0, or sound sequence $80, which keeps the sound the voice already plays - a fresh voice has none.
 */
function hasNoSoundOfItsOwn(i: InstrumentConfig): boolean {
  const vol = i.tfmx!.volModSeqData;
  const end = vol.findIndex((b, at) => at >= 5 && b >= 0xe0);
  return vol[1] === 0x80 || vol.subarray(5, end < 0 ? 64 : end).every((b) => b === 0);
}

async function page() {
  const w = await startWorklet('tfmx', 'TFMX');
  let sent: Promise<unknown> = Promise.resolve();
  const send = (m: Record<string, unknown>) => { sent = sent.then(() => w.send(m)); };
  const engine = Object.create(TFMXEngine.prototype) as Record<string, unknown>;
  Object.assign(engine, { output: { connect() {}, disconnect() {} }, ready: async () => {}, sendMessage: send });
  vi.spyOn(TFMXEngine, 'getInstance').mockReturnValue(engine as unknown as TFMXEngine);
  const settle = async () => { for (let n = 0; n < 4; n++) { await sent; await new Promise((r) => setTimeout(r, 0)); } };
  const peak = (blocks: number) => {
    let max = 0;
    for (let b = 0; b < blocks; b++) {
      const out = stereoOutputs(1);
      w.proc.process([], out);
      for (const side of out[0]) for (const v of side) max = Math.max(max, Math.abs(v));
    }
    return max;
  };
  return {
    send, settle, peak,
    make: (i: InstrumentConfig) => { const s = new TFMXSynth(); s.setKeySeq(i.metadata?.hippelKeySeq ?? 0); void s.setInstrument(i.tfmx!); return s; },
    press: async (s: TFMXSynth, midi: number) => {
      s.triggerAttack(midi, undefined, 0.8);
      await settle();
      const level = peak(150);
      s.triggerRelease(midi);
      await settle();
      return level;
    },
  };
}

describe('every instrument of a Hippel song sounds from the keyboard', () => {
  it.each(['hippel/warp (ingame 2).hip', 'hippel-7v/ghostbattle_gameover.hip7', 'hippel-7v/lethalxcess-intro.hip7'])('%s', async (rel) => {
    const { ab, instruments, keyOf } = await song(rel);
    const own = instruments.filter((i) => !hasNoSoundOfItsOwn(i));
    expect(own.length).toBeGreaterThan(12);
    const p = await page();
    const synths: TFMXSynth[] = [];
    const silent = { firstKey: [] as number[], afterSong: [] as number[] };
    for (const i of own) {
      const s = p.make(i);   // made by the key itself, which follows at once
      synths.push(s);
      if (await p.press(s, keyOf(i)) < 0.01) silent.firstKey.push(i.id);
    }
    p.send({ type: 'loadModule', mdatBuffer: ab.slice(0), subsong: 0 });
    p.send({ type: 'modulePlay' });
    await p.settle();
    expect(p.peak(200), 'the song plays').toBeGreaterThan(0.01);
    p.send({ type: 'moduleStop' });
    p.send({ type: 'resetPlayers' });
    for (const [n, i] of own.entries()) if (await p.press(synths[n], keyOf(i)) < 0.01) silent.afterSong.push(i.id);
    expect(silent).toEqual({ firstKey: [], afterSong: [] });
  }, 120_000);

  it('an edited byte stays in the instrument when the song takes its player away', async () => {
    const { ab, instruments, keyOf } = await song('hippel/warp (ingame 2).hip');
    const p = await page();
    const s = p.make(instruments[0]);
    expect(await p.press(s, keyOf(instruments[0]))).toBeGreaterThan(0.01);
    for (let at = 5; at < 64; at++) s.setInstrumentParam(0, at, 0);   // volume 0 all the way
    p.send({ type: 'loadModule', mdatBuffer: ab.slice(0), subsong: 0 });
    expect(await p.press(s, keyOf(instruments[0]))).toBeLessThan(0.001);
  }, 60_000);

  it('disposing an instrument never silences the song or another instrument', async () => {
    const { ab, instruments, keyOf } = await song('hippel/warp (ingame 2).hip');
    const p = await page();
    const [a, b] = [p.make(instruments[0]), p.make(instruments[3])];
    await p.press(a, keyOf(instruments[0]));
    p.send({ type: 'loadModule', mdatBuffer: ab.slice(0), subsong: 0 });
    a.dispose();
    p.send({ type: 'modulePlay' });
    await p.settle();
    expect(p.peak(200), 'the song').toBeGreaterThan(0.01);
    p.send({ type: 'moduleStop' });
    expect(await p.press(b, keyOf(instruments[3])), 'the other instrument').toBeGreaterThan(0.01);
  }, 60_000);
});
