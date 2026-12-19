/**
 * Draft GF-5: a pattern library kept in the browser, plus a bundle file to share it.
 * Save a pattern, browse, search, preview, insert. The bundle file has no button of its own:
 * it goes out through the existing export dialog and comes in through the existing open path.
 * A mock: nothing is stored.
 */
import React, { useState } from 'react';
import { Play, Square, Search } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Toggle } from '@components/controls/Toggle';
import { DraftNotes, DraftSection, INPUT_CLASS, MiniPattern, SELECT_CLASS, SolidBadge, useDemoTick } from './draftParts';

interface Entry { id: number; name: string; tag: string; rows: number; channels: number[]; from: string; isNew?: boolean }

const INITIAL: Entry[] = [
  { id: 1, name: 'Four on the floor', tag: 'Drums', rows: 16, channels: [0, 1, 2], from: 'Night Drive' },
  { id: 2, name: 'Broken beat fill', tag: 'Drums', rows: 16, channels: [0, 1, 2], from: 'Night Drive' },
  { id: 3, name: 'Acid line in A minor', tag: 'Bass', rows: 16, channels: [3], from: 'Cellar Tape' },
  { id: 4, name: 'Octave bass', tag: 'Bass', rows: 16, channels: [3], from: 'Untitled 12' },
  { id: 5, name: 'Chord stabs', tag: 'Chords', rows: 16, channels: [4, 5], from: 'Cellar Tape' },
  { id: 6, name: 'Arpeggio up and down', tag: 'Melody', rows: 16, channels: [6], from: 'Bundle: friend-pack' },
  { id: 7, name: 'Full break, eight channels', tag: 'Full pattern', rows: 16, channels: [0, 1, 2, 3, 4], from: 'Bundle: friend-pack' },
];
const TAGS = ['All', 'Drums', 'Bass', 'Chords', 'Melody', 'Full pattern'];
const TAG_OPTIONS = TAGS.map((t) => ({ value: t, label: t === 'All' ? 'All kinds' : t }));

interface BrowserProps { layout: 'panel' | 'dialog' }

