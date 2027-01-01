/**
 * The drum machine faceplates for a phone and a tablet: TR-808 and TR-707, drawn from drumInventories.ts so no
 * control of the real panel can be left out. Each keeps the look of its own panel: the 808 its dark plate, the
 * cream name plates, the orange level knobs and the red, orange, yellow and white step keys; the 707 its pale
 * case, the level faders, the green display and the dark keys over the orange rule. Nothing is on a tab: a phone in portrait
 * turns the 808 columns into rows and scrolls them, with the step keys pinned. Mock code: demo state only.
 */
import React, { useState } from 'react';
import { DemoFader, DemoKnob, noise } from '@components/drafts/draftParts';
import { TopBar, useForm } from './mockParts';
import {
  TR707_BANK, TR707_DECAY, TR707_EDIT_KEYS, TR707_FADERS, TR707_PRINT, TR707_START, TR707_VOICE_KEYS,
  TR808_COLUMNS, TR808_MASTER, TR808_PAGE_KEYS, TR808_PRINT, TR808_STEPS,
  tr808Knob, tr808Level, tr808Select, tr808Selector, type DrumControl, type Tr808Column,
} from './drumInventories';

/* ----------------------------------------------------------------- TR-808 */

const P = TR808_PRINT;
/** The panel prints its knob names in capitals; here they are written as words. */
const title = (print: string): string => print[0] + print.slice(1).toLowerCase();
const CELL = 'min-w-[44px] min-h-[44px] flex flex-col items-center justify-center';

const Tr808KnobCell: React.FC<{ control: DrumControl; seed: number; level?: boolean; size?: 'sm' | 'md' }> = ({ control, seed, level, size = 'sm' }) => (
  <div data-control={control.id} role="group" aria-label={control.label} className={CELL}>
    <DemoKnob initial={0.3 + noise(seed) * 0.6} min={0} max={1} label={control.print ? title(control.print) : control.label} color={level ? P.stencil : P.knob} size={size} hideValue />
  </div>
);

/** The two-position slide switch of a shared column, beside its two names: up is the upper name. The whole 44 px box moves it. */
const Tr808Selector: React.FC<{ control: DrumControl }> = ({ control }) => {
  const [upper, setUpper] = useState(false);
  const [top, bottom] = control.positions ?? ['', ''];
  return (
    <button type="button" role="switch" aria-checked={upper} aria-label={`${control.label}: ${upper ? top : bottom}`} data-control={control.id}
      onClick={() => setUpper((v) => !v)} className="min-w-[44px] min-h-[44px] flex items-center justify-center">
      <span className="block w-4 h-9 rounded-sm p-0.5" style={{ backgroundColor: P.track }}>
        <span className="block h-1/2 rounded-sm" style={{ backgroundColor: P.handle, transform: upper ? 'none' : 'translateY(100%)' }} />
      </span>
    </button>
  );
};

/** The cream name plate of a column; a shared column prints both names, the upper one first, as the panel does. A drum's plate shows its steps. */
const Tr808Name: React.FC<{ column: Tr808Column; selected: boolean; onSelect: (type: string) => void }> = ({ column, selected, onSelect }) => {
  const control = tr808Select(column);
  const plate = 'rounded-sm px-1 py-1 min-h-[44px] w-full flex flex-col justify-center text-center text-[10px] leading-tight';
  const names = <>{column.alternate && <span>{column.alternate}</span>}<span>{column.name}</span></>;
  if (!control) return <div className={plate} style={{ backgroundColor: P.label, color: P.panel }}>{names}</div>;
  return (
    <button type="button" data-control={control.id} aria-label={control.label} aria-pressed={selected} onClick={() => onSelect(column.type)}
      className={plate} style={{ backgroundColor: selected ? P.steps[1] : P.label, color: P.panel }}>{names}</button>
  );
};

