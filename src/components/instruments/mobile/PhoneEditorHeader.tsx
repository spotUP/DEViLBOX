/**
 * The instrument editor's header on a phone: one row of 44 px targets. Previous, the name (opens the instrument
 * list), next, Effects, a "…" menu and Close. The desktop header's nine buttons wrapped into four ragged rows at
 * 390 px and took almost half the screen before any sound control (owner 2026-12-28: "Cool proceed").
 *
 * What the row has no room for is in the menu: Rename, Browse Synths, Add Instrument, Save as Preset,
 * Instrument Colour and Pop Out. The menu is a menu for a keyboard too: it takes the focus, the arrow keys move in
 * it, Escape or a tap outside closes it and gives the focus back.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, MoreHorizontal, Music2, Palette, Pencil, Plus, Save, X } from 'lucide-react';
import { CHANNEL_COLORS } from '@typedefs';
import { Button } from '@components/ui/Button';

export interface PhoneEditorHeaderProps {
  /** The slot number as the pattern shows it, and its colour. */
  slot: string;
  slotColor?: string;
  /** What the list shows for this instrument (never empty). */
  displayName: string;
  /** The stored name: what Rename edits. */
  name: string;
  nameLength?: number | null;
  /** The synth's name, under the instrument's. */
  typeName: string;
  color: string | null;
  /** One instrument only: previous and next have nowhere to go. */
  single: boolean;
  onPrev: () => void;
  onNext: () => void;
  onOpenList: () => void;
  onEffects: () => void;
  onClose: () => void;
  onRename: (name: string) => void;
  onBrowseSynths: () => void;
  onAddInstrument: () => void;
  onSavePreset: () => void;
  onColor: (color: string | null) => void;
  onPopOut: () => void;
  /** Held sideways: where the preset button and Options go. */
  presetSlot?: (el: HTMLElement | null) => void;
  /** Held sideways: the keys below, an octave down or up. */
  onOctave?: (by: -1 | 1) => void;
}

const ICON_BUTTON = 'h-11 w-11 !p-0 justify-center shrink-0';
/** Previous and next leave the row below 360 px: there the name needs their room, and the list behind the name reaches every instrument. */
const STEP_BUTTON = `${ICON_BUTTON} max-[359px]:hidden`;
const MENU_ROW = 'w-full min-h-[44px] px-3 flex items-center gap-3 text-left text-[13px] font-normal text-text-primary rounded hover:bg-dark-bgHover active:bg-dark-bgActive focus:outline-none focus-visible:bg-dark-bgHover';

