import { describe, it, expect, vi } from 'vitest';
import { SuperColliderEngine } from '../SuperColliderEngine';

// The engine is one per AudioContext and outlives every instrument, so a new
// compile under the same SynthDef name must reach scsynth again.
type EngineCtor = new (module: unknown, output: unknown) => SuperColliderEngine;

function makeEngine() {
  const receive = vi.fn();
  const oscDriver = new Proxy({}, { get: () => ({ receive }) });
  const engine = new (SuperColliderEngine as unknown as EngineCtor)({ oscDriver }, {});
  return { engine, receive };
}

describe('SuperColliderEngine.ensureSynthDef', () => {
  it('sends a changed binary under the same name and skips an identical one', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { engine, receive } = makeEngine();

    expect(engine.ensureSynthDef(new Uint8Array([1, 2, 3]), 'tweet')).toBe(true);
    expect(engine.ensureSynthDef(new Uint8Array([1, 2, 3]), 'tweet')).toBe(false);
    expect(receive).toHaveBeenCalledTimes(1);

    expect(engine.ensureSynthDef(new Uint8Array([1, 2, 4]), 'tweet')).toBe(true);
    expect(receive).toHaveBeenCalledTimes(2);
    const sent = receive.mock.calls[1][1] as Uint8Array;
    expect(Array.from(sent.slice(-4, -1))).toEqual([1, 2, 4]);
  });
});
