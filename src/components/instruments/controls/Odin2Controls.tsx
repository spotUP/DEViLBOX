/**
 * Odin2Controls - panel for the real Odin2 synth (OdinAudioProcessor compiled to WASM).
 *
 * Every knob is looked up by engine parameter NAME from getParams() (osc1_vol, fil1_freq, ...), with the
 * engine's own ranges. Oscillator and filter type selectors are ValueTree properties, driven through the
 * 'setValueTreeProperty' command. Presets are the plugin's native .odin state, loaded through 'loadPreset'
 * (bundled picker and file import share one path, see engine/vstbridge/odin2Preset.ts).
 */

import React, { useContext } from 'react';
import { panelCols } from '../shared/panelGrid';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { VSTBridgeParam } from '@engine/vstbridge/synth-registry';
import { BridgeLoadStatus } from './BridgeLoadStatus';
import { PatchLoadButton } from './PatchLoadButton';
import { CustomSelect } from '@components/common/CustomSelect';
import { groupPresets, presetGroupToSelectOptions } from '@lib/presets/presetGroups';
import { odin2PresetGroupKey } from '@constants/factoryPresets';
import { ODIN2_PRESETS } from '@constants/odin2PresetIndex';
import { ODIN2_PATCH_PARAM_KEY, ODIN2_PRESET_PARAM_KEY, findOdin2Preset } from '@engine/vstbridge/odin2Preset';
import { dx7SysexToBase64 as bytesToBase64 } from '@engine/dx7/dx7sysex';
import { usePatchKnobs } from './usePatchKnobs';
import { ODIN2_TABS, type Odin2Card, type Odin2KnobSpec, type Odin2SelectorSpec, type Odin2ToggleSpec } from './odin2Sections';
import { PhoneEditorTabsContext } from '../mobile/phoneEditorTabs';

/** Pack, then category: Factory > Bass, Lukas Lundh, PSY-LION. */
const PRESET_GROUPS = presetGroupToSelectOptions(
  groupPresets(ODIN2_PRESETS, odin2PresetGroupKey),
  p => ({ value: p.id, label: p.name }),
);

interface ControlsContext {
  paramByName: Map<string, VSTBridgeParam>;
  values: Map<number, number>;
  setParam: (id: number, value: number) => void;
  knobColor: string;
}

const NamedKnobs: React.FC<{ specs: Odin2KnobSpec[]; ctx: ControlsContext }> = ({ specs, ctx }) => (
  <>
    {specs.map((s) => {
      const p = ctx.paramByName.get(s.name);
      if (!p) return null;
      const unit = s.unit;
      return (
        <Knob
          key={s.name}
          label={s.label}
          value={ctx.values.get(p.id) ?? p.defaultValue}
          min={s.min ?? p.min}
          max={s.max ?? p.max}
          defaultValue={p.defaultValue}
          step={s.step}
          onChange={(v) => ctx.setParam(p.id, s.step ? Math.round(v) : v)}
          color={ctx.knobColor}
          bipolar={s.bipolar}
          logarithmic={s.logarithmic}
          formatValue={unit ? (v) => `${v >= 100 ? v.toFixed(0) : v.toFixed(2)} ${unit}` : undefined}
        />
      );
    })}
  </>
);

const NamedToggle: React.FC<{ spec: Odin2ToggleSpec; ctx: ControlsContext }> = ({ spec, ctx }) => {
  const p = ctx.paramByName.get(spec.name);
  if (!p) return null;
  return (
    <Toggle label={spec.label} value={(ctx.values.get(p.id) ?? p.defaultValue) > 0.5} onChange={(on) => ctx.setParam(p.id, on ? 1 : 0)} />
  );
};

interface Odin2ControlsProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

export const Odin2Controls: React.FC<Odin2ControlsProps> = ({ instrument, onChange }) => {
  const { synthReady, load, paramByName, paramValues: values, selectors, setParam, setSelector, patchBusy, loadPatch } = usePatchKnobs(instrument, onChange);

  const { accent: accentColor, knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#4a9eff');

  const stored = instrument.parameters as Record<string, unknown> | undefined;
  // An imported file is no bundled preset
  const presetId = typeof stored?.[ODIN2_PATCH_PARAM_KEY] === 'string' ? '' : String(stored?.[ODIN2_PRESET_PARAM_KEY] ?? '');

  const handlePickPreset = (id: string) => {
    const entry = findOdin2Preset(id);
    if (entry) void loadPatch(entry.name, { [ODIN2_PRESET_PARAM_KEY]: id }, entry.gainTrimDb);
  };

  const handleImportFile = (bytes: Uint8Array, fileName: string) =>
    loadPatch(fileName, { [ODIN2_PATCH_PARAM_KEY]: bytesToBase64(bytes) }, 0);

  const phone = useContext(PhoneEditorTabsContext) !== null;

  if (!synthReady) return <BridgeLoadStatus name="Odin2" load={load} />;

  const ctx: ControlsContext = { paramByName, values, setParam, knobColor };
  const selector = ({ tree, property, options }: Odin2SelectorSpec) => (
    <CustomSelect
      value={String(selectors[`${tree}.${property}`] ?? '')}
      onChange={(v) => setSelector(`${tree}.${property}`, Number(v))}
      options={options}
      placeholder="Type"
      className="w-40"
    />
  );
  const card = (c: Odin2Card) => (
    <div key={c.title} className={`p-2 rounded-lg border ${panelBg} break-inside-avoid`} style={panelStyle}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="font-medium text-sm" style={{ color: accentColor }}>{c.title}</h3>
        {c.selector && selector(c.selector)}
        {c.headToggle && <NamedToggle spec={c.headToggle} ctx={ctx} />}
      </div>
      <div className="flex gap-2 flex-wrap">
        <NamedKnobs specs={c.knobs} ctx={ctx} />
        {c.toggles?.map((t) => <NamedToggle key={t.name} spec={t} ctx={ctx} />)}
      </div>
    </div>
  );
  const importButton = (
    <PatchLoadButton synthType="Odin2" label="Import Preset File" busy={patchBusy} onLoad={(buffer, name) => handleImportFile(new Uint8Array(buffer), name)} />
  );

  return (
    <div className="flex flex-col gap-0 overflow-y-auto">
      {/* A phone has the common preset row above the editor, with the same bundled presets: no second list here.
          The file import is a card of the first tab there. */}
      {!phone && (
        <div className="flex items-center gap-2 px-4 py-2 border-b border-dark-border">
          <CustomSelect
            value={presetId}
            onChange={handlePickPreset}
            options={PRESET_GROUPS}
            placeholder="Select Preset"
            disabled={patchBusy}
            className="w-72"
          />
          {importButton}
        </div>
      )}
      {/* On a phone each group is one tab (data-section-tab, PhoneSectionTabs); elsewhere the groups are not
          boxes at all, so the cards lie in one grid as before. */}
      <div data-editor-sections="" className="p-4 grid gap-3" style={panelCols(2, 20, 0.75)}>
        {ODIN2_TABS.map((t, i) => (
          <div key={t.tab} data-section-tab={t.tab} data-odin2-tab={t.tab} className={phone ? 'grid gap-3' : 'contents'}>
            {t.cards.map(card)}
            {phone && i === 0 && (
              <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle} data-odin2-preset-file="">
                <div className="mb-2 font-medium text-sm" style={{ color: accentColor }}>Preset file</div>
                {importButton}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
