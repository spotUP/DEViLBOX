/**
 * "2 of 6 plain hits measured near silent": hits of the Synare in a row, on a clock that moves while the graph sleeps and
 * wakes between them, as in the app. Rendered offline, no sound device.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';

const RATE = 48000;
const BLOCK = 128; // a context stops only between blocks
const TICK = 8; // blocks, 21 ms: the modulation tick, and here the timer tick too

let Tone: typeof import('tone');
let setContext: (context: BaseAudioContext) => void;
let send: (instance: object, stored: InstrumentConfig, values: Array<[string, number]>) => void;
let create: (config: InstrumentConfig) => Drum;
let config: InstrumentConfig;

interface Drum {
  output: AudioNode;
  triggerAttack(note: string, time: number | undefined, velocity: number): void;
  triggerRelease(time: number): void;
  graph: { current: unknown };
}
interface Round {
  hits: number;
  spacing: number;
  /** Seconds between the call and the hit; undefined: "now", as a key plays it. */
  ahead?: number;
  /** Seconds after which the note is released; undefined: never, as most drum hits. */
  duration?: number;
  /** Knobs an LFO moves over their whole way. */
  lfo?: string[];
  rate?: number;
}

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  const audio = await import('@/utils/audio-context');
  setContext = (context) => audio.setDevilboxAudioContext(context as AudioContext);
  await import('@/stores/useInstrumentStore');
  const player = (await import('@/engine/AutomationPlayer')).getAutomationPlayer();
  send = (instance, stored, values) => player.sendModulation(instance, stored, values);
  const { createSynare } = await import('@/engine/factories/CommunitySynthFactory');
  create = (c) => createSynare(c) as unknown as Drum;
  const { DEFAULT_SYNARE } = await import('@/types/instrument');
  config = { id: 1, name: 'x', type: 'synth', synthType: 'Synare', effects: [], volume: -6, pan: 0, synare: DEFAULT_SYNARE } as unknown as InstrumentConfig;
}, 300000);

/** The peak of every hit, over the first 0.2 s or up to the next one, and how many hits found the graph asleep. */
async function peaks({ hits, spacing, ahead, duration, lfo = [], rate = 2 }: Round, sound = config): Promise<{ levels: number[]; asleep: number }> {
  const seconds = 0.2 + hits * spacing + 0.3;
  const raw = new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE);
  const context = new Tone.Context({ context: raw as never, clockSource: 'offline', lookAhead: 0 } as never);
  const outer = Tone.getContext();
  Tone.setContext(context);
  setContext(raw);
  const starts: number[] = [];
  let asleep = 0;
  try {
    const drum = create(sound);
    drum.output.connect(raw.destination);
    // Every stop is asked for before the render: one asked for during it is refused.
    const hitAt = Array.from({ length: hits }, (_, i) => Math.ceil(((0.2 + i * spacing) * RATE) / BLOCK));
    const last = Math.floor(((seconds - 0.05) * RATE) / BLOCK);
    const stops = new Set(hitAt);
    for (let at = TICK; at <= last; at += TICK) stops.add(at);
    let refused: unknown;
    for (const at of [...stops].sort((x, y) => x - y)) {
      // One sample early: the stop is rounded up to its block. On the border itself a rounding error can push it one block
      // on, onto the next stop, and two stops in one block end the render with "InvalidStateError".
      raw.suspend((at * BLOCK - 1) / RATE).then(() => {
        const now = raw.currentTime;
        if (hitAt.includes(at)) {
          if (!drum.graph.current) asleep++;
          starts.push(now + (ahead ?? 0));
          drum.triggerAttack('C4', ahead === undefined ? undefined : now + ahead, 0.8);
          if (duration !== undefined) drum.triggerRelease(now + (ahead ?? 0) + duration);
        }
        if (at % TICK === 0) {
          context.emit('tick');
          if (lfo.length) send(drum, sound, lfo.map((knob) => [knob, 0.5 + 0.5 * Math.sin(2 * Math.PI * rate * now)]));
        }
        return raw.resume();
      }).catch((error: unknown) => { refused = error; });
    }
    const data = (await raw.startRendering()).getChannelData(0);
    if (refused) throw refused;
    const span = Math.min(0.2, spacing);
    const levels = starts.map((from) => data.subarray(Math.round(from * RATE), Math.round((from + span) * RATE)).reduce((most, v) => Math.max(most, Math.abs(v)), 0));
    return { levels, asleep };
  } finally {
    Tone.setContext(outer);
  }
}

describe('every hit of the Synare in a row sounds', () => {
  it.each<[string, Round, number]>([
    ['before the graph sleeps', { hits: 12, spacing: 0.3 }, 1],
    ['while it goes to sleep', { hits: 24, spacing: 0.5107 }, 1],
    ['after it slept', { hits: 24, spacing: 0.6813 }, 24],
    ['planned ahead and released', { hits: 24, spacing: 0.6813, ahead: 0.1037, duration: 0.5 }, 1],
    ['with an LFO on the resonance', { hits: 24, spacing: 0.6813, lfo: ['synare.filter.resonance'], rate: 5 }, 24],
  ])('hit again %s', async (_when, round, slept) => {
    const { levels, asleep } = await peaks(round);
    expect(asleep).toBeGreaterThanOrEqual(slept);
    expect(levels).toHaveLength(round.hits);
    const middle = [...levels].sort((a, b) => a - b)[levels.length >> 1];
    expect(middle).toBeGreaterThan(0.01);
    expect(levels.filter((level) => level < middle / 2)).toEqual([]);
  }, 120000);
});
