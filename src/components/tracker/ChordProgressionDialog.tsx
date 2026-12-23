/**
 * Chord Progression Helper: pick or build a progression, preview it, write it into the pattern.
 * Glue only. Theory, planning, writing and audition live in src/lib/chordProgression.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Music, Play, Square, Save, Trash2, Plus, Wand2, Search } from 'lucide-react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@/stores/useCursorStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useFormatStore } from '@stores/useFormatStore';
import { SCALES } from '@/bridge/analysis/MusicAnalysis';
import { CHORD_TYPES, NOTE_NAMES_SHARP } from '@/lib/chordDefinitions';
import { ALL_PRESETS } from '@/constants/arpeggioPresets';
import { rowSeconds } from '@/lib/voice/quantise';
import {
  PROGRESSION_PRESETS, presetStyles, presetToProgression, suggestNextChords, detectProgression,
  planAllModes, patternSnapshot, chordFormatFacts, rowsPerChordFor, applyChordProgressionPlan, voiceProgression, slotLabel, slotRoman,
  loadUserProgressions, saveUserProgression, deleteUserProgression, auditionChord, startProgressionLoop,
  WRITE_MODES, WRITE_MODE_LABELS,
  type Progression, type Rhythm, type WriteMode, type ProgressionPreset, type UserProgression,
} from '@/lib/chordProgression';

interface ChordProgressionDialogProps {
  onClose: () => void;
}

const LABEL = 'text-[10px] font-mono text-text-muted';
const INPUT = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

const KEY_OPTIONS = NOTE_NAMES_SHARP.map((n, i) => ({ value: String(i), label: n }));
const SCALE_OPTIONS = Object.keys(SCALES).map((s) => ({ value: s, label: s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()) }));
const CHORD_OPTIONS = CHORD_TYPES.map((c) => ({ value: c.name, label: c.name }));
const DEGREE_OPTIONS = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: String(d), label: `Degree ${d}` }));
const INVERSION_OPTIONS = [{ value: 'auto', label: 'Smooth (auto)' }, ...[0, 1, 2, 3].map((i) => ({ value: String(i), label: i === 0 ? 'Root position' : `Inversion ${i}` }))];
const OCTAVE_OPTIONS = [{ value: 'auto', label: 'Smooth (auto)' }, ...[1, 2, 3, 4, 5, 6, 7].map((o) => ({ value: String(o), label: `Octave ${o}` }))];
const RHYTHM_OPTIONS = [
  { value: 'sustained', label: 'Sustained' },
  { value: 'retrigger', label: 'Re-hit every N rows' },
  { value: 'arpeggio-up', label: 'Arpeggio up' },
  { value: 'arpeggio-down', label: 'Arpeggio down' },
];
const ARP_PRESET_OPTIONS = [
  { value: '', label: 'Chord notes' },
  ...['NES', 'C64', 'Gameboy', 'Amiga', 'Arcade', 'Chords'].map((era) => ({
    label: era,
    options: ALL_PRESETS.filter((p) => p.era === era).map((p) => ({ value: p.id, label: p.name })),
  })),
];

function rhythmValue(r: Rhythm): string {
  return r.kind === 'arpeggio' ? `arpeggio-${r.direction}` : r.kind;
}

function rhythmStep(r: Rhythm): number {
  return r.kind === 'retrigger' ? r.everyRows : r.kind === 'arpeggio' ? r.stepRows : 1;
}

export const ChordProgressionDialog: React.FC<ChordProgressionDialogProps> = ({ onClose }) => {
  const pattern = useTrackerStore((s) => s.patterns[s.currentPatternIndex]);
  const patterns = useTrackerStore((s) => s.patterns);
  const instruments = useInstrumentStore((s) => s.instruments);
  const editorMode = useFormatStore((s) => s.editorMode);

  // The dialog starts at the cursor row and channel when it opens.
  const [start] = useState(() => {
    const c = useCursorStore.getState().cursor;
    return { row: c.rowIndex, channel: c.channelIndex };
  });
  const [progression, setProgression] = useState<Progression>(() => {
    const { progression: p } = detectProgression(patterns, pattern);
    return { keyRoot: p.keyRoot, scale: p.scale, slots: [] };
  });
  const [rhythm, setRhythm] = useState<Rhythm>({ kind: 'sustained' });
  const [mode, setMode] = useState<WriteMode>('channels');
  const [instrumentId, setInstrumentId] = useState<number>(() => useInstrumentStore.getState().currentInstrumentId ?? 0);
  const [style, setStyle] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(0);
  const [saved, setSaved] = useState<UserProgression[]>(() => loadUserProgressions());
  const [saveName, setSaveName] = useState('');
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState('');
  const stopRef = useRef<(() => void) | null>(null);

  const stopPlay = () => {
    stopRef.current?.();
    stopRef.current = null;
    setPlaying(false);
  };
  useEffect(() => () => stopRef.current?.(), []);

  const patternRows = pattern?.length ?? 64;
  const instrument = instruments.find((i) => i.id === instrumentId);
  const slots = progression.slots;
  const voiced = slots.length ? voiceProgression(progression) : [];

  const input = pattern && instrument && slots.length ? {
    progression, rhythm, startRow: start.row, startChannel: start.channel, instrument: instrumentId,
    snapshot: patternSnapshot(pattern, chordFormatFacts(editorMode, instrument)),
  } : null;
  const plans = input ? planAllModes(input) : null;
  const plan = plans?.[mode];

  const rowsPerChord = (count: number) => rowsPerChordFor(patternRows, start.row, count);

  const setSlots = (next: Progression['slots']) => setProgression({ ...progression, slots: next });
  const patchSlot = (i: number, patch: Partial<Progression['slots'][number]>) =>
    setSlots(slots.map((s, k) => (k === i ? { ...s, ...patch } : s)));

  const loadPreset = (p: ProgressionPreset) => {
    stopPlay();
    const count = p.numerals.trim().split(/\s+/).length;
    setProgression(presetToProgression(p, progression.keyRoot, rowsPerChord(count)));
    setSelected(0);
  };

  const audition = (i: number) => {
    setSelected(i);
    if (instrument && voiced[i]) void auditionChord(instrument, voiced[i].notes);
  };

  const togglePlay = () => {
    if (playing) { stopPlay(); return; }
    if (!instrument || !slots.length) return;
    const { bpm, speed } = useTransportStore.getState();
    stopRef.current = startProgressionLoop(instrument, progression, rhythm, rowSeconds(bpm, speed));
    setPlaying(true);
  };

  const detect = () => {
    const d = detectProgression(patterns, pattern);
    if (!d.progression.slots.length) { setStatus('No chords found in this song; key set to C minor.'); }
    else setStatus(`Detected ${d.progression.slots.length} chords (key confidence ${Math.round(d.confidence * 100)}%).`);
    setProgression(d.progression.slots.length ? d.progression : { ...progression, keyRoot: d.progression.keyRoot, scale: d.progression.scale });
    setSelected(0);
  };

  const apply = async () => {
    if (!plan?.available) return;
    stopPlay();
    if (await applyChordProgressionPlan(plan)) onClose();
    else setStatus('Write failed; nothing changed.');
  };

  const setRhythmKind = (v: string) => {
    const step = Math.max(1, rhythmStep(rhythm));
    if (v === 'sustained') setRhythm({ kind: 'sustained' });
    else if (v === 'retrigger') setRhythm({ kind: 'retrigger', everyRows: step });
    else setRhythm({ kind: 'arpeggio', direction: v === 'arpeggio-down' ? 'down' : 'up', stepRows: step, presetId: rhythm.kind === 'arpeggio' ? rhythm.presetId : undefined });
  };
  const setRhythmStep = (n: number) => {
    const v = Math.max(1, Math.round(n));
    if (rhythm.kind === 'retrigger') setRhythm({ ...rhythm, everyRows: v });
    else if (rhythm.kind === 'arpeggio') setRhythm({ ...rhythm, stepRows: v });
  };

  const q = search.trim().toLowerCase();
  const presets = PROGRESSION_PRESETS.filter((p) => (!style || p.style === style)
    && (!q || p.name.toLowerCase().includes(q) || p.numerals.toLowerCase().includes(q)));
  const suggestions = suggestNextChords(progression);
  const slot = slots[selected];

  return (
    <Modal isOpen onClose={() => { stopPlay(); onClose(); }} size="2xl" closeOnEnter={false} closeOnBackdropClick={false}>
      <ModalHeader
        title="Chord Progression"
        subtitle={`Start at row ${start.row}, channel ${start.channel + 1}`}
        icon={<Music size={16} />}
        onClose={() => { stopPlay(); onClose(); }}
      />
      <div className="grid grid-cols-[260px_1fr] gap-3 p-3 max-h-[70vh] overflow-hidden">
        {/* Sources */}
        <div className="flex flex-col gap-2 min-h-0">
          <div className={LABEL}>Presets</div>
          <CustomSelect
            value={style}
            onChange={setStyle}
            options={[{ value: '', label: 'All styles' }, ...presetStyles().map((s) => ({ value: s, label: s }))]}
            title="Style filter"
          />
          <div className="flex items-center gap-1">
            <Search size={12} className="text-text-muted" />
            <input className={`${INPUT} flex-1`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search presets" aria-label="Search presets" />
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto scroll-list border border-dark-border rounded">
            {presets.map((p) => (
              <Button key={p.id} variant="ghost" size="sm" className="w-full justify-between" onClick={() => loadPreset(p)} title={`${p.style}: ${p.numerals}`}>
                <span className="truncate text-text-primary">{p.name}</span>
                <span className="text-[9px] font-mono text-text-muted ml-2 truncate">{p.numerals}</span>
              </Button>
            ))}
            {!presets.length && <div className="p-2 text-[10px] font-mono text-text-muted">No presets match.</div>}
          </div>
          <div className={LABEL}>My Progressions</div>
          <div className="max-h-28 overflow-y-auto scroll-list border border-dark-border rounded">
            {saved.map((u) => (
              <div key={u.id} className="flex items-center">
                <Button variant="ghost" size="sm" className="flex-1 justify-start" onClick={() => {
                  stopPlay();
                  setProgression(u.progression);
                  if (u.rhythm) setRhythm(u.rhythm);
                  setSelected(0);
                }}>{u.name}</Button>
                <Button variant="ghost" size="icon" icon={<Trash2 size={12} />} title="Delete progression" onClick={() => { deleteUserProgression(u.id); setSaved(loadUserProgressions()); }} />
              </div>
            ))}
            {!saved.length && <div className="p-2 text-[10px] font-mono text-text-muted">None saved yet.</div>}
          </div>
          <Button variant="default" size="sm" icon={<Wand2 size={12} />} onClick={detect}>Detect from Song</Button>
        </div>

        {/* Progression + settings */}
        <div className="flex flex-col gap-3 min-h-0 overflow-y-auto">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1">
              <span className={LABEL}>Key</span>
              <CustomSelect value={String(progression.keyRoot)} onChange={(v) => setProgression({ ...progression, keyRoot: Number(v) })} options={KEY_OPTIONS} title="Key" />
            </div>
            <div className="flex flex-col gap-1">
              <span className={LABEL}>Scale</span>
              <CustomSelect value={progression.scale} onChange={(v) => setProgression({ ...progression, scale: v })} options={SCALE_OPTIONS} title="Scale" />
            </div>
            <div className="flex flex-col gap-1">
              <span className={LABEL}>Instrument</span>
              <CustomSelect
                value={String(instrumentId)}
                onChange={(v) => { stopPlay(); setInstrumentId(Number(v)); }}
                options={instruments.map((i) => ({ value: String(i.id), label: `${i.id.toString(16).toUpperCase().padStart(2, '0')} ${i.name}` }))}
                title="Instrument for the whole progression"
              />
            </div>
          </div>

          <div>
            <div className={LABEL}>Progression (click a chord to hear it)</div>
            <div className="flex flex-wrap gap-1 mt-1">
              {voiced.map((v, i) => (
                <Button key={i} variant={i === selected ? 'primary' : 'default'} size="sm" onClick={() => audition(i)} title={`${slotRoman(slots[i])}, ${slots[i].rows} rows`}>
                  {v.label}
                  <span className="text-[9px] font-mono ml-1 opacity-70">{slotRoman(slots[i])}</span>
                </Button>
              ))}
              <Button variant="ghost" size="sm" icon={<Plus size={12} />} onClick={() => {
                setSlots([...slots, { degree: 1, chordType: progression.scale === 'major' ? 'Major' : 'Minor', rows: rowsPerChord(slots.length + 1) }]);
                setSelected(slots.length);
              }}>Add Chord</Button>
            </div>
            {!slots.length && <div className="mt-1 text-[10px] font-mono text-text-muted">Pick a preset, a saved progression, Detect from Song, or Add Chord.</div>}
          </div>

          {slot && (
            <div className="flex flex-wrap items-end gap-2 p-2 border border-dark-border rounded bg-dark-bgSecondary">
              <span className="text-[10px] font-mono text-text-secondary self-center">{slotLabel(progression, slot)}</span>
              <CustomSelect value={String(slot.degree ?? 1)} onChange={(v) => patchSlot(selected, { degree: Number(v), root: undefined, accidental: undefined })} options={DEGREE_OPTIONS} title="Scale degree" />
              <CustomSelect value={slot.chordType} onChange={(v) => patchSlot(selected, { chordType: v })} options={CHORD_OPTIONS} title="Chord type" />
              <CustomSelect value={slot.inversion === undefined ? 'auto' : String(slot.inversion)} onChange={(v) => patchSlot(selected, { inversion: v === 'auto' ? undefined : Number(v) })} options={INVERSION_OPTIONS} title="Inversion" />
              <CustomSelect value={slot.octave === undefined ? 'auto' : String(slot.octave)} onChange={(v) => patchSlot(selected, { octave: v === 'auto' ? undefined : Number(v) })} options={OCTAVE_OPTIONS} title="Octave" />
              <Knob value={slot.rows} min={1} max={patternRows} step={1} onChange={(v) => patchSlot(selected, { rows: Math.max(1, Math.round(v)) })} label="Rows" size="sm" formatValue={(v) => String(Math.round(v))} />
              <Button variant="danger" size="sm" icon={<Trash2 size={12} />} onClick={() => { setSlots(slots.filter((_, k) => k !== selected)); setSelected(Math.max(0, selected - 1)); }}>Remove</Button>
            </div>
          )}

          {suggestions.length > 0 && slots.length > 0 && (
            <div>
              <div className={LABEL}>Suggest Next Chord</div>
              <div className="flex flex-wrap gap-1 mt-1">
                {suggestions.map((s, i) => (
                  <Button key={i} variant="ghost" size="sm" title={s.reason} onClick={() => {
                    setSlots([...slots, { ...s.slot, rows: slots[slots.length - 1]?.rows ?? rowsPerChord(1) }]);
                    setSelected(slots.length);
                  }}>{s.roman}</Button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1">
              <span className={LABEL}>Rhythm</span>
              <CustomSelect value={rhythmValue(rhythm)} onChange={setRhythmKind} options={RHYTHM_OPTIONS} title="Rhythm" />
            </div>
            {rhythm.kind !== 'sustained' && (
              <Knob value={rhythmStep(rhythm)} min={1} max={16} step={1} onChange={setRhythmStep} label={rhythm.kind === 'retrigger' ? 'Every' : 'Step'} unit=" rows" size="sm" formatValue={(v) => String(Math.round(v))} />
            )}
            {rhythm.kind === 'arpeggio' && (
              <div className="flex flex-col gap-1">
                <span className={LABEL}>Arpeggio Pattern</span>
                <CustomSelect value={rhythm.presetId ?? ''} onChange={(v) => setRhythm({ ...rhythm, presetId: v || undefined })} options={ARP_PRESET_OPTIONS} title="Arpeggio pattern" />
              </div>
            )}
            <Button variant="default" size="sm" onClick={() => setSlots(slots.map((s) => ({ ...s, rows: rowsPerChord(slots.length) })))} disabled={!slots.length} title="Spread the chords evenly over the rest of the pattern">
              Fit to Pattern
            </Button>
          </div>

          <div>
            <div className={LABEL}>Write Mode</div>
            <div className="grid grid-cols-2 gap-1 mt-1">
              {WRITE_MODES.map((m) => {
                const p = plans?.[m];
                const unavailable = p && !p.available ? p.reason : null;
                return (
                  <div key={m} className="flex flex-col">
                    <Button variant={m === mode ? 'primary' : 'default'} size="sm" disabled={!!unavailable} onClick={() => setMode(m)}>
                      {WRITE_MODE_LABELS[m]}
                    </Button>
                    {unavailable && <span className="text-[9px] font-mono text-text-muted mt-0.5">{unavailable}</span>}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="p-2 border border-dark-border rounded bg-dark-bgTertiary text-[10px] font-mono">
            {!slots.length && <span className="text-text-muted">No chords yet.</span>}
            {slots.length > 0 && !instrument && <span className="text-accent-warning">Pick an instrument.</span>}
            {plan && !plan.available && <span className="text-accent-warning">{plan.reason}</span>}
            {plan?.available && (
              <span className="text-text-secondary">
                Writes channels {plan.channels.map((c) => c + 1).join(', ')}, rows {plan.startRow}-{plan.endRow - 1}
                {plan.noteColumnsNeeded ? `, ${plan.noteColumnsNeeded} note columns` : ''}.{' '}
                <span className={plan.replacedCount ? 'text-accent-warning' : 'text-text-muted'}>
                  {plan.replacedCount ? `Replaces ${plan.replacedCount} cells.` : 'No cells replaced.'}
                </span>
              </span>
            )}
            {status && <div className="text-text-muted mt-1">{status}</div>}
          </div>
        </div>
      </div>
      <ModalFooter align="between">
        <div className="flex items-center gap-1">
          <input className={INPUT} value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Progression name" aria-label="Progression name" />
          <Button variant="default" size="sm" icon={<Save size={12} />} disabled={!slots.length || !saveName.trim()} onClick={() => {
            saveUserProgression(saveName.trim(), progression, rhythm);
            setSaved(loadUserProgressions());
            setSaveName('');
          }}>Save Progression</Button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="default" icon={playing ? <Square size={12} /> : <Play size={12} />} disabled={!slots.length || !instrument} onClick={togglePlay}>
            {playing ? 'Stop' : 'Play'}
          </Button>
          <Button variant="ghost" onClick={() => { stopPlay(); onClose(); }}>Cancel</Button>
          <Button variant="primary" disabled={!plan?.available} onClick={() => void apply()}>Apply</Button>
        </div>
      </ModalFooter>
    </Modal>
  );
};
