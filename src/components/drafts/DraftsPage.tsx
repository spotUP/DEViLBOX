/**
 * Visual drafts page: http://localhost:5174/?quiet&drafts (development builds only, see draftsFlag.ts).
 * Looks to compare before a feature is built. Demo state only: no audio, no store writes, no wiring.
 *
 * Add a draft: write one file here that default-exports a component, then add one row to DRAFTS.
 * `&draft=<id>` opens a draft directly; `&mode=light|dark|original` sets the app theme mode on load.
 */
import React, { useEffect, useState } from 'react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { useThemeStore } from '@stores/useThemeStore';
import { THEME_MODES, type ThemeMode } from '@stores/themeMode';
import { reportRevealPartWhenPainted } from '@/lib/startup/revealGate';
import { SolidBadge } from './draftParts';
import EqSpectrumDraft from './EqSpectrumDraft';
import SendPanColumnsDraft from './SendPanColumnsDraft';
import MixerDraft from './MixerDraft';
import AutomationDraft from './AutomationDraft';
import AutomationLanesLookDraft from './AutomationLanesLookDraft';
import PatternLibraryDraft from './PatternLibraryDraft';
import SideBySideDraft from './SideBySideDraft';
import SoundFontZonesDraft from './SoundFontZonesDraft';
import ClipLauncherDraft from './ClipLauncherDraft';
import McpSwitchDraft from './McpSwitchDraft';
import TfmxTimeDraft from './TfmxTimeDraft';
import TfmxOriginalDraft from './TfmxOriginalDraft';
import { TfmxRulerRowsDraft, TfmxSideLanesDraft } from './TfmxRowsDraft';
import XyPadDraft from './XyPadDraft';
import MacroModulatorDraft from './MacroModulatorDraft';
import CoverDesignerDraft from './CoverDesignerDraft';
import UpRoughTingDraft from './UpRoughTingDraft';
import UpRoughTingDesktopDraft from './UpRoughTingDesktopDraft';

interface DraftEntry {
  id: string;
  title: string;
  summary: string;
  Component: React.ComponentType;
}

const DRAFTS: DraftEntry[] = [
  { id: 'gf1', title: 'Spectrum behind equaliser curve', summary: 'The live signal drawn behind the curve of the parametric equaliser.', Component: EqSpectrumDraft },
  { id: 'gf2', title: 'Send and pan columns', summary: 'Pan and send amounts as pattern columns beside note, instrument, volume and effect.', Component: SendPanColumnsDraft },
  { id: 'gf3', title: 'Mixer groups, slots and delay', summary: 'Eight channels, two group buses and the master. Eight inserts and six sends per strip.', Component: MixerDraft },
  { id: 'gf4', title: 'Automation lanes and blend modes', summary: 'Song-wide lanes next to pattern lanes, a blend mode per lane, and lanes made by touching a knob.', Component: AutomationDraft },
  { id: 'lanes-look', title: 'Automation lanes in the pattern', summary: 'Today next to three looks for the lanes in the pattern view, on one real pattern, at rest, under the pointer, while editing and while playing.', Component: AutomationLanesLookDraft },
  { id: 'gf5', title: 'Pattern library', summary: 'Patterns kept in the browser to search, preview and insert, and a bundle file to share them.', Component: PatternLibraryDraft },
  { id: 'gf6', title: 'Patterns side by side', summary: 'Two or three patterns open at once, each editable, with copy and paste between them.', Component: SideBySideDraft },
  { id: 'gf7', title: 'SoundFont zone editor', summary: 'Key and velocity zones of a SoundFont instrument, with root key, tuning, loop and sample per zone.', Component: SoundFontZonesDraft },
  { id: 'gf8', title: 'Clip launcher', summary: 'A view of its own: a column per channel, a row per scene, clips that queue and loop.', Component: ClipLauncherDraft },
  { id: 'gf9', title: 'AI agent control switch', summary: 'The setting that lets an AI agent control the app, the pairing step and the sign while one is connected.', Component: McpSwitchDraft },
  { id: 'tfmx-a', title: 'TFMX on one time axis', summary: 'Arrangement and pattern lanes in song time: tracks as lanes, patterns as blocks, every command at its own tick.', Component: TfmxTimeDraft },
  { id: 'tfmx-b', title: 'TFMX as its own editor', summary: 'The trackstep table and one command list per track, each at its own position.', Component: TfmxOriginalDraft },
  { id: 'tfmx-c', title: 'TFMX rows: text at its own height', summary: 'Full-height rows on the ruler. A command closer than a row to the one before it moves to a second text column, at its exact height.', Component: TfmxSideLanesDraft },
  { id: 'tfmx-d', title: 'TFMX rows: text on ruler rows', summary: 'Every command in a full-height ruler row, commands of one row side by side, a mark at each exact height.', Component: TfmxRulerRowsDraft },
  { id: 'xy-pad', title: 'X/Y effect pad', summary: 'Hold a key and the whole window is the pad. Three layouts of the small strip with four effect slots, Hold, target and saved sets.', Component: XyPadDraft },
  { id: 'macros', title: 'Macro knobs and modulators', summary: 'Four macro knobs, an LFO, an envelope and a step sequencer on Wobble Bass. Two ways to assign them, and how a modulated knob shows it.', Component: MacroModulatorDraft },
  { id: 'cover', title: 'Cover designer', summary: 'Text, six tracker styles and a background, shown live as flat cover, vinyl with sleeve, CD case and cassette with inlay.', Component: CoverDesignerDraft },
  { id: 'up-rough-ting', title: 'Up Rough Ting front', summary: 'The drawn front of our dub and dancehall rhythm box, laid out as the box that inspired it. Local state only, no sound yet.', Component: UpRoughTingDraft },
  { id: 'up-rough-ting-desktop', title: 'Up Rough Ting desktop view', summary: 'The same box laid out for a mouse and a wide window: all 48 pads, four group strips, the main effect and the editor of the chosen pad at once. Local state only, no sound.', Component: UpRoughTingDesktopDraft },
];

