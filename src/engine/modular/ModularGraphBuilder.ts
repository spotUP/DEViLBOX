/**
 * ModularGraphBuilder - Constructs and validates modular signal graphs
 *
 * Handles:
 * - Topological sorting for correct connection order
 * - Audio vs CV routing (node→node vs node→param)
 * - Type validation (audio to audio, CV to CV/gate/trigger)
 * - Cycle detection in audio path
 */

import type { ModularConnection, SignalType } from '../../types/modular';
import type { ModularVoice } from './ModularVoice';
import { ModuleRegistry } from './ModuleRegistry';

/** A cable is its two ends; the id is only for the editor. */
export const cableKey = ({ source, target }: ModularConnection): string =>
  JSON.stringify([source.moduleId, source.portId, target.moduleId, target.portId]);

/** One live cable: source → gain (the amount knob) → target. */
interface Link {
  key: string;
  source: AudioNode;
  target: AudioNode | AudioParam;
  gain: GainNode;
  /** Part of the signal this voice gets, on top of the amount knob; see `voiceShare`. */
  share: number;
}

export class ModularGraphBuilder {
  private links: Link[] = [];

  /**
   * Build connections for a set of voices
   */
  buildConnections(voices: ModularVoice[], connections: ModularConnection[]): void {
    // Sort connections topologically to ensure correct order
    const sorted = this.topologicalSort(connections);

    // Apply connections to each voice
    const shares = sorted.map((conn) => this.voiceShare(voices, conn, sorted));
    voices.forEach((voice, index) => {
      sorted.forEach((conn, i) => {
        const share = shares[i] === 'first voice' ? Number(index === 0) : shares[i];
        if (share > 0) this.createConnection(voice, conn, share);
      });
    });
  }

  /** Turn the amount knobs of the live cables. */
  setAmounts(connections: ModularConnection[]): void {
    const amounts = new Map(connections.map((conn) => [cableKey(conn), conn.amount]));
    this.links.forEach(({ key, gain, share }) => { gain.gain.value = (amounts.get(key) ?? 1) * share; });
  }

  /** Pull every live cable. */
  disconnectAll(): void {
    this.links.forEach(({ source, gain }) => {
      try {
        source.disconnect(gain);
      } catch (_e) {
        // Already disconnected: the module was disposed
      }
      gain.disconnect();
    });
    this.links = [];
  }

