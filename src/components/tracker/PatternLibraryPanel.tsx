/**
 * Pattern library panel (GF-5, layout A): 340 pixels docked beside the pattern editor, a
 * full-width sheet on a phone. Presentation only; usePatternLibraryStore does the work.
 * The bundle file goes out through the export dialog and comes in through open / drag and drop.
 */
import React, { useEffect, useState } from 'react';
import { Play, Square, Search, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { usePatternLibraryStore } from '@stores/usePatternLibraryStore';
import { useCursorStore } from '@stores/useCursorStore';
import { noteValueName } from '@/lib/tracker/noteValue';
import { filterPatterns, knownKind, PATTERN_KINDS, type LibraryPattern, type PatternKind } from '@/lib/patternLibrary/patternLibrary';

const INPUT_CLASS = 'h-6 px-2 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] focus:outline-none focus:ring-1 focus:ring-accent-primary';
const PREVIEW_ROWS = 16;
const KIND_OPTIONS = [...PATTERN_KINDS, { value: 'other', label: 'Other' }];
const FILTER_OPTIONS = [{ value: 'all', label: 'All' }, ...KIND_OPTIONS];

const plural = (n: number, word: string) => `${word}${n === 1 ? '' : 's'}`;

/** The first rows of the entry, notes only: enough to recognise it. */
const CellPreview: React.FC<{ entry: LibraryPattern }> = ({ entry }) => (
  <div className="max-h-[180px] overflow-auto rounded border border-dark-border bg-dark-bg p-1 font-mono text-[10px] leading-[14px] text-text-primary">
    {Array.from({ length: Math.min(entry.rows, PREVIEW_ROWS) }, (_, r) => (
      <div key={r} className="flex gap-2 whitespace-nowrap">
        <span className="text-text-muted">{r.toString(16).toUpperCase().padStart(2, '0')}</span>
        {entry.channels.map((c, i) => {
          const note = c.rows[r].note;
          return <span key={i} className={note ? '' : 'text-text-muted'}>{note ? noteValueName(note) ?? '===' : '---'}</span>;
        })}
      </div>
    ))}
    {entry.rows > PREVIEW_ROWS && <div className="text-text-muted font-sans">and {entry.rows - PREVIEW_ROWS} more rows</div>}
  </div>
);

export const PatternLibraryPanel: React.FC = () => {
  const { isPhone } = useResponsiveSafe();
  const entries = usePatternLibraryStore((s) => s.entries);
  const loaded = usePatternLibraryStore((s) => s.loaded);
  const preview = usePatternLibraryStore((s) => s.preview);
  const hasSelection = useCursorStore((s) => s.selection !== null);
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [saveKind, setSaveKind] = useState<PatternKind | undefined>(undefined);
  const [saveName, setSaveName] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  useEffect(() => {
    const store = usePatternLibraryStore.getState();
    if (!store.loaded) void store.load();
    return () => usePatternLibraryStore.getState().stopPreview();
  }, []);

  const lib = usePatternLibraryStore.getState;
  const shown = filterPatterns(entries, query, kindFilter);
  const selected = entries.find((e) => e.id === selectedId) ?? null;
  const previewing = selected !== null && preview?.id === selected.id;

  const save = async () => {
    const entry = await lib().saveCurrent(saveName, saveKind);
    if (!entry) return;
    setSaveName('');
    setSaveKind(undefined);
    setQuery('');
    setKindFilter('all');
    setSelectedId(entry.id);
  };
  const commitRename = () => {
    if (selected && renaming !== null) void lib().rename(selected.id, renaming);
    setRenaming(null);
  };

  return (
    <aside className={`${isPhone ? 'phone-touch w-full' : 'w-[340px] flex-shrink-0 border-l border-dark-border'} flex flex-col min-h-0 bg-dark-bgSecondary`} aria-label="Pattern library">
      {!isPhone && (
        <div className="h-7 px-2 flex items-center gap-2 bg-dark-bgTertiary border-b border-dark-border flex-shrink-0">
          <span className="text-[11px] font-medium text-text-primary">Pattern library</span>
          <Button size="icon" variant="ghost" className="ml-auto" title="Close the pattern library" aria-label="Close the pattern library" onClick={() => lib().setPanelOpen(false)}>
            <X size={12} />
          </Button>
        </div>
      )}
      <div className="p-2 flex flex-col gap-2 min-h-0 overflow-y-auto">
        <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Name for the saved pattern" aria-label="Name for the saved pattern" className={`${INPUT_CLASS} flex-1 min-w-0`} />
          <Button size="sm" variant="default" className="font-normal flex-shrink-0" type="submit">{hasSelection ? 'Save selection' : 'Save current pattern'}</Button>
        </form>
        {/* Outside the form: the select's trigger is a plain button and would submit it. */}
        <div className="flex">
          <CustomSelect prefix="Kind of the saved pattern" value={saveKind ?? 'other'} options={KIND_OPTIONS} onChange={(v) => setSaveKind(knownKind(v))} />
        </div>

        <div className="flex gap-1.5">
          <label className="relative flex-1 min-w-0">
            <Search size={12} className="absolute left-1.5 top-1.5 text-text-muted" aria-hidden />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search patterns" aria-label="Search patterns" className={`${INPUT_CLASS} w-full pl-6`} />
          </label>
          <CustomSelect prefix="Show" value={kindFilter} options={FILTER_OPTIONS} onChange={setKindFilter} />
        </div>

        <div role="listbox" aria-label="Library patterns" className="h-[188px] flex-shrink-0 overflow-y-auto scroll-list rounded border border-dark-border bg-dark-bg">
          {shown.map((e) => (
            <div
              key={e.id}
              role="option"
              tabIndex={0}
              aria-selected={e.id === selectedId}
              onClick={() => { setSelectedId(e.id); setRenaming(null); }}
              onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSelectedId(e.id); setRenaming(null); } }}
              className={`px-2 py-1 ${isPhone ? 'min-h-[44px] flex flex-col justify-center ' : ''}cursor-pointer border-b border-dark-border last:border-b-0 ${e.id === selectedId ? 'bg-dark-bgActive' : 'hover:bg-dark-bgHover'}`}
            >
              <div className="flex gap-2 text-[11px] text-text-primary">
                <span className="truncate">{e.name}</span>
                <span className="ml-auto flex-shrink-0 text-[10px] text-text-secondary">{KIND_OPTIONS.find((k) => k.value === (knownKind(e.kind) ?? 'other'))?.label}</span>
              </div>
              <div className="text-[10px] text-text-secondary truncate">
                <span className="font-mono">{e.rows}</span> {plural(e.rows, 'row')}, <span className="font-mono">{e.channels.length}</span> {plural(e.channels.length, 'channel')}, <span className="font-mono">{e.instruments.length}</span> {plural(e.instruments.length, 'instrument')}. From {e.from || 'an unnamed song'}
              </div>
            </div>
          ))}
          {loaded && shown.length === 0 && (
            <div className="p-3 text-[11px] text-text-secondary">
              {entries.length === 0 ? 'No saved patterns yet. Save the current pattern, or open a pattern library bundle file.' : 'No pattern matches. Clear the search or show All.'}
            </div>
          )}
        </div>
        <div className="text-[10px] text-text-secondary"><span className="font-mono">{entries.length}</span> {plural(entries.length, 'pattern')}, kept in this browser. They stay when you close the song.</div>

        {selected && (
          <div className="flex flex-col gap-1.5 min-w-0">
            {renaming !== null ? (
              <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); commitRename(); }}>
                <input autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} aria-label="New name" className={`${INPUT_CLASS} flex-1 min-w-0`} />
                <Button size="sm" variant="primary" className="font-normal" type="submit">Rename</Button>
                <Button size="sm" variant="ghost" className="font-normal" onClick={() => setRenaming(null)}>Cancel</Button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="default" className="font-normal flex-shrink-0" icon={previewing ? <Square size={11} /> : <Play size={11} />} onClick={() => (previewing ? lib().stopPreview() : lib().startPreview(selected.id))}>
                  {previewing ? 'Stop preview' : 'Preview'}
                </Button>
                <span className="text-[11px] text-text-primary truncate">{selected.name}</span>
              </div>
            )}
            <CellPreview entry={selected} />
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button size="sm" variant="primary" className="font-normal" onClick={() => lib().insert(selected.id, 'new-pattern')}>Insert as new pattern</Button>
              <Button size="sm" variant="default" className="font-normal" onClick={() => lib().insert(selected.id, 'at-cursor')}>Paste at cursor</Button>
              <Button size="sm" variant="ghost" className="font-normal" onClick={() => setRenaming(selected.name)}>Rename</Button>
              <CustomSelect prefix="Kind" value={knownKind(selected.kind) ?? 'other'} options={KIND_OPTIONS} onChange={(v) => { void lib().setKind(selected.id, knownKind(v)); }} />
              <Button size="sm" variant="danger" className="font-normal" onClick={() => { void lib().remove(selected.id); setSelectedId(null); }}>Delete</Button>
            </div>
            <div className="text-[10px] text-text-secondary">Its instruments come along. One the song already has is used again, the others take free instrument numbers.</div>
          </div>
        )}
      </div>
    </aside>
  );
};

/** Where the tracker view mounts the panel: open on a desktop, always reachable from the panel bar on a phone. */
export const PatternLibraryDock: React.FC = () => {
  const { isPhone } = useResponsiveSafe();
  const open = usePatternLibraryStore((s) => s.panelOpen);
  if (!isPhone && !open) return null;
  return (
    <ResponsivePanel id="pattern-library" title="Pattern Library" phone="sheet" order={70} phoneHeight="tall">
      <PatternLibraryPanel />
    </ResponsivePanel>
  );
};
