/**
 * The Playlist Manager on a phone: one page, the playlist chosen at the top (owner 2026-12-30, choice B).
 *
 * Presentation only. Every action is a handler of DJPlaylistModal, which keeps the stores and the logic for
 * the desktop dialog and this page alike. What the desktop does with a right click, a drag or a key is a button
 * here: a tap marks a track, and the bar that comes up moves, cuts, copies, pastes and removes the marked ones.
 */
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, MoreHorizontal, RefreshCw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@components/ui/BottomSheet';
import { CustomSelect } from '@components/common/CustomSelect';
import type { MenuItemType } from '@components/common/ContextMenu';
import { PlaylistVisibilitySwitch, type PlaylistVisibility } from './PlaylistVisibilitySwitch';
import type { PlaylistTrack } from '@/stores/useDJPlaylistStore';

export type PlaylistPageTab = 'tracks' | 'online' | 'public';
export type PlaylistSortMode = 'smart' | 'bpm' | 'bpm-desc' | 'key' | 'energy' | 'name' | 'broken';

const PLAYLIST_SORT_MODES: ReadonlyArray<readonly [PlaylistSortMode, string]> = [
  ['smart', 'Smart mix'],
  ['bpm', 'BPM, low to high'],
  ['bpm-desc', 'BPM, high to low'],
  ['key', 'Key (Camelot)'],
  ['energy', 'Energy'],
  ['name', 'Name, A to Z'],
  ['broken', 'Bad tracks first'],
];

export interface PublicPlaylistEntry {
  /** The id the playlist has in the list once it is open. */
  id: string;
  name: string;
  detail: string;
  opening: boolean;
  open: () => void;
}

export interface DJPlaylistPhonePageProps {
  playlists: ReadonlyArray<{ id: string; name: string; trackCount: number }>;
  publicPlaylists: ReadonlyArray<PublicPlaylistEntry>;
  activePlaylistId: string | null;
  activeName: string | null;
  readOnly: boolean;
  onSelectPlaylist: (id: string) => void;

  tab: PlaylistPageTab;
  onTab: (tab: PlaylistPageTab) => void;
  /** Summary under the tabs: tracks, length, BPM range. */
  summary: string;

  search: string;
  onSearch: (text: string) => void;
  onSort: (mode: PlaylistSortMode) => void;
  onAdd: () => void;
  addDisabled: boolean;

  /** Everything about the playlist as a whole: new, import, rename, copy, export, private/public, delete... */
  playlistMenu: MenuItemType[];
  rename: { value: string; onChange: (v: string) => void; onCommit: () => void; onCancel: () => void } | null;
  creating: {
    name: string; onName: (v: string) => void;
    visibility: PlaylistVisibility; onVisibility: (v: PlaylistVisibility) => void;
    onCreate: () => void; onCancel: () => void;
  } | null;

  tracks: ReadonlyArray<PlaylistTrack>;
  rows: ReadonlyArray<{ index: number; start: number; size: number }>;
  totalHeight: number;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  realIndex: (displayIndex: number) => number;
  selected: ReadonlySet<number>;
  detailOf: (track: PlaylistTrack) => string;
  onTapTrack: (displayIndex: number) => void;
  onLoad: (track: PlaylistTrack, deck: 'A' | 'B' | 'C', realIndex: number) => void;
  thirdDeck: boolean;
  loadingIndex: number | null;
  emptyText: string;

  /** Moving is off while the list is filtered or in Auto DJ order: the rows are not in playlist order then. */
  canMove: boolean;
  onMove: (dir: -1 | 1) => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  clipboardCount: number;
  onClearSelection: () => void;
  /** What the desktop's right click offers for the marked track. */
  trackMenu: MenuItemType[];
  onOpenTrackMenu: () => void;

  onlineSearch: React.ReactNode;
  onClose: () => void;
}

const TAP = 'h-11 min-w-11 shrink-0 text-[11px]';
const FIELD = 'h-11 min-w-0 flex-1 rounded border border-dark-borderLight bg-dark-bgTertiary px-3 text-[11px] text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-primary';
const DECK_TEXT: Record<'A' | 'B' | 'C', string> = { A: '1', B: '2', C: '3' };

/**
 * A desktop menu as a sheet of finger-size rows. A row with a submenu opens it in the same sheet, with a row
 * to go back: a long submenu (the master FX presets) does not bury the rows after it.
 */
