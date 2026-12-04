import { describe, it, expect, vi } from 'vitest';
import { SuperColliderEngine } from '../SuperColliderEngine';

// The engine is one per AudioContext and shared by every instrument, so two
// instruments compiling different code under one name must not overwrite
// each other in scsynth.
type EngineCtor = new (module: unknown, output: unknown) => SuperColliderEngine;

function makeEngine() {
  const receive = vi.fn();
  const oscDriver = new Proxy({}, { get: () => ({ receive }) });
  const engine = new (SuperColliderEngine as unknown as EngineCtor)({ oscDriver }, {});
  return { engine, receive };
}

/** Minimal SCgf v2 file: header, one def named `name`, then `body` bytes. */
function scgf(name: string, body: number[]): Uint8Array {
  const n = new TextEncoder().encode(name);
  return new Uint8Array([
    0x53, 0x43, 0x67, 0x66, 0, 0, 0, 2, 0, 1, n.length, ...n, ...body,
  ]);
}

/** The def name inside the /d_recv blob of a sent OSC message. */
function sentDefName(msg: Uint8Array): string {
  // '/d_recv\0' (8) + ',b\0\0' (4) + blob size (4) + SCgf header (10) -> pascal name
  const at = 8 + 4 + 4 + 10;
  return new TextDecoder().decode(msg.subarray(at + 1, at + 1 + msg[at]));
}

describe('SuperColliderEngine.ensureSynthDef', () => {
  it('keeps two different binaries with one source name loaded under distinct names', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { engine, receive } = makeEngine();

    const a = engine.ensureSynthDef(scgf('tweet', [1, 2, 3]), 'tweet');
    const b = engine.ensureSynthDef(scgf('tweet', [1, 2, 4]), 'tweet');
    expect(a).not.toBe(b);
    expect(a.startsWith('tweet_')).toBe(true);
    expect(receive).toHaveBeenCalledTimes(2);
    expect(sentDefName(receive.mock.calls[0][1] as Uint8Array)).toBe(a);
    expect(sentDefName(receive.mock.calls[1][1] as Uint8Array)).toBe(b);

    // Same bytes again: same name, nothing re-sent, both still registered.
    expect(engine.ensureSynthDef(scgf('tweet', [1, 2, 3]), 'tweet')).toBe(a);
    expect(engine.ensureSynthDef(scgf('tweet', [1, 2, 4]), 'tweet')).toBe(b);
    expect(receive).toHaveBeenCalledTimes(2);
  });

  it('fits a long source name into the 31 bytes scsynth keeps', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { engine } = makeEngine();
    const name = engine.ensureSynthDef(scgf('x'.repeat(40), [9]), 'x'.repeat(40));
    expect(name.length).toBeLessThanOrEqual(31);
  });
});