const params = new URLSearchParams(window.location.search);
const MODE_TABS = THEME_MODES.map((m) => ({ id: m.value, label: m.label }));

const DraftsPage: React.FC = () => {
  const [activeId, setActiveId] = useState(() => DRAFTS.find((d) => d.id === params.get('draft'))?.id ?? DRAFTS[0].id);
  const themeMode = useThemeStore((s) => s.themeMode);
  const setThemeMode = useThemeStore((s) => s.setThemeMode);

  useEffect(() => {
    const mode = params.get('mode');
    if (THEME_MODES.some((m) => m.value === mode)) setThemeMode(mode as ThemeMode);
    reportRevealPartWhenPainted('app');
  }, [setThemeMode]);

  const select = (id: string) => {
    setActiveId(id);
    const next = new URLSearchParams(window.location.search);
    next.set('draft', id);
    window.history.replaceState(null, '', `?${next.toString().replace(/=(?=&|$)/g, '')}`);
  };

  const active = DRAFTS.find((d) => d.id === activeId) ?? DRAFTS[0];
  return (
    <div className="h-screen flex flex-col bg-dark-bg text-text-primary font-sans">
      <header className="h-9 shrink-0 px-3 flex items-center gap-2 bg-dark-bgSecondary border-b border-dark-border">
        <span className="text-xs font-medium">DEViLBOX visual drafts</span>
        <SolidBadge>Draft</SolidBadge>
        <span className="text-[11px] text-text-secondary">Looks only. Nothing here plays sound or changes a song.</span>
        <span className="ml-auto text-[11px] text-text-secondary">Theme mode</span>
        <TabStrip tabs={MODE_TABS} active={themeMode} onChange={setThemeMode} ariaLabel="Theme mode" className="w-64" />
      </header>
      <div className="flex-1 min-h-0 flex">
        <nav aria-label="Drafts" className="w-60 shrink-0 p-2 flex flex-col gap-1 bg-dark-bgSecondary border-r border-dark-border overflow-y-auto">
          {DRAFTS.map((d) => (
            <Button
              key={d.id}
              variant="ghost"
              size="sm"
              fullWidth
              aria-current={d.id === active.id}
              onClick={() => select(d.id)}
              className={`!justify-start !h-auto py-1.5 text-left whitespace-normal font-normal ${d.id === active.id ? 'bg-dark-bgActive text-text-primary' : ''}`}
            >
              {d.title}
            </Button>
          ))}
        </nav>
        <main className="flex-1 min-w-0 overflow-auto p-4 flex flex-col gap-3">
          <div className="flex items-baseline gap-2">
            <h1 className="text-sm font-medium">{active.title}</h1>
            <SolidBadge>Draft</SolidBadge>
            <span className="text-[11px] text-text-secondary">{active.summary}</span>
          </div>
          <active.Component />
        </main>
      </div>
    </div>
  );
};

export default DraftsPage;
