import React from 'react';
import { Knob } from '@components/controls/Knob';
import { Drum, Radio } from 'lucide-react';
import { SectionHeader, useBuzzmachineParam } from './shared';
import type { GeneratorEditorProps } from './shared';
import { SynthTypeTile, SynthTypeTitle } from '../../shared/SynthTypeTile';

import { Button } from '../../../ui/Button';
// ============================================================================
// FSM KICK - Simple Kick Drum
// ============================================================================

export const FSMKickEditor: React.FC<GeneratorEditorProps> = ({ config, onChange }) => {
  const updateParam = useBuzzmachineParam(config, onChange);
  const params = config.buzzmachine?.parameters || {};

  // Parameters: Trigger(0), Start(1), End(2), T_DecTime(3), T_DecShape(4), A_DecTime(5)
  const startFreq = params[1] ?? 198;
  const endFreq = params[2] ?? 64;
  const toneDecTime = params[3] ?? 46;
  const toneDecShape = params[4] ?? 27;
  const ampDecTime = params[5] ?? 55;

  return (
    <div className="synth-editor-container bg-dark-bg">
      {/* Header */}
      <div className="synth-editor-header px-4 py-3 bg-dark-bgTertiary">
        <div className="flex items-center gap-3">
          <SynthTypeTile synthType={config.synthType}>
            <Drum size={20} />
          </SynthTypeTile>
          <div>
            <SynthTypeTitle synthType={config.synthType} className="text-lg font-bold">FSM Kick</SynthTypeTitle>
            <p className="text-xs text-text-secondary">Kick Drum by Krzysztof Foltman</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Pitch Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-error)" title="Pitch" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.1"
              value={startFreq}
              min={1}
              max={240}
              onChange={(v) => updateParam(1, Math.round(v))}
              label="Start"
              color="var(--color-error)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.2"
              value={endFreq}
              min={1}
              max={240}
              onChange={(v) => updateParam(2, Math.round(v))}
              label="End"
              color="var(--color-error)"
              formatValue={(v) => Math.round(v).toString()}
            />
          </div>
        </section>

        {/* Envelope Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-warning)" title="Envelope" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.3"
              value={toneDecTime}
              min={1}
              max={240}
              onChange={(v) => updateParam(3, Math.round(v))}
              label="Tone Dec"
              color="var(--color-warning)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.4"
              value={toneDecShape}
              min={1}
              max={240}
              onChange={(v) => updateParam(4, Math.round(v))}
              label="Tone Shape"
              color="var(--color-warning)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.5"
              value={ampDecTime}
              min={1}
              max={240}
              onChange={(v) => updateParam(5, Math.round(v))}
              label="Amp Dec"
              color="var(--color-warning)"
              formatValue={(v) => Math.round(v).toString()}
            />
          </div>
        </section>
      </div>
    </div>
  );
};

// ============================================================================
// FSM KICKXP - Extended Kick Drum
// ============================================================================

export const FSMKickXPEditor: React.FC<GeneratorEditorProps> = ({ config, onChange }) => {
  const updateParam = useBuzzmachineParam(config, onChange);
  const params = config.buzzmachine?.parameters || {};

  // Parameters: Trigger(0), Start(1), End(2), Buzz(3), Click(4), Punch(5),
  //   T_DecRate(6), T_DecShape(7), B_DecRate(8), CP_DecRate(9), A_DecSlope(10), A_DecTime(11), A_RelSlope(12)
  const startFreq = params[1] ?? 145;
  const endFreq = params[2] ?? 50;
  const buzz = params[3] ?? 55;
  const click = params[4] ?? 28;
  const punch = params[5] ?? 47;
  const toneDecRate = params[6] ?? 30;
  const toneDecShape = params[7] ?? 27;
  const buzzDecRate = params[8] ?? 55;
  const cpDecRate = params[9] ?? 55;
  const ampDecSlope = params[10] ?? 1;
  const ampDecTime = params[11] ?? 32;
  const ampRelSlope = params[12] ?? 105;

  return (
    <div className="synth-editor-container bg-dark-bg">
      {/* Header */}
      <div className="synth-editor-header px-4 py-3 bg-dark-bgTertiary">
        <div className="flex items-center gap-3">
          <SynthTypeTile synthType={config.synthType}>
            <Drum size={20} />
          </SynthTypeTile>
          <div>
            <SynthTypeTitle synthType={config.synthType} className="text-lg font-bold">FSM KickXP</SynthTypeTitle>
            <p className="text-xs text-text-secondary">Extended Kick Drum by FSM</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Pitch Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-error)" title="Pitch" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.1"
              value={startFreq}
              min={1}
              max={240}
              onChange={(v) => updateParam(1, Math.round(v))}
              label="Start"
              size="sm"
              color="var(--color-error)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.2"
              value={endFreq}
              min={1}
              max={240}
              onChange={(v) => updateParam(2, Math.round(v))}
              label="End"
              size="sm"
              color="var(--color-error)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.6"
              value={toneDecRate}
              min={1}
              max={240}
              onChange={(v) => updateParam(6, Math.round(v))}
              label="Dec Rate"
              size="sm"
              color="var(--color-error)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.7"
              value={toneDecShape}
              min={1}
              max={240}
              onChange={(v) => updateParam(7, Math.round(v))}
              label="Dec Shape"
              size="sm"
              color="var(--color-error)"
              formatValue={(v) => Math.round(v).toString()}
            />
          </div>
        </section>

        {/* Character Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-warning)" title="Character" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.3"
              value={buzz}
              min={0}
              max={100}
              onChange={(v) => updateParam(3, Math.round(v))}
              label="Buzz"
              size="sm"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v)}%`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.4"
              value={click}
              min={0}
              max={100}
              onChange={(v) => updateParam(4, Math.round(v))}
              label="Click"
              size="sm"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v)}%`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.5"
              value={punch}
              min={0}
              max={100}
              onChange={(v) => updateParam(5, Math.round(v))}
              label="Punch"
              size="sm"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v)}%`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.8"
              value={buzzDecRate}
              min={1}
              max={240}
              onChange={(v) => updateParam(8, Math.round(v))}
              label="Buzz Dec"
              size="sm"
              color="var(--color-warning)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.9"
              value={cpDecRate}
              min={1}
              max={240}
              onChange={(v) => updateParam(9, Math.round(v))}
              label="C+P Dec"
              size="sm"
              color="var(--color-warning)"
              formatValue={(v) => Math.round(v).toString()}
            />
          </div>
        </section>

        {/* Amplitude Section */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-warning)" title="Amplitude" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.10"
              value={ampDecSlope}
              min={1}
              max={240}
              onChange={(v) => updateParam(10, Math.round(v))}
              label="Dec Slope"
              color="var(--color-warning)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.11"
              value={ampDecTime}
              min={1}
              max={240}
              onChange={(v) => updateParam(11, Math.round(v))}
              label="Dec Time"
              color="var(--color-warning)"
              formatValue={(v) => Math.round(v).toString()}
            />
            <Knob
              modulationLane="buzzmachine.parameters.12"
              value={ampRelSlope}
              min={1}
              max={240}
              onChange={(v) => updateParam(12, Math.round(v))}
              label="Rel Slope"
              color="var(--color-warning)"
              formatValue={(v) => Math.round(v).toString()}
            />
          </div>
        </section>
      </div>
    </div>
  );
};

