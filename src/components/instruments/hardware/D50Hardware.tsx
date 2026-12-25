/**
 * D50Hardware.tsx - drawn front panel for the Roland D-50 synth (type D50, engine D50Synth). Original drawing, not a
 * copy of the maker's artwork. It works like the machine: the edit buttons choose a part of the patch, the display
 * shows its values a page at a time, a click on a line picks the value and the Value dial turns it. Values, ranges
 * and texts come from engine/d50/d50Params.ts, the table the plain panel uses.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  D50_CHARACTERS, D50_NAMES, D50_PAGES, D50_PLAYING, d50FullName, d50NameOf, d50Snap, d50ValueAt, type D50Page, type D50Param,
} from '@/engine/d50/d50Params';
import { d50ByteKey } from '@/engine/d50/d50Patch';
import { D50_VOLUME_DEFAULT, d50Values, useD50Patches, useD50WavesMissing } from '../controls/useD50Patches';
import { Led, ModulePanel, PanelLabel, PushButton } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';

interface D50HardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  instrumentId?: number;
}

interface Line { param: D50Param; name: string; paramKey?: string }
interface Screen { title: string; lines: Line[] }
const LINES = 8;
const inEights = (title: string, lines: Line[]): Screen[] =>
  Array.from({ length: Math.ceil(lines.length / LINES) }, (_, i) => ({ title, lines: lines.slice(i * LINES, (i + 1) * LINES) }));

/** A name is entered letter by letter, as on the machine. */
const letters = (page: D50Page): Screen[] => D50_NAMES.filter((n) => n.page === page.id).flatMap((n) => inEights(n.label, Array.from({ length: n.length }, (_, i): Line => {
  const label = `Letter ${i + 1}`;
  return {
    name: `${n.label} ${label}`,
    param: { id: '', key: d50ByteKey(n.position + i), label, name: label, min: 0, max: D50_CHARACTERS.length - 1, defaultValue: 0, text: (v) => (v ? D50_CHARACTERS[v] : 'Space') },
  };
})));
const TRANSPOSE = D50_PLAYING[0];
const SCREENS: Screen[][] = D50_PAGES.map((page) => [
  ...page.sections.flatMap((s) => inEights(s.title, s.params.map((param) => ({ param, name: d50FullName(page, param), paramKey: `d50.${param.id}` })))),
  ...(page.id === 'patch' ? [{ title: 'Key Transpose', lines: [{ param: TRANSPOSE, name: TRANSPOSE.name, paramKey: `d50.${TRANSPOSE.id}` }] }] : []),
  ...letters(page),
]);

const WIDTH = 980;
const HEIGHT = 430;
const INK = '#cfe9ff';
const LAMP = '#ff5a4a';
const DISPLAY = { x: 330, y: 78, width: 400, height: 206 };
const SHORTCUTS: Array<[label: string, id: string]> = [
  ['Key Mode', 'patch.keyMode'], ['Split Point', 'patch.splitPoint'], ['Tone Balance', 'patch.toneBalance'], ['Tune', 'patch.upperFine'],
  ['Portamento', 'patch.portaSwitch'], ['Chase', 'patch.chaseSwitch'],
];
const [, BEND, MODULATION, AFTERTOUCH] = D50_PLAYING;
const HOLD = D50_PLAYING[4];
const PERFORMANCE: Array<[param: D50Param, x: number, legend: string]> = [[BEND, 112, 'Bender'], [MODULATION, 178, 'Modulation'], [AFTERTOUCH, 244, 'Aftertouch']];
const kindOf = (page: number): string => D50_PAGES[page].id.split('.').pop()!.replace(/\d/, '');

const LabelledButton: React.FC<{ x: number; y: number; label: string; legend?: string; lit?: boolean; onClick: () => void }> = ({ x, y, label, legend, lit, onClick }) => (
  <>
    {lit !== undefined && <Led cx={x} cy={y - 18} r={3} color={lit ? LAMP : undefined} />}
    <PushButton cx={x} cy={y} label={label} onClick={onClick} />
    <PanelLabel x={x} y={y + 24} text={legend ?? label.replace(' ', '\n')} inverse />
  </>
);