const Tr808Knobs: React.FC<{ column: Tr808Column; index: number; size?: 'sm' | 'md' }> = ({ column, index, size }) => (
  <>
    <Tr808KnobCell control={tr808Level(column)} seed={index * 5} level size={size} />
    {[0, 1].map((slot) => {
      const knob = column.knobs[slot];
      return knob
        ? <Tr808KnobCell key={slot} control={tr808Knob(column, knob)} seed={index * 5 + slot + 1} size={size} />
        : <span key={slot} aria-hidden="true" className="min-h-[44px]" />;
    })}
  </>
);

/** The steps of one drum on one page. Mounted anew (key) for another drum or page. */
const Tr808Steps: React.FC<{ cols: string; seed: number; first: number }> = ({ cols, seed, first }) => {
  const [on, setOn] = useState<readonly boolean[]>(TR808_STEPS.map((_, i) => (seed ? noise(seed * 31 + i) > 0.7 : i % 4 === 0)));
  return (
    <div className={`shrink-0 grid ${cols} gap-0.5 p-1`} style={{ backgroundColor: P.line }}>
      {TR808_STEPS.map((step, i) => (
        <button key={step.id} type="button" data-control={step.id} aria-label={step.label} aria-pressed={on[i]}
          onClick={() => setOn((list) => list.map((v, at) => (at === i ? !v : v)))}
          className="min-h-[48px] min-w-[44px] rounded flex flex-col items-center gap-1 pt-1.5 font-mono text-[10px]" style={{ backgroundColor: P.steps[i >> 2], color: P.panel }}>
          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: on[i] ? P.lampOn : P.lampOff }} />
          {first + i + 1}
        </button>
      ))}
    </div>
  );
};

const Tr808Title: React.FC = () => (
  <div className="flex flex-col leading-tight" style={{ color: P.stencil }}>
    <span className="text-[11px]">Rhythm Composer</span>
    <span className="text-sm font-medium">TR-808</span>
  </div>
);

/** TR-808: all of TR808_CONTROLS. Columns as on the panel; a phone in portrait lays each column on its side as a row. */
export const Tr808Mock: React.FC = () => {
  const form = useForm();
  const portrait = form === 'phonePortrait';
  const size = form === 'tabletLandscape' || form === 'tabletPortrait' ? 'md' : 'sm';
  const [drum, setDrum] = useState('kick');
  const [page, setPage] = useState(0);
  const master = <Tr808KnobCell control={TR808_MASTER} seed={99} size="md" />;
  const pageKeys = TR808_PAGE_KEYS.map((key, i) => (
    <button key={key.id} type="button" data-control={key.id} aria-label={key.label} onClick={() => setPage(Math.max(0, Math.min(3, page + (i ? 1 : -1))))}
      className="min-h-[44px] min-w-[44px] rounded px-1 text-[10px]" style={{ backgroundColor: P.steps[3], color: P.panel }}>{key.print}</button>
  ));
  const name = (column: Tr808Column) => <Tr808Name column={column} selected={column.type === drum} onSelect={setDrum} />;
  return (
    <div className="h-full flex flex-col" style={{ backgroundColor: P.panel }}>
      {form !== 'phoneLandscape' && <TopBar title="TR-808" />}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {portrait ? (
          <>
            <div className="flex items-center justify-between px-3 py-1 border-b" style={{ borderColor: P.line }}><Tr808Title /><div className="flex gap-1">{pageKeys}</div>{master}</div>
            {TR808_COLUMNS.map((column, index) => {
              const selector = tr808Selector(column);
              return (
                <div key={column.type} className="grid grid-cols-[84px_44px_repeat(3,minmax(0,1fr))] items-center gap-1 px-2 py-1 border-b" style={{ borderColor: P.line }}>
                  {name(column)}
                  {selector ? <Tr808Selector control={selector} /> : <span aria-hidden="true" />}
                  <Tr808Knobs column={column} index={index} />
                </div>
              );
            })}
          </>
        ) : (
          <div className="min-h-full grid grid-cols-[repeat(13,minmax(0,1fr))] border-t-2" style={{ borderColor: P.line }}>
            {TR808_COLUMNS.map((column, index) => {
              const selector = tr808Selector(column);
              return (
                <div key={column.type} className="flex flex-col items-stretch gap-1 px-0.5 py-2 border-r" style={{ borderColor: P.line }}>
                  <div className="flex flex-col items-center gap-1"><Tr808Knobs column={column} index={index} size={size} /></div>
                  <div className="flex-1 min-h-[52px] flex items-center justify-center">{selector && <Tr808Selector control={selector} />}</div>
                  {name(column)}
                </div>
              );
            })}
            <div className="flex flex-col items-center justify-between gap-2 px-0.5 py-2">{master}{pageKeys}<Tr808Title /></div>
          </div>
        )}
      </div>
      <Tr808Steps key={`${drum}-${page}`} seed={TR808_COLUMNS.findIndex((c) => c.type === drum) - 1 + page * 16} first={page * 16} cols={portrait ? 'grid-cols-8' : 'grid-cols-[repeat(16,minmax(0,1fr))]'} />
    </div>
  );
};

