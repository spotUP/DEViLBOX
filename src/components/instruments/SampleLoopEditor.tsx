/**
 * SampleLoopEditor - Loop controls extracted from SampleEditor.
 *
 * Renders the loop enable checkbox, forward/pingpong type selector,
 * and auto-find button. Start/end are edited on the waveform.
 */

import { Toggle } from '@components/controls/Toggle';
import React from 'react';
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
}

export const SampleLoopEditor: React.FC<SampleLoopEditorProps> = ({
  loopEnabled, loopStart, loopEnd, loopType, updateParam, updateParams, doFindLoop, doSnapLoopToZero,
}) => (
  <div className="border-t border-dark-border pt-3">
    <div className="flex items-center gap-3 mb-2">
      <label className="flex items-center gap-2 cursor-pointer">
        <Toggle label="Loop" value={loopEnabled} onChange={(v) => {
            const enabled = v;
            // When enabling the loop, if the loop region is still at the
            // defaults (0..1), set it to a visible region (25%..75%) so
            // the loop handles are obvious and draggable instead of being
            // hidden behind the start/end handles at the canvas corners.
            if (enabled && loopStart === 0 && loopEnd === 1) {
              updateParams({ loopStart: 0.25, loopEnd: 0.75, loopEnabled: true });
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
  </div>
);
