/**
 * AmigaHybridFreezeControls.tsx - freeze of a subtractive Amiga Hybrid instrument: the player renders it into memory when
 * the song loads, so its voices cost less while the song plays. Control list: thoughts/spot/softsynth-freeze/CONTROLS.md.
 */
import React, { useMemo } from 'react';
import {
  HYBRID_FREEZE_PARAMS, hybridFreezeMemory, hybridFreezeStart, hybridFreezeText, type AmigaHybridConfig, type HybridFreezeParam, type HybridFrozen,
} from '@/engine/amigahybrid/amigaHybridParams';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { ParamSection } from '../shared/ParamSection';
import { useHybridInstrumentId } from './AmigaHybridSampleControls';

const sizeText = (bytes: number): string => (bytes < 1e6 ? `${Math.round(bytes / 1000)} kilobytes` : `${(bytes / 1e6).toFixed(1)} megabytes`);

export const AmigaHybridFreezeControls: React.FC<{
  config: AmigaHybridConfig;
  onSet: (def: HybridFreezeParam, value: number, start: HybridFrozen) => void;
}> = ({ config, onSet }) => {
  const id = useHybridInstrumentId(config);
  const file = useFormatStore((s) => s.amigaHybridFileData);
  const patterns = useTrackerStore((s) => s.patterns);
  const order = useTrackerStore((s) => s.patternOrder);
  // The knobs are not known to the song until one of them, or the switch, is used: until then they show where they start.
  const start = useMemo(() => hybridFreezeStart(file ? patterns : [], order, id), [file, patterns, order, id]);

  const on = config.kind === 3;
  const frozen = config.frozen ?? start;
  const header = file ? new DataView(file) : null; // samples per block at 0x0A, four channels in bit 0 of 0x06
  const { renderings, bytes } = hybridFreezeMemory(
    config.params, frozen, header?.getUint16(0x0a) ?? (config.period === 161 ? 440 : 572), !!header && (header.getUint16(6) & 1) === 1);

  return (
    <ParamSection title="Freeze">
      <div className="flex flex-wrap items-end gap-3">
        {HYBRID_FREEZE_PARAMS.map((def) => (def.field ? (
          <Knob
            key={def.key}
            value={frozen[def.field]}
            min={def.field === 'highest' ? frozen.lowest : def.min}
            max={def.max}
            step={1}
            defaultValue={start[def.field]}
            onChange={(v) => onSet(def, v, start)}
            label={def.label}
            paramKey={`amigaHybrid.${def.key}`}
            formatValue={(v) => hybridFreezeText(def, v)}
          />
        ) : <Toggle key={def.key} label={def.label} value={on} onChange={(v) => onSet(def, v ? 1 : 0, start)} />))}
      </div>
      <p className="text-[11px] text-text-secondary">
        {on ? 'Takes' : 'Would take'} {sizeText(bytes)} of memory: {renderings} {renderings === 1 ? 'rendering' : 'renderings'} of {hybridFreezeText(HYBRID_FREEZE_PARAMS[1], frozen.length)}. The song is silent while it loads.
      </p>
      <p className="text-[11px] text-text-muted">
        Frozen, only Volume, Pan, Effect Sends, Amplitude Envelope and Glide Time change without a new load. Any other change loads the song again when the knob rests. An instrument that does not fit in memory plays live.
      </p>
    </ParamSection>
  );
};
