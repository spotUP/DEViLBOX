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
import { useUIStore } from '@/stores/useUIStore';
import { useDJStore, setMasterDeck } from '@/stores/useDJStore';
import { getDJEngine } from '@/engine/dj/DJEngine';
import { clearDeckAudioLoop, clearDeckLineLoop, setDeckAudioLoop } from '@/engine/dj/DJActions';
import { getTrackerReplayer } from '@/engine/TrackerReplayer';
import { setAutoDubPower } from '@/lib/dub/dubPower';
import { getPersona } from '@/engine/dub/AutoDubPersonas';
import { gateBlacklist, getAutoDubLastChoice, type AutoDubChoice } from '@/engine/dub/AutoDub';
import { getPerformanceJournalRecorder } from '@/engine/dub/performanceJournalBridge';
import { getSongTimeSec } from '@/engine/dub/songTime';
import {
  DUB_SCHOOL_LESSONS,
  barBeatLabel,
  entryBeat,
  nextDubSchoolStep,
  phraseSeconds,
  scoreDubSchoolTake,
  dubSchoolBpm,
  nextBarStartSec,
  nextPhraseStartSec,
  phrasePassTake,
  DUB_SCHOOL_WATCH_MAX_BARS,
  DUB_SCHOOL_ROWS_PER_BAR,
  schoolCueMoveId,
  takeSince,
  type DubSchoolAction,
  type DubSchoolStep,
  type DubSchoolTake,
} from '@/lib/dub/dubSchool';
import type { JournalEntry } from '@/lib/dub/performanceJournal';
import type { JournalReplayReport } from '@/lib/dub/journalReplay';

interface DubSchoolPanelProps {
  onClose: () => void;
}

function knownIds(): Set<string> {
  return new Set(getPerformanceJournalRecorder().snapshot().entries.map(e => e.invocationId));
}

/** Undo for the phrase loop the lesson set: the deck or replayer it went on. */
type PhraseLoopClear = () => void;

/**
 * Loop the lesson phrase from this moment (a bar line) through the existing loop paths:
 * DJ view loops the master deck (audio loop region as the deck's bar-loop buttons set it,
 * or the tracker line loop), the tracker view loops rows on the tracker replayer.
 */
function setPhraseLoop(bars: number, bpm: number): PhraseLoopClear | null {
  const rows = bars * DUB_SCHOOL_ROWS_PER_BAR;
  try {
    if (useUIStore.getState().activeView === 'dj') {
      const deckId = setMasterDeck(useDJStore.getState());
      if (!deckId) return null;
      const deck = getDJEngine().getDeck(deckId);
      const dj = useDJStore.getState();
      if (deck.playbackMode === 'audio') {
        const inSec = deck.audioPlayer.getPosition();
        setDeckAudioLoop(deckId, inSec, inSec + phraseSeconds(bars, bpm));
        dj.setDeckLoop(deckId, 'line', true);
        return () => { clearDeckAudioLoop(deckId); useDJStore.getState().setDeckLoop(deckId, 'off', false); };
      }
      deck.replayer.setLineLoop(deck.replayer.getCurrentRow(), rows);
      dj.setDeckLoop(deckId, 'line', true);
      return () => { clearDeckLineLoop(deckId); useDJStore.getState().setDeckLoop(deckId, 'off', false); };
    }
    const replayer = getTrackerReplayer();
    replayer.setLineLoop(replayer.getCurrentRow(), rows);
    return () => replayer.clearLineLoop();
  } catch {
    return null; // engine not ready: the lesson runs over the song as before
  }
}

function channelLabel(channelId: number | undefined): string {
  return channelId === undefined ? 'Mix' : `Channel ${channelId + 1}`;
}

type AutoDubRestore = { enabled: boolean; persona: AutoDubPersonaId; blacklist: string[] } | null;

function restoreAutoDub(ref: React.MutableRefObject<AutoDubRestore>): void {
  const r = ref.current;
  if (!r) return;
  setAutoDubPower(r.enabled);
  useDubStore.getState().setAutoDubPersona(r.persona);
  useDubStore.getState().setAutoDubMoveBlacklist(r.blacklist);
  ref.current = null;
}

