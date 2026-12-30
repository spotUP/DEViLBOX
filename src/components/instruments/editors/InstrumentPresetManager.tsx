/**
 * InstrumentPresetManager - Synth-branded header components with preset controls
 *
 * Contains custom EditorHeader wrappers for specific synth types that include
 * branded headers with PresetDropdown, Live toggle, and mode switches.
 */

import React from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';
import { NEW_V2_SPEECH } from '@typedefs/instrument';
import { SynthTypeTile, SynthTypeTitle } from '../shared/SynthTypeTile';
import { EditorHeader, type VizMode } from '../shared/EditorHeader';
import { PresetDropdown } from '../presets/PresetDropdown';
import { Box, Drum, Megaphone, Zap, Radio, Mic } from 'lucide-react';

import { Button } from '../../ui/Button';
export interface SynthHeaderProps {
  instrument: InstrumentConfig;
  handleChange: (updates: Partial<InstrumentConfig>) => void;
  vizMode: VizMode;
  onVizModeChange: (mode: VizMode) => void;
  isBaked: boolean;
  isBaking: boolean;
  onBake: () => Promise<void>;
  onBakePro: () => Promise<void>;
  onUnbake: () => void;
  /** Switches of the editor that are not in its header. On a phone they are in Options; on the desktop the
   *  editor draws them itself, under the header. */
  phoneOptionsControls?: React.ReactNode;
}

// ============================================================================
// SPACE LASER HEADER
// ============================================================================

export const SpaceLaserHeader: React.FC<SynthHeaderProps> = ({
  instrument, handleChange, vizMode, onVizModeChange,
  isBaked, isBaking, onBake, onBakePro, onUnbake,
}) => {
  const headerBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

  return (
    <EditorHeader
      instrument={instrument}
      onChange={handleChange}
      vizMode={vizMode}
      onVizModeChange={onVizModeChange}
      onBake={onBake}
      onBakePro={onBakePro}
      onUnbake={onUnbake}
      isBaked={isBaked}
      isBaking={isBaking}
      customHeader={
        <div className={`synth-editor-header px-4 py-3 ${headerBg}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <SynthTypeTile synthType={instrument.synthType}>
                <Zap size={24} />
              </SynthTypeTile>
              <div>
                <SynthTypeTitle synthType={instrument.synthType} className="text-xl font-black tracking-tight">SPACE LASER</SynthTypeTitle>
                <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Cosmic Zap Generator</p>
              </div>
            </div>
            
            <div className="flex items-center gap-2">
              <Button variant="default" size="sm"
                onClick={() => handleChange({ isLive: !instrument.isLive })}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  instrument.isLive
                    ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                }`}
              >
                <Radio size={14} />
                <span className="text-[10px] font-bold uppercase">LIVE</span>
              </Button>

              <PresetDropdown
                synthType={instrument.synthType}
                currentPresetName={instrument.name}
                onChange={handleChange}
              />
            </div>
          </div>
        </div>
      }
    />
  );
};

// ============================================================================
// V2 SYNTH HEADER
// ============================================================================

export const V2Header: React.FC<SynthHeaderProps> = ({
  instrument, handleChange, vizMode, onVizModeChange,
  isBaked, isBaking, onBake, onBakePro, onUnbake, phoneOptionsControls,
}) => {
  const headerBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

  const handleEnableSpeech = () => {
    handleChange({ v2Speech: { ...NEW_V2_SPEECH } });
  };

  return (
    <EditorHeader
      customHeaderControls={phoneOptionsControls}
      instrument={instrument}
      onChange={handleChange}
      vizMode={vizMode}
      onVizModeChange={onVizModeChange}
      onBake={onBake}
      onBakePro={onBakePro}
      onUnbake={onUnbake}
      isBaked={isBaked}
      isBaking={isBaking}
      customHeader={
        <div className={`synth-editor-header px-4 py-3 ${headerBg}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <SynthTypeTile synthType={instrument.synthType}>
                <Box size={24} />
              </SynthTypeTile>
              <div>
                <SynthTypeTitle synthType={instrument.synthType} className="text-xl font-black tracking-tight">V2 SYNTH</SynthTypeTitle>
                <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Farbrausch 4k Intro Engine</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Mode Toggle: Switch to Speech */}
              <Button variant="default" size="sm"
                onClick={handleEnableSpeech}
                className="h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 bg-dark-bgTertiary text-text-muted hover:text-accent-warning hover:bg-accent-warning/10 border border-dark-borderLight"
                title="Switch to Speech Mode"
              >
                <Mic size={14} />
                <span className="text-[10px] font-bold uppercase">Speech</span>
              </Button>

              <Button variant="default" size="sm"
                onClick={() => handleChange({ isLive: !instrument.isLive })}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  instrument.isLive
                    ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                }`}
              >
                <Radio size={14} />
                <span className="text-[10px] font-bold uppercase">LIVE</span>
              </Button>

              <PresetDropdown
                synthType={instrument.synthType}
                currentPresetName={instrument.name}
                onChange={handleChange}
              />
            </div>
          </div>
        </div>
      }
    />
  );
};

