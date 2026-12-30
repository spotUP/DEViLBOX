/**
 * Which nodes Chrome renders each quantum, counted on a graph built in Node.
 *
 * The rule is Chrome's own, read in its source on 2026-12-29
 * (third_party/blink/renderer/modules/webaudio):
 *   - the destination pulls everything upstream of it;
 *   - an AudioWorkletNode none of whose outputs is connected is pulled by itself, with or without inputs
 *     (AudioWorkletHandler::UpdatePullStatusIfNeeded);
 *   - an AnalyserNode whose output is not connected is pulled by itself once it has an input
 *     (AnalyserHandler::UpdatePullStatusIfNeeded);
 *   - nothing else runs. A worklet whose output goes to a node that leads nowhere is NOT pulled.
 * "Connected" counts edges to nodes and to AudioParams, whether or not anything hears the far end.
 *
 * The count is a count of nodes, not a cost: a gain and a reverb are one node each. It cannot say what share of
 * the sound thread a graph takes; only real Chrome can.
 */

type Edges = Map<object, Set<object>>;
const outs: Edges = new Map();
const ins: Edges = new Map();
const nodes = new Set<AudioNode>();
const paramOwner = new WeakMap<object, AudioNode>();
let installed = false;

const edge = (map: Edges, key: object): Set<object> => {
  let set = map.get(key);
  if (!set) { set = new Set(); map.set(key, set); }
  return set;
};

function ownParams(node: AudioNode): void {
  for (let proto = Object.getPrototypeOf(node); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      const get = Object.getOwnPropertyDescriptor(proto, name)?.get;
      if (!get) continue;
      let value: unknown;
      try { value = get.call(node); } catch { continue; }
      if (value instanceof AudioParam) paramOwner.set(value, node);
    }
  }
  const map = (node as unknown as { parameters?: { forEach?: (fn: (p: AudioParam) => void) => void } }).parameters;
  try { map?.forEach?.((p) => paramOwner.set(p, node)); } catch { /* no parameter map */ }
}

/** Start recording every connect and disconnect. Call after installRealWebAudio, before the graph is built. */
export function installChromePullCensus(): void {
  if (installed) return;
  installed = true;
  const proto = AudioNode.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  const connect = proto.connect;
  const disconnect = proto.disconnect;
  proto.connect = function (this: AudioNode, ...args: unknown[]) {
    const result = connect.apply(this, args);
    const to = args[0] as object;
    nodes.add(this);
    if (to instanceof AudioNode) nodes.add(to);
    edge(outs, this).add(to);
    edge(ins, to).add(this);
    return result;
  };
  proto.disconnect = function (this: AudioNode, ...args: unknown[]) {
    const result = disconnect.apply(this, args);
    const to = args[0];
    if (to !== null && typeof to === 'object') {
      // An edge on another output or input index may remain; the app never keeps two edges between one pair.
      outs.get(this)?.delete(to);
      ins.get(to)?.delete(this);
    } else {
      for (const far of outs.get(this) ?? []) ins.get(far)?.delete(this);
      outs.get(this)?.clear();
    }
    return result;
  };
  const ctxProto = BaseAudioContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const name of Object.getOwnPropertyNames(ctxProto)) {
    if (!/^create[A-Z]/.test(name) || /Buffer$|PeriodicWave$/.test(name)) continue;
    const make = ctxProto[name];
    ctxProto[name] = function (this: BaseAudioContext, ...args: unknown[]) {
      const node = make.apply(this, args);
      if (node instanceof AudioNode) { nodes.add(node); seen(node, name.slice(6)); }
      return node;
    };
  }
  const g = globalThis as unknown as Record<string, unknown> & { window?: Record<string, unknown> };
  const Real = g.AudioWorkletNode as typeof AudioWorkletNode;
  class Seen extends Real {
    constructor(ctx: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
      super(ctx, name, options);
      nodes.add(this);
      workletName.set(this, name);
      seen(this, `Worklet:${name}`);
    }
  }
  g.AudioWorkletNode = Seen;
  if (g.window) g.window.AudioWorkletNode = Seen;
}

const workletName = new WeakMap<object, string>();
const madeBy = new WeakMap<object, string>();
const ownedBy = new WeakMap<object, string>();

/**
 * What a node belongs to, from the call stack that made it. The first rule that matches wins, so an effect inside an
 * instrument's chain counts for the chain and not for the effect factory.
 */
