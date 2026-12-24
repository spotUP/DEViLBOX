// @vitest-environment node
/**
 * TAB-MEMORY-GROWS: a page that had opened songs for a day held 3.6 GB, with 387 MB of it in the JS heap.
 *
 * A started MessagePort is never garbage collected while it is entangled, and its handlers hold the processor that
 * set them. No worklet closed its port, so every processor ever disposed stayed in memory with its wasm instance.
 * Real MessagePorts and a real garbage collection here; Chrome's own collector is not measured.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MessageChannel, type MessagePort as NodePort } from 'node:worker_threads';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { endWorklet } from '../audio/endWorklet';

type Proc = { port: NodePort; process(i: unknown[], o: unknown[], p: object): boolean; cleaned: boolean };

setFlagsFromString('--expose_gc');
const gc = runInNewContext('gc') as () => void;
const turn = () => new Promise((r) => setTimeout(r, 5));

function register(...scripts: string[]): new () => Proc {
  const g = globalThis as unknown as Record<string, unknown>;
  let cls: unknown;
  let port: NodePort | null = null;
  delete g.__devilboxScheduledMessages;
  delete g.__dbxIdleGate;
  g.currentTime = 0;
  g.AudioWorkletProcessor = class { port = port; };
  g.registerProcessor = (_: string, c: unknown) => { cls = c; };
  for (const s of scripts) new Function(readFileSync(resolve(__dirname, '../../../public/worklets', s), 'utf8'))();
  class Engine extends (g.AudioWorkletProcessor as new () => { port: NodePort }) {
    memory = new WebAssembly.Memory({ initial: 16 });
    cleaned = false;
    constructor() {
      super();
      (this.port as unknown as { onmessage: unknown }).onmessage = (e: { data: { type: string } }) => { if (e.data.type === 'dispose') this.cleaned = true; };
    }
    process() { return true; }
  }
  (g.registerProcessor as (n: string, c: unknown) => void)('song-engine', Engine);
  return class { constructor(p: NodePort) { port = p; const proc = new (cls as new () => object)(); port = null; return proc; } } as never;
}

describe('a disposed worklet processor', () => {
  it.each([[['idle-gate.js']], [['idle-gate.js', 'scheduled-messages.js']]])('cleans up, ends and is freed with its memory (%s)', async (scripts) => {
    const Processor = register(...scripts) as unknown as new (p: NodePort) => Proc;
    const mainPorts: NodePort[] = []; // the main side may live on: a synth keeps its node
    const refs: WeakRef<Proc>[] = [];
    const ends: boolean[] = [];
    await (async () => {
      const procs: Proc[] = [];
      for (let song = 0; song < 10; song++) {
        const { port1, port2 } = new MessageChannel();
        const proc = new Processor(port2);
        procs.push(proc);
        mainPorts.push(port1);
        refs.push(new WeakRef(proc));
        endWorklet({ port: port1, disconnect() {} } as unknown as AudioNode);
      }
      await turn();
      for (const p of procs) ends.push(p.cleaned && p.process([], [], {}) === false);
    })();
    for (let i = 0; i < 5; i++) { await turn(); gc(); }
    const alive = refs.filter((r) => r.deref()).length;
    mainPorts.forEach((p) => p.close());
    expect(ends).toEqual(Array(10).fill(true));
    expect(alive, 'processors still in memory after 10 songs').toBe(0);
  });
});