export const DubSchoolPanel: React.FC<DubSchoolPanelProps> = ({ onClose }) => {
  const [lessonId, setLessonId] = useState(DUB_SCHOOL_LESSONS[0].id);
  const [step, setStep] = useState<DubSchoolStep>('idle');
  const [reference, setReference] = useState<DubSchoolTake | null>(null);
  const [userTakeRunning, setUserTakeRunning] = useState(false);
  const [report, setReport] = useState<JournalReplayReport | null>(null);
  // The persona's last decision during Watch, with every move it weighed.
  const [why, setWhy] = useState<AutoDubChoice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Fires when the bar line a Watch is snapped to arrives.
  const leadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // AutoDub state before Watch borrowed it, put back when Watch ends.
  const restore = useRef<AutoDubRestore>(null);
  // Phrase loop: song time its first pass began, and how to take it off.
  const loopStart = useRef<number | null>(null);
  const loopClear = useRef<PhraseLoopClear | null>(null);

  const lesson = DUB_SCHOOL_LESSONS.find(l => l.id === lessonId) ?? DUB_SCHOOL_LESSONS[0];
  const persona = getPersona(lesson.personaId);
  const bpm = () => dubSchoolBpm(useUIStore.getState().activeView, useTransportStore.getState().bpm, useDJStore.getState());
  const go = (action: DubSchoolAction) => setStep(s => nextDubSchoolStep(s, action));

  const endWatch = () => restoreAutoDub(restore);

  // Light the expected move on the deck while a take runs (Watch: the move just played; Try: the one due).
  const cueTick = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopCue = () => {
    if (cueTick.current !== null) clearInterval(cueTick.current);
    cueTick.current = null;
    useDubStore.getState().setSchoolCueMoveId(null);
  };
  const startCue = (startSec: number, entries: () => JournalEntry[], watching = false) => {
    stopCue();
    cueTick.current = setInterval(() => {
      useDubStore.getState().setSchoolCueMoveId(schoolCueMoveId({ startSec, entries: entries() }, getSongTimeSec(), bpm()));
      if (watching) setWhy(getAutoDubLastChoice());
    }, 100);
  };

  const clearPhraseLoop = () => {
    loopClear.current?.();
    loopClear.current = null;
    loopStart.current = null;
  };
  // Next bar line, or once the phrase loops, the next pass of the phrase.
  const takeStartSec = () => loopStart.current === null
    ? nextBarStartSec(getSongTimeSec(), bpm())
    : nextPhraseStartSec(getSongTimeSec(), loopStart.current, lesson.bars, bpm());

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
    if (leadTimer.current !== null) clearTimeout(leadTimer.current);
    stopCue();
    clearPhraseLoop();
    restoreAutoDub(restore);
  }, []);

  const startWatch = async () => {
    // Watch dubs the song as it plays, so it starts the song rather than waiting on it.
    const transport = useTransportStore.getState();
    if (useUIStore.getState().activeView !== 'dj' && !transport.isPlaying) await transport.play();
    const before = knownIds();
    // Snap to the next bar line so the take and its bar.beat labels line up with the song.
    const startSec = takeStartSec();
    const dub = useDubStore.getState();
    // The cued moves light on the deck: a collapsed deck shows nothing.
    useUIStore.getState().setBottomPanelOpen('dub', true);
    restore.current = { enabled: dub.autoDubEnabled, persona: dub.autoDubPersona, blacklist: dub.autoDubMoveBlacklist };
    setReport(null);
    setReference(null);
    setWhy(null);
    go('start');
    leadTimer.current = setTimeout(() => {
      if (loopStart.current === null) {
        loopClear.current = setPhraseLoop(lesson.bars, bpm());
        if (loopClear.current) loopStart.current = startSec;
      }
      dub.setAutoDubPersona(lesson.personaId);
      // The reference take teaches one gate: only that lesson's moves may fire.
      dub.setAutoDubMoveBlacklist([...new Set([...dub.autoDubMoveBlacklist, ...gateBlacklist(lesson.moves)])]);
      setAutoDubPower(true);
      startCue(startSec, () => takeSince(getPerformanceJournalRecorder().snapshot(), before, 'ai'), true);
    }, Math.max(0, (startSec - getSongTimeSec()) * 1000));
    // The reference is the first phrase pass the persona moved in; the loop repeats the
    // passage, so later passes answer the same bars. Empty passes keep it playing.
    const maxPasses = Math.max(1, Math.floor(DUB_SCHOOL_WATCH_MAX_BARS / lesson.bars));
    const checkPass = (pass: number) => {
      const passStart = startSec + pass * phraseSeconds(lesson.bars, bpm());
      timer.current = setTimeout(() => {
        const take = phrasePassTake(takeSince(getPerformanceJournalRecorder().snapshot(), before, 'ai'), passStart, lesson.bars, bpm());
        if (take.entries.length === 0 && pass + 1 < maxPasses) { checkPass(pass + 1); return; }
        stopCue();
        endWatch();
        setReference(take);
        go('watchDone');
      }, (passStart + phraseSeconds(lesson.bars, bpm()) - getSongTimeSec()) * 1000);
    };
    checkPass(0);
  };

  const startTry = () => {
    if (!reference) return;
    const before = knownIds();
    const startSec = takeStartSec();
    setUserTakeRunning(true);
    useUIStore.getState().setBottomPanelOpen('dub', true);
    startCue(startSec, () => [...reference.entries].map(e => ({ ...e, timeSec: e.timeSec - reference.startSec + startSec })));
    timer.current = setTimeout(() => {
      stopCue();
      setUserTakeRunning(false);
      const userTake = { startSec, entries: takeSince(getPerformanceJournalRecorder().snapshot(), before, 'user') };
      setReport(scoreDubSchoolTake(reference, userTake, bpm()));
      go('tryDone');
    }, (startSec - getSongTimeSec() + phraseSeconds(lesson.bars, bpm())) * 1000);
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
        onChange={(v) => { clearPhraseLoop(); setLessonId(v); setReference(null); setReport(null); setWhy(null); go('reset'); }}
        options={lessonOptions}
        disabled={busy}
        zIndex={99990}
      />
      <div className="text-[10px] font-mono text-text-muted leading-relaxed">
        <span className="text-accent-primary">{persona.label}: </span>{persona.description}
      </div>
      <div className="text-[10px] font-mono text-text-muted">Listen for: {lesson.listenFor}</div>

      <div className="flex gap-1 flex-wrap">
        <Button variant="primary" size="sm" onClick={() => void startWatch()} disabled={busy}>
          {step === 'watch' ? 'Watching...' : 'Watch'}
        </Button>
        <Button size="sm" onClick={startTry} disabled={busy || step !== 'try' || !reference}>
          {userTakeRunning ? 'Your take...' : 'Try'}
        </Button>
        <Button size="sm" onClick={retry} disabled={busy || step !== 'compare'}>Retry</Button>
      </div>
      <div className="text-[10px] font-mono text-text-muted">
        {step === 'idle' && `Press Watch: ${persona.label} dubs the song until a ${lesson.bars}-bar pass has moves (up to ${DUB_SCHOOL_WATCH_MAX_BARS} bars).`}
        {step === 'watch' && `${persona.label} is dubbing ${lesson.bars} bars. Watch the deck.`}
        {step === 'try' && !userTakeRunning && `Press Try and perform the same moves for ${lesson.bars} bars.`}
        {step === 'try' && userTakeRunning && 'Your take is recording. Play the moves on the deck.'}
        {step === 'compare' && 'Compared move by move:'}
      </div>

      {why?.candidates && why.candidates.length > 0 && step !== 'compare' && (() => {
        const total = why.candidates.reduce((s, c) => s + c.weight, 0);
        return (
          <div className="flex flex-col gap-0.5">
            <span className="text-[9px] font-mono text-text-secondary">Why this move: {persona.label} weighed</span>
            {why.candidates.slice(0, 5).map(c => (
              <div key={c.moveId} className={`text-[10px] font-mono ${c.moveId === why.moveId ? 'text-accent-primary' : 'text-text-muted'}`}>
                {Math.round((c.weight / total) * 100)}% {c.moveId}{c.moveId === why.moveId ? ' (played)' : ''}
              </div>
            ))}
          </div>
        );
      })()}

      {reference && step !== 'compare' && (
        reference.entries.length === 0 ? (
          <div className="text-[10px] font-mono text-accent-warning">
            {persona.label} made no moves in {DUB_SCHOOL_WATCH_MAX_BARS} bars. Press Watch again.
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