// ============================================================================
// DUB SIREN HEADER
// ============================================================================

export const DubSirenHeader: React.FC<SynthHeaderProps> = ({
  instrument, handleChange, vizMode, onVizModeChange,
  isBaked, isBaking, onBake, onBakePro, onUnbake,
}) => {
  const headerBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

  return (
    <EditorHeader
      instrument={instrument}
      onChange={handleChange}
      vizMode={vizMode}
      onVizModeChange={onVizModeChange}
      onBake={onBake}
      onBakePro={onBakePro}
      onUnbake={onUnbake}
      isBaked={isBaked}
      isBaking={isBaking}
      customHeader={
        <div className={`synth-editor-header px-4 py-3 ${headerBg}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <SynthTypeTile synthType={instrument.synthType}>
                <Megaphone size={24} />
              </SynthTypeTile>
              <div>
                <SynthTypeTitle synthType={instrument.synthType} className="text-xl font-black tracking-tight">DUB SIREN</SynthTypeTitle>
                <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Sound System Generator</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="default" size="sm"
                onClick={() => handleChange({ isLive: !instrument.isLive })}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  instrument.isLive
                    ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                }`}
              >
                <Radio size={14} />
                <span className="text-[10px] font-bold uppercase">LIVE</span>
              </Button>

              <PresetDropdown
                synthType={instrument.synthType}
                currentPresetName={instrument.name}
                onChange={handleChange}
              />
            </div>
          </div>
        </div>
      }
    />
  );
};

// ============================================================================
// SYNARE HEADER
// ============================================================================

export const SynareHeader: React.FC<SynthHeaderProps> = ({
  instrument, handleChange, vizMode, onVizModeChange,
  isBaked, isBaking, onBake, onBakePro, onUnbake, phoneOptionsControls,
}) => {
  const headerBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

  return (
    <EditorHeader
      customHeaderControls={phoneOptionsControls}
      instrument={instrument}
      onChange={handleChange}
      vizMode={vizMode}
      onVizModeChange={onVizModeChange}
      onBake={onBake}
      onBakePro={onBakePro}
      onUnbake={onUnbake}
      isBaked={isBaked}
      isBaking={isBaking}
      customHeader={
        <div className={`synth-editor-header px-4 py-3 ${headerBg}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <SynthTypeTile synthType={instrument.synthType}>
                <Drum size={24} />
              </SynthTypeTile>
              <div>
                <SynthTypeTitle synthType={instrument.synthType} className="text-xl font-black tracking-tight">SYNARE 3</SynthTypeTitle>
                <p className={`text-[10px] uppercase tracking-widest ${'text-text-secondary'}`}>Electronic Percussion</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="default" size="sm"
                onClick={() => handleChange({ isLive: !instrument.isLive })}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  instrument.isLive
                    ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
                }`}
              >
                <Radio size={14} />
                <span className="text-[10px] font-bold uppercase">LIVE</span>
              </Button>

              <PresetDropdown
                synthType={instrument.synthType}
                currentPresetName={instrument.name}
                onChange={handleChange}
              />
            </div>
          </div>
        </div>
      }
    />
  );
};
