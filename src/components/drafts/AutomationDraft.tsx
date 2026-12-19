/**
 * Draft GF-4: song-wide automation lanes next to pattern lanes, a blend mode per lane,
 * touch a knob to create its lane, pitch bend and aftertouch as targets.
 * A mock: the real lane strip and panel need a song and the automation store.
 */
import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { DemoKnob, DraftNotes, DraftSection, SolidBadge, noise } from './draftParts';

type Blend = 'replace' | 'add' | 'multiply';
type Scope = 'song' | 'pattern';
interface Lane { id: string; target: string; scope: Scope; blend: Blend; isNew?: boolean }

const BLEND_TABS: { id: Blend; label: string; title: string }[] = [
  { id: 'replace', label: 'Replace', title: 'The lane sets the value' },
  { id: 'add', label: 'Add', title: 'The lane moves the value up or down from where the knob is' },
  { id: 'multiply', label: 'Multiply', title: 'The lane scales the value, 100 percent at the top' },
];
const POSITIONS = ['00', '01', '02', '01', '03', '04']; // song order: pattern 01 plays twice
const HEAD_W = 300, POS_W = 150, LANE_H = 44;

const INITIAL: Lane[] = [
  { id: 'vol', target: 'Master level', scope: 'song', blend: 'replace' },
  { id: 'bend', target: 'Lead: pitch bend', scope: 'song', blend: 'add' },
  { id: 'cutoff', target: 'Bass: filter cutoff', scope: 'pattern', blend: 'replace', isNew: true },
  { id: 'after', target: 'Pad: aftertouch', scope: 'pattern', blend: 'multiply' },
];

const TARGET_OPTIONS = [
  { label: 'Performance', options: [
    { value: 'bend', label: 'Pitch bend' }, { value: 'after', label: 'Channel aftertouch' },
    { value: 'polyAfter', label: 'Polyphonic aftertouch' }, { value: 'wheel', label: 'Modulation wheel' },
  ] },
  { label: 'Instrument', options: [{ value: 'cutoff', label: 'Filter cutoff' }, { value: 'resonance', label: 'Filter resonance' }, { value: 'drive', label: 'Drive' }] },
  { label: 'Mixer', options: [{ value: 'level', label: 'Channel level' }, { value: 'pan', label: 'Pan' }, { value: 'sendA', label: 'Send A' }] },
];

/** Fake curve, 0..1, continuous over `points` steps. */
const curve = (seed: number, points: number, offset = 0) =>
  Array.from({ length: points }, (_, i) => {
    const t = (i + offset) / 24;
    return 0.5 + 0.32 * Math.sin(t * (1.1 + noise(seed) * 1.5) + seed) + 0.12 * Math.sin(t * 3.7 + seed * 2);
  });
const path = (values: number[], x0: number, width: number) =>
  values.map((v, i) => `${i ? 'L' : 'M'}${(x0 + (i / (values.length - 1)) * width).toFixed(1)},${(4 + (1 - v) * (LANE_H - 8)).toFixed(1)}`).join('');

const LaneCurve: React.FC<{ lane: Lane; index: number }> = ({ lane, index }) => {
  const total = POS_W * POSITIONS.length;
  const guideY = lane.blend === 'add' ? LANE_H / 2 : lane.blend === 'multiply' ? 4 : null;
  const stroke = lane.scope === 'song' ? 'var(--color-accent)' : 'var(--color-accent-secondary)';
  return (
    <svg width={total} height={LANE_H} className="block" aria-hidden>
      {POSITIONS.map((_, p) => p > 0 && <line key={p} x1={p * POS_W} x2={p * POS_W} y1={0} y2={LANE_H} stroke="var(--color-border)" />)}
      {guideY !== null && <line x1={0} x2={total} y1={guideY} y2={guideY} stroke="var(--color-border-light)" strokeDasharray="3 3" />}
      {lane.scope === 'song' ? (
        <path d={path(curve(index + 1, 200), 0, total)} fill="none" stroke={stroke} strokeWidth={1.5} />
      ) : (
        // A pattern lane belongs to pattern 01: the same curve at each place that pattern plays.
        POSITIONS.map((pattern, p) => pattern === '01' && (
          <g key={p}>
            <rect x={p * POS_W + 1} y={1} width={POS_W - 2} height={LANE_H - 2} fill="var(--color-bg-tertiary)" />
            <path d={path(curve(index + 1, 40), p * POS_W + 2, POS_W - 4)} fill="none" stroke={stroke} strokeWidth={1.5} />
          </g>
        ))
      )}
    </svg>
  );
};