export const PhoneMenuSheet: React.FC<{ title: string; items: MenuItemType[] | null; onClose: () => void }> = ({ title, items, onClose }) => {
  const [path, setPath] = useState<string[]>([]);
  const close = () => { setPath([]); onClose(); };

  let shown = items ?? [];
  let heading = title;
  for (const id of path) {
    const next = shown.find((item): item is Extract<MenuItemType, { id: string }> => item.type !== 'divider' && item.id === id);
    if (!next?.submenu) break;
    shown = next.submenu;
    heading = next.label;
  }

  return (
    <BottomSheet isOpen={items !== null} onClose={close} title={heading} fitContent>
      <div data-phone-menu-sheet="" className="flex flex-col gap-1 p-2">
        {path.length > 0 && (
          <Button variant="ghost" size="sm" fullWidth data-menu-back="" icon={<ChevronLeft size={14} />} className="h-11 !justify-start text-[11px]" onClick={() => setPath(path.slice(0, -1))}>
            Back
          </Button>
        )}
        {shown.map((item, i) => {
          if (item.type === 'divider') {
            return item.label
              ? <div key={i} className="px-1 pt-2 text-[10px] text-text-muted">{item.label}</div>
              : <div key={i} className="my-1 border-t border-dark-border" />;
          }
          return (
            <Button
              key={item.id}
              variant={item.danger ? 'danger' : 'default'}
              size="sm"
              fullWidth
              data-menu-row={item.id}
              disabled={item.disabled}
              title={item.title}
              icon={item.icon}
              aria-pressed={item.checked}
              className={`h-11 !justify-start text-[11px] ${item.checked ? '!border-accent-primary !text-accent-primary' : ''}`}
              onClick={() => {
                if (item.submenu) { setPath([...path, item.id]); return; }
                close();
                item.onClick?.();
              }}
            >
              <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
              {item.submenu && <ChevronRight size={14} className="shrink-0 text-text-muted" />}
            </Button>
          );
        })}
      </div>
    </BottomSheet>
  );
};

