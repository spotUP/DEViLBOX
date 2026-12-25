import React from 'react';
import { Knob } from '@components/controls/Knob';
import { Drum, AudioWaveform, Phone, Bomb } from 'lucide-react';
import { SectionHeader, useBuzzmachineParam } from './shared';
import type { GeneratorEditorProps } from './shared';
import { SynthTypeTile, SynthTypeTitle } from '../../shared/SynthTypeTile';

import { Button } from '../../../ui/Button';
// ============================================================================
// JESKOLA TRILOK - 3-Voice Drum Machine
// ============================================================================

export const JeskolaTrilokEditor: React.FC<GeneratorEditorProps> = ({ config, onChange }) => {
  const updateParam = useBuzzmachineParam(config, onChange);
  const params = config.buzzmachine?.parameters || {};

  // Parameters: BD_Tone(0), BD_Decay(1), BD_Volume(2)
  const bdTone = params[0] ?? 64;
  const bdDecay = params[1] ?? 64;
  const bdVolume = params[2] ?? 0x80;

  return (
    <div className="synth-editor-container bg-dark-bg">
      {/* Header */}
      <div className="synth-editor-header px-4 py-3 bg-dark-bgTertiary">
        <div className="flex items-center gap-3">
          <SynthTypeTile synthType={config.synthType}>
            <Drum size={20} />
          </SynthTypeTile>
          <div>
            <SynthTypeTitle synthType={config.synthType} className="text-lg font-bold">Jeskola Trilok</SynthTypeTitle>
            <p className="text-xs text-text-secondary">Drum Machine by Oskari Tammelin</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Bass Drum Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-error)" title="Bass Drum" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.0"
              value={bdTone}
              min={0}
              max={127}
              onChange={(v) => updateParam(0, Math.round(v))}
              label="Tone"
              color="var(--color-error)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.1"
              value={bdDecay}
              min={0}
              max={127}
              onChange={(v) => updateParam(1, Math.round(v))}
              label="Decay"
              color="var(--color-error)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.2"
              value={bdVolume}
              min={0}
              max={254}
              onChange={(v) => updateParam(2, Math.round(v))}
              label="Volume"
              color="var(--color-error)"
              formatValue={(v) => `${Math.round(v / 2.54)}%`}
            />
          </div>
        </section>

        {/* Info */}
        <div className="bg-dark-bgSecondary/50 rounded-lg p-4 border border-dark-border">
          <p className="text-xs text-text-secondary leading-relaxed">
            Trigger notes to play the bass drum. Use tracker note commands to control pitch and velocity.
          </p>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// JESKOLA NOISE - Noise Generator
// ============================================================================

export const JeskolaNoiseEditor: React.FC<GeneratorEditorProps> = ({ config, onChange }) => {
  const updateParam = useBuzzmachineParam(config, onChange);
  const params = config.buzzmachine?.parameters || {};

  // Parameters: Attack(0 word), Sustain(1 word), Release(2 word), Color(3 word), Volume(4 byte)
  // Word params are stored as single indices in the BUZZMACHINE_INFO
  const attack = params[0] ?? 16;
  const sustain = params[1] ?? 16;
  const release = params[2] ?? 512;
  const color = params[3] ?? 0x1000;
  const volume = params[4] ?? 0x80;

  return (
    <div className="synth-editor-container bg-dark-bg">
      {/* Header */}
      <div className="synth-editor-header px-4 py-3 bg-dark-bgTertiary">
        <div className="flex items-center gap-3">
          <SynthTypeTile synthType={config.synthType}>
            <AudioWaveform size={20} />
          </SynthTypeTile>
          <div>
            <SynthTypeTitle synthType={config.synthType} className="text-lg font-bold">Jeskola Noise</SynthTypeTitle>
            <p className="text-xs text-text-secondary">Noise Generator by Oskari Tammelin</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Envelope Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-text-muted)" title="Envelope" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.0"
              value={attack}
              min={1}
              max={65535}
              onChange={(v) => updateParam(0, Math.round(v))}
              label="Attack"
              color="var(--color-text-muted)"
              formatValue={(v) => `${Math.round(v)}ms`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.1"
              value={sustain}
              min={1}
              max={65535}
              onChange={(v) => updateParam(1, Math.round(v))}
              label="Sustain"
              color="var(--color-text-muted)"
              formatValue={(v) => `${Math.round(v)}ms`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.2"
              value={release}
              min={1}
              max={65535}
              onChange={(v) => updateParam(2, Math.round(v))}
              label="Release"
              color="var(--color-text-muted)"
              formatValue={(v) => `${Math.round(v)}ms`}
            />
          </div>
        </section>

        {/* Tone Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-accent-secondary)" title="Tone" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.3"
              value={color}
              min={0}
              max={0x1000}
              onChange={(v) => updateParam(3, Math.round(v))}
              label="Color"
              size="lg"
              color="var(--color-accent-secondary)"
              formatValue={(v) => v < 0x555 ? 'Dark' : v < 0xAAA ? 'Mid' : 'Bright'}
            />
            <Knob
              modulationLane="buzzmachine.parameters.4"
              value={volume}
              min={0}
              max={0xFE}
              onChange={(v) => updateParam(4, Math.round(v))}
              label="Volume"
              size="lg"
              color="var(--color-accent-secondary)"
              formatValue={(v) => `${Math.round(v / 2.54)}%`}
            />
          </div>
        </section>
      </div>
    </div>
  );
};

// ============================================================================
// CYANPHASE DTMF - Dial Tone Generator
// ============================================================================

export const CyanPhaseDTMFEditor: React.FC<GeneratorEditorProps> = ({ config, onChange }) => {
  const updateParam = useBuzzmachineParam(config, onChange);
  const params = config.buzzmachine?.parameters || {};

  // Parameters: digit(0), length(1-2), volume(3)
  const digit = params[0] ?? 0;
  const length = ((params[1] ?? 100) | ((params[2] ?? 0) << 8));
  const volume = params[3] ?? 0x80;

  const digitLabels = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#', 'A', 'B', 'C', 'D'];

  const updateWord = (lowIndex: number, highIndex: number, value: number) => {
    const low = value & 0xFF;
    const high = (value >> 8) & 0xFF;
    updateParam(lowIndex, low);
    updateParam(highIndex, high);
  };

  return (
    <div className="synth-editor-container bg-dark-bg">
      {/* Header */}
      <div className="synth-editor-header px-4 py-3 bg-dark-bgTertiary">
        <div className="flex items-center gap-3">
          <SynthTypeTile synthType={config.synthType}>
            <Phone size={20} />
          </SynthTypeTile>
          <div>
            <SynthTypeTitle synthType={config.synthType} className="text-lg font-bold">CyanPhase DTMF</SynthTypeTitle>
            <p className="text-xs text-text-secondary">Dial Tone Generator by CyanPhase</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Digit Selector */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-accent-highlight)" title="Digit" />
          <div className="grid grid-cols-4 gap-2">
            {digitLabels.map((label, idx) => (
              <Button variant="default" size="sm" data-ui="button" aria-pressed={digit === idx}
                key={idx}
                onClick={() => updateParam(0, idx)}
                className={`
                  py-3 rounded-lg text-lg transition-all
                  ${digit === idx
                    ? 'bg-accent-highlight/20 text-accent-highlight ring-2 ring-accent-highlight'
                    : 'bg-dark-bgTertiary text-text-secondary hover:text-text-secondary hover:bg-dark-bgHover'
                  }
                `}
              >
                {label}
              </Button>
            ))}
          </div>
        </section>

        {/* Output */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-accent)" title="Output" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              value={length}
              min={1}
              max={65535}
              onChange={(v) => updateWord(1, 2, Math.round(v))}
              label="Length"
              color="var(--color-accent)"
              formatValue={(v) => `${Math.round(v)}ms`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.3"
              value={volume}
              min={0}
              max={255}
              onChange={(v) => updateParam(3, Math.round(v))}
              label="Volume"
              color="var(--color-accent)"
              formatValue={(v) => `${Math.round(v / 2.55)}%`}
            />
          </div>
        </section>
      </div>
    </div>
  );
};

// ============================================================================
// ELENZIL FREQUENCY BOMB - Frequency Sweep Generator
// ============================================================================

export const ElenzilFrequencyBombEditor: React.FC<GeneratorEditorProps> = ({ config, onChange }) => {
  const updateParam = useBuzzmachineParam(config, onChange);
  const params = config.buzzmachine?.parameters || {};

  // Parameters: startFreq(0-1), endFreq(2-3), freqAttack(4-5), attackUnit(6), volume(7), wave(8), wavePower(9)
  const startFreq = ((params[0] ?? 0) | ((params[1] ?? 4) << 8));
  const endFreq = ((params[2] ?? 100) | ((params[3] ?? 0) << 8));
  const freqAttack = ((params[4] ?? 10) | ((params[5] ?? 0) << 8));
  const attackUnit = params[6] ?? 4;
  const volume = params[7] ?? 0x80;
  const wave = params[8] ?? 0;
  const wavePower = params[9] ?? 1;

  const waveLabels = ['Sine', 'Saw', 'Square', 'Triangle', 'Noise'];
  const unitLabels = ['', 'ms', 'tick', '256th', 'sec'];

  const updateWord = (lowIndex: number, highIndex: number, value: number) => {
    const low = value & 0xFF;
    const high = (value >> 8) & 0xFF;
    updateParam(lowIndex, low);
    updateParam(highIndex, high);
  };

  return (
    <div className="synth-editor-container bg-dark-bg">
      {/* Header */}
      <div className="synth-editor-header px-4 py-3 bg-dark-bgTertiary">
        <div className="flex items-center gap-3">
          <SynthTypeTile synthType={config.synthType}>
            <Bomb size={20} />
          </SynthTypeTile>
          <div>
            <SynthTypeTitle synthType={config.synthType} className="text-lg font-bold">Elenzil FrequencyBomb</SynthTypeTitle>
            <p className="text-xs text-text-secondary">Frequency Sweep Generator by Elenzil</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Frequency Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-warning)" title="Frequency Sweep" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              value={startFreq}
              min={0}
              max={65534}
              onChange={(v) => updateWord(0, 1, Math.round(v))}
              label="Start"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v)}Hz`}
            />
            <Knob
              value={endFreq}
              min={0}
              max={65534}
              onChange={(v) => updateWord(2, 3, Math.round(v))}
              label="End"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v)}Hz`}
            />
            <Knob
              value={freqAttack}
              min={0}
              max={65534}
              onChange={(v) => updateWord(4, 5, Math.round(v))}
              label={`Attack (${unitLabels[attackUnit] || 'ms'})`}
              color="var(--color-warning)"
              formatValue={(v) => Math.round(v).toString()}
            />
          </div>
          {/* Unit Selector */}
          <div className="flex justify-center mt-4 gap-1">
            {[1, 2, 3, 4].map((unit) => (
              <Button variant="default" size="sm"
                key={unit}
                onClick={() => updateParam(6, unit)}
                className={`
                  px-3 py-1 text-xs rounded font-medium transition-all
                  ${attackUnit === unit
                    ? 'bg-accent-warning/20 text-accent-warning ring-1 ring-accent-warning'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary'
                  }
                `}
              >
                {unitLabels[unit]}
              </Button>
            ))}
          </div>
        </section>

        {/* Waveform Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-error)" title="Waveform" />
          <div className="flex gap-2 mb-4">
            {waveLabels.map((label, idx) => (
              <Button variant="default" size="sm"
                key={idx}
                onClick={() => updateParam(8, idx)}
                className={`
                  flex-1 py-2 rounded-lg text-xs transition-all
                  ${wave === idx
                    ? 'bg-accent-error/20 text-accent-error ring-1 ring-accent-error'
                    : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary'
                  }
                `}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.9"
              value={wavePower}
              min={1}
              max={13}
              onChange={(v) => updateParam(9, Math.round(v))}
              label="Power"
              color="var(--color-error)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.7"
              value={volume}
              min={0}
              max={0xF0}
              onChange={(v) => updateParam(7, Math.round(v))}
              label="Volume"
              color="var(--color-error)"
              formatValue={(v) => `${Math.round(v / 2.4)}%`}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