const LaneRow: React.FC<{ lane: Lane; index: number; showScope: boolean }> = ({ lane, index, showScope }) => {
  const [blend, setBlend] = useState<Blend>(lane.blend);
  const [on, setOn] = useState(true);
  return (
    <div className="flex border-b border-dark-border last:border-b-0">
      <div className="shrink-0 px-2 flex flex-col justify-center gap-1 bg-dark-bgSecondary border-r border-dark-border" style={{ width: HEAD_W, height: LANE_H }}>
        <div className="flex items-center gap-1.5">
          <Toggle label={`${lane.target} on`} hideLabel size="sm" value={on} onChange={setOn} />
          <span className="text-[11px] text-text-primary truncate">{lane.target}</span>
          {showScope && <span className="h-4 px-1 flex items-center rounded-sm bg-dark-bgTertiary text-[9px] text-text-secondary">{lane.scope === 'song' ? 'Song' : 'Pattern 01'}</span>}
          {lane.isNew && <SolidBadge tone="primary">New from knob</SolidBadge>}
        </div>
        <TabStrip tabs={BLEND_TABS} active={blend} onChange={setBlend} ariaLabel="Blend mode" dense tabHeight={16} className="w-48 [&_button]:!min-h-[16px] [&_button]:!text-[10px]" />
      </div>
      <LaneCurve lane={{ ...lane, blend }} index={index} />
    </div>
  );
};

const Ruler: React.FC = () => (
  <div className="flex border-b border-dark-border bg-dark-bgSecondary">
    <div className="shrink-0 px-2 h-6 flex items-center text-[11px] text-text-secondary border-r border-dark-border" style={{ width: HEAD_W }}>Song position</div>
    {POSITIONS.map((pattern, p) => (
      <div key={p} className="h-6 px-1.5 flex items-center gap-1.5 text-[10px] text-text-secondary border-r border-dark-border last:border-r-0" style={{ width: POS_W }}>
        <span className="font-mono text-text-primary">{String(p).padStart(2, '0')}</span>Pattern <span className="font-mono">{pattern}</span>
      </div>
    ))}
  </div>
);

const GroupTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="h-5 px-2 flex items-center text-[10px] text-text-secondary bg-dark-bgTertiary border-b border-dark-border">{children}</div>
);

const LaneList: React.FC<{ lanes: Lane[]; grouped: boolean }> = ({ lanes, grouped }) => (
  <div className="inline-block rounded border border-dark-border bg-dark-bg overflow-hidden">
    <Ruler />
    {grouped ? (
      <>
        <GroupTitle>Song lanes: run over the whole song</GroupTitle>
        {lanes.map((l, i) => l.scope === 'song' && <LaneRow key={l.id} lane={l} index={i} showScope={false} />)}
        <GroupTitle>Pattern lanes: belong to pattern 01, repeat wherever it plays</GroupTitle>
        {lanes.map((l, i) => l.scope === 'pattern' && <LaneRow key={l.id} lane={l} index={i} showScope={false} />)}
      </>
    ) : (
      lanes.map((l, i) => <LaneRow key={l.id} lane={l} index={i} showScope />)
    )}
  </div>
);

const KNOBS = [{ id: 'cutoff', label: 'Cutoff', initial: 62 }, { id: 'resonance', label: 'Resonance', initial: 35 }, { id: 'drive', label: 'Drive', initial: 20 }];

