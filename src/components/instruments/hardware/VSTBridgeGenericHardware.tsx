/**
 * VSTBridgeGenericHardware — SDL2/WASM hardware UI for VSTBridge synth plugins
 *
 * Renders a modern-styled parameterized control panel for VSTBridge synths:
 * Vital, Odin2, Surge, TonewheelOrgan, Melodica, Monique, Helm,
 * Sorcer, amsynth, OBXf, Open303
 *
 * Uses the same init buffer protocol as MAME Generic but with a wider canvas
 * (640x400) and darker, more modern visual style. Parameters are inferred
 * from the parameters prop (like BuzzGenericHardware).
 */

import React, { useRef, useEffect, useMemo, useCallback } from 'react';
import { SDLHardwareWrapper, type SDLModule } from './SDLHardwareWrapper';
import type { SynthType } from '@typedefs/instrument';
import { getSynthLayout } from '@/constants/synthLayouts';

/* ── Props ─────────────────────────────────────────────────────────────── */

interface VSTBridgeGenericHardwareProps {
  synthType: SynthType;
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

/* ── VSTBridge Synth Types ─────────────────────────────────────────────── */

const VSTBRIDGE_TYPES: SynthType[] = [
  'Vital' as SynthType,
  'Odin2' as SynthType,
  'Surge' as SynthType,
  'TonewheelOrgan' as SynthType,
  'Melodica' as SynthType,
  'Monique' as SynthType,
  'Helm' as SynthType,
  'Sorcer' as SynthType,
  'amsynth' as SynthType,
  'OBXf' as SynthType,
  'Open303' as SynthType,
  // Zynthian ports
  'MdaEPiano' as SynthType,
  'MdaJX10' as SynthType,
  'MdaDX10' as SynthType,
  'ToneAM' as SynthType,
  'RaffoSynth' as SynthType,
  'CalfMono' as SynthType,
  'SetBfree' as SynthType,
  'SynthV1' as SynthType,
  'TalNoizeMaker' as SynthType,
  'Aeolus' as SynthType,
  'FluidSynth' as SynthType,
  'Sfizz' as SynthType,
  'ZynAddSubFX' as SynthType,
];

/** Check if a synth type is a VSTBridge type */
export function isVSTBridgeType(synthType: SynthType): boolean {
  return VSTBRIDGE_TYPES.includes(synthType);
}

/* ── Synth Info (name + accent color) ──────────────────────────────────── */

const SYNTH_INFO: Record<string, { name: string; color: [number, number, number] }> = {
  Vital: { name: 'Vital', color: [0, 200, 255] },
  Odin2: { name: 'Odin2', color: [255, 140, 0] },
  Surge: { name: 'Surge XT', color: [100, 180, 255] },
  TonewheelOrgan: { name: 'Tonewheel Organ', color: [180, 120, 60] },
  Melodica: { name: 'Melodica', color: [255, 100, 100] },
  Monique: { name: 'Monique', color: [200, 50, 200] },
  Helm: { name: 'Helm', color: [50, 200, 50] },
  Sorcer: { name: 'Sorcer', color: [200, 200, 50] },
  amsynth: { name: 'amsynth', color: [100, 100, 255] },
  OBXf: { name: 'OB-Xf', color: [255, 200, 50] },
  Open303: { name: 'Open303', color: [255, 80, 0] },
  // Zynthian ports
  MdaEPiano: { name: 'MDA ePiano', color: [200, 160, 120] },
  MdaJX10: { name: 'MDA JX-10', color: [80, 140, 220] },
  MdaDX10: { name: 'MDA DX-10', color: [220, 120, 60] },
  AMSynth: { name: 'ToneAM', color: [100, 100, 255] },
  RaffoSynth: { name: 'Raffo Minimoog', color: [160, 100, 50] },
  CalfMono: { name: 'Calf Mono', color: [60, 180, 120] },
  SetBfree: { name: 'setBfree B3', color: [180, 120, 60] },
  SynthV1: { name: 'SynthV1', color: [140, 100, 200] },
  TalNoizeMaker: { name: 'TAL NoizeMaker', color: [40, 180, 200] },
  Aeolus: { name: 'Aeolus Organ', color: [200, 170, 80] },
  FluidSynth: { name: 'FluidSynth', color: [80, 160, 200] },
  Sfizz: { name: 'Sfizz', color: [120, 80, 200] },
  ZynAddSubFX: { name: 'ZynAddSubFX', color: [220, 60, 60] },
};

/* ── Buffer Builders ───────────────────────────────────────────────────── */

/** Config keys that name something else than what the engine does with them: the names of the other Zyn panels. */
const LABELS: Record<string, string> = {
  subNumHarmonics: 'Sub Filter Stages',
  reverbSize: 'Reverb Preset',
  chorusWet: 'Chorus Type',
  chorusRate: 'Chorus Preset',
  distortionWet: 'Distortion Type',
  distortionDrive: 'Distortion Preset',
};

/** Range and step of every control in the synth's panel layout. A key without one is a 0..1 knob. */
function controlRanges(synthType: string): Map<string, { min: number; max: number; step: number }> {
  const layout = getSynthLayout(synthType);
  const sections = [...(layout?.sections ?? []), ...(layout?.tabs?.flatMap((t) => t.sections) ?? [])];
  const ranges = new Map<string, { min: number; max: number; step: number }>();
  for (const c of sections.flatMap((s) => s.controls)) {
    if (c.type === 'knob') ranges.set(c.key, { min: c.min ?? 0, max: c.max ?? 1, step: c.step ?? 0 });
    else if (c.type === 'slider') ranges.set(c.key, { min: c.min ?? 0, max: c.max ?? 1, step: 0 });
    else if (c.type === 'toggle') ranges.set(c.key, { min: 0, max: 1, step: 1 });
    else if (c.type === 'select') {
      const values = c.options.map((o) => Number(o.value));
      if (values.length < 2 || values.some(Number.isNaN)) continue;
      const min = Math.min(...values);
      const max = Math.max(...values);
      ranges.set(c.key, { min, max, step: (max - min) / (values.length - 1) });
    }
  }
  return ranges;
}

/**
 * Build init buffer from parameter keys + current values.
 * Same binary protocol as MAME Generic init buffer.
 * All parameters are treated as knobs by default (type 0).
 */
export function buildInitBuffer(
  synthType: string,
  parameters: Record<string, number>,
): Uint8Array {
  const info = SYNTH_INFO[synthType] ?? { name: synthType, color: [68, 187, 187] };
  const paramKeys = Object.keys(parameters);
  const ranges = controlRanges(synthType);

  /* Estimate buffer size (generous upper bound) */
  const bufSize = 256 + paramKeys.length * 128;
  const buf = new Uint8Array(bufSize);
  let pos = 0;

  /* param_count */
  buf[pos++] = paramKeys.length;

  /* accent_color_rgb */
  buf[pos++] = info.color[0];
  buf[pos++] = info.color[1];
  buf[pos++] = info.color[2];

  /* synth name */
  const nameBytes = new TextEncoder().encode(info.name);
  buf[pos++] = nameBytes.length;
  buf.set(nameBytes, pos);
  pos += nameBytes.length;

  /* subtitle (empty — VSTBridge module ignores it, but protocol requires it) */
  buf[pos++] = 0;

  /* Per-parameter metadata */
  for (const key of paramKeys) {
    const val = parameters[key] ?? 0;

    /* Type: 0 = knob (all params are knobs by default) */
    buf[pos++] = 0;

    /* Label: format key name (camelCase/snake_case -> Title Case) */
    const label = LABELS[key] ?? key
      .replace(/_/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .slice(0, 31); /* the module's label buffer */
    const labelBytes = new TextEncoder().encode(label);
    buf[pos++] = labelBytes.length;
    buf.set(labelBytes, pos);
    pos += labelBytes.length;

    /* Group: 'Parameters' */
    const group = 'Parameters';
    const groupBytes = new TextEncoder().encode(group);
    buf[pos++] = groupBytes.length;
    buf.set(groupBytes, pos);
    pos += groupBytes.length;

    /* min, max, step, value (float32 LE) */
    const dv = new DataView(buf.buffer, buf.byteOffset + pos, 16);
    const range = ranges.get(key) ?? { min: 0, max: 1, step: 0.01 };
    dv.setFloat32(0, range.min, true);
    dv.setFloat32(4, range.max, true);
    dv.setFloat32(8, range.step, true);
    dv.setFloat32(12, val, true);  /* value */
    pos += 16;

    /* option_count = 0 (knobs have no options) */
    buf[pos++] = 0;
  }

  return buf.slice(0, pos);
}

/** Serialize current parameter values to config buffer (float32 LE array) */
function buildConfigBuffer(parameters: Record<string, number>): Uint8Array {
  const keys = Object.keys(parameters);
  const buf = new Uint8Array(keys.length * 4);
  const dv = new DataView(buf.buffer);
  for (let i = 0; i < keys.length; i++) {
    dv.setFloat32(i * 4, parameters[keys[i]] ?? 0, true);
  }
  return buf;
}

/* ── Component ─────────────────────────────────────────────────────────── */

export const VSTBridgeGenericHardware: React.FC<VSTBridgeGenericHardwareProps> = ({
  synthType,
  parameters,
  onParamChange,
}) => {
  /* configRef pattern per CLAUDE.md — prevents stale state in callbacks */
  const parametersRef = useRef(parameters);
  useEffect(() => { parametersRef.current = parameters; }, [parameters]);

  const onChangeRef = useRef(onParamChange);
  useEffect(() => { onChangeRef.current = onParamChange; }, [onParamChange]);

  const initBuffer = useMemo(
    () => buildInitBuffer(synthType, parameters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [synthType], /* Only rebuild init buffer when synth type changes, not on every param change */
  );

  const configBuffer = useMemo(
    () => buildConfigBuffer(parameters),
    [parameters],
  );

  const handleModuleReady = useCallback((mod: SDLModule) => {
    mod.onParamChange = (paramIndex: number, value: number) => {
      const keys = Object.keys(parametersRef.current);
      if (paramIndex >= 0 && paramIndex < keys.length) {
        onChangeRef.current(keys[paramIndex], value);
      }
    };
  }, []); /* Stable — uses refs internally */

  return (
    <SDLHardwareWrapper
      moduleUrl="/vstbridge/VSTBridgeGeneric.js"
      factoryName="createVSTBridgeGeneric"
      canvasWidth={640}
      canvasHeight={400}
      initFn="_vstbridge_generic_init_with_data"
      startFn="_vstbridge_generic_start"
      shutdownFn="_vstbridge_generic_shutdown"
      loadConfigFn="_vstbridge_generic_load_config"
      configBuffer={configBuffer}
      initBuffer={initBuffer}
      initWithDataFn="_vstbridge_generic_init_with_data"
      onModuleReady={handleModuleReady}
    />
  );
};
