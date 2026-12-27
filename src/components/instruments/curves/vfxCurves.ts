/**
 * The plot of the VFX effect section: what the chosen effect, with the stored settings, does to one click.
 * Nothing here is a model. The effects are ES5510 programs out of the user's firmware whose units are not read, so the
 * line is measured: a second chip in the wasm (VfxEffects::impulse, src/engine/chips/mame/vfx_effects.h) loads the
 * effect, takes one full scale sample on the input the voices go to, and its output level over time is drawn.
 * No modulation source is fed during the measurement (no key is down).
 */
import type { CurveSeries } from '@/types/synthPanel';
import { MAMEEngine } from '@/engine/MAMEEngine';
import { loadVFXFirmware } from '@engine/mame/MAMEROMLoader';
import { VFX_CHIP_RATE } from '@/engine/vfx/VFXSynth';
import { vfxSettingByte, type VFXEffect } from '@/engine/vfx/vfxEffectTable';
import type { ResolvedCurve } from './CurveCanvas';

export const VFX_PLOT_POINTS = 240;
/** 248 chip samples a point: 240 points = 2.0 seconds. */
export const VFX_PLOT_FRAMES_PER_POINT = 248;
export const VFX_PLOT_SECONDS = (VFX_PLOT_POINTS * VFX_PLOT_FRAMES_PER_POINT) / VFX_CHIP_RATE;
/** Below the chip's 16-bit output there is nothing to show. */
const FLOOR_DB = -96;
const INPUT_NAMES = ['Dry', 'FX1', 'FX2'];

/** Measures on the chip: panel number, 10 setting bytes, input pair (0 Dry, 1 FX1, 2 FX2) in; levels 0..1 out, null = no answer. */
export type VFXImpulseMeasure = (panelNumber: number, settings: Uint8Array, bus: number) => Promise<Float32Array | null> | Float32Array | null;

/** The 10 setting bytes the chip gets for the stored knobs (`units[i]` = fxN; undefined = the firmware default). */
export const vfxSettingBytes = (effect: VFXEffect, units: ReadonlyArray<number | undefined>): Uint8Array =>
  Uint8Array.from({ length: 10 }, (_, setting) => vfxSettingByte(effect, setting, units));

/** Stored Voice Output (0 Dry, 0.5 FX1, 1 FX2) to the chip's input pair. */
export const vfxInputPair = (output: number): number => Math.round(Math.max(0, Math.min(1, output)) * 2);

/** The running engine's chip. Before any VFX voice has handed the firmware over, this does it once. */
export const measureOnChip: VFXImpulseMeasure = async (panelNumber, settings, bus) => {
  const engine = MAMEEngine.getInstance();
  const measure = () => engine.vfxEffectImpulse(panelNumber, settings, bus, VFX_PLOT_POINTS, VFX_PLOT_FRAMES_PER_POINT, VFX_CHIP_RATE);
  const levels = measure();
  if (levels) return levels;
  await engine.init();
  const firmware = await loadVFXFirmware();
  return firmware && engine.vfxSetFirmware(firmware.high, firmware.low) ? measure() : null;
};

export interface VFXImpulsePlot {
  curve: ResolvedCurve;
  series: CurveSeries[];
  readout: string;
}

/** Measured levels (0..1 per point) to a line in dB over seconds. */
export function vfxImpulsePlot(levels: Float32Array, bus: number): VFXImpulsePlot {
  const seconds = (levels.length * VFX_PLOT_FRAMES_PER_POINT) / VFX_CHIP_RATE;
  const db = Array.from(levels, (level) => Math.max(FLOOR_DB, 20 * Math.log10(Math.max(level, 1e-9))));
  const top = Math.max(...db);
  // the last point still 60 dB or less under the highest: how long the effect is heard
  const last = db.reduce((at, value, i) => (value > top - 60 && value > FLOOR_DB ? i : at), -1);
  return {
    curve: {
      label: 'Effect answer to one click', height: 84, xDomain: [0, seconds], yDomain: [FLOOR_DB, 0], xUnit: 's', yUnit: 'dB',
      series: () => [],
    },
    series: [{ points: db.map((value, i) => [(i * seconds) / levels.length, value] as const), fill: true }],
    readout: top <= FLOOR_DB
      ? `Measured on the chip: one click into ${INPUT_NAMES[bus]}, no output`
      : `Measured on the chip: one click into ${INPUT_NAMES[bus]}, highest ${top.toFixed(1)} dB, within 60 dB for ${(((last + 1) * seconds) / levels.length).toFixed(2)} s`,
  };
}