// ============================================================================
// OOMEK AGGRESSOR 3o3 - 303-Style Acid Synth
// ============================================================================

export const OomekAggressorEditor: React.FC<GeneratorEditorProps> = ({ config, onChange }) => {
  const updateParam = useBuzzmachineParam(config, onChange);
  const params = config.buzzmachine?.parameters || {};

  // Parameters: Osc_Type(0), Cutoff(1), Resonance(2), Env_Mod(3), Decay(4), Accent(5), Finetune(6), Volume(7)
  const oscType = params[0] ?? 0;
  const cutoff = params[1] ?? 0x78;
  const resonance = params[2] ?? 0x40;
  const envMod = params[3] ?? 0x40;
  const decay = params[4] ?? 0x40;
  const accent = params[5] ?? 0x40;
  const finetune = params[6] ?? 0x64;
  const volume = params[7] ?? 0x64;

  return (
    <div className="synth-editor-container bg-dark-bg">
      {/* Header */}
      <div className="synth-editor-header px-4 py-3 bg-dark-bgTertiary">
        <div className="flex items-center gap-3">
          <SynthTypeTile synthType={config.synthType}>
            <Radio size={20} />
          </SynthTypeTile>
          <div>
            <SynthTypeTitle synthType={config.synthType} className="text-lg font-bold">Oomek Aggressor 3o3</SynthTypeTitle>
            <p className="text-xs text-text-secondary">303-Style Acid Synth by Radoslaw Dutkiewicz</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Oscillator */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-error)" title="Oscillator" />
          <div className="flex gap-4 justify-center mb-4">
            <Button variant="default" size="sm"
              onClick={() => updateParam(0, 0)}
              className={`
                flex-1 max-w-32 py-3 rounded-lg transition-all
                ${oscType === 0
                  ? 'bg-accent-error/20 text-accent-error ring-2 ring-accent-error'
                  : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary'
                }
              `}
            >
              SAW
            </Button>
            <Button variant="default" size="sm"
              onClick={() => updateParam(0, 1)}
              className={`
                flex-1 max-w-32 py-3 rounded-lg transition-all
                ${oscType === 1
                  ? 'bg-accent-error/20 text-accent-error ring-2 ring-accent-error'
                  : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary'
                }
              `}
            >
              SQUARE
            </Button>
          </div>
          <div className="flex justify-center">
            <Knob
              modulationLane="buzzmachine.parameters.6"
              value={finetune}
              min={0}
              max={0xC8}
              onChange={(v) => updateParam(6, Math.round(v))}
              label="Finetune"
              color="var(--color-error)"
              bipolar
              formatValue={(v) => `${Math.round(v - 100)}`}
            />
          </div>
        </section>

        {/* Filter */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-warning)" title="Filter" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.1"
              value={cutoff}
              min={0}
              max={0xF0}
              onChange={(v) => updateParam(1, Math.round(v))}
              label="Cutoff"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v / 2.4)}%`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.2"
              value={resonance}
              min={0}
              max={0x80}
              onChange={(v) => updateParam(2, Math.round(v))}
              label="Resonance"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v / 1.28)}%`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.3"
              value={envMod}
              min={0}
              max={0x80}
              onChange={(v) => updateParam(3, Math.round(v))}
              label="Env Mod"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v / 1.28)}%`}
            />
          </div>
        </section>

        {/* Envelope & Accent */}
        <section className="bg-dark-bgTertiary rounded-xl p-4 border border-dark-border">
          <SectionHeader color="var(--color-warning)" title="Envelope & Output" />
          <div className="flex flex-wrap gap-3 items-end">
            <Knob
              modulationLane="buzzmachine.parameters.4"
              value={decay}
              min={0}
              max={0x80}
              onChange={(v) => updateParam(4, Math.round(v))}
              label="Decay"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v / 1.28)}%`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.5"
              value={accent}
              min={0}
              max={0x80}
              onChange={(v) => updateParam(5, Math.round(v))}
              label="Accent"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v / 1.28)}%`}
            />
            <Knob
              modulationLane="buzzmachine.parameters.7"
              value={volume}
              min={0}
              max={0xC8}
              onChange={(v) => updateParam(7, Math.round(v))}
              label="Volume"
              color="var(--color-warning)"
              formatValue={(v) => `${Math.round(v / 2)}%`}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
