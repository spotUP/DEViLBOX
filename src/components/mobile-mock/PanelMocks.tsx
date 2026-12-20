/** Browser and jukebox, instrument editor, mixer and effects, drum pads, settings. One mockup each. Mock code: demo state only. */
import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Search, SkipForward } from 'lucide-react';
import { TabStrip } from '@components/ui/TabStrip';
import { Toggle } from '@components/controls/Toggle';
import { DEMO_CHANNELS, DemoFader, DemoKnob, noise } from '@components/drafts/draftParts';
import { IconButton, ListRow, Panel, PianoStrip, TopBar, TouchButton, Waveform, isPhoneForm, useForm } from './mockParts';

// ---------------------------------------------------------------- Browser and jukebox

type Source = 'local' | 'modland' | 'hvsc' | 'jukebox';
const SOURCES: ReadonlyArray<{ id: Source; label: string }> = [
  { id: 'local', label: 'Local' }, { id: 'modland', label: 'Modland' }, { id: 'hvsc', label: 'HVSC' }, { id: 'jukebox', label: 'Jukebox' },
];
const SONGS = [
  ['Stardust Memories', 'Jester / Sanity', 'MOD'], ['Enigma', 'Tip and Firefox', 'MOD'], ['Space Debris', 'Captain', 'MOD'],
  ['Turrican 2 title', 'Chris Huelsbeck', 'TFMX'], ['Commando', 'Rob Hubbard', 'SID'], ['Unreal 2 intro', 'Purple Motion', 'S3M'],
  ['Satellite one', 'Purple Motion', 'S3M'], ['Elysium', 'Jester / Sanity', 'MOD'], ['Monty on the Run', 'Rob Hubbard', 'SID'],
  ['Dead lock', 'Elwood', 'XM'], ['Klisje paa klisje', 'Walkman', 'MOD'], ['Occ-san-geen', 'Jogeir Liljedahl', 'MOD'],
] as const;

