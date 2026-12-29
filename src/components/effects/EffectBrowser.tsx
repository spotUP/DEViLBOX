/**
 * EffectBrowser - the one effect picker (group select + search + grouped list).
 * Used by every effect chain: the effects editor keeps it as a permanent
 * right column on a desktop and shows it in place of the effect's editor on a
 * tablet or phone while one is added; the small panels (instrument panel,
 * master effects panel) open it through EffectBrowserModal. Only the target callback differs.
 */
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, Cpu, Globe, Plus } from 'lucide-react';
import { getEffectsByGroup, type AvailableEffect } from '@constants/unifiedEffects';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';

export interface EffectBrowserProps {
  onSelect: (effect: AvailableEffect) => void;
  /** Why nothing can be added now (a full chain). Shown under the search; every Add is off. */
  blocked?: string;
}

export const EffectBrowser: React.FC<EffectBrowserProps> = ({ onSelect, blocked }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('all');

  const effectsByGroup = getEffectsByGroup();
  const allGroupNames = useMemo(() => Object.keys(effectsByGroup).sort(), [effectsByGroup]);
  const filteredEffectsByGroup = useMemo(() => {
    const source: typeof effectsByGroup =
      selectedGroup === 'all' ? effectsByGroup : { [selectedGroup]: effectsByGroup[selectedGroup] ?? [] };
    const q = searchQuery.trim().toLowerCase();
    const filtered: typeof effectsByGroup = {};
    for (const [group, effects] of Object.entries(source)) {
      const matched = q ? effects.filter((e) => e.label.toLowerCase().includes(q)) : effects;
      if (matched.length > 0) filtered[group] = matched;
    }
    return filtered;
  }, [effectsByGroup, searchQuery, selectedGroup]);

  return (
    <div className="flex flex-col min-h-0 h-full">
      <div className={`p-3 border-b border-dark-border bg-dark-bgSecondary space-y-2 shrink-0`}>
        <h3 className="text-[11px] font-medium text-text-primary">Effect browser</h3>
        <CustomSelect
          value={selectedGroup}
          onChange={setSelectedGroup}
          options={[{ value: 'all', label: 'All Categories' }, ...allGroupNames.map((g) => ({ value: g, label: g }))]}
          className="w-full"
        />
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            placeholder="Search effects..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`w-full pl-9 pr-8 py-2 text-sm bg-dark-bg border border-dark-border rounded-lg text-text-primary
                     placeholder-text-muted focus:outline-none focus:border-accent-primary transition-colors`}
          />
          {searchQuery && (
            <Button variant="ghost" size="sm"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors"
            >
              <X size={14} />
            </Button>
          )}
        </div>
        {blocked && <p className="text-[11px] text-accent-warning" role="status">{blocked}</p>}
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-modern p-3">
        <div className="space-y-3">
          {Object.keys(filteredEffectsByGroup).length === 0 && (
            <div className="p-6 text-center text-text-muted text-xs">No effects matching "{searchQuery}"</div>
          )}
          {Object.entries(filteredEffectsByGroup).map(([group, groupEffects]) => (
            <div key={group}>
              <h4 className="text-[11px] text-text-muted mb-1.5">{group}</h4>
              {/* One column in a narrow dialog, several where the editor gives it the width */}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-1">
                {groupEffects.map((effect) => (
                  <div
                    key={effect.label}
                    className="w-full px-3 py-1.5 text-[11px] text-text-primary rounded border border-dark-border bg-dark-bgSecondary
                             flex items-center justify-between gap-2"
                  >
                    {/* the whole name, on two lines where one is too short (owner 2026-12-29) */}
                    <span className="flex-1 min-w-0 break-words">{effect.label}</span>
                    {effect.category === 'neural' && <Cpu size={12} className="flex-shrink-0 opacity-60" />}
                    {effect.category === 'wam' && <Globe size={12} className="flex-shrink-0 opacity-60" />}
                    <Button variant="primary" size="sm" disabled={!!blocked} onClick={() => onSelect(effect)} title={`Add ${effect.label}`}>
                      <Plus size={12} />
                      Add
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export interface EffectBrowserModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (effect: AvailableEffect) => void;
  /** Chain the pick goes to, shown in the header (e.g. the instrument name). */
  targetLabel: string;
  /** Any element in the calling window; the modal portals to that window's body (pop-out windows). */
  anchor: HTMLElement | null;
}

/** The EffectBrowser in a dialog, portalled out of the caller's tree so no panel layout clips or restyles it. */
export const EffectBrowserModal: React.FC<EffectBrowserModalProps> = ({ isOpen, onClose, onSelect, targetLabel, anchor }) => {
  if (!isOpen || !anchor) return null;
  return createPortal(
    <Modal isOpen onClose={onClose} size="md">
      <ModalHeader title="Add Effect" subtitle={targetLabel} onClose={onClose} />
      <div className="h-[70vh] min-h-0">
        <EffectBrowser onSelect={(e) => { onSelect(e); onClose(); }} />
      </div>
    </Modal>,
    anchor.ownerDocument.body,
  );
};
