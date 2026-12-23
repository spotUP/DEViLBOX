/**
 * Dub deck, piano roll, arrangement, song information, help and save for a phone and a tablet.
 * Every control comes from round3Inventories.ts through ControlPage, so a screen cannot lose one.
 * Mock code: demo state only.
 */
import React, { useRef, useState } from 'react';
import { TabStrip } from '@components/ui/TabStrip';
import { DEMO_CHANNELS, noise } from '@components/drafts/draftParts';
import { ControlPage, type WiredPresses } from './ControlPages';
import { ListRow, TopBar, useForm } from './mockParts';
import {
  ARRANGEMENT_CONTROLS, ARRANGEMENT_PAGES, DUB_DECK_CONTROLS, DUB_PAGES, HELP_CONTROLS, HELP_PAGES, PIANO_ROLL_CONTROLS,
  SAVE_CONTROLS, SONG_INFORMATION_CONTROLS, drawnControls, type MockPage, type ViewControl,
} from './round3Inventories';

const PINNED_BAR = 'shrink-0 bg-dark-bgSecondary border-t border-dark-border';
const SAFE_BOTTOM = 'pb-[max(8px,env(safe-area-inset-bottom))]';

const Pinned: React.FC<{ controls: readonly ViewControl[]; portrait: boolean; wired?: WiredPresses }> = ({ controls, portrait, wired }) => {
  const count = drawnControls(controls, 'pinned').length;
  if (count === 0) return null;
  return (
    <div className={`${PINNED_BAR} ${portrait ? SAFE_BOTTOM : ''}`}>
      <ControlPage controls={controls} page="pinned" cols={count >= 3 ? 'grid-cols-3' : 'grid-cols-2'} wired={wired} />
    </div>
  );
};

/* --------------------------------------------------------------- Dub deck */

const MOVE_COLS = { phonePortrait: 'grid-cols-3', phoneLandscape: 'grid-cols-5', tabletPortrait: 'grid-cols-4', tabletLandscape: 'grid-cols-6' } as const;

/**
 * Dub deck, every control of the real deck placed. The move pads are the instrument, so they come first and get
 * the screen: three across on a phone, the whole grid beside a side panel elsewhere. Hold All Channels, Tape Stop
 * and Kill never leave the screen. The channel card of the real deck is drawn once, for the aimed channel.
 */
