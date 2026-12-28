/**
 * Whole-bus preset picker at the top of the Dub Bus panel: one pick sets every
 * sound field of the bus (factory or the user's own), Save stores the current
 * bus under a name, Delete removes a user preset. Writes go through
 * `setDubBus`, the same path the panel's knobs use.
 */
import React, { useState } from 'react';
import { Save, Trash2 } from 'lucide-react';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useDubBusPresetStore } from '@/stores/useDubBusPresetStore';
import {
  DUB_BUS_FACTORY_PRESETS, dubBusMatches, dubBusSoundOf, resolveDubBusPreset,
} from '@/constants/dubBusPresets';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { notify } from '@/stores/useNotificationStore';

const factoryValue = (i: number) => `factory:${i}`;
const userValue = (id: string) => `user:${id}`;

export const DubBusPresetBar: React.FC = () => {
  const dubBus = useDrumPadStore((s) => s.dubBus);
  const setDubBus = useDrumPadStore((s) => s.setDubBus);
  const userPresets = useDubBusPresetStore((s) => s.userPresets);
  const savePreset = useDubBusPresetStore((s) => s.savePreset);
  const deletePreset = useDubBusPresetStore((s) => s.deletePreset);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');

  // The picker shows whichever preset the bus still sounds like; a knob tweak
  // drops it back to the placeholder.
  const userMatch = userPresets.find((p) => dubBusMatches(dubBus, resolveDubBusPreset(p.settings)));
  const factoryIndex = DUB_BUS_FACTORY_PRESETS.findIndex((p) => dubBusMatches(dubBus, resolveDubBusPreset(p.settings)));
  const value = userMatch ? userValue(userMatch.id) : factoryIndex >= 0 ? factoryValue(factoryIndex) : '';

  const onPick = (v: string) => {
    if (v.startsWith('factory:')) {
      const preset = DUB_BUS_FACTORY_PRESETS[Number(v.slice('factory:'.length))];
      if (preset) setDubBus(resolveDubBusPreset(preset.settings));
    } else if (v.startsWith('user:')) {
      const preset = userPresets.find((p) => p.id === v.slice('user:'.length));
      if (preset) setDubBus(resolveDubBusPreset(preset.settings));
    }
  };

  const onSave = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    savePreset(trimmed, dubBusSoundOf(dubBus));
    notify.success(`Saved bus preset "${trimmed}"`);
    setSaving(false);
    setName('');
  };

  const onDelete = () => {
    if (!userMatch) return;
    deletePreset(userMatch.id);
    notify.success(`Deleted bus preset "${userMatch.name}"`);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-sans text-text-secondary">
      <span className="shrink-0 text-[10px] text-text-muted">Bus preset</span>
      {/* Fixed width, never content-sized: a move that drives the echo rate
          (delay preset, skank echo throw) breaks the preset match for its
          length, so the label flips to "Custom (edited)" and back. In the
          deck's wrapping header a width change re-wrapped the row and pushed
          the deck up for a second (DUB-DECK-PT-3). */}
      <CustomSelect
        className="w-44 shrink-0 overflow-hidden bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px]"
        value={value}
        placeholder="Custom (edited)"
        title="Set the whole bus: echo, spring, filters, character, room, siren voice and levels"
        onChange={onPick}
        options={[
          {
            label: 'Factory',
            options: DUB_BUS_FACTORY_PRESETS.map((p, i) => ({ value: factoryValue(i), label: p.name })),
          },
          ...(userPresets.length > 0
            ? [{ label: 'My presets', options: userPresets.map((p) => ({ value: userValue(p.id), label: p.name })) }]
            : []),
        ]}
      />
      <Button variant="ghost" size="sm" onClick={() => setSaving(true)} title="Save the current bus as a preset">
        <Save size={12} />
        Save
      </Button>
      {/* Always mounted, hidden without a user preset: its slot never opens or closes. */}
      <Button
        variant="danger"
        size="sm"
        onClick={onDelete}
        disabled={!userMatch}
        aria-hidden={!userMatch}
        className={userMatch ? undefined : 'invisible'}
        title={userMatch ? `Delete "${userMatch.name}"` : undefined}
      >
        <Trash2 size={12} />
        Delete
      </Button>
      {saving && (
        <Modal isOpen onClose={() => setSaving(false)} size="sm" theme="modern" onConfirm={onSave} confirmDisabled={!name.trim()}>
          <ModalHeader title="Save Bus Preset" icon={<Save size={18} />} onClose={() => setSaving(false)} theme="modern" />
          <div className="p-4">
            <label className="block text-[10px] font-mono text-text-muted mb-2">Preset name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My bus sound"
              className="w-full px-2 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
              autoFocus
            />
          </div>
          <ModalFooter theme="modern" align="right">
            <Button variant="ghost" onClick={() => setSaving(false)}>Cancel</Button>
            <Button variant="primary" onClick={onSave} disabled={!name.trim()}>Save</Button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
};