const FrontPanel: React.FC<D50HardwareProps> = ({ parameters, onParamChange, instrumentId }) => {
  const [at, setAt] = useState({ page: 0, screen: 0, line: 0 });
  const [message, setMessage] = useState('');
  const [bank, setBank] = useState(0);
  const [copied, setCopied] = useState<number | null>(null);
  /** The edited sound while Compare plays the original. */
  const [edited, setEdited] = useState<Record<string, number> | null>(null);
  const values = d50Values(parameters);
  const valuesRef = useRef(values);
  useEffect(() => { valuesRef.current = values; });
  const original = useRef(values);
  const undo = useRef<Array<Record<string, number>>>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const wavesMissing = useD50WavesMissing(instrumentId);

  /** Writes what differs, and returns what was there. */
  const put = (next: Record<string, number>): Record<string, number> => {
    const before: Record<string, number> = {};
    for (const [key, value] of Object.entries(next)) {
      if (valuesRef.current[key] === value) continue;
      before[key] = valuesRef.current[key];
      valuesRef.current = { ...valuesRef.current, [key]: value };
      onParamChange(key, value);
    }
    return before;
  };
  const edit = (next: Record<string, number>) => {
    if (edited) { setMessage('Press Compare to go on with your edit'); return; }
    const before = put(next);
    const keys = Object.keys(before);
    if (!keys.length) return;
    // One turn of a dial is one step to undo
    const last = undo.current[undo.current.length - 1];
    if (!(keys.length === 1 && last && Object.keys(last).length === 1 && keys[0] in last)) undo.current.push(before);
  };

  const { patches, current, choose, load, save } = useD50Patches((patch, name) => {
    put(patch);
    original.current = valuesRef.current;
    undo.current = [];
    setEdited(null);
    setMessage(`Patch ${name}`);
  });

  const screens = SCREENS[at.page];
  const screen = screens[at.screen];
  const line = screen.lines[at.line];
  const { param } = line;
  const value = values[param.key];
  const open = (page: number, screenIndex = 0, lineIndex = 0) => { setMessage(''); setAt({ page, screen: screenIndex, line: lineIndex }); };
  const turnPage = (by: number) => open(at.page, (at.screen + by + screens.length) % screens.length);
  const step = (by: number) => {
    const next = param.values ? param.values[Math.max(0, Math.min(param.values.length - 1, param.values.indexOf(value) + by))] : d50Snap(param, value + by);
    edit({ [param.key]: next });
  };
  const shortcut = (id: string) => {
    SCREENS[0].forEach((s, i) => s.lines.forEach((l, j) => { if (l.param.id === id) open(0, i, j); }));
  };
  const pick = (index: number) => {
    if (index < patches.length) choose(index);
    else setMessage(patches.length ? 'No patch at this number' : 'Load a patch file first');
  };
  const copy = () => {
    const from = D50_PAGES[at.page];
    if (from.id === 'patch') { setMessage('Copy works on a tone or a partial'); return; }
    if (copied === null || copied === at.page) {
      setCopied(copied === null ? at.page : null);
      setMessage(copied === null ? `Copy ${from.label}: choose the target, press Copy` : 'Copy cancelled');
      return;
    }
    const source = D50_PAGES[copied];
    if (kindOf(copied) !== kindOf(at.page)) { setMessage(`${source.label} cannot be copied here`); return; }
    const keys = SCREENS[copied].flatMap((s) => s.lines).map((l) => l.param.key);
    edit(Object.fromEntries(keys.map((key) => [d50ByteKey(Number(key.slice(1)) - source.base + from.base), valuesRef.current[key]])));
    setCopied(null);
    setMessage(`${source.label} copied to ${from.label}`);
  };
  const compare = () => {
    if (edited) { put(edited); setEdited(null); setMessage('Edited sound'); return; }
    const now = valuesRef.current;
    put(original.current);
    setEdited(now);
    setMessage('Original sound');
  };
  const undoOne = () => {
    const before = undo.current.pop();
    if (before) put(before);
    setMessage(before ? 'Undone' : 'Nothing to undo');
  };

  const status = message || (wavesMissing ? 'PCM wave ROMs are not loaded: PCM partials are silent' : '');
  const pageButton = (id: string) => D50_PAGES.findIndex((p) => p.id === id);
  const editButtons: Array<[id: string, x: number, y: number, label: string, legend: string]> = [
    ['patch', 60, 122, 'Patch Edit', 'Patch\nEdit'],
    ['upper.common', 120, 122, 'Upper Tone Edit', 'Upper\nTone'], ['upper.partial1', 180, 122, 'Upper Partial 1 Edit', 'Partial 1'], ['upper.partial2', 240, 122, 'Upper Partial 2 Edit', 'Partial 2'],
    ['lower.common', 120, 192, 'Lower Tone Edit', 'Lower\nTone'], ['lower.partial1', 180, 192, 'Lower Partial 1 Edit', 'Partial 1'], ['lower.partial2', 240, 192, 'Lower Partial 2 Edit', 'Partial 2'],
  ];

  return (
    <div className="w-full overflow-auto p-2">
      <ModulePanel width={WIDTH} height={HEIGHT} title="D-50" subtitle="Roland Linear Synthesizer">
        <rect x={16} y={66} width={WIDTH - 32} height={HEIGHT - 82} rx={4} fill="#1b1c1f" stroke="#0c0c0e" />

        <PanelLabel x={150} y={86} text="Edit" size="section" inverse />
        {editButtons.map(([id, x, y, label, legend]) => (
          <LabelledButton key={id} x={x} y={y} label={label} legend={legend} lit={at.page === pageButton(id)} onClick={() => open(pageButton(id))} />
        ))}
        <LabelledButton x={60} y={192} label="Exit" onClick={() => open(0)} />

        <rect x={DISPLAY.x} y={DISPLAY.y} width={DISPLAY.width} height={DISPLAY.height} rx={3} fill="#0d2340" stroke="#0c0c0e" />
        <text x={DISPLAY.x + 12} y={DISPLAY.y + 20} fill={INK} fontSize={12} fontFamily="monospace">{d50NameOf(D50_NAMES[0], (p) => values[d50ByteKey(p)]) || 'No name'}</text>
        <text x={DISPLAY.x + DISPLAY.width - 12} y={DISPLAY.y + 20} fill={INK} fontSize={12} textAnchor="end">
          {`${D50_PAGES[at.page].label}, ${screen.title} (${at.screen + 1} of ${screens.length})`}
        </text>
        {screen.lines.map((l, i) => {
          const y = DISPLAY.y + 30 + i * 18;
          const chosen = i === at.line;
          const text = l.param.text(values[l.param.key]);
          const choose1 = () => setAt({ ...at, line: i });
          return (
            <g
              key={l.param.key} role="button" tabIndex={0} aria-label={`${l.name}: ${text}`} aria-pressed={chosen} style={{ cursor: 'pointer' }}
              onClick={choose1} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose1(); } }}
            >
              <rect x={DISPLAY.x + 6} y={y} width={DISPLAY.width - 12} height={18} fill={chosen ? INK : '#0d2340'} />
              <text x={DISPLAY.x + 12} y={y + 13} fill={chosen ? '#0d2340' : INK} fontSize={12}>{l.param.label}</text>
              <text x={DISPLAY.x + DISPLAY.width - 12} y={y + 13} fill={chosen ? '#0d2340' : INK} fontSize={12} fontFamily="monospace" textAnchor="end">{text}</text>
            </g>
          );
        })}
        <text x={DISPLAY.x + 12} y={DISPLAY.y + DISPLAY.height - 10} fill={INK} fontSize={11} role="status">{status}</text>

        <LabelledButton x={380} y={308} label="Previous Page" onClick={() => turnPage(-1)} />
        <LabelledButton x={440} y={308} label="Next Page" onClick={() => turnPage(1)} />
        <LabelledButton x={500} y={308} label="Copy" lit={copied !== null} onClick={copy} />
        <LabelledButton x={560} y={308} label="Compare" lit={edited !== null} onClick={compare} />
        <LabelledButton x={620} y={308} label="Undo" onClick={undoOne} />
        <LabelledButton x={680} y={308} label="Write" onClick={() => save(valuesRef.current)} />

        <PanelLabel x={850} y={86} text="Value" size="section" inverse />
        <EurorackKnob
          key={`${at.page}.${param.key}`}
          cx={850} cy={130} radius={28}
          value={(value - param.min) / (param.max - param.min)}
          onChange={(n) => edit({ [param.key]: d50ValueAt(param, n) })}
          label={line.name} paramKey={line.paramKey}
          defaultValue={(param.defaultValue - param.min) / (param.max - param.min)}
          formatValue={(n) => param.text(d50ValueAt(param, n))}
          steps={param.values ? param.values.length - 1 : param.max - param.min}
        />
        <LabelledButton x={780} y={130} label="Decrement" onClick={() => step(-1)} />
        <LabelledButton x={920} y={130} label="Increment" onClick={() => step(1)} />
        {SHORTCUTS.map(([label, id], i) => (
          <LabelledButton key={id} x={780 + (i % 3) * 70} y={206 + Math.floor(i / 3) * 56} label={label} onClick={() => shortcut(id)} />
        ))}

        <EurorackKnob
          cx={46} cy={272} radius={16} value={values.volume} onChange={(v) => onParamChange('volume', v)}
          label="Volume" paramKey="d50.volume" defaultValue={D50_VOLUME_DEFAULT}
        />
        <PanelLabel x={46} y={308} text="Volume" inverse />
        {PERFORMANCE.map(([p, x, legend]) => (
          <React.Fragment key={p.key}>
            <EurorackKnob
              cx={x} cy={272} radius={16} value={(values[p.key] - p.min) / (p.max - p.min)} onChange={(n) => onParamChange(p.key, d50ValueAt(p, n))}
              label={p.name} paramKey={`d50.${p.id}`} defaultValue={(p.defaultValue - p.min) / (p.max - p.min)} formatValue={(n) => p.text(d50ValueAt(p, n))}
              steps={p.max - p.min}
            />
            <PanelLabel x={x} y={308} text={legend} inverse />
          </React.Fragment>
        ))}
        <LabelledButton x={300} y={272} label={HOLD.name} legend="Hold" lit={values.hold === 1} onClick={() => onParamChange('hold', values.hold ? 0 : 1)} />

        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <React.Fragment key={i}>
            <LabelledButton x={50 + i * 46} y={378} label={`Bank ${i + 1}`} legend={String(i + 1)} lit={bank === i} onClick={() => { setBank(i); setMessage(`Bank ${i + 1}: choose a number`); }} />
            <LabelledButton x={440 + i * 46} y={378} label={`Number ${i + 1}`} legend={String(i + 1)} lit={current === bank * 8 + i} onClick={() => pick(bank * 8 + i)} />
          </React.Fragment>
        ))}
        <PanelLabel x={211} y={350} text="Bank" size="section" inverse />
        <PanelLabel x={601} y={356} text="Number" size="section" inverse />
        <LabelledButton x={880} y={378} label="Load Patch File" legend="Load Patch File" onClick={() => fileRef.current?.click()} />
      </ModulePanel>
      <input
        ref={fileRef} type="file" accept=".syx" className="hidden" aria-label="D-50 patch file"
        onChange={(e) => { void load([...(e.target.files ?? [])]); e.target.value = ''; }}
      />
    </div>
  );
};

/** Undo, Compare and Copy belong to one instrument. */
export const D50Hardware: React.FC<D50HardwareProps> = (props) => <FrontPanel key={props.instrumentId} {...props} />;
