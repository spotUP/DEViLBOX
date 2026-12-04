/**
 * Beat Slicer Types
 *
 * Data structures for automatic beat slicing, transient detection,
 * and slice management in the sample editor.
 */

/**
 * Represents a single slice of audio within a sample
 */
export interface BeatSlice {
  id: string;
  startFrame: number;      // Start position in sample frames
  endFrame: number;        // End position in sample frames
  startTime: number;       // Start position in seconds
  endTime: number;         // End position in seconds
  confidence: number;      // 0-1 detection confidence (for transient mode)
  label?: string;          // Optional label (e.g., "Kick", "Snare", "Hat")
  /** Hit type set by hand; break analysis uses it before its own guess. */
  hitClass?: SliceHitClass;
}

/** Drum class of a slice, as the break analysis names it. */
export type SliceHitClass = 'kick' | 'snare' | 'hat' | 'ghost';

/**
 * A slice with what the break analysis found: its drum class and its place on
 * the loop's 16-step grid. Computed at generate time, never stored.
 */
export interface AnnotatedBeatSlice extends BeatSlice {
  hitClass: SliceHitClass;
  bar: number;             // Bar of the loop the slice starts in (0-based)
  step: number;            // 16th step inside that bar (0-15)
  amp: number;             // Peak level of the slice (0-1)
}

/**
 * Loop-level result of the break analysis
 */
export interface BreakAnalysis {
  slices: AnnotatedBeatSlice[];
  bpm: number;             // Loop tempo: bars * 240 / duration
  bars: number;            // Bars in the loop: typed (eighth-bar steps) or detected (1, 2, 4, 8 or 16)
}

/**
 * Slice detection/creation mode
 */
export type SliceMode = 'transient' | 'grid' | 'manual';

/**
 * Configuration for beat slice detection and display
 */
export interface BeatSliceConfig {
  mode: SliceMode;
  sensitivity: number;           // 0-1, maps to threshold k (0.5-2.0) for transient detection
  minSliceMs: number;            // Minimum slice duration in milliseconds (default: 50ms)
  gridDivision: number;          // For grid mode: 4, 8, 16, 32
  snapToZeroCrossing: boolean;   // Snap slice points to nearest zero crossing
  /** Loop length in 4/4 bars typed by hand (eighth-bar steps: 0.875 = one 7/8 bar); unset = detected. */
  loopBars?: number;
  /** Most slices Detect makes, typed by hand; unset = automatic (the song's free sample slots). */
  maxSlices?: number;
}

/**
 * State for beat slicer UI and analysis
 */
export interface BeatSliceState {
  slices: BeatSlice[];
  selectedSliceId: string | null;
  isAnalyzing: boolean;
  config: BeatSliceConfig;
}

/**
 * Default configuration for beat slicer
 */
export const DEFAULT_BEAT_SLICE_CONFIG: BeatSliceConfig = {
  mode: 'transient',
  sensitivity: 0.65,          // Medium-high sensitivity
  minSliceMs: 50,             // 50ms minimum slice
  gridDivision: 16,           // 16th notes for grid mode
  snapToZeroCrossing: true,   // Reduce clicks at slice boundaries
};

/**
 * Default state for beat slicer
 */
export const DEFAULT_BEAT_SLICE_STATE: BeatSliceState = {
  slices: [],
  selectedSliceId: null,
  isAnalyzing: false,
  config: DEFAULT_BEAT_SLICE_CONFIG,
};

/**
 * Analysis result from the BeatSliceAnalyzer
 */
export interface TransientAnalysisResult {
  slices: BeatSlice[];
  spectralFlux: Float32Array;     // Raw spectral flux values for visualization
  threshold: Float32Array;        // Adaptive threshold values
  peaks: number[];                // Peak frame indices
}

/**
 * Grid analysis parameters
 */
export interface GridAnalysisParams {
  bpm: number;
  beatsPerBar: number;
  division: number;              // 4, 8, 16, 32
  sampleRate: number;
  totalFrames: number;
}

/**
 * Options for creating sliced instruments
 */
export interface SliceExportOptions {
  namePrefix: string;            // Prefix for new instrument names
  includeSourceName: boolean;    // Include original instrument name
  copyEffects: boolean;          // Copy effects chain to sliced instruments
  normalizeSlices: boolean;      // Normalize each slice's volume
  fadeInMs: number;              // Fade in duration (0 = no fade)
  fadeOutMs: number;             // Fade out duration (0 = no fade)
}

export const DEFAULT_SLICE_EXPORT_OPTIONS: SliceExportOptions = {
  namePrefix: 'Slice',
  includeSourceName: true,
  copyEffects: false,
  normalizeSlices: false,
  fadeInMs: 2,
  fadeOutMs: 5,
};

/** A sample's beat slicer state, saved with the sample: a Sampler's SampleConfig and a Furnace sample carry the same pair. */
export interface SampleSlicing {
  slices?: BeatSlice[];
  sliceConfig?: BeatSliceConfig;
}