/** Search on top, sources as tabs, rows at finger height. A tablet shows the preview beside the list. */
export const BrowseMock: React.FC = () => {
  const form = useForm();
  const [source, setSource] = useState<Source>('modland');
  const [selected, setSelected] = useState(3);
  const phone = isPhoneForm(form);
  const song = SONGS[selected];
  return (
    <div className="h-full flex flex-col">
      <TopBar title="Open a song" />
      <div className={`shrink-0 p-2 flex gap-2 bg-dark-bgSecondary border-b border-dark-border ${form === 'phonePortrait' ? 'flex-col' : 'items-center'}`}>
        <label className="flex-1 h-11 px-3 flex items-center gap-2 bg-dark-bgTertiary border border-dark-borderLight rounded">
          <Search size={16} className="text-text-muted shrink-0" />
          {/* 16 px text: a smaller input makes iOS Safari zoom the page on focus. */}
          <input aria-label="Search songs" placeholder="Search title or author" className="flex-1 min-w-0 h-full bg-transparent text-base text-text-primary placeholder:text-text-muted focus:outline-none" />
        </label>
        <TabStrip tabs={SOURCES} active={source} onChange={setSource} ariaLabel="Source" tabHeight={44} className={form === 'phonePortrait' ? '' : 'w-[360px]'} />
      </div>
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 overflow-y-auto">
          {SONGS.map(([title, author, format], i) => (
            <ListRow key={title} title={title} detail={author} badge={format} selected={!phone && i === selected} onClick={() => setSelected(i)}
              trailing={<IconButton label={`Preview ${title}`}><Play size={18} /></IconButton>} />
          ))}
        </div>
        {!phone && (
          <Panel title="Preview" className={`shrink-0 border-l border-dark-border ${form === 'tabletLandscape' ? 'w-96' : 'w-72'}`}>
            <div className="p-3 flex flex-col gap-3">
              <div>
                <div className="text-sm text-text-primary">{song[0]}</div>
                <div className="text-[11px] text-text-secondary">{song[1]} - {song[2]} - 4 channels - 3:42</div>
              </div>
              <Waveform seed={selected + 3} className="h-20" />
              <TouchButton latched fullWidth>Open in tracker</TouchButton>
              <TouchButton fullWidth>Add to jukebox queue</TouchButton>
              <TouchButton fullWidth>Load to DJ deck</TouchButton>
            </div>
          </Panel>
        )}
      </div>
      {/* The jukebox as a now-playing bar: one tap from every list. */}
      <div className="shrink-0 pl-3 pr-1 py-1 flex items-center gap-2 bg-dark-bgSecondary border-t border-dark-border pb-[max(4px,env(safe-area-inset-bottom))]">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs text-text-primary">Space Debris</div>
          <div className="truncate text-[11px] text-text-secondary">Jukebox - 4 songs queued</div>
        </div>
        <IconButton label="Play jukebox"><Play size={20} /></IconButton>
        <IconButton label="Next song"><SkipForward size={20} /></IconButton>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- Instrument editor

const SECTIONS: Record<string, string[]> = {
  Oscillator: ['Waveform', 'Tuning', 'Pulse width', 'Sub level', 'Drive', 'Noise'],
  Filter: ['Cutoff', 'Resonance', 'Envelope amount', 'Accent', 'Key tracking', 'Drive'],
  Envelope: ['Attack', 'Decay', 'Sustain', 'Release', 'Velocity', 'Curve'],
  Modulation: ['Rate', 'Depth', 'Delay', 'Shape', 'Slide time', 'Vibrato'],
};
const SECTION_TABS = Object.keys(SECTIONS).map((s) => ({ id: s, label: s }));

const KnobSection: React.FC<{ name: string; size: 'md' | 'lg'; columns: string; titled?: boolean }> = ({ name, size, columns, titled }) => (
  <section className="p-3 rounded bg-dark-bgSecondary border border-dark-border">
    {titled && <h3 className="mb-2 text-[11px] font-medium text-text-primary">{name}</h3>}
    <div className={`grid gap-y-4 justify-items-center ${columns}`}>
      {SECTIONS[name].map((label, i) => <DemoKnob key={label} initial={noise(name.length * 13 + i)} min={0} max={1} label={label} size={size} />)}
    </div>
  </section>
);

/** A phone shows one section at a time at large knobs; a tablet shows every section at once. A piano strip tests the sound. */
export const InstrumentMock: React.FC = () => {
  const form = useForm();
  const [section, setSection] = useState('Filter');
  const [hardware, setHardware] = useState(false);
  const phone = isPhoneForm(form);
  const header = (
    <TopBar title={<span className="flex items-center gap-1"><IconButton label="Previous instrument"><ChevronLeft size={20} /></IconButton><span className="truncate">04 Acid bass (DB303)</span><IconButton label="Next instrument"><ChevronRight size={20} /></IconButton></span>}>
      <TouchButton latched={hardware} onClick={() => setHardware((h) => !h)}>Hardware view</TouchButton>
    </TopBar>
  );
  const body = hardware ? (
    // The faceplate keeps its drawn size and every control; the finger pans it. Never scaled below a usable knob.
    <div className="flex-1 min-h-0 overflow-auto p-3">
      <div className="w-[860px] p-4 rounded-md bg-dark-bgTertiary border border-dark-borderLight">
        <div className="mb-3 text-[11px] text-text-secondary">Drawn front panel at full size. Drag to pan. Every control stays.</div>
        <div className="grid grid-cols-8 gap-4 justify-items-center">
          {Object.values(SECTIONS).flat().slice(0, 16).map((label, i) => <DemoKnob key={`${label}${i}`} initial={noise(i + 40)} min={0} max={1} label={label} size="lg" />)}
        </div>
      </div>
    </div>
  ) : phone ? (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="shrink-0 px-2 py-1 overflow-x-auto"><TabStrip tabs={SECTION_TABS} active={section} onChange={setSection} ariaLabel="Section" tabHeight={44} className="min-w-[370px]" /></div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2"><KnobSection name={section} size="lg" columns={form === 'phoneLandscape' ? 'grid-cols-6' : 'grid-cols-3'} /></div>
    </div>
  ) : (
    <div className={`flex-1 min-h-0 overflow-y-auto p-3 grid gap-3 content-start ${form === 'tabletLandscape' ? 'grid-cols-2' : 'grid-cols-1'}`}>
      {SECTION_TABS.map((s) => <KnobSection key={s.id} name={s.id} size="lg" columns="grid-cols-6" titled />)}
    </div>
  );
  return (
    <div className="h-full flex flex-col">
      {header}
      {body}
      {form !== 'phoneLandscape' && <PianoStrip octaves={phone ? 1 : 2} className="border-t border-dark-border mb-[env(safe-area-inset-bottom)]" />}
    </div>
  );
};

// ---------------------------------------------------------------- Mixer and effects

const EFFECTS = ['Equalizer', 'Compressor', 'Tape delay', 'Plate reverb'];

const Strip: React.FC<{ index: number; selected: boolean; onSelect: () => void; short: boolean }> = ({ index, selected, onSelect, short }) => {
  const [mute, setMute] = useState(false);
  const [solo, setSolo] = useState(false);
  const channel = DEMO_CHANNELS[index];
  return (
    <div className={`shrink-0 w-[72px] min-h-0 py-2 flex flex-col items-center gap-2 border-r border-dark-border ${selected ? 'bg-dark-bgActive' : 'bg-dark-bgSecondary'}`}>
      <TouchButton variant="ghost" onClick={onSelect} className="!px-1 w-full"><span className="w-2 h-2 rounded-sm shrink-0" style={{ background: channel.color }} /><span className="truncate">{channel.name}</span></TouchButton>
      {!short && <DemoKnob initial={0.5} min={0} max={1} label="Pan" size="md" bipolar />}
      <div className="flex-1 min-h-[96px] flex"><DemoFader initial={0.6 + noise(index) * 0.3} min={0} max={1} fillHeight /></div>
      <div className={`flex gap-1 ${short ? '' : 'flex-col'}`}>
        <TouchButton latched={mute} onClick={() => setMute((m) => !m)} className={short ? '!min-w-[32px] !px-1' : ''}>{short ? 'M' : 'Mute'}</TouchButton>
        <TouchButton latched={solo} onClick={() => setSolo((s) => !s)} className={short ? '!min-w-[32px] !px-1' : ''}>{short ? 'S' : 'Solo'}</TouchButton>
      </div>
    </div>
  );
};

const EffectChain: React.FC<{ channel: string; className?: string; withKnobs: boolean }> = ({ channel, className, withKnobs }) => {
  const [on, setOn] = useState([true, true, false, true]);
  const [open, setOpen] = useState(2);
  return (
    <Panel title={`Effects: ${channel}`} className={className} action={<TouchButton variant="ghost">Add effect</TouchButton>}>
      {EFFECTS.map((name, i) => (
        <React.Fragment key={name}>
          <ListRow title={name} detail={on[i] ? 'On' : 'Bypassed'} selected={open === i} onClick={() => setOpen(i)}
            trailing={<div className="min-w-[44px] min-h-[44px] flex items-center justify-center" onClick={(e) => e.stopPropagation()}><Toggle label="" value={on[i]} onChange={(v) => setOn((s) => s.map((x, j) => (j === i ? v : x)))} /></div>} />
          {withKnobs && open === i && (
            <div className="p-3 grid grid-cols-4 gap-y-3 justify-items-center border-b border-dark-border bg-dark-bg">
              {['Time', 'Feedback', 'Tone', 'Mix'].map((l, k) => <DemoKnob key={l} initial={noise(i * 7 + k)} min={0} max={1} label={l} size="md" />)}
            </div>
          )}
        </React.Fragment>
      ))}
    </Panel>
  );
};

/** Channel strips scroll sideways with the master pinned; the selected channel's effect chain sits under or beside them. */
export const MixerMock: React.FC = () => {
  const form = useForm();
  const [selected, setSelected] = useState(3);
  const short = form === 'phoneLandscape';
  const strips = (
    <div className="flex-1 min-w-0 min-h-0 flex">
      <div className="flex-1 min-w-0 flex overflow-x-auto">{DEMO_CHANNELS.map((_, i) => <Strip key={i} index={i} selected={i === selected} onSelect={() => setSelected(i)} short={short} />)}</div>
      <div className="shrink-0 w-[72px] py-2 flex flex-col items-center gap-2 bg-dark-bgTertiary border-l border-dark-borderLight">
        <span className="min-h-[44px] flex items-center text-[11px] text-text-primary">Master</span>
        <div className="flex-1 min-h-[96px] flex"><DemoFader initial={0.8} min={0} max={1} fillHeight color="accent-highlight" /></div>
        <span className="font-mono text-[10px] text-text-secondary">-3.2 dB</span>
      </div>
    </div>
  );
  const chain = (className: string) => <EffectChain channel={DEMO_CHANNELS[selected].name} className={className} withKnobs />;
  return (
    <div className="h-full flex flex-col">
      {!short && <TopBar title="Mixer" />}
      {form === 'phonePortrait' || form === 'tabletPortrait' ? (
        <>
          <div className="h-[46%] shrink-0 flex border-b border-dark-border">{strips}</div>
          {chain('flex-1')}
        </>
      ) : (
        <div className="flex-1 min-h-0 flex">{strips}{chain(`shrink-0 border-l border-dark-border ${short ? 'w-[300px]' : 'w-[380px]'}`)}</div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- Drum pads

const PAD_NAMES = ['Kick', 'Snare', 'Clap', 'Rim', 'Closed hat', 'Open hat', 'Tom low', 'Tom high', 'Crash', 'Ride', 'Shaker', 'Cowbell', 'Vocal 1', 'Vocal 2', 'Siren', 'Air horn'];
const BANKS = ['A', 'B', 'C', 'D'].map((b) => ({ id: b, label: `Bank ${b}` }));

/** Sixteen square pads as large as the short side allows; the pad's knobs beside or under them. */
export const DrumPadMock: React.FC = () => {
  const form = useForm();
  const [bank, setBank] = useState('A');
  const [pad, setPad] = useState(1);
  const sideBySide = form === 'phoneLandscape' || form === 'tabletLandscape';
  const pads = (
    <div className={`grid grid-cols-4 gap-2 p-2 aspect-square ${sideBySide ? 'h-full' : 'w-full'}`}>
      {PAD_NAMES.map((name, i) => (
        <div key={name} role="button" onClick={() => setPad(i)} className={`min-w-0 rounded p-1.5 flex items-end text-[11px] border ${i === pad ? 'bg-accent-primary text-text-inverse border-accent-primary' : 'bg-dark-bgTertiary text-text-secondary border-dark-borderLight'}`}>
          <span className="truncate">{name}</span>
        </div>
      ))}
    </div>
  );
  const knobs = (
    <Panel title={`Pad: ${PAD_NAMES[pad]}`} className="flex-1 min-w-0">
      <div className="p-3 grid grid-cols-4 gap-y-4 justify-items-center">
        {['Level', 'Tune', 'Decay', 'Pan', 'Cutoff', 'Resonance', 'Dub send', 'Reverb send'].map((l, i) => <DemoKnob key={l} initial={noise(pad * 11 + i)} min={0} max={1} label={l} size={form === 'phoneLandscape' ? 'md' : 'lg'} />)}
      </div>
      <div className="p-3 flex gap-2"><TouchButton className="flex-1">Kill all effects</TouchButton><TouchButton className="flex-1">Performance mode</TouchButton></div>
    </Panel>
  );
  return (
    <div className="h-full flex flex-col">
      <TopBar title="Drum pads"><TabStrip tabs={BANKS} active={bank} onChange={setBank} ariaLabel="Bank" tabHeight={44} className="w-64" dense /></TopBar>
      <div className={`flex-1 min-h-0 flex ${sideBySide ? '' : 'flex-col'}`}>
        <div className={`shrink-0 min-h-0 ${sideBySide ? 'h-full' : ''}`}>{pads}</div>
        {knobs}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- Settings

const SETTING_GROUPS: Record<string, string[]> = {
  Audio: ['Low latency mode', 'Amiga stereo separation', 'Master limiter'],
  Tracker: ['Follow playback', 'Finger size rows', 'Show channel scopes'],
  MIDI: ['Enable MIDI input', 'Send MIDI clock'],
  Appearance: ['Reduce motion', 'High contrast'],
};
const GROUP_TABS = Object.keys(SETTING_GROUPS).map((g) => ({ id: g, label: g }));

const SettingRows: React.FC<{ group: string }> = ({ group }) => {
  const [values, setValues] = useState<Record<string, boolean>>({});
  return (
    <>
      {SETTING_GROUPS[group].map((label) => (
        <ListRow key={label} title={label} trailing={
          <div className="min-w-[52px] min-h-[44px] flex items-center justify-center"><Toggle label="" value={values[label] ?? false} onChange={(v) => setValues((s) => ({ ...s, [label]: v }))} /></div>
        } />
      ))}
    </>
  );
};

/** A full-screen page on a phone (groups as tabs); a group list beside the rows on a tablet. Not a small centred box. */
export const SettingsMock: React.FC = () => {
  const form = useForm();
  const [group, setGroup] = useState('Audio');
  const phone = isPhoneForm(form);
  return (
    <div className="h-full flex flex-col">
      <TopBar title="Settings"><TouchButton variant="ghost">Done</TouchButton></TopBar>
      {phone ? (
        <>
          <div className="shrink-0 p-2 bg-dark-bgSecondary border-b border-dark-border"><TabStrip tabs={GROUP_TABS} active={group} onChange={setGroup} ariaLabel="Settings group" tabHeight={44} /></div>
          <div className="flex-1 min-h-0 overflow-y-auto"><SettingRows group={group} /></div>
        </>
      ) : (
        <div className="flex-1 min-h-0 flex">
          <nav aria-label="Settings group" className="w-56 shrink-0 border-r border-dark-border bg-dark-bgSecondary">
            {GROUP_TABS.map((g) => <ListRow key={g.id} title={g.label} selected={g.id === group} onClick={() => setGroup(g.id)} />)}
          </nav>
          <div className="flex-1 min-w-0 overflow-y-auto"><SettingRows group={group} /></div>
        </div>
      )}
    </div>
  );
};
