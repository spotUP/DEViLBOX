/**
 * Chop strip under the pattern editor: the Generate controls of the Beat Slicer, applied live to
 * the selected beats (or the whole region) of a generated chop pattern. Shown only while the
 * cursor is in such a pattern. Glue: all logic is in useChopRange.
 */

import React from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { PanelBarButtons } from '@components/layout/dock/PanelHeader';
import { Lock, Unlock } from 'lucide-react';
import { chopRotate, chopShuffle, chopToggleLock, useChopRange } from '@hooks/tracker/useChopRange';
import { chopStepLaneHit } from '@engine/keyboard/commands/chop';
import { CHOP_CHARACTERS, chopCharacterOf, type ChopCharacter } from '@/lib/audio/BreakPatternGenerator';
import { chopEffectFormat } from '@/lib/audio/breakPatternToTracker';

const CHARACTER_OPTIONS = [
  { value: 'faithful', label: 'Faithful' },
  { value: 'loose', label: 'Loose' },
  { value: 'wild', label: 'Wild' },
  { value: 'mangled', label: 'Mangled' },
  { value: 'custom', label: 'Custom', disabled: true },
];

export const ChopStrip: React.FC = () => {
  // Every control sends only the values it changes, so no callback reads a stale settings object.
  const { target, label, settings, keptCount, lane, steps, apply, startCompare, endCompare } = useChopRange();
  if (!target || !settings) return null;
  const variation = settings.drift ?? settings.variation;

  return (
    <div className="flex items-center gap-3 px-2 py-1 bg-dark-bgSecondary border-t border-dark-border text-[10px] font-mono text-text-secondary">
      {/* In the bar's own centred row, like the Dub Deck: a group beside the bar sat at the strip's top edge. */}
      <PanelBarButtons />
      <div className="flex flex-col gap-1 min-w-[96px]">
        <span className="text-text-primary">Chop</span>
        <span className="text-text-muted">{label}</span>
        {keptCount > 0 && (
          <span className="text-accent-warning" title="Rows you changed by hand or locked stay as they are">
            {keptCount} {keptCount === 1 ? 'row' : 'rows'} kept
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-text-muted">Character</span>
        <CustomSelect
          value={chopCharacterOf(settings)}
          onChange={(v) => {
            if (v === 'custom') return;
            const values = CHOP_CHARACTERS[v as ChopCharacter];
            apply('character', { ...values, variation: values.drift });
          }}
          options={CHARACTER_OPTIONS}
        />
      </div>
      <Knob label="Variation" size="sm" min={0} max={100} step={1} defaultValue={60}
        title="0 plays the break's own bars in order; 100 re-orders and mutates every bar"
        value={Math.round(variation * 100)}
        onChange={(v) => apply('variation', { drift: v / 100, variation: v / 100 })} />
      <Knob label="Fill Frequency" size="sm" min={0} max={100} step={1} defaultValue={50}
        title="0 writes no fills; 100 fills every phrase end and mid-phrase, and often between"
        value={Math.round((settings.fillFrequency ?? 0.5) * 100)}
        onChange={(v) => apply('fillFrequency', { fillFrequency: v / 100 })} />
      <Knob label="Density" size="sm" min={0} max={1} defaultValue={0.5}
        value={settings.density} onChange={(v) => apply('density', { density: v })} />
      <Knob label="Rolls" size="sm" min={0} max={1} defaultValue={1}
        value={settings.rolls ?? 1} onChange={(v) => apply('rolls', { rolls: v })} />
      <Knob label="Reverses" size="sm" min={0} max={1} defaultValue={settings.variation}
        value={settings.reverses ?? settings.variation} onChange={(v) => apply('reverses', { reverses: v })} />
      <Knob label="Stutter" size="sm" min={0} max={1} defaultValue={settings.variation}
        value={settings.stutter ?? settings.variation} onChange={(v) => apply('stutter', { stutter: v })} />
      <Knob label="Pitch Down" size="sm" min={0} max={1} defaultValue={0}
        value={settings.pitchDown ?? 0} onChange={(v) => apply('pitchDown', { pitchDown: v })} />
      <Knob label="Pitch Drop" size="sm" min={0} max={1} defaultValue={0}
        value={settings.pitchDrop ?? 0} onChange={(v) => apply('pitchDrop', { pitchDrop: v })} />
      <Knob label="Stretch" size="sm" min={0} max={1} defaultValue={0}
        value={settings.stretch ?? 0} onChange={(v) => apply('stretch', { stretch: v })} />
      <Knob label="Note Cut Gate" size="sm" min={0} max={1} defaultValue={0}
        value={settings.gate ?? 0} onChange={(v) => apply('gate', { gate: v })} />
      <Knob label="Volume Slides" size="sm" min={0} max={1} defaultValue={0}
        value={settings.fade ?? 0} onChange={(v) => apply('fade', { fade: v })} />
      <Knob label="Roll Pitch Sweep" size="sm" min={0} max={1} defaultValue={0}
        value={settings.sweep ?? 0} onChange={(v) => apply('sweep', { sweep: v })} />
      {/* Amiga MOD has no panning command (PANNING_CODE.mod); same rule as the Beat Slicer panel. */}
      {chopEffectFormat() !== 'mod' && (
        <Knob label="Panning" size="sm" min={0} max={1} defaultValue={0}
          value={settings.pan ?? 0} onChange={(v) => apply('pan', { pan: v })} />
      )}
      <Toggle label="Half-Time Switch" value={settings.halfTimeSwitch ?? settings.variation > 0.3}
        onChange={(v) => apply('halfTimeSwitch', { halfTimeSwitch: v })} />
      <div className="flex flex-col gap-1">
        <Button variant="default" size="sm" title="New seed for the range"
          onClick={() => apply('seed', { seed: 1 + Math.floor(Math.random() * 99999) })}>
          Reroll
        </Button>
        <Button variant="ghost" size="sm" title="Variation 0 and Fill Frequency 0 for the range: the break as it plays"
          onClick={() => apply('original', { drift: 0, variation: 0, fillFrequency: 0 })}>
          Original
        </Button>
      </div>
      <div className="flex flex-col gap-1">
        <Button variant="default" size="sm" title="While held, the range plays its Original chop; release puts your chop back"
          onPointerDown={startCompare} onPointerUp={endCompare} onPointerLeave={endCompare} onPointerCancel={endCompare}>
          Hold to Compare
        </Button>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" title="Move the range one step earlier; locked and hand-edited rows stay"
            onClick={() => chopRotate(target, -1)}>Rotate Left</Button>
          <Button variant="ghost" size="sm" title="Move the range one step later; locked and hand-edited rows stay"
            onClick={() => chopRotate(target, 1)}>Rotate Right</Button>
        </div>
        <Button variant="ghost" size="sm" title="Shuffle the slices among the hits of the range; locked and hand-edited rows stay"
          onClick={() => chopShuffle(target, 1 + Math.floor(Math.random() * 99999))}>
          Shuffle
        </Button>
      </div>
      <div className="flex flex-col gap-1 min-w-0">
        <span className="text-text-muted">Slices, lane {lane + 1}</span>
        <div className="flex gap-px overflow-x-auto">
          {steps.map((step) => (
            <div key={step.row} className="flex flex-col gap-px">
              <Button variant="compact" size="sm" disabled={step.slice === null}
                className={step.locked ? 'border border-accent-warning' : ''}
                title={step.slice === null ? `Row ${step.row}: no hit` : `Row ${step.row}: slice ${step.slice + 1}, click for the next slice`}
                onClick={() => chopStepLaneHit(target, lane, step.row)}>
                {step.slice === null ? '-' : step.slice + 1}
              </Button>
              <Button variant="icon" size="icon" aria-label={step.locked ? 'Unlock hit' : 'Lock hit'}
                title={step.locked ? 'Locked: Reroll, knobs, Rotate and Shuffle keep this row' : 'Lock this row'}
                icon={step.locked ? <Lock size={10} /> : <Unlock size={10} />}
                onClick={() => chopToggleLock(target, step.row)} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
