/** Dub deck, master effects, VJ view and export for a phone and a tablet. Mock code: demo state only. */
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Layers, List, MonitorUp, Shuffle, SkipForward } from 'lucide-react';
import { TabStrip } from '@components/ui/TabStrip';
import { DEMO_CHANNELS, DemoFader, DemoKnob, noise } from '@components/drafts/draftParts';
import { IconButton, LabeledSelect, ListRow, Panel, SheetInPlace, TopBar, TouchButton, TouchToggle, useForm } from './mockParts';

/* --------------------------------------------------------------- Dub deck */

/** The moves of the real deck, in its order. Stop is not in the list: it is pinned. */
const DUB_MOVES = ['Slam', 'Kick', 'Crack', 'Ping', 'Radio', 'Sub', 'Reverse', 'Backward', 'Throw', 'Rise', 'Filter', 'Dub Mute', 'Drop', 'Version Drop', 'Riddim', 'Toast',
  'Siren', 'Scream', 'Bass', 'Crush Bass', 'Ghost', 'Wide', 'Wobble', 'Sub Harmonic', 'Liquid', 'Sweep', 'Ring', 'Starve', 'Ping-Pong'];
const DUB_BUS_KNOBS = ['Return Gain', 'High Pass Cutoff', 'High Pass Resonance', 'Tape Wear', 'Spring Wet', 'Echo Intensity', 'Echo Wet', 'Plate Mix',
  'Feedback High Pass', 'Feedback Low Pass', 'Sidechain Duck', 'Bass Shelf', 'Mid Scoop', 'Stereo Width'];
const DUB_BUS_TOGGLES = ['Bus Enabled', 'Echo Sync', 'Ping-Pong'];
const DUB_DECK_KNOBS = ['Intensity', 'Vinyl', 'Shape', 'Sub', 'Bass', 'Mid', 'Width', 'Sweep', 'Rate'];

const DubMoves: React.FC<{ cols: string }> = ({ cols }) => {
  const [held, setHeld] = useState<string[]>(['Wobble']);
  return (
    <div className={`grid ${cols} gap-1.5 p-2`}>
      {DUB_MOVES.map((m) => (
        <TouchButton key={m} latched={held.includes(m)} onClick={() => setHeld((h) => (h.includes(m) ? h.filter((x) => x !== m) : [...h, m]))} className="min-h-[56px]">{m}</TouchButton>
      ))}
    </div>
  );
};

const DubSends: React.FC = () => (
  <div className="p-2 flex flex-col gap-1">
    {DEMO_CHANNELS.slice(0, 8).map((c, i) => (
      <div key={c.name} className="min-h-[48px] flex items-center gap-2">
        <span className="w-16 shrink-0 text-[11px] text-text-secondary truncate">{c.name}</span>
        <div className="flex-1 min-w-0"><DemoFader initial={noise(i * 5) * 0.7} min={0} max={1} orientation="horizontal" fillWidth /></div>
      </div>
    ))}
  </div>
);

const DubToggles: React.FC = () => {
  const [on, setOn] = useState([true, true, false]);
  return (
    <>{DUB_BUS_TOGGLES.map((t, i) => (
      <div key={t} className="flex flex-col items-center gap-1">
        <TouchToggle label={t} value={on[i]} onChange={(v) => setOn((s) => s.map((x, j) => (j === i ? v : x)))} />
        <span className="text-[10px] text-text-secondary text-center leading-tight">{t}</span>
      </div>
    ))}</>
  );
};

const DubKnobs: React.FC<{ names: string[]; cols: string; children?: React.ReactNode }> = ({ names, cols, children }) => (
  <div className={`grid ${cols} gap-x-1 gap-y-3 p-2 justify-items-center items-start`}>
    {children}
    {names.map((n, i) => <DemoKnob key={n} initial={noise(n.length * 11 + i)} min={0} max={1} label={n} size="md" />)}
  </div>
);

const DUB_TABS = [{ id: 'moves', label: 'Moves' }, { id: 'deck', label: 'Deck' }, { id: 'sends', label: 'Sends' }, { id: 'bus', label: 'Bus' }];

/**
 * Dub deck. The move pads are the instrument, so they get the screen: three across on a phone, the whole
 * grid beside a side panel elsewhere. Stop and Hold stay pinned. The control list here is sampled from
 * the real deck, not yet a full inventory.
 */
