/**
 * EffectRegistry - Central registry for all effect descriptors
 *
 * Mirrors SynthRegistry exactly. Replaces InstrumentFactory's createEffect() switch
 * and getDefaultEffectParameters() switch with descriptor lookups.
 * Supports eager and lazy loading of effect descriptors.
 */

import type { EffectDescriptor } from './EffectDescriptor';
import type { EffectPreset } from '@typedefs/instrument';
import { EXTRA_EFFECT_PRESETS } from './effects/extraEffectPresets';

export class EffectRegistry {
  private static descriptors = new Map<string, EffectDescriptor>();
  private static lazyLoaders = new Map<string, () => Promise<void>>();
  private static loadingPromises = new Map<string, Promise<void>>();

  /**
   * Register one or more effect descriptors (eager registration).
   */
  static register(desc: EffectDescriptor | EffectDescriptor[]): void {
    const descriptors = Array.isArray(desc) ? desc : [desc];
    for (const d of descriptors) {
      const extra = EXTRA_EFFECT_PRESETS[d.id];
      if (!extra) { this.descriptors.set(d.id, d); continue; }
      // Append the shared preset bank; skip names already present so re-registration stays idempotent.
      const own = d.presets ?? [];
      const names = new Set(own.map((pr) => pr.name));
      this.descriptors.set(d.id, { ...d, presets: [...own, ...extra.filter((pr) => !names.has(pr.name))] });
    }
  }

  /**
   * Register a lazy loader for a set of effect IDs.
   * The loader function is called on first `ensure(id)` and should call `register()` internally.
   */
  static registerLazy(ids: string[], loader: () => Promise<void>): void {
    for (const id of ids) {
      this.lazyLoaders.set(id, loader);
    }
  }

  /**
   * Get a descriptor if already registered (does NOT trigger lazy loading).
   */
  static get(id: string): EffectDescriptor | undefined {
    return this.descriptors.get(id);
  }

  /**
   * Ensure a descriptor is loaded — triggers lazy loading if needed.
   * Returns the descriptor or undefined if the id is unknown.
   */
  static async ensure(id: string): Promise<EffectDescriptor | undefined> {
    // Already registered
    const existing = this.descriptors.get(id);
    if (existing) return existing;

    // Check for lazy loader
    const loader = this.lazyLoaders.get(id);
    if (!loader) return undefined;

    // Deduplicate concurrent loads of the same loader
    let promise = this.loadingPromises.get(id);
    if (!promise) {
      promise = loader().then(() => {
        // Clean up all IDs that share this loader
        for (const [lid, ldr] of this.lazyLoaders.entries()) {
          if (ldr === loader) {
            this.lazyLoaders.delete(lid);
            this.loadingPromises.delete(lid);
          }
        }
      }).catch((err: unknown) => {
        // Forget a failed load, so adding the effect again loads it again.
        for (const [lid, ldr] of this.lazyLoaders.entries()) {
          if (ldr === loader) this.loadingPromises.delete(lid);
        }
        throw err;
      });
      // Mark all IDs that share this loader as loading
      for (const [lid, ldr] of this.lazyLoaders.entries()) {
        if (ldr === loader) {
          this.loadingPromises.set(lid, promise);
        }
      }
    }

    await promise;
    return this.descriptors.get(id);
  }

  /**
   * Get all registered descriptors (does NOT trigger lazy loading).
   */
  static getAll(): EffectDescriptor[] {
    return Array.from(this.descriptors.values());
  }

  /**
   * Check if a descriptor is registered (does NOT trigger lazy loading).
   */
  static has(id: string): boolean {
    return this.descriptors.has(id);
  }

  /**
   * Check if a descriptor is registered or has a lazy loader.
   */
  static knows(id: string): boolean {
    return this.descriptors.has(id) || this.lazyLoaders.has(id);
  }

  /**
   * Get all known effect IDs (registered + lazy).
   */
  static getAllIds(): string[] {
    const ids = new Set<string>();
    for (const id of this.descriptors.keys()) ids.add(id);
    for (const id of this.lazyLoaders.keys()) ids.add(id);
    return Array.from(ids);
  }

  /**
   * Get all registered descriptors in a specific group (does NOT trigger lazy loading).
   */
  static getByGroup(group: string): EffectDescriptor[] {
    return this.getAll().filter(d => d.group === group);
  }

  /**
   * Get all registered descriptors in a specific category (does NOT trigger lazy loading).
   */
  static getByCategory(category: string): EffectDescriptor[] {
    return this.getAll().filter(d => d.category === category);
  }

  /**
   * Get factory presets for an effect type (does NOT trigger lazy loading).
   * Returns an empty array if the type is unknown or has no presets.
   */
  static getPresets(type: string): EffectPreset[] {
    const desc = EffectRegistry.get(type);
    // Effects built only in EffectFactory (no descriptor) still get their shared preset bank.
    return desc ? desc.presets ?? [] : EXTRA_EFFECT_PRESETS[type] ?? [];
  }

  static getDefaultParameters(type: string): Record<string, number | string> {
    const desc = EffectRegistry.get(type);
    return desc?.getDefaultParameters?.() ?? {};
  }
}
