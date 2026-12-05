import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SuperColliderEngine } from '../SuperColliderEngine';
import { SuperColliderSynth } from '../SuperColliderSynth';
import type { SuperColliderConfig } from '../../../types/instrument';

// scsynth has one stereo out shared by every SC instrument. Each edge out of
// engine.output carries that whole mix once, so the mixer must see exactly one.

/** Fake audio node that records its live outgoing edges, like Web Audio's graph. */
class FakeNode {
  readonly edges = new Set<FakeNode>();
  readonly context: { destination: FakeNode } | null;
  constructor(context: { destination: FakeNode } | null = null) { this.context = context; }
  connect(dst: FakeNode) { this.edges.add(dst); return dst; }
  disconnect(dst?: FakeNode) {
    if (dst === undefined) { this.edges.clear(); return; }
    if (!this.edges.has(dst)) throw new Error('InvalidAccessError: not connected');
    this.edges.delete(dst);
  }
}

function fakeContext() {
  const destination = new FakeNode();
  const ctx = { destination, createGain: () => new FakeNode(ctx) };
  return ctx;
}

type EngineCtor = new (module: unknown, output: unknown) => SuperColliderEngine;
const config = { binary: '', synthDefName: 'x', params: [] } as unknown as SuperColliderConfig;

describe('SuperCollider output routing', () => {
  let ctx: ReturnType<typeof fakeContext>;
  let output: FakeNode;

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    ctx = fakeContext();
    output = new FakeNode(ctx);
    output.connect(ctx.destination); // engine boot keeps a temporary destination edge
    const engine = new (SuperColliderEngine as unknown as EngineCtor)({}, output);
    vi.spyOn(SuperColliderEngine, 'getInstance').mockResolvedValue(engine);
  });

  const make = async () => {
    const s = new SuperColliderSynth(config, ctx as unknown as AudioContext);
    await s.ensureInitialized();
    return s;
  };

  it('feeds the shared scsynth mix into the graph exactly once for N instruments', async () => {
    const synths = [await make(), await make(), await make()];
    expect(output.edges.size).toBe(1);
    expect(output.edges.has(ctx.destination)).toBe(false);
    expect(synths.some(s => output.edges.has(s.output as unknown as FakeNode))).toBe(true);
  });

  it('dispose leaves no edge to the disposed gain and hands the mix to a live synth', async () => {
    const [a, b, c] = [await make(), await make(), await make()];
    a.dispose();
    expect(output.edges.has(a.output as unknown as FakeNode)).toBe(false);
    expect(output.edges.size).toBe(1);
    c.dispose();
    expect([...output.edges]).toEqual([b.output]);
    b.dispose();
    expect(output.edges.size).toBe(0);
    // A synth made after all were disposed reconnects.
    const d = await make();
    expect([...output.edges]).toEqual([d.output]);
  });
});