export const DubDeckMock: React.FC = () => {
  const form = useForm();
  const portrait = form === 'phonePortrait';
  const [tab, setTab] = useState(portrait ? 'moves' : 'channels');
  const pinned = <Pinned controls={DUB_DECK_CONTROLS} portrait={portrait} />;
  const page = (id: string) => <ControlPage controls={DUB_DECK_CONTROLS} page={id} cols={id === 'moves' ? MOVE_COLS[form] : 'grid-cols-3'} />;
  if (portrait) {
    return (
      <div className="h-full flex flex-col">
        <TopBar title="Dub deck" />
        <TabStrip tabs={DUB_PAGES} active={tab} onChange={setTab} ariaLabel="Dub deck sections" tabHeight={44} className="shrink-0" />
        <div className="flex-1 min-h-0 overflow-y-auto">{page(tab)}</div>
        {pinned}
      </div>
    );
  }
  return (
    <div className="h-full flex flex-col">
      {form !== 'phoneLandscape' && <TopBar title="Dub deck" />}
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto">{page('moves')}</div>
          {pinned}
        </div>
        <div className={`shrink-0 flex flex-col bg-dark-bgSecondary border-l border-dark-border ${form === 'phoneLandscape' ? 'w-[320px]' : 'w-[360px]'}`}>
          <TabStrip tabs={DUB_PAGES.slice(1)} active={tab} onChange={setTab} ariaLabel="Dub deck sections" tabHeight={44} className="shrink-0" />
          <div className="flex-1 min-h-0 overflow-y-auto">{page(tab)}</div>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------ The general screen */

interface ViewScreenProps {
  title: string;
  controls: readonly ViewControl[];
  pages?: readonly MockPage[];
  /** What the view shows above its controls: the drawn surface, a list, a text. */
  surface?: (page: string) => React.ReactNode;
  cols?: string;
  wired?: WiredPresses;
}

/** A full page in place of a dialog: title, tabs when the view has pages, the surface, the controls, the pinned bar. */
const ViewScreen: React.FC<ViewScreenProps> = ({ title, controls, pages, surface, cols = 'grid-cols-2', wired }) => {
  const form = useForm();
  const [tab, setTab] = useState(pages?.[0].id ?? 'main');
  const wide = form !== 'phonePortrait';
  return (
    <div className="h-full flex flex-col">
      <TopBar title={title} />
      {pages && <TabStrip tabs={pages} active={tab} onChange={setTab} ariaLabel={`${title} sections`} tabHeight={44} className="shrink-0" />}
      <div className={`flex-1 min-h-0 ${wide && surface ? 'flex' : 'overflow-y-auto'}`}>
        {surface && <div className={wide ? 'flex-1 min-w-0 overflow-y-auto' : ''}>{surface(tab)}</div>}
        <div className={wide && surface ? 'w-[340px] shrink-0 overflow-y-auto bg-dark-bgSecondary border-l border-dark-border' : ''}>
          <ControlPage controls={controls} page={tab} cols={wide && !surface ? 'grid-cols-4' : cols} wired={wired} />
        </div>
      </div>
      <Pinned controls={controls} portrait={form === 'phonePortrait'} wired={wired} />
    </div>
  );
};

/* ------------------------------------------------------------- Piano roll */

const ROLL_PITCHES = ['C-5', 'B-4', 'A#4', 'A-4', 'G#4', 'G-4', 'F#4', 'F-4', 'E-4', 'D#4', 'D-4', 'C#4', 'C-4'];
interface RollNote { row: number; at: number; length: number }
const ROLL_STEPS = 16;
const ROLL_NOTES: readonly RollNote[] = [{ row: 12, at: 0, length: 4 }, { row: 8, at: 4, length: 2 }, { row: 5, at: 6, length: 4 }, { row: 8, at: 10, length: 2 }, { row: 0, at: 12, length: 4 }];
const noteKey = (n: RollNote): string => `${n.row}:${n.at}`;

interface RollSurfaceProps {
  notes: readonly RollNote[];
  erase: boolean;
  onPlace: (row: number, at: number) => void;
  /** `dragged`: the note was wiped by the Erase finger, so the whole stroke is one step for Undo. */
  onRemove: (key: string, dragged: boolean) => void;
  onStroke: () => void;
}

const RollSurface: React.FC<RollSurfaceProps> = ({ notes, erase, onPlace, onRemove, onStroke }) => {
  const wipe = (e: React.PointerEvent): void => {
    if (!erase || (e.type === 'pointermove' && e.buttons === 0)) return;
    const key = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-note]')?.dataset.note;
    if (key) onRemove(key, true);
  };
  return (
    // Under Erase the finger wipes, so it must not scroll the page.
    <div className={`p-2 ${erase ? 'touch-none' : ''}`} onPointerDown={(e) => { onStroke(); wipe(e); }} onPointerMove={wipe}>
      {ROLL_PITCHES.map((p, row) => (
        <div key={p} className="flex items-stretch h-11 border-b border-dark-border">
          <span className={`w-11 shrink-0 flex items-center justify-center font-mono text-[10px] ${p[1] === '#' ? 'bg-dark-bg text-text-muted' : 'bg-dark-bgTertiary text-text-secondary'}`}>{p}</span>
          <div className="relative flex-1 min-w-0 bg-dark-bgSecondary"
            onClick={(e) => {
              if (erase || e.target !== e.currentTarget) return;
              const box = e.currentTarget.getBoundingClientRect();
              onPlace(row, Math.min(ROLL_STEPS - 2, Math.floor(((e.clientX - box.left) / box.width) * ROLL_STEPS)));
            }}>
            {notes.filter((n) => n.row === row).map((n) => (
              <div key={n.at} role="button" data-note={noteKey(n)} aria-label={`Note ${p}, ${n.length} steps: tap to remove`}
                className={`absolute inset-y-1 flex justify-end rounded ${erase ? 'bg-accent-error' : 'bg-accent-primary'}`}
                style={{ left: `${(n.at / ROLL_STEPS) * 100}%`, width: `${(n.length / ROLL_STEPS) * 100}%` }}
                onClick={() => { if (!erase) onRemove(noteKey(n), false); }}>
                <span className="w-3 h-full rounded-r bg-accent-highlight" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

/**
 * Piano roll: rows at finger height, every note with a grip on its right edge, zoom as a fader in place of the wheel.
 * A note goes two ways: a tap removes it, as on the desktop, and under Erase a dragged finger wipes every note it
 * crosses (the notes turn to the error colour while Erase is on). Undo is pinned beside Erase; one stroke is one step.
 * A tap on a note has no other meaning here: length is the grip, and the real view has no select or move.
 */
export const PianoRollMock: React.FC = () => {
  const [roll, setRoll] = useState<{ notes: readonly RollNote[]; past: ReadonlyArray<readonly RollNote[]> }>({ notes: ROLL_NOTES, past: [] });
  const [erase, setErase] = useState(false);
  const inStroke = useRef(false);
  const edit = (change: (notes: readonly RollNote[]) => readonly RollNote[], joined = false): void => setRoll((r) => {
    const notes = change(r.notes);
    return notes.length === r.notes.length ? r : { notes, past: joined ? r.past : [...r.past, r.notes] };
  });
  const wired: WiredPresses = {
    erase: { on: erase, press: () => setErase((v) => !v) },
    undo: { press: () => setRoll((r) => (r.past.length === 0 ? r : { notes: r.past[r.past.length - 1], past: r.past.slice(0, -1) })) },
  };
  return (
    <ViewScreen title="Piano roll" controls={PIANO_ROLL_CONTROLS} wired={wired} surface={() => (
      <RollSurface notes={roll.notes} erase={erase} onStroke={() => { inStroke.current = false; }}
        onPlace={(row, at) => edit((notes) => (notes.some((n) => n.row === row && n.at < at + 2 && at < n.at + n.length) ? notes : [...notes, { row, at, length: 2 }]))}
        onRemove={(key, dragged) => { edit((notes) => notes.filter((n) => noteKey(n) !== key), dragged && inStroke.current); if (dragged) inStroke.current = true; }} />
    )} />
  );
};

/* ------------------------------------------------------------ Arrangement */

const ORDER = [0, 1, 1, 2, 3, 2, 4, 5];
const TRACKS = DEMO_CHANNELS.slice(0, 4);

const ArrangementSurface: React.FC<{ page: string }> = ({ page }) => (page === 'order'
  ? <div>{ORDER.map((pattern, i) => <ListRow key={i} title={`Position ${i}`} detail={`Pattern ${pattern}`} selected={i === 2} />)}</div>
  : (
    <div className="p-2 grid grid-cols-[44px_repeat(4,minmax(0,1fr))] gap-1 font-mono text-[11px]">
      <span />
      {TRACKS.map((t) => <span key={t.name} className="h-11 flex items-center justify-center font-sans text-text-secondary truncate">{t.name}</span>)}
      {ORDER.map((pattern, i) => (
        <React.Fragment key={i}>
          <span className="h-11 flex items-center justify-center text-text-muted">{i}</span>
          {TRACKS.map((t, ch) => (
            <span key={t.name} className={`h-11 flex items-center justify-center rounded ${i === 2 && ch === 1 ? 'bg-accent-primary text-text-inverse' : 'bg-dark-bgTertiary text-text-primary'}`}>
              {noise(i * 9 + ch) > 0.25 ? pattern : '--'}
            </span>
          ))}
        </React.Fragment>
      ))}
    </div>
  ));

/** Arrangement: the order as tall rows, the matrix with slots at finger size; a held finger opens the menu the right mouse button opens. */
export const ArrangementMock: React.FC = () => (
  <ViewScreen title="Arrangement" controls={ARRANGEMENT_CONTROLS} pages={ARRANGEMENT_PAGES} surface={(page) => <ArrangementSurface page={page} />} />
);

/* --------------------------------------------- Song information, help, save */

/** Song information: a full page, one field per row on a phone, Cancel and Save pinned. */
export const SongInformationMock: React.FC = () => <ViewScreen title="Song information" controls={SONG_INFORMATION_CONTROLS} />;

const HELP_TEXT: Record<string, readonly string[]> = {
  manual: ['Part 1: Getting started', '1. The tracker grid', '2. Instruments', 'Part 2: Playing live', '3. DJ decks', '4. Dub deck'],
  shortcuts: ['Play or stop', 'Next pattern', 'Previous pattern', 'Octave up', 'Octave down'],
  effects: ['0xy Arpeggio', '1xx Portamento up', '2xx Portamento down', '3xx Tone portamento', '4xy Vibrato'],
  'chip-effects': ['10xx Set waveform', '11xx Set noise mode', '12xx Set duty cycle'],
  tutorial: ['Step 1 of 8', 'Place a note in the grid, then press play.'],
};

/** Help: the five tabs of the dialog as a full page; the manual keeps search, contents and previous or next chapter. */
export const HelpMock: React.FC = () => (
  <ViewScreen title="Help" controls={HELP_CONTROLS} pages={HELP_PAGES} cols="grid-cols-2"
    surface={(page) => <div>{HELP_TEXT[page].map((line) => <ListRow key={line} title={line} />)}</div>} />
);

const SAVE_FILES = [{ title: 'Songs', detail: 'Folder' }, { title: 'night-drive.dbx', detail: '3 versions' }, { title: 'acid-test.mod', detail: '1 version' }];

/** Save: one press saves; Save As is the file browser as a full page with the filename and Save pinned. */
export const SaveMock: React.FC = () => (
  <ViewScreen title="Save" controls={SAVE_CONTROLS} surface={() => <div>{SAVE_FILES.map((f, i) => <ListRow key={f.title} title={f.title} detail={f.detail} selected={i === 1} />)}</div>} />
);
