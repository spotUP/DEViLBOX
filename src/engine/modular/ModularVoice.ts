/**
 * ModularVoice - Per-voice module graph
 *
 * Each voice has its own instances of per-voice modules (VCO, VCF, VCA, ADSR).
 * Shared modules (LFO, Noise) are instantiated once and shared across voices.
 */

import type { ModularModuleInstance, ModuleInstance } from '../../types/modular';
import { ModuleRegistry } from './ModuleRegistry';
import { noteToFrequency, noteToMidi } from '../../utils/audio-context';

export class ModularVoice {
  /** True while a key holds the voice (note on, no note off yet). */
  isActive = false;
  /** Context time of the last note off; a free voice released longest ago is reused first. */
  releasedAt = -Infinity;
  private ctx: AudioContext;
  private modules = new Map<string, ModuleInstance>();
  private sharedModules: Map<string, any>; // Reference to shared modules
  private voiceOutput: GainNode;
  private _currentNote: number | null = null; // Tracked for future use (e.g., pitch bend)

  constructor(
    ctx: AudioContext,
    moduleConfigs: ModularModuleInstance[],
    masterOutput: GainNode,
    sharedModules: Map<string, any> = new Map()
  ) {
    this.ctx = ctx;
    this.voiceOutput = ctx.createGain();
    this.voiceOutput.connect(masterOutput);
    this.sharedModules = sharedModules;

    // Create per-voice module instances
    moduleConfigs.forEach((config) => {
      this.createModule(config);
    });
  }

  /**
   * Create a module instance from config
   */
  private createModule(config: ModularModuleInstance): void {
    const descriptor = ModuleRegistry.get(config.descriptorId);
    if (!descriptor) {
      console.warn(`[ModularVoice] Unknown module descriptor: ${config.descriptorId}`);
      return;
    }

    // Only create per-voice modules in each voice
    // Shared modules are created once by the graph builder
    if (descriptor.voiceMode === 'per-voice') {
      const instance = descriptor.create(this.ctx);

      // Apply stored parameters
      Object.entries(config.parameters).forEach(([paramId, value]) => {
        instance.setParam(paramId, value);
      });

      this.modules.set(config.id, instance);

      // Auto-connect Output module to voice output
      if (descriptor.id === 'Output') {
        const outputPort = instance.ports.get('output');
        if (outputPort?.node) {
          outputPort.node.connect(this.voiceOutput);
        }
      }
    }
  }

  /**
   * Trigger note on
   */
  noteOn(note: number, time: number, velocity: number): void {
    this.isActive = true;
    this._currentNote = note;

    const frequency = noteToFrequency(note);

    // Trigger modules (gates, frequencies, etc.)
    this.modules.forEach((module) => {
      const descriptor = ModuleRegistry.get(module.descriptorId);

      // Gate on for envelope modules
      if (module.gateOn) {
        module.gateOn(time, velocity, noteToMidi(frequency));
      }

      // Set pitch for oscillator modules
      // (Pitch is typically controlled via CV, but for now we set frequency directly)
      if (descriptor?.category === 'source' && module.setParam) {
        module.setParam('frequency', frequency);
      }
    });
  }

  /**
   * Trigger note off
   */
  noteOff(time: number): void {
    this.modules.forEach((module) => {
      if (module.gateOff) {
        module.gateOff(time);
      }
    });

    // Free for the next note at once: a released voice may still ring out, and the allocator reuses the one
    // released longest ago first. (A fixed 2 s busy timer here dropped every note played within 2 s of the last
    // release on a one-voice patch.)
    this.isActive = false;
    this._currentNote = null;
    this.releasedAt = time;
  }

  /**
   * Set parameter on a module
   */
  setParameter(moduleId: string, paramId: string, value: number): void {
    const module = this.modules.get(moduleId);
    if (module) {
      module.setParam(paramId, value);
    }
  }

  /**
   * Add a module to this voice
   */
  addModule(config: ModularModuleInstance): void {
    this.createModule(config);
  }

  /**
   * Remove a module from this voice
   */
  removeModule(moduleId: string): void {
    const module = this.modules.get(moduleId);
    if (module) {
      module.dispose();
      this.modules.delete(moduleId);
    }
  }

  /**
   * Get module instance by ID (checks both per-voice and shared modules)
   */
  getModule(moduleId: string): ModuleInstance | undefined {
    // Check per-voice modules first
    const perVoiceModule = this.modules.get(moduleId);
    if (perVoiceModule) {
      return perVoiceModule;
    }

    // Check shared modules
    return this.sharedModules.get(moduleId);
  }

  /**
   * Get voice output node
   */
  getOutput(): GainNode {
    return this.voiceOutput;
  }

  /**
   * Get current note (for pitch bend, vibrato, etc.)
   */
  getCurrentNote(): number | null {
    return this._currentNote;
  }

  /**
   * Cleanup all modules
   */
  dispose(): void {
    this.modules.forEach((module) => module.dispose());
    this.modules.clear();
    this.voiceOutput.disconnect();
  }
}
