/**
 * VibeFirmwareBrowser.tsx - the VIBE host firmware browser: search, category chips with counts, sort, and a card
 * grid of hub pictures with the hub's hover card; a click on a card picks that firmware and closes. The footer names the loaded firmware with its licence
 * and source. The list logic lives in vibeFirmwareParams (filterVibeFirmwares).
 */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  VIBE_FIRMWARE_KINDS, VIBE_FIRMWARE_KIND_LABELS, filterVibeFirmwares, loadVibeFirmwareInfo, useVibeFirmwareList,
  vibeFirmwareFileUrl, vibeFirmwareKind,
  type VibeFirmwareEntry, type VibeFirmwareFilter, type VibeFirmwareInfo, type VibeFirmwareKind,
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

/** The firmware's hub picture (<dir>/icon.webp, tools/vibe-hub-thumbs.ts); without one, its name plate. */
const FirmwareThumb: React.FC<{ f: VibeFirmwareEntry }> = ({ f }) => {
  const [failed, setFailed] = useState(false);
  return failed
    ? <span className="text-[11px] font-medium text-text-secondary text-center leading-tight line-clamp-2 break-words px-1">{f.name}</span>
    : <img src={vibeFirmwareFileUrl(f.id, 'icon.webp')} alt="" decoding="async" loading="lazy" onError={() => setFailed(true)} className="w-full h-full object-cover" />;
};

interface HoverState { f: VibeFirmwareEntry; info: VibeFirmwareInfo | null; rect: DOMRect; body: HTMLElement }
const CARD_W = 288;

/** The hub's hover card (host.js fwCardShow): picture, name, maker and version, tags, description, licence, installs.
 *  Portaled above the modal, placed right of the tile, else left of it. */
const FirmwareHoverCard: React.FC<HoverState> = ({ f, info, rect, body }) => {
  const k = vibeFirmwareKind(f);
  const vw = body.ownerDocument.defaultView?.innerWidth ?? 1024;
  const left = rect.right + 8 + CARD_W > vw - 8 ? Math.max(8, rect.left - CARD_W - 8) : rect.right + 8;
  const tag = 'px-1.5 py-0.5 rounded text-[9px] text-text-inverse';
  return createPortal(
    <div role="tooltip" style={{ left, top: Math.max(8, rect.top - 8), width: CARD_W }}
      className="fixed z-[99991] flex flex-col gap-2 p-2 rounded border border-dark-border bg-dark-bgSecondary shadow-2xl pointer-events-none">
      <div className="flex gap-2 items-center">
        <span className="flex items-center justify-center w-24 aspect-video shrink-0 rounded overflow-hidden border border-dark-borderLight bg-dark-bgTertiary"><FirmwareThumb f={f} /></span>
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-text-primary truncate">{f.name}</div>
          <div className="text-[10px] text-text-muted truncate">{[f.author, info?.version].filter(Boolean).join(', ')}</div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {info && <span className={`${tag} ${info.native ? 'bg-accent-success' : 'bg-accent-secondary'}`}>{info.native ? 'Native VIBE' : 'FM-1 converted'}</span>}
        <span className={`${tag} ${KIND_BADGE[k]}`}>{VIBE_FIRMWARE_KIND_LABELS[k]}</span>
        {info?.untested && <span className={`${tag} bg-accent-warning`}>Untested</span>}
        {info?.generative && <span className={`${tag} bg-accent-highlight`}>Generative, plays itself</span>}
        {f.builtin && <span className={`${tag} bg-accent-primary`}>Built in</span>}
      </div>
      {info?.description && <p className="text-[11px] text-text-secondary leading-snug">{info.description}</p>}
      <div className="flex gap-3 text-[10px] text-text-muted">
        <span>Licence {f.licence}</span>
        {!!info?.installs && <span><span className="font-mono text-text-primary">{info.installs.toLocaleString('en')}</span> installs</span>}
        {!!info?.installs7 && <span><span className="font-mono text-text-primary">{info.installs7.toLocaleString('en')}</span> this week</span>}
      </div>
    </div>,
    body,
  );
};

export const VibeFirmwareBrowser: React.FC<VibeFirmwareBrowserProps> = ({ isOpen, onClose, firmwareId, onSelect }) => {
  const firmwares = useVibeFirmwareList();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<VibeFirmwareFilter['kind']>('all');
  const [sort, setSort] = useState<VibeFirmwareFilter['sort']>('hub');
  const [hover, setHover] = useState<HoverState | null>(null);
  const showCard = (f: VibeFirmwareEntry, el: HTMLElement) => {
    const base = { f, rect: el.getBoundingClientRect(), body: el.ownerDocument.body };
    setHover({ ...base, info: null });
    void loadVibeFirmwareInfo(f.id).then((info) => setHover((h) => (h && h.f.id === f.id ? { ...base, info } : h)));
  };
  const close = () => { setHover(null); onClose(); };

  const searched = filterVibeFirmwares(firmwares, { query, kind: 'all', sort });
  const shown = kind === 'all' ? searched : searched.filter((f) => vibeFirmwareKind(f) === kind);
  const current = firmwares.find((f) => f.id === firmwareId);
  const chips = [
    { id: 'all' as const, label: 'All', count: searched.length },
    ...VIBE_FIRMWARE_KINDS.map((k) => ({ id: k, label: VIBE_FIRMWARE_KIND_LABELS[k], count: searched.filter((f) => vibeFirmwareKind(f) === k).length })),
  ];

  return (
    <Modal isOpen={isOpen} onClose={close} size="2xl" closeOnEnter={false}>
      <ModalHeader title="Firmware" subtitle={`${shown.length} of ${firmwares.length} firmwares`} onClose={close} />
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
      {hover && <FirmwareHoverCard {...hover} />}
      <div role="listbox" onScroll={() => setHover(null)} aria-label="Firmwares" className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2 p-2 h-[70vh] content-start overflow-y-auto scroll-list bg-dark-bg">
        {shown.length === 0 && <div className="col-span-full py-8 text-center text-[11px] text-text-muted">No firmware matches.</div>}
        {shown.map((f) => {
          const selected = f.id === firmwareId;
          const k = vibeFirmwareKind(f);
          return (
            <button
              key={f.id} type="button" role="option" aria-selected={selected}
              onClick={() => { onSelect(f.id); close(); }}
              onMouseEnter={(e) => showCard(f, e.currentTarget)} onFocus={(e) => showCard(f, e.currentTarget)}
              onMouseLeave={() => setHover(null)} onBlur={() => setHover(null)}
              className={`flex flex-col gap-1 p-1 rounded border text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary ${
                selected ? 'border-accent-primary bg-accent-primary/10' : 'border-transparent hover:bg-dark-bgHover'
              }`}
            >
              <span className="relative flex items-center justify-center aspect-video rounded border border-dark-borderLight bg-dark-bgTertiary overflow-hidden">
                <FirmwareThumb f={f} />
                <span className={`absolute left-0 bottom-0 w-3.5 h-3.5 flex items-center justify-center rounded-tr text-[9px] text-text-inverse ${KIND_BADGE[k]}`}>
                  {VIBE_FIRMWARE_KIND_LABELS[k][0]}
                </span>
                {f.builtin && <span data-ui="badge" className="absolute right-0 top-0 px-1 rounded-bl text-[9px] text-text-inverse bg-accent-primary">Built in</span>}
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
        <Button variant="default" onClick={close}>Close</Button>
      </ModalFooter>
    </Modal>
  );
};

export default VibeFirmwareBrowser;