export const PhoneEditorHeader: React.FC<PhoneEditorHeaderProps> = (p) => {
  const [menu, setMenu] = useState<'closed' | 'actions' | 'colour'>('closed');
  const [renaming, setRenaming] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  const closeMenu = (focusBack = true) => { setMenu('closed'); if (focusBack) more.current?.focus(); };
  /** Runs an entry: the menu closes first, so a dialog the entry opens takes the focus itself. */
  const pick = (action: () => void) => { closeMenu(false); action(); };

  // The menu takes the focus as it opens, and again when it changes to the colours.
  useEffect(() => {
    if (menu !== 'closed') panel.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [menu]);
  useEffect(() => { if (renaming) { nameInput.current?.focus(); nameInput.current?.select(); } }, [renaming]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const items = [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (to: number) => { e.preventDefault(); items[(to + items.length) % items.length]?.focus(); };
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
    else if (e.key === 'ArrowDown' || (menu === 'colour' && e.key === 'ArrowRight')) go(at + 1);
    else if (e.key === 'ArrowUp' || (menu === 'colour' && e.key === 'ArrowLeft')) go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Tab') closeMenu(false);
  };

  const actions: Array<[string, React.ReactNode, () => void]> = [
    ['Rename', <Pencil size={16} />, () => { setMenu('closed'); setRenaming(true); }],
    ['Browse Synths', <Music2 size={16} />, () => pick(p.onBrowseSynths)],
    ['Add Instrument', <Plus size={16} />, () => pick(p.onAddInstrument)],
    ['Save as Preset', <Save size={16} />, () => pick(p.onSavePreset)],
    ['Instrument Colour', <Palette size={16} />, () => setMenu('colour')],
    ['Pop Out', <ExternalLink size={16} />, () => pick(p.onPopOut)],
    ...(p.onOctave ? [
      ['Keys One Octave Lower', <ChevronLeft size={16} />, () => p.onOctave?.(-1)],
      ['Keys One Octave Higher', <ChevronRight size={16} />, () => p.onOctave?.(1)],
    ] as Array<[string, React.ReactNode, () => void]> : []),
  ];

  return (
    <div data-phone-editor-header="" className="relative z-30 flex items-center gap-1 px-1 py-1 border-b border-dark-border bg-dark-bgSecondary shrink-0">
      <Button variant="ghost" size="sm" onClick={p.onPrev} disabled={p.single} title="Previous instrument" aria-label="Previous instrument" className={STEP_BUTTON}>
        <ChevronLeft size={20} />
      </Button>

      {renaming ? (
        <input
          ref={nameInput}
          type="text"
          aria-label="Instrument name"
          value={p.name}
          maxLength={p.nameLength ?? undefined}
          placeholder={p.displayName}
          onChange={(e) => p.onRename(e.target.value)}
          onBlur={() => setRenaming(false)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setRenaming(false); } }}
          className="h-11 flex-1 min-w-0 px-2 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[13px] focus:outline-none focus:ring-1 focus:ring-accent-primary"
        />
      ) : (
        <Button variant="default" size="sm" onClick={p.onOpenList} title="Choose, add, rename or delete an instrument" className="h-11 flex-1 min-w-0 !justify-start gap-1.5 !px-1.5">
          <span className="font-mono text-[11px] shrink-0 text-text-muted" style={p.slotColor ? { color: p.slotColor } : undefined}>{p.slot}</span>
          <span className="min-w-0 flex-1 text-left">
            <span data-instrument-name="" className="block truncate text-[11px] leading-tight text-text-primary">{p.displayName}</span>
            <span className="block truncate text-[10px] leading-tight text-text-muted">{p.typeName}</span>
          </span>
          {p.color && <span aria-hidden className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />}
        </Button>
      )}

      <Button variant="ghost" size="sm" onClick={p.onNext} disabled={p.single} title="Next instrument" aria-label="Next instrument" className={STEP_BUTTON}>
        <ChevronRight size={20} />
      </Button>
      {p.presetSlot && <div ref={p.presetSlot} className="contents" />}
      <Button variant="default" size="sm" onClick={p.onEffects} title="Effects of this instrument" className="h-11 !px-2.5 shrink-0 text-[11px] font-normal">
        Effects
      </Button>
      <Button ref={more} variant="ghost" size="sm" title="More" aria-label="More" aria-haspopup="menu" aria-expanded={menu !== 'closed'}
        onClick={() => setMenu(menu === 'closed' ? 'actions' : 'closed')} className={ICON_BUTTON}>
        <MoreHorizontal size={20} />
      </Button>
      <Button variant="ghost" size="sm" onClick={p.onClose} title="Close (Escape)" aria-label="Close" className={ICON_BUTTON}>
        <X size={20} />
      </Button>

      {menu !== 'closed' && (
        <>
          {/* A tap anywhere else closes the menu and does nothing else */}
          <div data-phone-editor-menu-backdrop="" className="fixed inset-0" onPointerDown={(e) => { e.preventDefault(); closeMenu(false); }} />
          <div
            ref={panel}
            role="menu"
            aria-label={menu === 'colour' ? 'Instrument Colour' : 'More'}
            onKeyDown={onMenuKey}
            className="absolute right-1 top-full mt-1 w-56 max-w-[calc(100vw-0.5rem)] max-h-[calc(100dvh-4.5rem)] overflow-y-auto overscroll-contain p-1 rounded-lg border border-dark-borderLight bg-dark-bgTertiary shadow-2xl"
          >
            {menu === 'actions' ? actions.map(([label, icon, run]) => (
              <button key={label} type="button" role="menuitem" onClick={run} className={MENU_ROW}>
                <span className="w-5 flex justify-center text-accent-primary">{icon}</span>
                {label}
              </button>
            )) : (
              <>
                <div className="grid grid-cols-5 gap-1 p-1">
                  {CHANNEL_COLORS.filter((c): c is Exclude<typeof c, null> => c !== null).map((c) => (
                    <button key={c} type="button" role="menuitem" aria-label={`Colour ${c}`} aria-current={p.color === c ? 'true' : undefined}
                      onClick={() => pick(() => p.onColor(c))}
                      className={`h-11 rounded border focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary ${p.color === c ? 'border-text-primary' : 'border-dark-borderLight'}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <button type="button" role="menuitem" onClick={() => pick(() => p.onColor(null))} className={MENU_ROW}>
                  <span className="w-5 flex justify-center text-text-muted"><X size={16} /></span>
                  Reset to category colour
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
