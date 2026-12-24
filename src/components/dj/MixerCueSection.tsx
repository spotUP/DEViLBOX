/**
 * MixerCueSection - PFL/headphone cueing section
 *
 * Two PFL toggle buttons for Deck A/B, a cue volume knob,
 * a Setup Headphones button, and a cue/master blend slider.
 * Auto-opens the setup wizard when PFL is pressed without a device configured.
 */

import React, { useCallback, useRef, useEffect, useState } from 'react';
import { Headphones, Settings } from 'lucide-react';
import { Knob } from '@components/controls/Knob';
import { useDJStore } from '@/stores/useDJStore';
import { useShallow } from 'zustand/react/shallow';
import { HeadphoneSetupDialog } from './HeadphoneSetupDialog';
import { useDJLayoutContext } from '@/components/dj/DJLayoutContext';

interface CueState {
  pflA: boolean;
  pflB: boolean;
  cueVolume: number;
  cueMix: number;
}

export const MixerCueSection: React.FC = () => {
  const layout = useDJLayoutContext();
  const compact = layout.mixer.compact;
  const { pflA, pflB, cueVolume, cueMix, cueDeviceId, cueDeviceName, splitOutput } = useDJStore(
    useShallow((s) => ({
      pflA: s.decks.A.pflEnabled,
      pflB: s.decks.B.pflEnabled,
      cueVolume: s.cueVolume,
      cueMix: s.cueMix,
      cueDeviceId: s.cueDeviceId,
      cueDeviceName: s.cueDeviceName,
      splitOutput: s.cueMode === 'split-stereo',
    })),
  );

  const [showSetup, setShowSetup] = useState(false);

  // Ref pattern for toggle callbacks
  const stateRef = useRef<CueState>({ pflA, pflB, cueVolume, cueMix });
  useEffect(() => {
    stateRef.current = { pflA, pflB, cueVolume, cueMix };
  }, [pflA, pflB, cueVolume, cueMix]);

  const handlePFLToggle = useCallback((deck: 'A' | 'B' | 'C') => {
    const state = useDJStore.getState();
    // Auto-prompt setup if no headphone device is configured
    if (!state.cueDeviceId && !state.headphoneSetupDone && state.cueMode !== 'split-stereo') {
      setShowSetup(true);
      return;
    }
    const current = deck === 'A' ? stateRef.current.pflA : stateRef.current.pflB;
    useDJStore.getState().setDeckPFL(deck, !current);
  }, []);

  const handleCueVolumeChange = useCallback((value: number) => {
    useDJStore.getState().setCueVolume(value);
  }, []);

  const handleCueMixChange = useCallback((value: number) => {
    useDJStore.getState().setCueMix(value);
  }, []);

  const isConfigured = !!cueDeviceId || splitOutput;
  const outputName = splitOutput ? 'Split output' : cueDeviceName || 'Headphones';

  return (
    <>
      <div
        className={compact ? 'grid grid-cols-[auto_1fr] items-center justify-items-center gap-x-2 gap-y-0.5' : 'flex flex-col items-center gap-1'}
        title="Headphone cue section"
      >
        {/* CUE volume knob */}
        <div className={compact ? 'row-span-2' : ''}>
        <Knob
          value={cueVolume}
          min={0}
          max={1.5}
          onChange={handleCueVolumeChange}
          label="CUE"
          size={layout.mixer.knob}
          tone="neutral"
          defaultValue={1}
          hideValue
          title="Cue volume — headphone pre-fader listen level"
        />
        </div>

        {/* Cue/Master blend */}
        <div className={`w-full flex justify-center ${compact ? 'order-last col-span-2' : ''}`}>
          <Knob
            value={cueMix}
            min={0}
            max={1}
            onChange={handleCueMixChange}
            label="Cue Mix"
            size={layout.mixer.knob}
            tone="neutral"
            defaultValue={0.5}
            hideValue
            title="Cue mix - left = PFL only, center = blend, right = master only. Double-click to center."
          />
        </div>

        {/* PFL buttons */}
        <div className="flex gap-1 items-center">
          <Headphones size={10} className="text-text-muted flex-shrink-0" />
          <button data-ui="button"
            onClick={() => handlePFLToggle('A')}
            title={`Headphone cue Deck A — ${pflA ? 'disable' : 'enable'} pre-fader listen`}
            className={`
              px-1.5 py-0.5 text-[9px] font-mono font-bold rounded transition-colors
              ${pflA
                ? 'bg-accent-primary text-text-inverse'
                : 'bg-dark-bgTertiary text-text-muted border border-dark-borderLight hover:text-text-secondary'
              }
            `}
          >
            A
          </button>
          <button data-ui="button"
            onClick={() => handlePFLToggle('B')}
            title={`Headphone cue Deck B — ${pflB ? 'disable' : 'enable'} pre-fader listen`}
            className={`
              px-1.5 py-0.5 text-[9px] font-mono font-bold rounded transition-colors
              ${pflB
                ? 'bg-accent-primary text-text-inverse'
                : 'bg-dark-bgTertiary text-text-muted border border-dark-borderLight hover:text-text-secondary'
              }
            `}
          >
            B
          </button>
        </div>

        {/* Headphone device status + setup button */}
        <div className="flex flex-col items-center w-full gap-0.5">
          {isConfigured ? (
            <>
              <div className="text-[8px] font-mono text-accent-success truncate max-w-full px-1" title={outputName}>
                {outputName}
              </div>
              <button data-ui="button"
                onClick={() => setShowSetup(true)}
                className="flex items-center gap-1 px-2 py-0.5 text-[8px] font-mono
                         text-text-muted hover:text-text-secondary border border-dark-borderLight
                         bg-dark-bgTertiary rounded hover:bg-dark-bgHover transition-colors"
                title="Change headphone output device"
              >
                <Settings size={8} />
                Change
              </button>
            </>
          ) : (
            <button data-ui="button"
              onClick={() => setShowSetup(true)}
              className="flex items-center gap-1.5 px-2 py-1 text-[9px] font-mono font-medium
                       text-accent-primary border border-accent-primary/40 bg-accent-primary/10
                       rounded hover:bg-accent-primary/20 transition-colors w-full justify-center"
              title="Set up headphone output for cue monitoring"
            >
              <Headphones size={10} />
              Setup Phones
            </button>
          )}
        </div>
      </div>

      <HeadphoneSetupDialog
        isOpen={showSetup}
        onClose={() => setShowSetup(false)}
      />
    </>
  );
};
