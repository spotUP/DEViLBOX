/**
 * TB-303 faceplate: the DB303 panel itself, bound to the instrument's `tb303` config.
 *
 * Owner 2026-12-20: "the hardware faceplate ui can be replaced by the much nicer 303 ui". The earlier drawn panel
 * (seven knobs, a Saw/Square pair and four mode buttons without a handler) wrote into `instrument.parameters`, which
 * the DB303 engine never reads. This one mounts the same TB303Controls the instrument editor mounts, so the popped-out
 * faceplate and the editor are one panel with one set of controls, and the active theme (Silver 303 included) paints it.
 */

import React, { useCallback } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig, TB303Config } from '@typedefs/instrument';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import { TB303Controls } from '../controls/TB303Controls';
import { applyTB303Preset } from '../controls/applyTB303Preset';

interface TB303HardwareProps {
  /** Unused: the DB303 engine reads `instrument.tb303`, not the flat parameter map. */
  parameters?: Record<string, number>;
  onParamChange?: (key: string, value: number) => void;
  instrumentId?: number;
}

/** The newest stored instrument, read at call time so two quick knob moves never merge into a stale config. */
const stored = (id: number | undefined): InstrumentConfig | undefined => useInstrumentStore.getState().instruments.find((i) => i.id === id);

export const TB303Hardware: React.FC<TB303HardwareProps> = ({ instrumentId }) => {
  const config = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.tb303);
  const synthType = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.synthType);

  const change = useCallback((updates: Partial<InstrumentConfig>) => {
    if (instrumentId !== undefined) useInstrumentStore.getState().updateInstrument(instrumentId, updates);
  }, [instrumentId]);
  const onChange = useCallback((updates: Partial<TB303Config>) => {
    change({ tb303: { ...(stored(instrumentId)?.tb303 ?? DEFAULT_TB303), ...updates } });
  }, [change, instrumentId]);
  const onPresetLoad = useCallback((preset: Partial<TB303Config>) => {
    const instrument = stored(instrumentId);
    if (instrument) void applyTB303Preset(instrument, preset as Record<string, unknown>, change);
  }, [change, instrumentId]);

  if (instrumentId === undefined || synthType === undefined) {
    return <div className="p-8 text-center text-[11px] text-text-muted">No instrument is bound to this panel.</div>;
  }
  return (
    <TB303Controls
      config={config ?? DEFAULT_TB303}
      onChange={onChange}
      onPresetLoad={onPresetLoad}
      showFilterCurve={false}
      showHeader={false}
      isJC303={true}
    />
  );
};
