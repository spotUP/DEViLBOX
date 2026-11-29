/**
 * T24 dub school: watch a persona dub a phrase, perform the same phrase,
 * compare the two takes move by move.
 *
 * A floating panel, not a modal: during "Try" the user's hands are on the
 * deck, and a click outside must not close the lesson. All logic is in
 * `@/lib/dub/dubSchool`; this component only times the takes.
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { useDubStore, type AutoDubPersonaId } from '@/stores/useDubStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { setAutoDubPower } from '@/lib/dub/dubPower';
import { getPersona } from '@/engine/dub/AutoDubPersonas';
import { getPerformanceJournalRecorder } from '@/engine/dub/performanceJournalBridge';
import { getSongTimeSec } from '@/engine/dub/songTime';
import {
  DUB_SCHOOL_LESSONS,
  barBeatLabel,
  entryBeat,
  nextDubSchoolStep,
  phraseSeconds,
  scoreDubSchoolTake,
  takeSince,
  type DubSchoolAction,
  type DubSchoolStep,
  type DubSchoolTake,
} from '@/lib/dub/dubSchool';
import type { JournalReplayReport } from '@/lib/dub/journalReplay';

interface DubSchoolPanelProps {
  onClose: () => void;
}

function knownIds(): Set<string> {
  return new Set(getPerformanceJournalRecorder().snapshot().entries.map(e => e.invocationId));
}

function channelLabel(channelId: number | undefined): string {
  return channelId === undefined ? 'Mix' : `Channel ${channelId + 1}`;
}

type AutoDubRestore = { enabled: boolean; persona: AutoDubPersonaId } | null;

function restoreAutoDub(ref: React.MutableRefObject<AutoDubRestore>): void {
  const r = ref.current;
  if (!r) return;
  setAutoDubPower(r.enabled);
  useDubStore.getState().setAutoDubPersona(r.persona);
  ref.current = null;
}

export const DubSchoolPanel: React.FC<DubSchoolPanelProps> = ({ onClose }) => {
  const [lessonId, setLessonId] = useState(DUB_SCHOOL_LESSONS[0].id);
  const [step, setStep] = useState<DubSchoolStep>('idle');
  const [reference, setReference] = useState<DubSchoolTake | null>(null);
  const [userTakeRunning, setUserTakeRunning] = useState(false);
  const [report, setReport] = useState<JournalReplayReport | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // AutoDub state before Watch borrowed it, put back when Watch ends.
  const restore = useRef<AutoDubRestore>(null);

  const lesson = DUB_SCHOOL_LESSONS.find(l => l.id === lessonId) ?? DUB_SCHOOL_LESSONS[0];
  const persona = getPersona(lesson.personaId);
  // shortcut: tempo read from the tracker transport; DJ decks with their own tempo score against it too.
  const bpm = () => useTransportStore.getState().bpm;
  const go = (action: DubSchoolAction) => setStep(s => nextDubSchoolStep(s, action));

  const endWatch = () => restoreAutoDub(restore);

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
    restoreAutoDub(restore);
  }, []);

  const startWatch = () => {
    const before = knownIds();
    const startSec = getSongTimeSec();
    const dub = useDubStore.getState();
    restore.current = { enabled: dub.autoDubEnabled, persona: dub.autoDubPersona };
    dub.setAutoDubPersona(lesson.personaId);
    setAutoDubPower(true);
    setReport(null);
    setReference(null);
    go('start');
    timer.current = setTimeout(() => {
      endWatch();
      setReference({ startSec, entries: takeSince(getPerformanceJournalRecorder().snapshot(), before, 'ai') });
      go('watchDone');
    }, phraseSeconds(lesson.bars, bpm()) * 1000);
  };

  const startTry = () => {
    if (!reference) return;
    const before = knownIds();
    const startSec = getSongTimeSec();
    setUserTakeRunning(true);
    timer.current = setTimeout(() => {
      setUserTakeRunning(false);
      const userTake = { startSec, entries: takeSince(getPerformanceJournalRecorder().snapshot(), before, 'user') };
      setReport(scoreDubSchoolTake(reference, userTake, bpm()));
      go('tryDone');
    }, phraseSeconds(lesson.bars, bpm()) * 1000);
  };

  const retry = () => { setReport(null); go('retry'); };

  const lessonOptions = DUB_SCHOOL_LESSONS.map(l => ({ value: l.id, label: l.title }));

  const busy = step === 'watch' || userTakeRunning;

  return createPortal(
    <div className="fixed z-[99988] bottom-4 right-4 w-80 max-h-[70vh] overflow-y-auto bg-dark-bgSecondary border border-dark-border rounded-lg shadow-xl p-3 font-mono flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono text-text-secondary">Dub School</span>
        <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </div>

      <CustomSelect
        value={lessonId}
        onChange={(v) => { setLessonId(v); setReference(null); setReport(null); go('reset'); }}
        options={lessonOptions}
        disabled={busy}
        zIndex={99990}
      />
      <div className="text-[10px] font-mono text-text-muted leading-relaxed">
        <span className="text-accent-primary">{persona.label}: </span>{persona.description}
      </div>
      <div className="text-[10px] font-mono text-text-muted">Listen for: {lesson.listenFor}</div>

      <div className="flex gap-1 flex-wrap">
        <Button variant="primary" size="sm" onClick={startWatch} disabled={busy}>
          {step === 'watch' ? 'Watching...' : 'Watch'}
        </Button>
        <Button size="sm" onClick={startTry} disabled={busy || step !== 'try' || !reference}>
          {userTakeRunning ? 'Your take...' : 'Try'}
        </Button>
        <Button size="sm" onClick={retry} disabled={busy || step !== 'compare'}>Retry</Button>
      </div>
      <div className="text-[10px] font-mono text-text-muted">
        {step === 'idle' && `Play the song, then press Watch: ${persona.label} dubs the next ${lesson.bars} bars.`}
        {step === 'watch' && `${persona.label} is dubbing ${lesson.bars} bars. Watch the deck.`}
        {step === 'try' && !userTakeRunning && `Press Try and perform the same moves for ${lesson.bars} bars.`}
        {step === 'try' && userTakeRunning && 'Your take is recording. Play the moves on the deck.'}
        {step === 'compare' && 'Compared move by move:'}
      </div>

      {reference && step !== 'compare' && (
        reference.entries.length === 0 ? (
          <div className="text-[10px] font-mono text-accent-warning">
            {persona.label} made no moves. Play the song, then press Watch again.
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            <span className="text-[9px] font-mono text-text-secondary">Moves to copy</span>
            {reference.entries.map(e => (
              <div key={e.invocationId} className="text-[10px] font-mono text-text-primary">
                {barBeatLabel(entryBeat(e, reference, bpm()))} {e.moveId}, {channelLabel(e.channelId)}
                {e.reason && <span className="text-text-muted"> - {e.reason}</span>}
              </div>
            ))}
          </div>
        )
      )}

      {report && (
        <div className="flex flex-col gap-0.5 text-[10px] font-mono">
          <span className="text-accent-success">Matched: {report.matched}</span>
          {report.misplaced.map(({ entry, firedRow }) => (
            <span key={entry.invocationId} className="text-accent-warning">
              {firedRow > entry.row ? 'Late' : 'Early'}: {entry.moveId}, {channelLabel(entry.channelId)} at {barBeatLabel(firedRow)}, {persona.label} played it at {barBeatLabel(entry.row)}
            </span>
          ))}
          {report.missing.map(e => (
            <span key={e.invocationId} className="text-accent-error">
              Missed: {e.moveId}, {channelLabel(e.channelId)} at {barBeatLabel(e.row)}{e.reason ? ` - ${e.reason}` : ''}
            </span>
          ))}
          {report.unexplained.map((f, i) => (
            <span key={`x${i}`} className="text-text-muted">
              Extra: {f.moveId}, {channelLabel(f.channelId)} at {barBeatLabel(f.row)}
            </span>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
};
