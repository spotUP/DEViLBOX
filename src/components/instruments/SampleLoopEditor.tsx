/**
 * SampleLoopEditor - Loop controls extracted from SampleEditor.
 *
 * Renders the loop enable checkbox, forward/pingpong type selector,
 * auto-find, Fit Loop (best seam near the current points) and Crossfade Loop
 * (blend into the loop tail; length on the knob). Start/end are edited on the waveform.
 */

import { Toggle } from '@components/controls/Toggle';
import { loopRegionOnEnable } from '@/utils/audio/sampleLoopView';
import { Knob } from '@components/controls/Knob';
import React, { useState } from 'react';
import { Repeat } from 'lucide-react';
import type { LoopType } from '../../hooks/useSampleEditorState';

import { Button } from '../ui/Button';
interface SampleLoopEditorProps {
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  loopType: LoopType;
  updateParam: (key: string, value: string | number | boolean | null) => void;
  updateParams: (updates: Record<string, unknown>) => void;
  doFindLoop: () => void;
  doSnapLoopToZero: () => void;
  doFitLoop: () => void;
  doCrossfadeLoop: (ms: number) => void;
  /** Crossfade length that fits the current loop; the knob shows it until it is turned. */
  autoCrossfadeMs: number;
  /** The sample is not decoded yet: a loop region has no length to sit on. */
  disabled?: boolean;
}

const LOOP_ACTION_CLASS = 'px-2 py-0.5 rounded text-[10px] font-mono text-accent-primary bg-accent-primary/10 border border-accent-primary/20 hover:bg-accent-primary/20 transition-colors';

export const SampleLoopEditor: React.FC<SampleLoopEditorProps> = ({
  loopEnabled, loopStart, loopEnd, loopType, updateParam, updateParams, doFindLoop, doSnapLoopToZero, doFitLoop, doCrossfadeLoop, autoCrossfadeMs, disabled,
}) => {
  // null = follow the loop size; a knob turn sets a fixed length.
  const [crossfadeOverride, setCrossfadeMs] = useState<number | null>(null);
  const crossfadeMs = crossfadeOverride ?? autoCrossfadeMs;
  return (
  <div>
    <div className="flex items-center gap-3 mb-2 flex-wrap">
      <label className="flex items-center gap-2 cursor-pointer">
        <Toggle label="Loop" value={loopEnabled} disabled={disabled} onChange={(v) => {
            const enabled = v;
            // When enabling the loop, if the loop region is still at the
            // defaults (0..1), set it to a visible region (25%..75%) so
            // the loop handles are obvious and draggable instead of being
            // hidden behind the start/end handles at the canvas corners.
            const region = loopRegionOnEnable(loopStart, loopEnd);
            if (enabled && (region.loopStart !== loopStart || region.loopEnd !== loopEnd)) {
              updateParams({ ...region, loopEnabled: true });
            } else {
              updateParam('loopEnabled', enabled);
            }
          }} size="sm" hideLabel />
        <Repeat size={14} className="text-accent-primary" />
        <span className="font-mono text-text-secondary text-xs">LOOP</span>
      </label>

      {loopEnabled && (
        <>
          <div className="flex items-center gap-0.5 bg-dark-bgSecondary rounded border border-dark-border p-0.5 ml-2">
            <Button variant="default" size="sm"
              onClick={() => updateParam('loopType', 'forward')}
              className={
                'px-2 py-0.5 rounded text-[10px] font-mono transition-colors ' +
                (loopType === 'forward' || !loopType ? 'bg-accent-primary/30 text-accent-primary' : 'text-text-muted hover:bg-dark-bgHover')
              }
              title="Forward loop"
            >{'\u2192'}</Button>
            <Button variant="default" size="sm"
              onClick={() => updateParam('loopType', 'pingpong')}
              className={
                'px-2 py-0.5 rounded text-[10px] font-mono transition-colors ' +
                (loopType === 'pingpong' ? 'bg-accent-primary/30 text-accent-primary' : 'text-text-muted hover:bg-dark-bgHover')
              }
              title="Ping-pong loop"
            >{'\u2194'}</Button>
          </div>
          <Button variant="ghost" size="sm" data-ui="button"
            onClick={doSnapLoopToZero}
            className="px-2 py-0.5 rounded text-[10px] font-mono text-accent-primary bg-accent-primary/10 border border-accent-primary/20 hover:bg-accent-primary/20 transition-colors ml-auto"
            title="Snap loop start and end to nearest zero crossings (eliminates click/pop at the seam)"
          >Snap 0</Button>
          <Button variant="ghost" size="sm" data-ui="button"
            onClick={doFindLoop}
            className="px-2 py-0.5 rounded text-[10px] font-mono text-accent-primary bg-accent-primary/10 border border-accent-primary/20 hover:bg-accent-primary/20 transition-colors"
            title="Auto-find best loop point"
          >Auto</Button>
        </>
      )}
    </div>
    {loopEnabled && (
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="ghost" size="sm" data-ui="button"
          onClick={doFitLoop}
          className={LOOP_ACTION_CLASS}
          title="Move the loop start and end to the best matching seam near where they are now, for a loop without a click"
        >Fit Loop</Button>
        <Button variant="ghost" size="sm" data-ui="button"
          onClick={() => doCrossfadeLoop(crossfadeMs)}
          className={LOOP_ACTION_CLASS + ' ml-auto'}
          title="Blend the audio before the loop start into the end of the loop, so the wrap has no click. Changes the sample; Undo restores it."
        >Crossfade Loop</Button>
        <span className="font-mono text-text-muted text-[10px]">Length {Math.round(crossfadeMs)} ms</span>
        <Knob value={crossfadeMs} min={1} max={250} step={1} onChange={setCrossfadeMs} size="sm" hideValue title="Crossfade length in milliseconds" />
      </div>
    )}
  </div>
  );
};