/* ----------------------------------------------------------------- TR-707 */

const Q = TR707_PRINT;
const PRINT = 'text-[10px] text-center leading-tight';

const Tr707Fader: React.FC<{ control: DrumControl; seed: number }> = ({ control, seed }) => (
  <div data-control={control.id} role="group" aria-label={control.label} className="min-w-[44px] flex flex-col items-center gap-1">
    <div className="h-[132px] flex"><DemoFader initial={0.5 + noise(seed) * 0.4} min={0} max={1} color="accent-error" fillHeight /></div>
    <span className={PRINT}>{control.print}</span>
  </div>
);

/** A dark key with its lamp and its number above, as on the panel. */
const Tr707Key: React.FC<{ control: DrumControl; lit?: boolean; print?: string; label?: string; onPress: () => void }> = ({ control, lit, print, label, onPress }) => (
  <button type="button" data-control={control.id} aria-label={label ?? control.label} aria-pressed={lit} onClick={onPress}
    className="min-w-[44px] min-h-[52px] flex flex-col items-center gap-1 text-[10px]" style={{ color: Q.ink }}>
    <span className="flex items-center gap-1">
      {lit !== undefined && <span aria-hidden="true" className="w-3 h-1.5 rounded-sm" style={{ backgroundColor: Q.lamp, opacity: lit ? 1 : 0.22 }} />}
      {print ?? control.print}
    </span>
    <span aria-hidden="true" className="w-full flex-1 rounded" style={{ backgroundColor: Q.key }} />
  </button>
);

/** The Sound Bank list of the panel: a lamp beside each bank, a line is pressed to choose it. */
const Tr707Bank: React.FC<{ bank: number; onChoose: (bank: number) => void; portrait: boolean }> = ({ bank, onChoose, portrait }) => (
  <div data-control={TR707_BANK.id} role="radiogroup" aria-label={TR707_BANK.label} className="flex flex-col gap-1">
    <span className="text-[10px]">{TR707_BANK.print}</span>
    <div className={`grid gap-1 ${portrait ? 'grid-cols-2' : 'grid-cols-4'}`}>
      {(TR707_BANK.choices ?? []).map((name, i) => (
        <button key={name} type="button" role="radio" aria-checked={i === bank} onClick={() => onChoose(i)}
          className="min-h-[44px] px-2 flex items-center gap-2 text-[11px] text-left border rounded" style={{ color: Q.ink, borderColor: Q.rule }}>
          <span aria-hidden="true" className="w-3 h-1.5 shrink-0 rounded-sm" style={{ backgroundColor: Q.lamp, opacity: i === bank ? 1 : 0.22 }} />
          {name}
        </button>
      ))}
    </div>
  </div>
);