export const DubDeckMock: React.FC = () => {
  const form = useForm();
  const portrait = form === 'phonePortrait';
  const [tab, setTab] = useState(portrait ? 'moves' : 'deck');
  const [hold, setHold] = useState(false);
  const selects = (
    <div className="p-2 flex gap-2">
      <LabeledSelect label="Style" options={['King Tubby', 'Scientist', 'Lee Perry', 'Mad Professor']} className="flex-1" />
      <LabeledSelect label="Echo engine" options={['Tape echo', 'Bucket brigade', 'Digital']} className="flex-1" />
    </div>
  );
  const side: Record<string, React.ReactNode> = {
    moves: <DubMoves cols="grid-cols-3" />,
    deck: <>{selects}<DubKnobs names={DUB_DECK_KNOBS} cols="grid-cols-4" /></>,
    sends: <DubSends />,
    bus: <DubKnobs names={DUB_BUS_KNOBS} cols="grid-cols-4"><DubToggles /></DubKnobs>,
  };
  const pinned = (
    <div className={`shrink-0 flex gap-2 p-2 bg-dark-bgSecondary border-t border-dark-border ${portrait ? 'pb-[max(8px,env(safe-area-inset-bottom))]' : ''}`}>
      <TouchButton latched={hold} onClick={() => setHold((h) => !h)} className="flex-1">Hold all channels</TouchButton>
      <TouchButton variant="danger" className="flex-1">Stop</TouchButton>
    </div>
  );
  if (portrait) {
    return (
      <div className="h-full flex flex-col">
        <TopBar title="Dub deck" />
        <TabStrip tabs={DUB_TABS} active={tab} onChange={setTab} ariaLabel="Dub deck sections" tabHeight={44} className="shrink-0" />
        <div className="flex-1 min-h-0 overflow-y-auto">{side[tab]}</div>
        {pinned}
      </div>
    );
  }
  return (
    <div className="h-full flex flex-col">
      {form !== 'phoneLandscape' && <TopBar title="Dub deck" />}
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto"><DubMoves cols={form === 'tabletLandscape' ? 'grid-cols-6' : form === 'tabletPortrait' ? 'grid-cols-4' : 'grid-cols-5'} /></div>
          {pinned}
        </div>
        <div className={`shrink-0 flex flex-col bg-dark-bgSecondary border-l border-dark-border ${form === 'phoneLandscape' ? 'w-[320px]' : 'w-[360px]'}`}>
          <TabStrip tabs={DUB_TABS.slice(1)} active={tab} onChange={setTab} ariaLabel="Dub deck sections" tabHeight={44} className="shrink-0" />
          <div className="flex-1 min-h-0 overflow-y-auto">{side[tab]}</div>
        </div>
      </div>
    </div>
  );
};

/* --------------------------------------------------------- Master effects */

const MASTER_EFFECTS = ['Tape echo', 'Spring reverb', 'Bit crusher', 'Compressor', 'Stereo widener'];

/**
 * Master effects (the pedalboard). Drag to reorder does not work under a thumb that also scrolls,
 * so each row has move up and move down; the open effect's knobs sit under the chain or beside it.
 */
