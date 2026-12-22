/**
 * ModularSynth - Polyphonic modular synthesis engine
 *
 * Runtime engine that manages voice allocation, module instances, and connections.
 * Implements DevilboxSynth interface for integration with the synthesis framework.
 * The modules exist only while the patch can sound; the output, the patch and the held keys outlive them.
 */

import * as Tone from 'tone';
import type { DevilboxSynth } from '../../types/synth';
import type { ModularPatchConfig, ModularModuleInstance, ModularConnection, ModuleInstance } from '../../types/modular';
import { ModularVoice } from './ModularVoice';
import { ModularConnectionManager } from './ModularConnectionManager';
import { cableKey } from './ModularGraphBuilder';
import { ModuleRegistry } from './ModuleRegistry';
import { getDevilboxAudioContext, noteToFrequency, noteToMidi } from '../../utils/audio-context';
import { registerBuiltInModules } from './modules';
import { ARP_CHORD } from './modules/ArpeggiatorModule';
import { preloadModularWorklet } from './modularWorklets';
import { patchTailSeconds, soundsWithoutKey } from './patchRest';
import { createSleepingGraph } from '../tone/sleepingGraph';

interface PatchGraph {
  voices: ModularVoice[];
  sharedModules: Map<string, ModuleInstance>; // one instance for all voices (Noise, LFO, ...)
  connections: ModularConnectionManager;
  dispose(): void;
}

export class ModularSynth implements DevilboxSynth {
  readonly name = 'ModularSynth';
  output: GainNode;
  private ctx: AudioContext;
  private activeVoices = new Map<number, ModularVoice>(); // noteNumber → voice
  private heldKeys = new Set<number>(); // also the keys that have no voice of their own
  private config: ModularPatchConfig;
  private readonly graph = createSleepingGraph<PatchGraph>({
    context: Tone.getContext(),
    build: () => this.buildGraph(),
    tail: () => patchTailSeconds(this.config),
    held: () => this.heldKeys.size > 0,
  });

  constructor(config: ModularPatchConfig) {
    this.ctx = getDevilboxAudioContext();
    this.output = this.ctx.createGain();
    this.config = structuredClone(config); // the store's object is frozen and not ours to write

    // Ensure built-in modules are registered
    registerBuiltInModules();

    preloadModularWorklet(this.ctx);
    this.rest();
  }

  /** The voices, shared modules and cables of the patch as it is set now. */
  private buildGraph(): PatchGraph {
    const { modules, connections: cables, polyphony } = this.config;
    const sharedModules = new Map<string, ModuleInstance>();
    modules.forEach((config) => this.createSharedModule(config, sharedModules));
    const voices = Array.from({ length: polyphony || 1 }, () => new ModularVoice(this.ctx, modules, this.output, sharedModules));
    const connections = new ModularConnectionManager();
    if (cables.length > 0) connections.updateConnections(voices, cables);
    return {
      voices,
      sharedModules,
      connections,
      dispose: () => {
        connections.clear(voices);
        voices.forEach((voice) => voice.dispose());
        sharedModules.forEach((module) => module.dispose());
        this.activeVoices.clear();
      },
    };
  }

  /** After any edit: a patch that sounds without a key is awake, any other sleeps once it has rung out. */
  private rest(): void {
    if (soundsWithoutKey(this.config)) this.graph.wake();
    if (this.graph.current) this.graph.sleepAfter(this.ctx.currentTime);
  }

  /** Create a module that all voices share (Noise, LFO, ...); per-voice modules are left to the voices. */
  private createSharedModule(config: ModularModuleInstance, sharedModules: PatchGraph['sharedModules']): void {
    const descriptor = ModuleRegistry.get(config.descriptorId);
    if (descriptor?.voiceMode !== 'shared') return;
    const instance = descriptor.create(this.ctx);
    Object.entries(config.parameters).forEach(([paramId, value]) => {
      instance.setParam(paramId, value);
    });
    sharedModules.set(config.id, instance);
  }

  /**
   * Bring the live graph to an edited patch. Only what changed is touched, so held notes keep sounding.
   */
  applyConfig(patch: ModularPatchConfig): void {
    const prev = this.config;
    const next = structuredClone(patch);
    this.config = next;

    if ((next.polyphony || 1) !== (prev.polyphony || 1)) {
      this.graph.dispose();
      this.heldKeys.clear();
    } else if (this.graph.current) {
      this.editGraph(this.graph.current, prev, next);
    }
    this.rest();
  }