export const DJPlaylistPhonePage: React.FC<DJPlaylistPhonePageProps> = ({ scrollRef, ...p }) => {
  const [menu, setMenu] = useState<'playlist' | 'sort' | 'track' | null>(null);
  const selectedCount = p.selected.size;

  const options = [
    ...p.playlists.map((pl) => ({ value: pl.id, label: `${pl.name} (${pl.trackCount})` })),
    // A public playlist that is open is in the list too, so the choice at the top always names what is shown.
    ...(p.readOnly && p.activePlaylistId && p.activeName ? [{ value: p.activePlaylistId, label: `${p.activeName} (public)` }] : []),
  ];

  const trackTitle = selectedCount > 1 ? `${selectedCount} tracks` : 'Track';
  const sortItems: MenuItemType[] = PLAYLIST_SORT_MODES.map(([mode, label]) => ({ id: `sort-${mode}`, label, onClick: () => p.onSort(mode) }));

  const tabs: ReadonlyArray<readonly [PlaylistPageTab, string]> = [
    ['tracks', `Tracks ${p.tracks.length}`],
    ['online', 'Online search'],
    ['public', `Public ${p.publicPlaylists.length}`],
  ];

  return (
    <div data-playlist-phone-page="" className="flex h-full min-h-0 flex-col bg-dark-bgSecondary">
      {/* Playlist chosen at the top */}
      {p.creating ? (
        <div data-playlist-new="" className="flex shrink-0 flex-col gap-1 border-b border-dark-border p-1">
          <div className="flex gap-1">
            <input
              autoFocus
              value={p.creating.name}
              onChange={(e) => p.creating?.onName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') p.creating?.onCreate(); }}
              placeholder="Name of the new playlist"
              aria-label="Name of the new playlist"
              className={FIELD}
            />
          </div>
          <div className="flex items-center gap-1 phone-touch">
            <PlaylistVisibilitySwitch value={p.creating.visibility} onChange={p.creating.onVisibility} />
            <div className="flex-1" />
            <Button variant="default" size="sm" className={TAP} onClick={p.creating.onCancel}>Cancel</Button>
            <Button variant="primary" size="sm" className={TAP} disabled={!p.creating.name.trim()} onClick={p.creating.onCreate}>Create</Button>
          </div>
        </div>
      ) : p.rename ? (
        <div data-playlist-rename="" className="flex shrink-0 gap-1 border-b border-dark-border p-1">
          <input
            autoFocus
            value={p.rename.value}
            onChange={(e) => p.rename?.onChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') p.rename?.onCommit(); }}
            aria-label="Playlist name"
            className={FIELD}
          />
          <Button variant="default" size="sm" className={TAP} onClick={p.rename.onCancel}>Cancel</Button>
          <Button variant="primary" size="sm" className={TAP} onClick={p.rename.onCommit}>Rename</Button>
        </div>
      ) : (
        <div data-playlist-top="" className="flex shrink-0 gap-1 border-b border-dark-border p-1">
          <div className="min-w-0 flex-1 phone-touch">
            <CustomSelect
              value={p.activePlaylistId ?? ''}
              onChange={p.onSelectPlaylist}
              options={options}
              prefix="Playlist"
              placeholder="No playlist yet"
              disabled={options.length === 0}
              className="h-11 w-full rounded border border-dark-borderLight bg-dark-bgTertiary px-3 text-[11px] text-text-primary [&>span]:flex [&>span]:w-full [&>span>.truncate]:flex-1 [&>span>.truncate]:text-left"
              zIndex={100000}
            />
          </div>
          <Button variant="default" size="sm" className={TAP} disabled={p.addDisabled} title="Add files to this playlist" onClick={p.onAdd}>Add</Button>
          <Button variant="default" size="sm" className="h-11 w-11 shrink-0 !p-0" aria-label="Playlist actions" onClick={() => setMenu('playlist')}>
            <MoreHorizontal size={18} />
          </Button>
          <Button variant="default" size="sm" className="h-11 w-11 shrink-0 !p-0" aria-label="Close playlists" onClick={p.onClose}>
            <X size={18} />
          </Button>
        </div>
      )}

      <div role="tablist" aria-label="Playlist pages" className="flex shrink-0 gap-1 border-b border-dark-border p-1">
        {tabs.map(([id, label]) => (
          <Button key={id} role="tab" aria-selected={p.tab === id} variant={p.tab === id ? 'primary' : 'default'} size="sm" className="h-11 min-w-0 flex-1 !px-1 text-[11px]" onClick={() => p.onTab(id)}>
            {label}
          </Button>
        ))}
      </div>

      {p.tab === 'online' && <div data-playlist-online="" className="phone-touch min-h-0 flex-1 overflow-hidden">{p.onlineSearch}</div>}

      {p.tab === 'public' && (
        <div data-playlist-public="" className="min-h-0 flex-1 overflow-y-auto">
          {p.publicPlaylists.length === 0 && <p className="p-4 text-center text-[11px] text-text-muted">No public playlists.</p>}
          {p.publicPlaylists.map((pl) => (
            <Button
              key={pl.id}
              variant="ghost"
              size="sm"
              fullWidth
              data-public-playlist={pl.id}
              onClick={pl.open}
              className={`!h-auto min-h-[52px] !justify-start gap-2 !rounded-none border-b border-dark-border !px-3 text-left ${pl.id === p.activePlaylistId ? '!bg-dark-bgActive' : ''}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-text-primary">{pl.name}</span>
                <span className="block truncate text-[11px] text-text-muted">{pl.detail}</span>
              </span>
              {pl.opening && <RefreshCw size={14} className="shrink-0 animate-spin text-text-muted" />}
            </Button>
          ))}
        </div>
      )}

      {p.tab === 'tracks' && (
        <>
          <div className="flex shrink-0 gap-1 border-b border-dark-border p-1">
            <div className="relative min-w-0 flex-1">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                value={p.search}
                onChange={(e) => p.onSearch(e.target.value)}
                placeholder="Filter tracks"
                aria-label="Filter tracks"
                className={`${FIELD} w-full pl-9`}
              />
            </div>
            {p.search && (
              <Button variant="default" size="sm" className="h-11 w-11 shrink-0 !p-0" aria-label="Clear the filter" onClick={() => p.onSearch('')}><X size={16} /></Button>
            )}
            <Button variant="default" size="sm" className={TAP} disabled={p.readOnly || p.tracks.length < 2} onClick={() => setMenu('sort')}>Sort</Button>
          </div>

          {p.summary && <div data-playlist-summary="" className="shrink-0 truncate border-b border-dark-border px-3 py-1 text-[10px] text-text-muted">{selectedCount > 0 ? `${selectedCount} marked · ` : ''}{p.summary}</div>}

          {p.tracks.length === 0 ? (
            <p className="flex-1 p-6 text-center text-[11px] text-text-muted">{p.emptyText}</p>
          ) : (
            <div ref={scrollRef} data-playlist-tracks="" className="min-h-0 flex-1 overflow-y-auto">
              <div style={{ height: p.totalHeight, position: 'relative' }}>
                {p.rows.map((row) => {
                  const track = p.tracks[row.index];
                  if (!track) return null;
                  const real = p.realIndex(row.index);
                  const on = p.selected.has(real);
                  return (
                    <div
                      key={track.id}
                      data-track-index={row.index}
                      aria-selected={on}
                      style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: row.size, transform: `translateY(${row.start}px)` }}
                      className={`flex items-center gap-1 border-b border-dark-border pr-1 ${on ? 'bg-accent-primary/20' : ''}`}
                    >
                      <Button variant="ghost" size="sm" data-track-tap="" className="!h-full min-w-0 flex-1 !justify-start gap-2 !rounded-none !py-0 !pl-2 !pr-0 text-left hover:!bg-transparent" onClick={() => p.onTapTrack(row.index)}>
                        <span className="w-6 shrink-0 text-right font-mono text-[11px] text-text-muted">{String(real + 1).padStart(2, '0')}</span>
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-xs ${track.isBad ? 'text-accent-error' : track.played ? 'text-text-muted' : 'text-text-primary'}`}>{track.trackName}</span>
                          <span className="block truncate text-[11px] text-text-muted">{p.detailOf(track)}</span>
                        </span>
                      </Button>
                      {p.loadingIndex === real
                        ? <RefreshCw size={16} className="mx-3 shrink-0 animate-spin text-text-muted" />
                        : (['A', 'B', ...(p.thirdDeck ? ['C' as const] : [])] as Array<'A' | 'B' | 'C'>).map((deck) => (
                          <Button key={deck} variant="default" size="sm" className="h-11 w-11 shrink-0 !p-0 font-mono text-xs" aria-label={`Load to deck ${DECK_TEXT[deck]}`} onClick={() => p.onLoad(track, deck, real)}>
                            {DECK_TEXT[deck]}
                          </Button>
                        ))}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {(selectedCount > 0 || p.clipboardCount > 0) && (
            <div data-playlist-selection="" aria-label={`${selectedCount} marked`} className="flex shrink-0 items-center gap-1 border-t border-dark-border bg-dark-bg p-1">
              {!p.readOnly && (
                <>
                  <Button variant="default" size="sm" className="h-11 w-11 shrink-0 !p-0" aria-label="Move up" disabled={!p.canMove || selectedCount === 0} onClick={() => p.onMove(-1)}><ArrowUp size={16} /></Button>
                  <Button variant="default" size="sm" className="h-11 w-11 shrink-0 !p-0" aria-label="Move down" disabled={!p.canMove || selectedCount === 0} onClick={() => p.onMove(1)}><ArrowDown size={16} /></Button>
                  <Button variant="default" size="sm" className={`${TAP} flex-1 !px-1`} disabled={selectedCount === 0} onClick={p.onCut}>Cut</Button>
                </>
              )}
              <Button variant="default" size="sm" className={`${TAP} flex-1 !px-1`} disabled={selectedCount === 0} onClick={p.onCopy}>Copy</Button>
              {!p.readOnly && (
                <Button variant="default" size="sm" className={`${TAP} flex-1 !px-1`} disabled={p.clipboardCount === 0} onClick={p.onPaste}>Paste{p.clipboardCount > 0 ? ` ${p.clipboardCount}` : ''}</Button>
              )}
              {/* Remove, move or copy to another playlist, edit, mark as bad: the desktop's right-click menu */}
              <Button variant="default" size="sm" className={`${TAP} flex-1 !px-1`} disabled={selectedCount === 0} onClick={() => { p.onOpenTrackMenu(); setMenu('track'); }}>More</Button>
              <Button variant="default" size="sm" className="h-11 w-11 shrink-0 !p-0" aria-label="Unmark all" disabled={selectedCount === 0} onClick={p.onClearSelection}><X size={16} /></Button>
            </div>
          )}
        </>
      )}

      <PhoneMenuSheet title="Playlist" items={menu === 'playlist' ? p.playlistMenu : null} onClose={() => setMenu(null)} />
      <PhoneMenuSheet title="Sort" items={menu === 'sort' ? sortItems : null} onClose={() => setMenu(null)} />
      <PhoneMenuSheet title={trackTitle} items={menu === 'track' ? p.trackMenu : null} onClose={() => setMenu(null)} />
    </div>
  );
};