const AutomationDraft: React.FC = () => {
  const [lanes, setLanes] = useState(INITIAL);
  const [touch, setTouch] = useState(true);
  const [target, setTarget] = useState('bend');
  const [variant, setVariant] = useState<'a' | 'b'>(() => (new URLSearchParams(window.location.search).get('variant') === 'b' ? 'b' : 'a'));
  const hasLane = (id: string) => lanes.some((l) => l.id === id);
  const touched = (id: string, label: string) => {
    if (!touch || hasLane(id)) return;
    setLanes((ls) => [...ls, { id, target: `Bass: filter ${label.toLowerCase()}`, scope: 'pattern', blend: 'replace', isNew: true }]);
  };
  return (
    <>
      <div className="flex gap-3 items-stretch">
        <DraftSection title="Touch a knob to create its lane" tradeOff="Turn Resonance or Drive: a lane appears in the list below.">
          <div className="flex items-center gap-5">
            <div className="flex items-center gap-2">
              <Toggle label="Touch creates lane" hideLabel size="sm" value={touch} onChange={setTouch} />
              <span className="text-[11px] text-text-primary">Touch creates lane</span>
            </div>
            {KNOBS.map((k) => (
              <div key={k.id} className="relative">
                <DemoKnob initial={k.initial} min={0} max={100} size="md" label={k.label} onValue={() => touched(k.id, k.label)} />
                {hasLane(k.id) && <span className="absolute top-0 right-0 w-2 h-2 rounded-full bg-accent-primary" title="This knob has an automation lane" />}
              </div>
            ))}
            <span className="max-w-[220px] text-[11px] text-text-secondary">A dot on the knob means it has a lane. The lane is made in the pattern being edited and marked new until the next save.</span>
          </div>
        </DraftSection>
        <DraftSection title="Pitch bend and aftertouch as targets" tradeOff="A Performance group at the top of the existing target picker.">
          <div className="flex items-center gap-2">
            <CustomSelect value={target} onChange={setTarget} options={TARGET_OPTIONS} className="w-48 h-6 bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded hover:bg-dark-bgHover" />
            <Button size="sm" variant="primary" className="font-normal" icon={<Plus size={12} />}>Add lane</Button>
            <span className="max-w-[240px] text-[11px] text-text-secondary">Pitch bend rests in the middle, so its lane starts in Add mode with a centre line.</span>
          </div>
        </DraftSection>
      </div>
      <TabStrip
        tabs={[{ id: 'a', label: 'A. Two groups: song lanes on top (recommended)' }, { id: 'b', label: 'B. One list, scope shown as a tag' }]}
        active={variant} onChange={setVariant} ariaLabel="Lane list alternative" className="w-[620px]"
      />
      {variant === 'a' ? (
        <DraftSection title="A. Two groups" recommended tradeOff="Scope is clear from the place in the list. Lanes of one instrument can sit apart.">
          <LaneList lanes={lanes} grouped />
        </DraftSection>
      ) : (
        <DraftSection title="B. One list with a scope tag" tradeOff="Free order, lanes of one instrument stay together. Scope is easier to miss.">
          <LaneList lanes={lanes} grouped={false} />
        </DraftSection>
      )}
      <DraftNotes
        exists={[
          'Pattern lanes: the automation panel, the lane strip, the parameter picker and record mode.',
          'No song-wide lane, no blend mode, no lane from touching a knob.',
          'Pitch bend and aftertouch arrive from MIDI input only; they are not automation targets.',
        ]}
        questions={[
          'A or B?',
          'Is the song lane edited in this timeline (a new panel), or only as a slice inside the pattern lane strip?',
          'When a song lane and a pattern lane hit the same target: song first, then pattern on top with its blend mode?',
          'Touch creates a pattern lane as drawn, or a song lane?',
          'Is "Touch creates lane" its own switch as drawn, or part of record mode?',
        ]}
      />
    </>
  );
};

export default AutomationDraft;