  private editGraph({ voices, sharedModules, connections }: PatchGraph, prev: ModularPatchConfig, next: ModularPatchConfig): void {
    const prevById = new Map(prev.modules.map((m) => [m.id, m]));
    const nextById = new Map(next.modules.map((m) => [m.id, m]));
    // A parameter that vanished means "back to its default", which only a new instance gives.
    const survives = (old: ModularModuleInstance): boolean => {
      const now = nextById.get(old.id);
      return !!now && now.descriptorId === old.descriptorId
        && Object.keys(old.parameters).every((paramId) => paramId in now.parameters);
    };
    const removed = prev.modules.filter((m) => !survives(m));
    const added = next.modules.filter((m) => {
      const old = prevById.get(m.id);
      return !old || !survives(old);
    });
    const wiring = (cables: ModularConnection[]): string => cables.map(cableKey).sort().join();
    const rewire = removed.length > 0 || added.length > 0 || wiring(prev.connections) !== wiring(next.connections);

    // Cables come off while both of their modules still exist.
    if (rewire) connections.clear(voices);
    removed.forEach(({ id }) => {
      voices.forEach((voice) => voice.removeModule(id));
      sharedModules.get(id)?.dispose();
      sharedModules.delete(id);
    });
    added.forEach((module) => {
      this.createSharedModule(module, sharedModules);
      voices.forEach((voice) => voice.addModule(module));
    });
    next.modules.filter((m) => !added.includes(m)).forEach((module) => {
      const old = prevById.get(module.id)!;
      Object.entries(module.parameters).forEach(([paramId, value]) => {
        if (old.parameters[paramId] !== value) this.setLiveParameter(module.id, paramId, value);
      });
    });
    if (rewire) connections.updateConnections(voices, next.connections);
    else connections.updateAmounts(next.connections);
  }

  private setLiveParameter(moduleId: string, paramId: string, value: number): void {
    this.graph.current?.sharedModules.get(moduleId)?.setParam(paramId, value);
    this.graph.current?.voices.forEach((voice) => voice.setParameter(moduleId, paramId, value));
  }

  /** An arpeggiator with a cable plays its notes on one voice, which sounds as long as any key is held. */
  private get playsArpeggio(): boolean {
    return this.config.modules.some((m) => m.descriptorId === 'Arpeggiator'
      && Math.floor(m.parameters.pattern ?? 0) !== ARP_CHORD
      && this.config.connections.some((c) => c.source.moduleId === m.id));
  }

  /**
   * Trigger a note on (allocate voice and gate on)
   */
  triggerAttack(note: number, time: number = this.ctx.currentTime, velocity: number = 1): void {
    // The same note again retriggers its own voice; otherwise the free voice released longest ago; otherwise
    // steal the oldest held note.
    this.heldKeys.add(note);
    const { voices, sharedModules } = this.graph.wake();
    const arpeggioKey = this.playsArpeggio ? this.activeVoices.keys().next().value : undefined;
    const ownKey = arpeggioKey ?? note;
    let voice = this.activeVoices.get(ownKey);
    if (voice) {
      this.activeVoices.delete(ownKey);
    } else {
      voice = voices.filter((v) => !v.isActive).sort((a, b) => a.releasedAt - b.releasedAt)[0];
    }
    if (!voice) {
      const oldestNote = this.activeVoices.keys().next().value;
      if (oldestNote !== undefined) {
        voice = this.activeVoices.get(oldestNote);
        this.activeVoices.delete(oldestNote);
      }
    }

    if (voice) {
      voice.noteOn(note, time, velocity);
      this.activeVoices.set(note, voice);
    }
    const midi = noteToMidi(noteToFrequency(note));
    sharedModules.forEach((module) => module.gateOn?.(time, velocity, midi));
  }

  /**
   * Trigger a note off (gate off)
   */
  triggerRelease(note: number, time: number = this.ctx.currentTime): void {
    this.heldKeys.delete(note);
    const graph = this.graph.current;
    if (!graph) return;
    const released = !this.playsArpeggio ? [note] : this.heldKeys.size === 0 ? [...this.activeVoices.keys()] : [];
    released.forEach((key) => {
      this.activeVoices.get(key)?.noteOff(time);
      this.activeVoices.delete(key);
    });
    // Also for a key whose voice was stolen: a shared module follows the keys, not the voices.
    const midi = noteToMidi(noteToFrequency(note));
    graph.sharedModules.forEach((module) => module.gateOff?.(time, midi));
    this.graph.sleepAfter(Math.max(time, this.ctx.currentTime));
  }

  /**
   * Set a parameter value (format: "moduleId.paramId")
   */
  set(param: string, value: number): void {
    const [moduleId, paramId] = param.split('.');
    if (!moduleId || !paramId) {
      console.warn(`[ModularSynth] Invalid param format: ${param}`);
      return;
    }

    // Update config
    const module = this.config.modules.find((m) => m.id === moduleId);
    if (module) {
      module.parameters[paramId] = value;
    }

    this.setLiveParameter(moduleId, paramId, value);
    this.rest();
  }

  /**
   * Get a parameter value (format: "moduleId.paramId")
   */
  get(param: string): number {
    const [moduleId, paramId] = param.split('.');
    const module = this.config.modules.find((m) => m.id === moduleId);
    return module?.parameters[paramId] ?? 0;
  }

  /**
   * Get current patch configuration
   */
  getConfig(): ModularPatchConfig {
    return { ...this.config };
  }

  /**
   * Release all active voices (panic button, song stop, etc.)
   */
  releaseAll(): void {
    this.heldKeys.clear();
    for (const midiNote of this.activeVoices.keys()) {
      this.triggerRelease(midiNote);
    }
    this.graph.current?.sharedModules.forEach((module) => module.gateOff?.(this.ctx.currentTime));
    if (this.graph.current) this.graph.sleepAfter(this.ctx.currentTime);
  }

  /**
   * Cleanup all resources
   */
  dispose(): void {
    this.releaseAll();
    this.graph.dispose();
    this.output.disconnect();
  }
}
