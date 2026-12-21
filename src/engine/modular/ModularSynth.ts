/**
 * ModularSynth - Polyphonic modular synthesis engine
 *
 * Runtime engine that manages voice allocation, module instances, and connections.
 * Implements DevilboxSynth interface for integration with the synthesis framework.
 */

import type { DevilboxSynth } from '../../types/synth';
import type { ModularPatchConfig, ModularModuleInstance, ModularConnection, ModuleInstance } from '../../types/modular';
import { ModularVoice } from './ModularVoice';
import { ModularConnectionManager } from './ModularConnectionManager';
import { cableKey } from './ModularGraphBuilder';
import { ModuleRegistry } from './ModuleRegistry';
import { getDevilboxAudioContext, noteToFrequency, noteToMidi } from '../../utils/audio-context';
import { registerBuiltInModules } from './modules';
import { ARP_CHORD } from './modules/ArpeggiatorModule';

export class ModularSynth implements DevilboxSynth {
  readonly name = 'ModularSynth';
  output: GainNode;
  private ctx: AudioContext;
  private voices: ModularVoice[] = [];
  private activeVoices = new Map<number, ModularVoice>(); // noteNumber → voice
  private heldKeys = new Set<number>(); // also the keys that have no voice of their own
  private config: ModularPatchConfig;
  private connectionManager: ModularConnectionManager;
  private sharedModules = new Map<string, ModuleInstance>(); // Shared module instances

  constructor(config: ModularPatchConfig) {
    this.ctx = getDevilboxAudioContext();
    this.output = this.ctx.createGain();
    this.config = structuredClone(config); // the store's object is frozen and not ours to write
    this.connectionManager = new ModularConnectionManager();

    // Ensure built-in modules are registered
    registerBuiltInModules();

    // Initialize voices
    this.initializeVoices();
  }

  /**
   * Initialize voice pool based on polyphony setting
   */
  private initializeVoices(): void {
    const polyphony = this.config.polyphony || 1;
    this.voices = [];

    // Create shared modules once (Noise, LFO, etc.)
    this.disposeSharedModules();
    this.config.modules.forEach((config) => this.createSharedModule(config));

    // Create voices
    for (let i = 0; i < polyphony; i++) {
      const voice = new ModularVoice(this.ctx, this.config.modules, this.output, this.sharedModules);
      this.voices.push(voice);
    }

    // Build connections
    if (this.config.connections.length > 0) {
      this.connectionManager.updateConnections(
        this.voices,
        this.config.connections
      );
    }
  }

  /** Create a module that all voices share (Noise, LFO, ...); per-voice modules are left to the voices. */
  private createSharedModule(config: ModularModuleInstance): void {
    const descriptor = ModuleRegistry.get(config.descriptorId);
    if (descriptor?.voiceMode !== 'shared') return;
    const instance = descriptor.create(this.ctx);
    Object.entries(config.parameters).forEach(([paramId, value]) => {
      instance.setParam(paramId, value);
    });
    this.sharedModules.set(config.id, instance);
  }

  private disposeSharedModules(): void {
    this.sharedModules.forEach((module) => module.dispose());
    this.sharedModules.clear();
  }

  /**
   * Bring the live graph to an edited patch. Only what changed is touched, so held notes keep sounding.
   */
  applyConfig(patch: ModularPatchConfig): void {
    const prev = this.config;
    const next = structuredClone(patch);
    this.config = next;

    if ((next.polyphony || 1) !== (prev.polyphony || 1)) {
      this.voices.forEach((v) => v.dispose());
      this.activeVoices.clear();
      this.heldKeys.clear();
      this.initializeVoices();
      return;
    }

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
    const wiring = (connections: ModularConnection[]): string => connections.map(cableKey).sort().join();
    const rewire = removed.length > 0 || added.length > 0 || wiring(prev.connections) !== wiring(next.connections);

    // Cables come off while both of their modules still exist.
    if (rewire) this.connectionManager.clear(this.voices);
    removed.forEach(({ id }) => {
      this.voices.forEach((voice) => voice.removeModule(id));
      this.sharedModules.get(id)?.dispose();
      this.sharedModules.delete(id);
    });
    added.forEach((module) => {
      this.createSharedModule(module);
      this.voices.forEach((voice) => voice.addModule(module));
    });
    next.modules.filter((m) => !added.includes(m)).forEach((module) => {
      const old = prevById.get(module.id)!;
      Object.entries(module.parameters).forEach(([paramId, value]) => {
        if (old.parameters[paramId] !== value) this.setLiveParameter(module.id, paramId, value);
      });
    });
    if (rewire) this.connectionManager.updateConnections(this.voices, next.connections);
    else this.connectionManager.updateAmounts(next.connections);
  }

  private setLiveParameter(moduleId: string, paramId: string, value: number): void {
    this.sharedModules.get(moduleId)?.setParam(paramId, value);
    this.voices.forEach((voice) => voice.setParameter(moduleId, paramId, value));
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
    const arpeggioKey = this.playsArpeggio ? this.activeVoices.keys().next().value : undefined;
    const ownKey = arpeggioKey ?? note;
    let voice = this.activeVoices.get(ownKey);
    if (voice) {
      this.activeVoices.delete(ownKey);
    } else {
      voice = this.voices.filter((v) => !v.isActive).sort((a, b) => a.releasedAt - b.releasedAt)[0];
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
    this.sharedModules.forEach((module) => module.gateOn?.(time, velocity, midi));
  }

  /**
   * Trigger a note off (gate off)
   */
  triggerRelease(note: number, time: number = this.ctx.currentTime): void {
    this.heldKeys.delete(note);
    const released = !this.playsArpeggio ? [note] : this.heldKeys.size === 0 ? [...this.activeVoices.keys()] : [];
    released.forEach((key) => {
      this.activeVoices.get(key)?.noteOff(time);
      this.activeVoices.delete(key);
    });
    // Also for a key whose voice was stolen: a shared module follows the keys, not the voices.
    const midi = noteToMidi(noteToFrequency(note));
    this.sharedModules.forEach((module) => module.gateOff?.(time, midi));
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
    this.sharedModules.forEach((module) => module.gateOff?.(this.ctx.currentTime));
  }

  /**
   * Cleanup all resources
   */
  dispose(): void {
    this.releaseAll();
    this.voices.forEach((voice) => voice.dispose());
    this.voices = [];
    this.disposeSharedModules();
    this.activeVoices.clear();
    this.output.disconnect();
  }
}
