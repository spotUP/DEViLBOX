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
import { useChopRange } from '@hooks/tracker/useChopRange';
import { CHOP_CHARACTERS, chopCharacterOf, type ChopCharacter } from '@/lib/audio/BreakPatternGenerator';

const CHARACTER_OPTIONS = [
  { value: 'faithful', label: 'Faithful' },
  { value: 'loose', label: 'Loose' },
  { value: 'wild', label: 'Wild' },
  { value: 'mangled', label: 'Mangled' },
  { value: 'custom', label: 'Custom', disabled: true },
];

export const ChopStrip: React.FC = () => {
  // Every control sends only the values it changes, so no callback reads a stale settings object.
  const { target, label, settings, keptCount, apply } = useChopRange();
  if (!target || !settings) return null;
  const variation = settings.drift ?? settings.variation;

  return (
    <div className="flex items-center gap-3 px-2 py-1 bg-dark-bgSecondary border-t border-dark-border text-[10px] font-mono text-text-secondary">
      <div className="flex flex-col gap-1 min-w-[96px]">
        <span className="text-text-primary">Chop</span>
        <span className="text-text-muted">{label}</span>
        {keptCount > 0 && (
          <span className="text-accent-warning" title="Rows you changed by hand stay as they are">
            {keptCount} hand-edited {keptCount === 1 ? 'row' : 'rows'} kept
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
    </div>
  );
};
