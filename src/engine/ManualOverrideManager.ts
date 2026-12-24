/**
 * ManualOverrideManager - Tracks manual knob overrides for automation
 * A knob in the hand overrides the song; the song takes over again when the movement stops (owner, 2026-12-24).
 * A pointer says when it lets go (hold / release). A MIDI knob has no release: its override ends KNOB_REST_MS
 * after the last movement. The wheel and the pressure rest in a held position, so they keep one pattern.
 */
import { performanceRest } from '@/lib/automation/performanceLanes';

/** A MIDI knob that sent nothing for this long is not being turned. */
const KNOB_REST_MS = 400;

/** Any automation parameter name (NKS param id suffix) */
type ParameterName = string;

interface OverrideEntry {
  timestamp: number;
  value: number;
  /** A pointer has hold of the knob: no timeout. */
  held?: boolean;
  restMs: number;
}

type RecordCallback = (parameter: string, value: number, instrumentId?: number) => void;

/** A knob belongs to one instrument; the global ones (master, dub) have none. Lane names and column names share the last part. */
const overrideKeys = (parameter: string, instrumentId?: number): string[] => {
  const owner = instrumentId ?? 'global';
  const column = parameter.slice(parameter.indexOf('.') + 1);
  return column === parameter || column.includes('.') ? [`${owner}|${parameter}`] : [`${owner}|${parameter}`, `${owner}|${column}`];
};

class ManualOverrideManager {
  private overrides: Map<string, OverrideEntry> = new Map();
  private patternLengthMs: number = 4000; // Default 4 seconds (64 rows at 120 BPM)
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;
  private recordCallback: RecordCallback | null = null;

  constructor() {
    // Start cleanup interval
    this.startCleanup();
  }

  /**
   * Update the pattern timing info for timeout calculation
   */
  public updateTiming(bpm: number, patternLength: number): void {
    const beatsPerRow = 0.25; // 4 rows per beat
    const secondsPerRow = (60 / bpm) * beatsPerRow;
    this.patternLengthMs = secondsPerRow * patternLength * 1000;
  }

  /**
   * Register a manual override for a parameter
   * Called when user touches a knob
   */
  public setOverride(parameter: ParameterName, value: number, instrumentId?: number): void {
    this.touch(parameter, value, instrumentId);

    // Notify recording callback if set (for automation recording)
    if (this.recordCallback) {
      this.recordCallback(parameter, value, instrumentId);
    }
  }

  /** As setOverride, for a target that is not recorded from here. */
  public touch(parameter: ParameterName, value: number, instrumentId?: number): void {
    const restMs = performanceRest(parameter) === null ? KNOB_REST_MS : this.patternLengthMs;
    for (const key of overrideKeys(parameter, instrumentId)) {
      this.overrides.set(key, { timestamp: Date.now(), value, restMs, held: this.overrides.get(key)?.held });
    }
  }

  /** A pointer took the knob: the song stands down until release(), also while the hand rests. */
  public hold(parameter: ParameterName, instrumentId?: number): void {
    for (const key of overrideKeys(parameter, instrumentId)) {
      this.overrides.set(key, { timestamp: Date.now(), value: this.overrides.get(key)?.value ?? 0, restMs: KNOB_REST_MS, held: true });
    }
  }

  /** The pointer let go: the song takes over at once. */
  public release(parameter: ParameterName, instrumentId?: number): void {
    this.clearOverride(parameter, instrumentId);
  }

  /**
   * Set a callback that fires when a knob override happens (for automation recording)
   */
  public setRecordCallback(callback: RecordCallback | null): void {
    this.recordCallback = callback;
  }

  /**
   * Check if a parameter is currently overridden
   * Returns true if override is active (not expired)
   * `followsKnob`: an add or multiply lane moves with a turned knob, so only a pointer holding the knob stops it.
   */
  public isOverridden(parameter: ParameterName, instrumentId?: number, followsKnob = false): boolean {
    const key = overrideKeys(parameter, instrumentId)[0];
    const entry = this.overrides.get(key);
    if (!entry) return false;
    if (entry.held) return true;
    if (followsKnob) return false;

    const elapsed = Date.now() - entry.timestamp;
    if (elapsed > entry.restMs) {
      // Override expired, remove it
      this.overrides.delete(key);
      return false;
    }

    return true;
  }

  /**
   * Get the manual override value if active
   * Returns null if no active override
   */
  public getOverrideValue(parameter: ParameterName, instrumentId?: number): number | null {
    if (!this.isOverridden(parameter, instrumentId)) return null;
    return this.overrides.get(overrideKeys(parameter, instrumentId)[0])?.value ?? null;
  }

  /**
   * Clear override for a specific parameter
   */
  public clearOverride(parameter: ParameterName, instrumentId?: number): void {
    for (const key of overrideKeys(parameter, instrumentId)) this.overrides.delete(key);
  }

  /**
   * Clear all overrides
   */
  public clearAll(): void {
    this.overrides.clear();
  }

  /**
   * Get time remaining until override expires (for UI feedback)
   * Returns 0-1 where 1 is fully active, 0 is expired
   */
  public getOverrideStrength(parameter: ParameterName, instrumentId?: number): number {
    const entry = this.overrides.get(overrideKeys(parameter, instrumentId)[0]);
    if (!entry) return 0;

    const elapsed = Date.now() - entry.timestamp;
    if (entry.held) return 1;
    return Math.max(0, entry.restMs - elapsed) / entry.restMs;
  }

  /**
   * Start periodic cleanup of expired overrides
   */
  private startCleanup(): void {
    if (this.cleanupInterval) return;

    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      for (const [param, entry] of this.overrides.entries()) {
        if (!entry.held && now - entry.timestamp > entry.restMs) {
          this.overrides.delete(param);
        }
      }
    }, 1000);
  }

  /**
   * Stop cleanup interval (for testing/cleanup)
   */
  public destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }
}

// Singleton instance
let instance: ManualOverrideManager | null = null;

export const getManualOverrideManager = (): ManualOverrideManager => {
  if (!instance) {
    instance = new ManualOverrideManager();
  }
  return instance;
};

export type { ParameterName };