export const MasterEffectsMock: React.FC = () => {
  const form = useForm();
  const [chain, setChain] = useState(MASTER_EFFECTS);
  const [off, setOff] = useState<string[]>(['Bit crusher']);
  const [open, setOpen] = useState('Tape echo');
  const move = (i: number, by: number): void => setChain((c) => {
    const j = i + by;
    if (j < 0 || j >= c.length) return c;
    const next = [...c];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
  const wide = form !== 'phonePortrait';
  const list = (
    <Panel title="Effect chain" className={wide ? 'w-[380px] shrink-0 border-r border-dark-border' : 'flex-1'} action={<TouchButton variant="primary">Add effect</TouchButton>}>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {chain.map((name, i) => (
          <ListRow key={name} title={name} detail={off.includes(name) ? 'Bypassed' : 'On'} selected={open === name} onClick={() => setOpen(name)}
            trailing={<>
              <IconButton label={`Move ${name} up`} disabled={i === 0} onClick={(e) => { e.stopPropagation(); move(i, -1); }}><ArrowUp size={18} /></IconButton>
              <IconButton label={`Move ${name} down`} disabled={i === chain.length - 1} onClick={(e) => { e.stopPropagation(); move(i, 1); }}><ArrowDown size={18} /></IconButton>
              <TouchToggle label={`${name} on`} value={!off.includes(name)} onChange={(v) => setOff((o) => (v ? o.filter((x) => x !== name) : [...o, name]))} />
            </>} />
        ))}
      </div>
      <div className="shrink-0 flex gap-2 p-2 border-t border-dark-border">
        <TouchButton className="flex-1">Save as preset</TouchButton>
        <TouchButton variant="danger" className="flex-1">Clear all</TouchButton>
      </div>
    </Panel>
  );
  const editor = (
    <Panel title={open} className={wide ? 'flex-1 min-w-0' : 'shrink-0 border-t border-dark-border'} action={<TouchButton variant="danger">Remove effect</TouchButton>}>
      <div className={`p-3 grid gap-y-3 justify-items-center overflow-y-auto ${form === 'phoneLandscape' ? 'grid-cols-4' : wide ? 'grid-cols-4' : 'grid-cols-4'}`}>
        {['Time', 'Feedback', 'Tone', 'Wow and Flutter', 'Saturation', 'Low Cut', 'Spread', 'Mix'].map((l, k) => (
          <DemoKnob key={l} initial={noise(open.length * 7 + k)} min={0} max={1} label={l} size={form === 'tabletPortrait' || form === 'tabletLandscape' ? 'lg' : 'md'} />
        ))}
      </div>
    </Panel>
  );
  return (
    <div className="h-full flex flex-col">
      {form !== 'phoneLandscape' && <TopBar title="Master effects" />}
      <div className={`flex-1 min-h-0 flex ${wide ? '' : 'flex-col'}`}>{list}{editor}</div>
    </div>
  );
};

/* --------------------------------------------------------------------- VJ */

const VJ_LAYERS = [{ id: 'milkdrop', label: 'Milkdrop' }, { id: 'isf', label: 'Shaders' }, { id: 'three', label: 'Three dimensions' }];
const VJ_PRESETS = ['Aderrasi - Airhandler', 'Flexi - Mindblob', 'Geiss - Reaction Diffusion', 'Martin - Castle in the Air', 'Rovastar - Fractopia', 'Unchained - Beat Demo', 'Zylot - Star Ornament', 'Eo.S. - Glowsticks'];

/**
 * VJ view. The picture is the content, so it fills the screen and the controls lie over its lower edge.
 * Presets open as a sheet on a phone in portrait and as a side panel elsewhere.
 */
export const VjMock: React.FC = () => {
  const form = useForm();
  const portrait = form === 'phonePortrait';
  const [layer, setLayer] = useState('milkdrop');
  const [preset, setPreset] = useState(1);
  const [browse, setBrowse] = useState(true);
  const next = (): void => setPreset((p) => (p + 1) % VJ_PRESETS.length);
  const presets = (
    <>
      <div className="shrink-0 p-2"><LabeledSelect label="Category" options={['All presets', 'Favourites', 'Reactive', 'Slow', 'Geometric']} /></div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {VJ_PRESETS.map((p, i) => <ListRow key={p} title={p} selected={preset === i} onClick={() => setPreset(i)} />)}
      </div>
    </>
  );
  return (
    <div className="h-full flex">
      <div className="relative flex-1 min-w-0 flex flex-col overflow-hidden bg-dark-bg">
        {/* stand-in for the rendered picture */}
        <div aria-hidden className="absolute inset-0 flex items-center justify-center">
          <div className="absolute w-[70%] aspect-square rounded-full bg-accent-primary/20" />
          <div className="absolute w-[45%] aspect-square rotate-45 bg-accent-highlight/30" />
          <div className="absolute w-[20%] aspect-square rounded-full bg-accent-secondary/50" />
        </div>
        <div className="relative shrink-0"><TopBar title={VJ_PRESETS[preset]} /></div>
        <div className="flex-1" />
        <div className={`relative shrink-0 flex flex-col gap-1 p-2 bg-dark-bgSecondary border-t border-dark-border ${portrait ? 'pb-[max(8px,env(safe-area-inset-bottom))]' : ''}`}>
          <TabStrip tabs={VJ_LAYERS} active={layer} onChange={setLayer} ariaLabel="Picture layer" tabHeight={44} />
          <div className="flex gap-1 justify-between">
            <IconButton label="Switch view" className="flex-1"><Layers size={20} /></IconButton>
            <IconButton label="Random preset" className="flex-1" onClick={() => setPreset(Math.floor(Math.random() * VJ_PRESETS.length))}><Shuffle size={20} /></IconButton>
            <IconButton label="Next preset" className="flex-1" onClick={next}><SkipForward size={20} /></IconButton>
            <IconButton label="Browse presets" className="flex-1" latched={browse} onClick={() => setBrowse((b) => !b)}><List size={20} /></IconButton>
            <IconButton label="Pop out to second screen" className="flex-1"><MonitorUp size={20} /></IconButton>
          </div>
        </div>
        {portrait && browse && <SheetInPlace title="Presets" onClose={() => setBrowse(false)} className="h-[60%]">{presets}</SheetInPlace>}
      </div>
      {!portrait && browse && <div className="shrink-0 w-[300px] flex flex-col bg-dark-bgSecondary border-l border-dark-border">{presets}</div>}
    </div>
  );
};

/* ----------------------------------------------------------------- Export */

const EXPORT_KINDS = ['Song', 'Sound effect', 'Instrument', 'Audio', 'MIDI', 'Module', 'Chip', 'Nano', 'Native'];
const NATIVE_TARGETS = ['Game Boy Cartridge (.gb)', 'Mega Drive Cartridge (.bin)', 'PC Engine HuCard (.pce)', 'Atari ST Program (.prg)', 'Master System Cartridge (.sms)', 'Game Gear Cartridge (.gg)',
  'NES Cartridge (.nes)', 'NES NSF Extended (.nsfe)', 'ZX Spectrum Beeper (.tap)', 'ZX Spectrum QuadTone (.tap)', 'SNES Cartridge (.sfc)', 'Amiga Disk (.adf)'];

/** Export as a full page in place of a centred dialog: kinds first, then that kind's options, with the export button pinned in thumb reach. */
export const ExportMock: React.FC = () => {
  const form = useForm();
  const portrait = form === 'phonePortrait';
  const [kind, setKind] = useState('Native');
  const [target, setTarget] = useState(0);
  const [normalise, setNormalise] = useState(true);
  const kinds = (
    <div role="radiogroup" aria-label="Export kind" className={portrait ? 'shrink-0 grid grid-cols-3 gap-1.5 p-2' : 'shrink-0 w-[180px] flex flex-col gap-1.5 p-2 overflow-y-auto bg-dark-bgSecondary border-r border-dark-border'}>
      {EXPORT_KINDS.map((k) => <TouchButton key={k} selected={kind === k} onClick={() => setKind(k)}>{k}</TouchButton>)}
    </div>
  );
  const options = (
    <div className="flex-1 min-w-0 min-h-0 overflow-y-auto">
      <div className={`p-2 grid gap-2 ${portrait ? 'grid-cols-2' : 'grid-cols-3'}`}>
        <LabeledSelect label="Range" options={['Whole song', 'Current pattern', 'Selection']} />
        {kind === 'Audio' && <LabeledSelect label="Format" options={['WAV 16 bit', 'WAV 24 bit', 'MP3', 'Stems']} />}
        {kind === 'Audio' && <LabeledSelect label="Sample rate" options={['44100 Hz', '48000 Hz', '96000 Hz']} />}
      </div>
      {kind === 'Audio' && <ListRow title="Normalise" detail="Raise the loudest peak to full level" trailing={<TouchToggle label="Normalise" value={normalise} onChange={setNormalise} />} />}
      {kind === 'Native' && NATIVE_TARGETS.map((t, i) => <ListRow key={t} title={t} selected={target === i} onClick={() => setTarget(i)} />)}
    </div>
  );
  return (
    <div className="h-full flex flex-col">
      {form !== 'phoneLandscape' && <TopBar title="Export" />}
      <div className={`flex-1 min-h-0 flex ${portrait ? 'flex-col' : ''}`}>{kinds}{options}</div>
      <div className={`shrink-0 flex items-center gap-3 p-2 bg-dark-bgSecondary border-t border-dark-border ${portrait ? 'pb-[max(8px,env(safe-area-inset-bottom))]' : ''}`}>
        <span className="flex-1 min-w-0 truncate font-mono text-[11px] text-text-secondary">supreme-synthetics-04{kind === 'Native' ? NATIVE_TARGETS[target].slice(-5, -1).replace('(', '') : ''}</span>
        <TouchButton variant="primary" className="min-w-[140px]">Export {kind.toLowerCase()}</TouchButton>
      </div>
    </div>
  );
};
