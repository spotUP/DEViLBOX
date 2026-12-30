/**
 * EFFECT-CHAIN-COST 2026-12-30: what Chrome renders in every block while "Duty Cycle" plays, by what it belongs to.
 *
 * The real engine loads the song here, every instrument sounds a note, and the nodes are counted with Chrome's own rule
 * (test/audio/chromePullCensus.ts). It is a count, not a cost, and the worst case: in the song most speech synths rest.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { warmEngineModules, WARM_ENGINE_TIMEOUT_MS } from '@engine/__tests__/offlineEngineRender';
import { countChromePull } from '@/test/audio/chromePullCensus';
import { soundEveryInstrumentOf } from '@/test/audio/soundingSong';

beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

describe('Duty Cycle, every instrument sounding', () => {
  it('renders nothing that does nothing at its present setting', async () => {
    const { ctx } = await soundEveryInstrumentOf('public/data/songs/devilbox/Duty Cycle.dbx');
    const count = countChromePull(ctx);
    const rows = count.byOwner.map(([owner, nodes, kinds]) =>
      `${String(nodes).padStart(5)}  ${owner}: ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(', ')}`);
    console.info(`Duty Cycle, ${count.total} nodes rendered per block\n${rows.join('\n')}`);
    const kinds = Object.fromEntries(count.byOwner.map(([owner, , of]) => [owner, of]));
    // Everything really sounds: a silent or half-loaded song would pass every ceiling below.
    expect(count.total).toBeGreaterThan(900);
    // 1334 before parts at rest left the path; the count moves by a few with the worklets that have loaded.
    expect(count.total).toBeLessThan(1230);
    // One Tone crossfade is a constant source, a shaper, a panner and a splitter. 21 mixes stood still in the inserts.
    expect(kinds['mixer insert'].StereoPanner ?? 0).toBe(0);
    // The strips' voice delays rest at 0 s, and an EQ band at 0 dB changes nothing.
    expect(kinds['channel strip'].Delay ?? 0).toBe(0);
    expect(kinds['mixer insert'].BiquadFilter).toBeLessThanOrEqual(45);
    if (process.env.CENSUS_MAKERS) console.info(count.byMaker.map(([maker, n]) => `${String(n).padStart(5)}  ${maker}`).join('\n'));
  }, 300_000);
});