  /**
   * What each voice gets of a cable. The voices are added together, so sound from a shared module (Delay, Reverb,
   * Noise) that every voice passed on in full would be as many times too loud as there are voices.
   * - A VCA opened by the voice's own envelope passes it only while its note sounds: every voice gets it in full.
   * - Nothing on the way differs between the voices: one voice carries it.
   * - Otherwise (a filter that follows the key or an envelope, no VCA) every voice carries an equal part.
   */
  private voiceShare(voices: ModularVoice[], cable: ModularConnection, cables: ModularConnection[]): number | 'first voice' {
    const moduleOf = (id: string) => voices[0]?.getModule(id);
    const isShared = (id: string): boolean => ModuleRegistry.get(moduleOf(id)?.descriptorId ?? '')?.voiceMode === 'shared';
    const signalOf = ({ moduleId, portId }: ModularConnection['source']) => moduleOf(moduleId)?.ports.get(portId)?.signal;
    if (!isShared(cable.source.moduleId) || isShared(cable.target.moduleId)) return 1;
    if (signalOf(cable.source) !== 'audio' || signalOf(cable.target) !== 'audio') return 1;

    const ownInputs = (id: string) => cables.filter((c) => c.target.moduleId === id && !isShared(c.source.moduleId));
    const passed = new Set<string>(); // the per-voice modules the sound runs through without meeting an envelope
    let reachesMix = false;
    const queue = [cable.target.moduleId];
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      if (passed.has(id)) continue;
      const opened = moduleOf(id)?.descriptorId === 'VCA'
        && ownInputs(id).some((c) => c.target.portId === 'cv' && signalOf(c.source) !== 'audio');
      if (opened) continue;
      passed.add(id);
      const next = cables.filter((c) => c.source.moduleId === id).map((c) => c.target.moduleId);
      reachesMix ||= moduleOf(id)?.descriptorId === 'Output' || next.some(isShared);
      queue.push(...next.filter((to) => !isShared(to)));
    }
    if (!reachesMix) return 1;
    const alike = [...passed].every((id) =>
      moduleOf(id)?.descriptorId !== 'VCF' && ownInputs(id).every((c) => passed.has(c.source.moduleId)));
    return alike ? 'first voice' : 1 / voices.length;
  }

  /**
   * Create a single connection in a voice
   */
  private createConnection(voice: ModularVoice, connection: ModularConnection, share: number): void {
    const sourceModule = voice.getModule(connection.source.moduleId);
    const targetModule = voice.getModule(connection.target.moduleId);

    if (!sourceModule || !targetModule) {
      // Silently skip - modules may not be created yet during initialization
      return;
    }

    const sourcePort = sourceModule.ports.get(connection.source.portId);
    const targetPort = targetModule.ports.get(connection.target.portId);

    if (!sourcePort || !targetPort) {
      console.warn(`[GraphBuilder] Missing ports for connection: ${connection.id}`);
      return;
    }

    // Validate signal types
    if (!this.areTypesCompatible(sourcePort.signal, targetPort.signal)) {
      console.warn(
        `[GraphBuilder] Incompatible signal types: ${sourcePort.signal} → ${targetPort.signal}`
      );
      return;
    }

    // Audio goes into the node; a control signal into the param, through the port's own scale when it has one.
    const source = sourcePort.node;
    const target = sourcePort.signal === 'audio' ? targetPort.node : targetPort.param && (targetPort.scaleNode ?? targetPort.param);
    if (!source || !target) {
      console.warn(`[GraphBuilder] No signal path for connection: ${connection.id}`);
      return;
    }
    // Two shared modules are the same pair of nodes in every voice: one cable, not one per voice.
    if (this.links.some((link) => link.source === source && link.target === target)) return;

    const gain = source.context.createGain();
    gain.gain.value = (connection.amount ?? 1) * share;
    source.connect(gain);
    if (target instanceof AudioParam) gain.connect(target);
    else gain.connect(target);
    if (targetPort.param && target === targetPort.scaleNode) targetPort.scaleNode.connect(targetPort.param);
    this.links.push({ key: cableKey(connection), source, target, gain, share });
  }

  /**
   * Check if two signal types are compatible for connection
   */
  private areTypesCompatible(source: SignalType, target: SignalType): boolean {
    // Audio can only connect to audio
    if (source === 'audio') {
      return target === 'audio';
    }

    // CV/gate/trigger can connect to CV inputs
    if (target === 'cv') {
      return true; // CV inputs accept any control signal
    }

    // Gate can connect to gate
    if (source === 'gate' && target === 'gate') {
      return true;
    }

    // Trigger can connect to trigger
    if (source === 'trigger' && target === 'trigger') {
      return true;
    }

    return false;
  }

  /**
   * Topological sort of connections (Kahn's algorithm)
   * Ensures dependencies are resolved in correct order
   */
  /**
   * Topological sort of connections using Kahn's algorithm.
   * Ensures source modules are connected before their targets,
   * preserving correct Web Audio graph build order.
   */
  private topologicalSort(connections: ModularConnection[]): ModularConnection[] {
    if (connections.length === 0) return [];

    // Build a set of unique module IDs and an adjacency list (source → targets)
    const allModules = new Set<string>();
    const outEdges = new Map<string, string[]>(); // moduleId → [dependentModuleId, ...]
    const inDegree = new Map<string, number>();

    for (const conn of connections) {
      const src = conn.source.moduleId;
      const tgt = conn.target.moduleId;
      allModules.add(src);
      allModules.add(tgt);
      if (!outEdges.has(src)) outEdges.set(src, []);
      outEdges.get(src)!.push(tgt);
      inDegree.set(tgt, (inDegree.get(tgt) ?? 0) + 1);
    }

    // Initialize queue with all modules that have no incoming edges
    const queue: string[] = [];
    for (const mod of allModules) {
      if ((inDegree.get(mod) ?? 0) === 0) {
        queue.push(mod);
      }
    }

    // Kahn's algorithm: process queue to build topological order
    const order: string[] = [];
    while (queue.length > 0) {
      const mod = queue.shift()!;
      order.push(mod);
      for (const dep of (outEdges.get(mod) ?? [])) {
        const remaining = (inDegree.get(dep) ?? 1) - 1;
        inDegree.set(dep, remaining);
        if (remaining === 0) {
          queue.push(dep);
        }
      }
    }

    // If order doesn't include all modules, there's a cycle — fall back to original order
    if (order.length < allModules.size) {
      return [...connections];
    }

    // Sort connections so that source comes before target in topological order
    const rank = new Map(order.map((id, i) => [id, i]));
    return [...connections].sort(
      (a, b) => (rank.get(a.source.moduleId) ?? 0) - (rank.get(b.source.moduleId) ?? 0)
    );
  }

  /**
   * Detect cycles in the audio path.
   * Returns true if there is a cycle in the connection graph.
   * Uses DFS cycle detection across all connections.
   * (Note: ModularConnection does not carry signal type, so all connections are checked.)
   */
  detectAudioCycles(connections: ModularConnection[]): boolean {
    // Build adjacency list for all connections
    const adjacency = new Map<string, string[]>();
    for (const conn of connections) {
      const src = conn.source.moduleId;
      const tgt = conn.target.moduleId;
      if (!adjacency.has(src)) adjacency.set(src, []);
      adjacency.get(src)!.push(tgt);
    }

    // DFS cycle detection
    const visited = new Set<string>();
    const inStack = new Set<string>();

    function hasCycle(moduleId: string): boolean {
      if (inStack.has(moduleId)) return true;
      if (visited.has(moduleId)) return false;
      visited.add(moduleId);
      inStack.add(moduleId);
      for (const neighbor of (adjacency.get(moduleId) ?? [])) {
        if (hasCycle(neighbor)) return true;
      }
      inStack.delete(moduleId);
      return false;
    }

    for (const moduleId of adjacency.keys()) {
      if (!visited.has(moduleId) && hasCycle(moduleId)) {
        return true;
      }
    }
    return false;
  }
}
