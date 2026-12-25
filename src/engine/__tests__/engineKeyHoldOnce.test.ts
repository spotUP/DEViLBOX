import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claimEngineOutput, holdEngineOutput, releaseEngineOutput, setEngineSongRouted } from '../wasm/engineKeyHold';

/**
 * A synth holding a replayer engine's output plus the song's direct routing summed the engine twice while a song
 * played (Steve Turner offroad.jpo, 2026-12-08: rms 0.11 routed alone, 0.20-0.26 with the hold). The hold is cut while
 * the song routes the engine and restored when the routing goes, so the engine reaches the master exactly once.
 */
class FakeNode {
  readonly targets = new Set<unknown>();
  connect(n: unknown): void { this.targets.add(n); }
  disconnect(n: unknown): void { if (!this.targets.delete(n)) throw new Error('not connected'); }
}
const node = (): AudioNode & FakeNode => new FakeNode() as unknown as AudioNode & FakeNode;
const gain = (): GainNode => new FakeNode() as unknown as GainNode;

describe('engine key hold reaches the master once', () => {
  it('empty song: the first synth holds the output, a second does not', () => {
    const engine = node(); const a = gain(); const b = gain();
    expect(holdEngineOutput(engine, a)).toBe(true);
    expect(holdEngineOutput(engine, b)).toBe(false);
    expect([...engine.targets]).toEqual([a]);
    releaseEngineOutput(engine, b);
    releaseEngineOutput(engine, a);
    expect(engine.targets.size).toBe(0);
  });

  it('song routing cuts the hold and restores it on stop, either order', () => {
    const engine = node(); const a = gain();
    holdEngineOutput(engine, a);
    setEngineSongRouted(engine, true);
    expect(engine.targets.has(a)).toBe(false);
    setEngineSongRouted(engine, false);
    expect(engine.targets.has(a)).toBe(true);
    releaseEngineOutput(engine, a);

    const engine2 = node(); const c = gain();
    setEngineSongRouted(engine2, true);
    holdEngineOutput(engine2, c);
    expect(engine2.targets.has(c)).toBe(false);
    releaseEngineOutput(engine2, c);
    setEngineSongRouted(engine2, false);
    expect(engine2.targets.size).toBe(0);
  });

  it('keys of the other instruments still sound after the holding instrument is rebuilt', () => {
    const engine = node(); const a = gain(); const b = gain(); const c = gain();
    holdEngineOutput(engine, a); holdEngineOutput(engine, b); holdEngineOutput(engine, c);
    releaseEngineOutput(engine, a);
    expect([...engine.targets]).toEqual([b]); // exactly one
    releaseEngineOutput(engine, c); // a waiting synth that goes never takes over
    releaseEngineOutput(engine, b);
    expect(engine.targets.size).toBe(0);
  });

  it('a hand-over while the song plays connects nothing until the song routing goes', () => {
    const engine = node(); const a = gain(); const b = gain();
    holdEngineOutput(engine, a); holdEngineOutput(engine, b);
    setEngineSongRouted(engine, true);
    releaseEngineOutput(engine, a);
    expect(engine.targets.size).toBe(0);
    setEngineSongRouted(engine, false);
    expect([...engine.targets]).toEqual([b]);
    releaseEngineOutput(engine, b);
  });

  it('a pressed key moves the hold to its own instrument, still exactly one', () => {
    const engine = node(); const a = gain(); const b = gain();
    holdEngineOutput(engine, a); holdEngineOutput(engine, b);
    claimEngineOutput(b);
    expect([...engine.targets]).toEqual([b]);
    claimEngineOutput(b); // held already: nothing moves
    expect([...engine.targets]).toEqual([b]);
    claimEngineOutput(gain()); // not a synth of this engine
    expect([...engine.targets]).toEqual([b]);
    releaseEngineOutput(engine, b);
    expect([...engine.targets]).toEqual([a]); // the former holder takes it back
    releaseEngineOutput(engine, a);
    expect(engine.targets.size).toBe(0);
  });

  it('a key pressed while the song plays connects nothing until the song routing goes', () => {
    const engine = node(); const a = gain(); const b = gain();
    holdEngineOutput(engine, a); holdEngineOutput(engine, b);
    setEngineSongRouted(engine, true);
    claimEngineOutput(b);
    expect(engine.targets.size).toBe(0);
    setEngineSongRouted(engine, false);
    expect([...engine.targets]).toEqual([b]);
    releaseEngineOutput(engine, a);
    releaseEngineOutput(engine, b);
  });

  it('NativeEngineRouting marks the dry routing', () => {
    const routing = readFileSync(join(process.cwd(), 'src/engine/replayer/NativeEngineRouting.ts'), 'utf-8');
    expect(routing).toContain('setEngineSongRouted(source, true)');
    expect(routing).toContain('setEngineSongRouted(source, false)');
  });

  // Every synth holding an engine whose song NativeEngineRouting direct-routes (wasmEngineRegistry needsDirectRouting).
  it.each([
    'steveturner/SteveTurnerSynth', 'futureplayer/FuturePlayerSynth', 'jamcracker/JamCrackerSynth', 'tfmx/TFMXSynth',
    'sonic-arranger/SonicArrangerSynth', 'deltamusic1/DeltaMusic1Synth', 'deltamusic2/DeltaMusic2Synth',
    'digmug/DigMugSynth', 'instereo1/InStereo1Synth', 'instereo2/InStereo2Synth', 'jxs/JxsSynth', 'protrekkr/ProTrekkrSynth',
    'musicline/MusicLineSynth', 'maxtrax/MaxTraxSynth', 'davidwhittaker/DavidWhittakerSynth', 'klystrack/KlysSynth',
    'pretracker/PreTrackerSynth', 'medley/MedleySynth',
    'sidmon/SidMonSynth', 'octamed/OctaMEDSynth', 'fc/FCSynth', 'fred/FredSynth', 'sidmon1/SidMon1Synth',
    'startrekker-am/StartrekkerAMSynth', 'robhubbard/RobHubbardSynth', 'hippelcoso/HippelCoSoSynth',
  ])('%s holds its engine through engineKeyHold', (name) => {
    const src = readFileSync(join(process.cwd(), `src/engine/${name}.ts`), 'utf-8');
    expect(src).toContain('holdEngineOutput(');
    expect(src).toContain('releaseEngineOutput(');
    expect(src).not.toContain('_engineConnectedToSynth');
  });
});