const OWNERS: ReadonlyArray<[RegExp, string]> = [
  [/DeckKeyLock/, 'pitch shifter (DJ pitch)'],
  [/ChannelFilterManager/, 'automation filter'],
  [/ChannelEffectsManager/, 'mixer insert'],
  [/SendBusManager/, 'send bus'],
  [/MixerGroupBuses/, 'group bus'],
  [/ChannelRoutedEffects|\/dub\//, 'dub bus'],
  [/MasterEffectsChain|masterFxGraph/, 'master effects'],
  [/at (Module\.)?(getChannelOutput|getChannelSynthLane|applyStripPan)\b/, 'channel strip'],
  [/at (Module\.)?createVoice\b/, 'note voice'],
  [/InstrumentEffectsChain/, 'instrument effect chain'],
  [/InstrumentFactory|SynthFactory|Synth\.ts|createIO808|sleepingGraph|workletKeepalive|triggerNote|getInstrument\b/, 'instrument'],
  [/ToneEngine/, 'engine and master'],
];

function seen(node: AudioNode, kind: string): void {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 60;
  const stack = new Error().stack ?? '';
  Error.stackTraceLimit = limit;
  madeBy.set(node, `${kind} ${maker(stack)}`);
  // Test files are callers, never owners.
  const own = stack.split('\n').filter((line) => !/\/test\/|__tests__|node_modules/.test(line)).join('\n');
  ownedBy.set(node, OWNERS.find(([rule]) => rule.test(own))?.[1] ?? 'other');
}

/** The first project source file on the stack that is not a test helper. */
function maker(stack: string): string {
  const lines = stack.split('\n');
  for (const line of lines) {
    const m = /\/src\/([^:?)]+)/.exec(line);
    if (m && !m[1].startsWith('test/') && !m[1].endsWith('workletProfiler.ts')) return m[1];
  }
  return 'library';
}

/** Whether anything is connected into `node` right now. */
export function isFed(node: AudioNode): boolean {
  return (ins.get(node)?.size ?? 0) > 0;
}

export interface PullCount {
  /** Nodes the destination pulls. */
  byDestination: number;
  /** Nodes that run only because a worklet or analyser without an output pulls them, those sinks included. */
  bySinksOnly: number;
  /** Every node Chrome renders. */
  total: number;
  /** The sinks that keep more than themselves running, largest first. */
  sinks: Array<{ sink: string; keepsRunning: number }>;
  /** The rendered nodes by kind and the source file that made them, largest first. */
  byMaker: Array<[string, number]>;
  /** The rendered nodes by what they belong to and by kind, largest owner first. */
  byOwner: Array<[owner: string, nodes: number, kinds: Record<string, number>]>;
}

/**
 * Count what Chrome would render on `ctx` right now. `ended` are worklets that were told to end (they return false).
 * `cut` are nodes taken as disconnected: the difference to a count without it is what only they keep running.
 */
export function countChromePull(ctx: BaseAudioContext, ended: (node: AudioNode) => boolean = () => false, cut: ReadonlySet<object> = new Set()): PullCount {
  for (const n of nodes) ownParams(n);
  const upstream = (from: object, into: Set<object>) => {
    const stack = [from];
    while (stack.length) {
      const at = stack.pop()!;
      const feeders = new Set(ins.get(at) ?? []);
      // What feeds a node's parameters runs with the node.
      for (const [target, sources] of ins) if (paramOwner.get(target) === at) for (const s of sources) feeders.add(s);
      for (const src of feeders) if (!into.has(src) && !cut.has(src)) { into.add(src); stack.push(src); }
    }
  };
  const mine = [...nodes].filter((n) => n.context === ctx);
  const dest = new Set<object>();
  upstream(ctx.destination, dest);
  const all = new Set<object>(dest);
  const sinks: PullCount['sinks'] = [];
  for (const n of mine) {
    if (dest.has(n) || ended(n)) continue;
    const connected = (outs.get(n)?.size ?? 0) > 0;
    const fed = (ins.get(n)?.size ?? 0) > 0;
    const pulls = !connected && (n instanceof AudioWorkletNode || (n instanceof AnalyserNode && fed));
    if (!pulls) continue;
    const own = new Set<object>([n]);
    upstream(n, own);
    let extra = 0;
    for (const u of own) if (!dest.has(u)) extra++;
    for (const u of own) all.add(u);
    const name = madeBy.get(n) ?? (n instanceof AudioWorkletNode ? `worklet ${workletName.get(n) ?? '?'}` : 'analyser');
    if (extra > 1) sinks.push({ sink: name, keepsRunning: extra });
  }
  sinks.sort((a, b) => b.keepsRunning - a.keepsRunning);
  const tally = new Map<string, number>();
  for (const n of all) { const k = madeBy.get(n) ?? (n as AudioNode).constructor.name; tally.set(k, (tally.get(k) ?? 0) + 1); }
  const byMaker = [...tally.entries()].sort((a, b) => b[1] - a[1]);
  const owners = new Map<string, Record<string, number>>();
  for (const n of all) {
    const owner = ownedBy.get(n) ?? 'other';
    const kinds = owners.get(owner) ?? {};
    owners.set(owner, kinds);
    const kind = (madeBy.get(n) ?? (n as AudioNode).constructor.name).split(' ')[0].replace(/^Worklet:.*/, 'Worklet');
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  const byOwner = [...owners].map(([owner, kinds]): PullCount['byOwner'][number] => [owner, Object.values(kinds).reduce((a, b) => a + b, 0), kinds])
    .sort((a, b) => b[1] - a[1]);
  return { byDestination: dest.size, bySinksOnly: all.size - dest.size, total: all.size, sinks, byMaker, byOwner };
}