/** TR-707: all of TR707_CONTROLS on one page. The sixteen keys play their voices; with Edit on they are the steps of one voice. */
export const Tr707Mock: React.FC = () => {
  const form = useForm();
  const portrait = form === 'phonePortrait';
  const [playing, setPlaying] = useState(false);
  const [edit, setEdit] = useState(false);
  const [picking, setPicking] = useState(false);
  const [voice, setVoice] = useState(0);
  const [page, setPage] = useState(0);
  const [bank, setBank] = useState(0);
  const bankName = TR707_BANK.choices?.[bank] ?? '';
  const [steps, setSteps] = useState<ReadonlySet<string>>(new Set(['0:0', '0:4', '0:8', '0:12']));
  const writing = edit && !picking;
  const stepOf = (i: number): string => `${voice}:${page * 16 + i}`;
  const voiceName = TR707_VOICE_KEYS[voice].label.replace('Play ', '');
  const pressKey = (i: number): void => {
    if (!writing) { setVoice(i); setPicking(false); return; }
    const next = new Set(steps);
    if (!next.delete(stepOf(i))) next.add(stepOf(i));
    setSteps(next);
  };
  const editPress = [() => { setEdit(!edit); setPicking(false); }, () => setPicking(!picking), () => setPage(Math.max(0, page - 1)), () => setPage(Math.min(3, page + 1))];
  return (
    <div className="h-full flex flex-col" style={{ backgroundColor: Q.case, color: Q.ink }}>
      {form !== 'phoneLandscape' && <TopBar title="TR-707" />}
      <div className="shrink-0 px-3 py-1 flex items-center justify-between border-b-2" style={{ borderColor: Q.rule }}>
        <span className="text-[11px]">Rhythm Composer</span>
        <span className="text-sm font-medium">TR-707</span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-3">
        <div className={`flex gap-3 ${portrait ? 'flex-col' : ''}`}>
          <div role="img" aria-label={`Display: tempo 125 BPM, sound bank ${bankName}, ${voiceName}`} className={`rounded p-2 font-mono text-[11px] ${portrait ? '' : 'w-[160px] shrink-0'}`} style={{ backgroundColor: Q.lcd }}>
            <div>Tempo 125</div>
            <div>Bank {bankName}</div>
            <div>{voiceName}</div>
            <div>{edit ? `Page ${page + 1} / 4` : 'Play'}</div>
          </div>
          <div className="flex-1 grid grid-cols-5 gap-1">
            {TR707_EDIT_KEYS.map((key, i) => <Tr707Key key={key.id} control={key} lit={[edit, picking][i]} onPress={editPress[i]} />)}
            <Tr707Key control={TR707_START} lit={playing} onPress={() => setPlaying(!playing)} />
          </div>
        </div>
        <div className={`grid gap-y-3 ${portrait ? 'grid-cols-6' : 'grid-cols-[repeat(13,minmax(0,1fr))]'}`}>
          {TR707_FADERS.map((f, i) => <Tr707Fader key={f.id} control={f} seed={i * 3} />)}
          <div data-control={TR707_DECAY.id} className={`min-w-[44px] flex flex-col items-center justify-center ${portrait ? 'col-span-6' : ''}`}>
            <DemoKnob initial={0.5} min={0} max={1} label={TR707_DECAY.label} size="md" hideValue />
          </div>
        </div>
        <Tr707Bank bank={bank} onChoose={setBank} portrait={portrait} />
      </div>
      <div className={`shrink-0 grid gap-0.5 p-1 border-t-2 ${portrait ? 'grid-cols-8' : 'grid-cols-[repeat(16,minmax(0,1fr))]'}`} style={{ borderColor: Q.orange }}>
        {TR707_VOICE_KEYS.map((key, i) => (
          <Tr707Key key={key.id} control={key} lit={writing ? steps.has(stepOf(i)) : voice === i} print={String((writing ? page * 16 : 0) + i + 1)}
            label={writing ? `Step ${page * 16 + i + 1}, ${voiceName}` : undefined} onPress={() => pressKey(i)} />
        ))}
      </div>
    </div>
  );
};
