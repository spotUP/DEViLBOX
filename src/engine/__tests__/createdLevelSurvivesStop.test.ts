/**
 * Stop fades an instrument's output gain and brings it back. A synth from the switch in InstrumentFactory got its
 * level from its create function, which nobody remembered, so it came back at unity: the Pro-One 10.3 dB too loud. Every type of that switch is made here, stopped, and read again.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import { renderOnEngine, warmEngineModules, WARM_ENGINE_TIMEOUT_MS } from './offlineEngineRender';

/** Not made here: Tone's own worklets reject outside a page, and SuperCollider loads a script tag. */
const NEEDS_A_PAGE = new Set(['PluckSynth', 'ChipSynth', 'SuperCollider']);

beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

it('gives every synth the level back that it was made with', async () => {
  const { InstrumentFactory } = await import('../InstrumentFactory');
  const { fadeOutThenRestoreInstrumentOutput: fade } = await import('../instrumentOutputLevel');
  const { getInitialConfig } = await import('@stores/instrument/presetOps');
  const source = readFileSync(resolve(__dirname, '../InstrumentFactory.ts'), 'utf8');
  const types = [...new Set([...source.matchAll(/^ {6}case '([^']+)':/gm)].map((m) => m[1]))].filter((t) => !NEEDS_A_PAGE.has(t));
  const jumps: Record<string, number> = {}, measured: string[] = [], unmeasured: string[] = [];
  const base = { ...getInitialConfig('Synth'), id: 1, name: 'x', volume: -12, pan: 0 } as InstrumentConfig;
  await renderOnEngine(base, async () => {
    // Only the constructors are measured: none of the 180 worklets, wasm files and ROMs may start to load.
    const { getDevilboxAudioContext } = await import('@/utils/audio-context');
    const never = () => new Promise<never>(() => undefined);
    vi.stubGlobal('fetch', never);
    Object.defineProperty(getDevilboxAudioContext().audioWorklet, 'addModule', { value: never, configurable: true });
    for (const type of types) {
      let gain: AudioParam | undefined, synth: unknown, why = 'no output gain';
      try {
        synth = InstrumentFactory.createInstrument({ ...getInitialConfig(type as never), id: 1, name: type, volume: -12, pan: 0 } as InstrumentConfig);
        gain = (synth as { output?: { gain?: AudioParam } } | null)?.output?.gain;
      } catch (e) { why = String(e).slice(0, 80); }
      if (!gain || typeof gain.value !== 'number') { unmeasured.push(`${type}: ${why}`); continue; }
      const made = gain.value;
      vi.useFakeTimers();
      fade(synth, gain, 0, () => undefined);
      vi.advanceTimersByTime(200);
      vi.useRealTimers();
      measured.push(type);
      const jump = 20 * Math.log10(gain.value / made);
      if (Math.abs(jump) > 0.01) jumps[type] = Math.round(jump * 10) / 10;
    }
  }, 0.1, 48000);
  vi.unstubAllGlobals();
  console.log(`${measured.length} measured; not measured: ${unmeasured.join(', ')}`);
  expect(measured.length).toBeGreaterThan(150);
  expect(jumps).toEqual({});
}, 180_000);