const LibraryBrowser: React.FC<BrowserProps> = ({ layout }) => {
  const [entries, setEntries] = useState(INITIAL);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('All');
  const [selectedId, setSelectedId] = useState(1);
  const [previewing, setPreviewing] = useState(false);
  const [inserted, setInserted] = useState<string | null>(null);
  const tick = useDemoTick(previewing, 160);

  const shown = entries.filter((e) => (tag === 'All' || e.tag === tag) && e.name.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = entries.find((e) => e.id === selectedId) ?? entries[0];
  const save = () => {
    const id = entries.length + 1;
    setEntries([{ id, name: `Pattern 03 from this song (${id - INITIAL.length})`, tag: 'Full pattern', rows: 16, channels: [0, 1, 3, 4], from: 'This song', isNew: true }, ...entries]);
    setSelectedId(id);
    setTag('All');
    setQuery('');
  };

  const list = (
    <div className={`flex flex-col gap-1.5 ${layout === 'panel' ? '' : 'w-72 shrink-0'}`}>
      <div className="flex gap-1.5">
        <label className="relative flex-1 min-w-0">
          <Search size={12} className="absolute left-1.5 top-1.5 text-text-muted" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search patterns" aria-label="Search patterns" className={`${INPUT_CLASS} w-full pl-6`} />
        </label>
        <CustomSelect value={tag} onChange={setTag} options={TAG_OPTIONS} className={`${SELECT_CLASS} w-28`} />
      </div>
      <div role="listbox" aria-label="Library patterns" className="h-[188px] overflow-y-auto rounded border border-dark-border bg-dark-bg">
        {shown.map((e) => (
          <div
            key={e.id}
            role="option"
            aria-selected={e.id === selected.id}
            onClick={() => { setSelectedId(e.id); setInserted(null); }}
            className={`px-2 py-1 flex items-center gap-2 cursor-pointer border-b border-dark-border last:border-b-0 ${e.id === selected.id ? 'bg-dark-bgActive' : 'hover:bg-dark-bgHover'}`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[11px] text-text-primary truncate">{e.name}</div>
              <div className="text-[10px] text-text-secondary truncate">{e.tag}, <span className="font-mono">{e.rows}</span> rows, <span className="font-mono">{e.channels.length}</span> {e.channels.length === 1 ? 'channel' : 'channels'}. From {e.from}</div>
            </div>
            {e.isNew && <SolidBadge tone="success">Saved</SolidBadge>}
          </div>
        ))}
        {shown.length === 0 && <div className="p-3 text-[11px] text-text-secondary">No pattern matches. Clear the search or pick All kinds.</div>}
      </div>
      <div className="text-[10px] text-text-secondary"><span className="font-mono">{entries.length}</span> patterns, kept in this browser. They stay when you close the song.</div>
    </div>
  );

  const preview = (
    <div className="flex flex-col gap-1.5 min-w-0">
      <div className="flex items-center gap-1.5">
        <Button size="sm" variant="default" className="font-normal" icon={previewing ? <Square size={11} /> : <Play size={11} />} onClick={() => setPreviewing((p) => !p)}>
          {previewing ? 'Stop preview' : 'Preview'}
        </Button>
        <span className="text-[11px] text-text-primary truncate">{selected.name}</span>
      </div>
      <div className="overflow-x-auto"><MiniPattern seed={selected.id} channels={selected.channels} rows={layout === 'panel' ? 8 : 12} playRow={previewing ? tick % (layout === 'panel' ? 8 : 12) : undefined} /></div>
      <div className="text-[10px] text-text-secondary">Preview plays with the instruments of the open song on the same channels.</div>
      <div className="flex items-center gap-1.5 flex-wrap">
        <Button size="sm" variant="primary" className="font-normal" onClick={() => setInserted('Added as pattern 0C at the end of the song')}>Insert as new pattern</Button>
        <Button size="sm" variant="default" className="font-normal" onClick={() => setInserted('Pasted at the cursor in pattern 03')}>Paste at cursor</Button>
        {inserted && <SolidBadge tone="success">{inserted}</SolidBadge>}
      </div>
    </div>
  );

  const header = (
    <div className="h-7 px-2 flex items-center gap-2 bg-dark-bgTertiary border-b border-dark-border">
      <span className="text-[11px] font-medium text-text-primary">Pattern library</span>
      <Button size="sm" variant="default" className="ml-auto font-normal" onClick={save}>Save current pattern</Button>
    </div>
  );

  if (layout === 'dialog') {
    return (
      <div className="w-[760px] rounded border border-dark-borderLight bg-dark-bgSecondary shadow-lg">
        {header}
        <div className="p-2.5 flex gap-3">{list}{preview}</div>
      </div>
    );
  }
  return (
    <div className="flex rounded border border-dark-border overflow-hidden">
      <div className="p-2 bg-dark-bg flex flex-col gap-1">
        <span className="text-[10px] text-text-secondary">Pattern editor, pattern <span className="font-mono">03</span></span>
        <MiniPattern seed={40} channels={[0, 1, 3, 4]} rows={20} cursor={{ row: 4, channel: 3 }} />
      </div>
      <aside className="w-[340px] shrink-0 border-l border-dark-border bg-dark-bgSecondary">
        {header}
        <div className="p-2 flex flex-col gap-2.5">{list}{preview}</div>
      </aside>
    </div>
  );
};

/** The bundle file inside the paths the app already has. */
const BundlePath: React.FC = () => {
  const [picked, setPicked] = useState<number[]>([1, 2, 3]);
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <div className="flex gap-3 flex-wrap items-start">
      <div className="w-[420px] rounded border border-dark-borderLight bg-dark-bgSecondary">
        <div className="h-7 px-2 flex items-center bg-dark-bgTertiary border-b border-dark-border text-[11px] font-medium text-text-primary">Export (the existing dialog)</div>
        <div className="p-2.5 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-text-secondary w-12">Format</span>
            <CustomSelect value="bundle" onChange={() => {}} options={[{ value: 'song', label: 'DEViLBOX song' }, { value: 'wav', label: 'Audio file' }, { value: 'bundle', label: 'Pattern library bundle' }]} className={`${SELECT_CLASS} flex-1`} />
          </div>
          <div className="rounded border border-dark-border bg-dark-bg">
            {INITIAL.slice(0, 5).map((e) => (
              <div key={e.id} className="px-2 h-7 flex items-center gap-2 text-[11px] text-text-primary">
                <Toggle label={e.name} hideLabel size="sm" value={picked.includes(e.id)} onChange={() => toggle(e.id)} />
                {e.name}
                <span className="ml-auto text-[10px] text-text-secondary">{e.tag}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-text-secondary">One file with <span className="font-mono">{picked.length}</span> patterns. Instruments are not inside it.</span>
            <Button size="sm" variant="primary" className="ml-auto font-normal">Export</Button>
          </div>
        </div>
      </div>
      <div className="w-[420px] rounded border border-dark-borderLight bg-dark-bgSecondary">
        <div className="h-7 px-2 flex items-center bg-dark-bgTertiary border-b border-dark-border text-[11px] font-medium text-text-primary">Open or drop a bundle file (the existing open path)</div>
        <div className="p-2.5 flex flex-col gap-2 text-[11px] text-text-primary">
          <div>friend-pack is a pattern library bundle with <span className="font-mono">12</span> patterns. The open song stays as it is.</div>
          <div className="text-text-secondary"><span className="font-mono">2</span> patterns have the same name as ones you have. They are added beside yours, nothing is replaced.</div>
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" className="font-normal">Cancel</Button>
            <Button size="sm" variant="primary" className="font-normal">Add to library</Button>
          </div>
        </div>
      </div>
    </div>
  );
};

const PatternLibraryDraft: React.FC = () => (
  <>
    <DraftSection title="A. A panel docked beside the pattern editor" recommended tradeOff="The song stays in view while you browse and insert. Costs 340 pixels of width while open.">
      <LibraryBrowser layout="panel" />
    </DraftSection>
    <DraftSection title="B. A dialog over the editor" tradeOff="A bigger preview and no width taken. It covers the song, and you open it again for every insert.">
      <LibraryBrowser layout="dialog" />
    </DraftSection>
    <DraftSection title="The bundle file" tradeOff="No new load or save button. Out through the export dialog, in through open and drag and drop.">
      <BundlePath />
    </DraftSection>
    <DraftNotes
      exists={[
        'Export Pattern in the pattern right-click menu and the pattern order list (.xp), one pattern to one file.',
        'The tracker store can add a pattern from data (importPattern); the export and open dialogs are the single file path.',
        'No library, no search, no preview of a pattern outside the song. The share folder holds only share-link dialogs.',
      ]}
      questions={[
        'A or B?',
        'Where does Save current pattern live when the panel is closed: the pattern right-click menu next to Export Pattern?',
        'Does a saved pattern carry its instruments, or only the notes (this draft: only notes, played with the open song\'s instruments)?',
        'Can a part be saved (a selection or one channel), or always the whole pattern?',
        'Kinds (Drums, Bass and so on): typed freely by you, or a fixed list?',
      ]}
    />
  </>
);

export default PatternLibraryDraft;
