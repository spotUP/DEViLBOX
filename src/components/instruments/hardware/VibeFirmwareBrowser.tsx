/**
 * VibeFirmwareBrowser.tsx - the VIBE host firmware browser: search, category chips with counts, sort, and a card
 * grid; a click on a card picks that firmware and closes. The footer names the loaded firmware with its licence
 * and source. The list logic lives in vibeFirmwareParams (filterVibeFirmwares).
 */
import React, { useState } from 'react';
import {
  VIBE_FIRMWARE_KINDS, VIBE_FIRMWARE_KIND_LABELS, filterVibeFirmwares, useVibeFirmwareList, vibeFirmwareKind,
  type VibeFirmwareFilter, type VibeFirmwareKind,
} from '@/engine/vibe/vibeFirmwareParams';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { ModalFooter } from '@components/ui/ModalFooter';
import { ModalHeader } from '@components/ui/ModalHeader';
import { TabStrip } from '@components/ui/TabStrip';

export interface VibeFirmwareBrowserProps {
  isOpen: boolean;
  onClose: () => void;
  firmwareId: string;
  onSelect: (id: string) => void;
}

const KIND_BADGE: Record<VibeFirmwareKind, string> = {
  synth: 'bg-accent-primary', groove: 'bg-accent-warning', drums: 'bg-accent-error',
  chords: 'bg-accent-success', tracker: 'bg-accent-highlight', other: 'bg-accent-secondary',
};
const SORTS = [{ id: 'hub', label: 'Featured' }, { id: 'name', label: 'A to Z' }] as const;

export const VibeFirmwareBrowser: React.FC<VibeFirmwareBrowserProps> = ({ isOpen, onClose, firmwareId, onSelect }) => {
  const firmwares = useVibeFirmwareList();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<VibeFirmwareFilter['kind']>('all');
  const [sort, setSort] = useState<VibeFirmwareFilter['sort']>('hub');

  const searched = filterVibeFirmwares(firmwares, { query, kind: 'all', sort });
  const shown = kind === 'all' ? searched : searched.filter((f) => vibeFirmwareKind(f) === kind);
  const current = firmwares.find((f) => f.id === firmwareId);
  const chips = [
    { id: 'all' as const, label: 'All', count: searched.length },
    ...VIBE_FIRMWARE_KINDS.map((k) => ({ id: k, label: VIBE_FIRMWARE_KIND_LABELS[k], count: searched.filter((f) => vibeFirmwareKind(f) === k).length })),
  ];

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="2xl" closeOnEnter={false}>
      <ModalHeader title="Firmware" subtitle={`${shown.length} of ${firmwares.length} firmwares`} onClose={onClose} />
      <div className="flex flex-wrap items-center gap-1.5 p-2 border-b border-dark-border bg-dark-bg">
        <input
          type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search firmwares or makers" aria-label="Search firmwares or makers"
          className="flex-1 min-w-40 h-6 px-2 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
        />
        {chips.map((c) => (
          <Button key={c.id} variant={kind === c.id ? 'primary' : 'default'} aria-pressed={kind === c.id} onClick={() => setKind(c.id)}>
            {c.id !== 'all' && <span className={`w-2 h-2 rounded-full ${KIND_BADGE[c.id]}`} />}
            {c.label}
            <span className="font-mono opacity-70">{c.count}</span>
          </Button>
        ))}
        <TabStrip tabs={SORTS} active={sort} onChange={setSort} ariaLabel="Sort firmwares" />
      </div>
      <div role="listbox" aria-label="Firmwares" className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2 p-2 h-[70vh] content-start overflow-y-auto bg-dark-bg">
        {shown.length === 0 && <div className="col-span-full py-8 text-center text-[11px] text-text-muted">No firmware matches.</div>}
        {shown.map((f) => {
          const selected = f.id === firmwareId;
          const k = vibeFirmwareKind(f);
          return (
            <button
              key={f.id} type="button" role="option" aria-selected={selected}
              title={`${f.name} by ${f.author}\n${VIBE_FIRMWARE_KIND_LABELS[k]}, licence ${f.licence}`}
              onClick={() => { onSelect(f.id); onClose(); }}
              className={`flex flex-col gap-1 p-1 rounded border text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary ${
                selected ? 'border-accent-primary bg-accent-primary/10' : 'border-transparent hover:bg-dark-bgHover'
              }`}
            >
              {/* the hub shows a screenshot here; the manifest carries none, so the tile is the firmware's name plate */}
              <span className="relative flex items-center justify-center h-14 px-1 rounded border border-dark-borderLight bg-dark-bgTertiary overflow-hidden">
                <span className="text-[11px] font-medium text-text-secondary text-center leading-tight line-clamp-2 break-words">{f.name}</span>
                <span className={`absolute left-0 bottom-0 w-3.5 h-3.5 flex items-center justify-center rounded-tr text-[9px] text-text-inverse ${KIND_BADGE[k]}`}>
                  {VIBE_FIRMWARE_KIND_LABELS[k][0]}
                </span>
                {f.builtin && <span className="absolute right-0 top-0 px-1 rounded-bl text-[9px] text-text-inverse bg-accent-primary">Built in</span>}
              </span>
              <span className="text-[11px] text-text-primary truncate">{f.name}</span>
              <span className="text-[10px] text-text-muted truncate">{f.author}</span>
            </button>
          );
        })}
      </div>
      <ModalFooter align="between">
        <div className="min-w-0 text-[10px] text-text-muted truncate">
          {current && (
            <>
              <span className="text-text-primary">{current.name}</span> by {current.author}. Licence {current.licence}.
              {current.sourceUrl && <> Source: <a className="text-accent-primary underline" href={current.sourceUrl} target="_blank" rel="noreferrer">{current.sourceUrl.replace(/^https?:\/\//, '')}</a></>}
            </>
          )}
        </div>
        <Button variant="default" onClick={onClose}>Close</Button>
      </ModalFooter>
    </Modal>
  );
};

export default VibeFirmwareBrowser;
