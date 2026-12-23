/**
 * The startup sequence: the one place that decides what comes first at boot.
 *
 * Order: the one start dialog (tips / what's new, or the collaboration modal for
 * a ?collab= link) -> closing it starts the startup jingle at once -> song loads
 * wait for the silent boot restore and for the jingle to end.
 *
 * The jingle asset is fetched and decoded at page load (beginStartupSequence),
 * so the gesture only has to resume the context and start the source. Playback
 * never waits for the audio engine; engine init runs in parallel.
 */
import { getJingleEngine, STARTUP_JINGLE_URL } from '@engine/jingle/JingleEngine';
import { injectMouthPatterns, teardownMouthPatterns } from '@engine/jingle/JinglePatterns';
import { START_PUNCH_LINES } from '@/constants/startPunchLines';
import { useCollaborationStore } from '@stores/useCollaborationStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useUIStore, type StartupJingleStage } from '@stores/useUIStore';
import { whenBootRestoreDone } from './bootRestore';
import { whenAppReady } from './revealGate';
import { startupPolicy } from './startupPolicy';

function currentPolicy() {
  const { welcomeDialogEnabled, welcomeJingleEnabled } = useSettingsStore.getState();
  return startupPolicy(window.location.search, { welcomeDialogEnabled, welcomeJingleEnabled }, window.location.href);
}

let began = false;
let gestureHandled = false;
let loading: Promise<boolean> | null = null;
let punchLineShown = false;

/** Test hook: forget module state between tests. */
export function resetStartupSequenceForTest(): void {
  began = false;
  gestureHandled = false;
  loading = null;
  punchLineShown = false;
}

/** How long the start line stays before the field goes back to "All Right". */
export const START_PUNCH_LINE_MS = 4000;

/**
 * One random line in the status field, once per page load, when the tracker is
 * ready: the patterns are drawn, no start dialog is over it and the jingle,
 * which draws in the pattern, has ended. Asked for at mount (App.tsx) and when
 * the start dialog closes (closeStartDialog). Never over a message that is already there: it waits for that one to end.
 * Any later message replaces it at once (setStatusMessage cancels the timer).
 */
export async function showStartPunchLine(): Promise<void> {
  await whenAppReady();
  await whenStartupJingleDone();
  await whenStatusFree(); // a restored song leaves its "BPM 128" in the field
  if (punchLineShown) return;
  const ui = useUIStore.getState();
  if (ui.modalOpen === 'tips' || ui.modalOpen === 'collab') return; // closeStartDialog shows it
  punchLineShown = true;
  const line = START_PUNCH_LINES[Math.floor(Math.random() * START_PUNCH_LINES.length)];
  ui.setStatusMessage(line, false, START_PUNCH_LINE_MS);
}

/** The one blocking dialog a start opens. */
export type StartupDialog =
  | { modal: 'tips'; initialTab: 'changelog' | 'tips' }
  | { modal: 'collab'; collabCode: string };

/**
 * The tips dialog's tab: the changelog on a new build, the tips otherwise. It
 * opens on every start unless the Welcome Dialog setting is off or the page has ?quiet (startupPolicy); a closed policy opens nothing.
 */
export function startupTipsModal(buildNumber: string): { initialTab: 'changelog' | 'tips' } {
  const hasNewVersion = localStorage.getItem('devilbox-seen-version') !== buildNumber;
  return { initialTab: hasNewVersion ? 'changelog' : 'tips' };
}

/**
 * Which dialog is the one dialog at app start: the collaboration modal for a
 * ?collab=CODE link, the tips dialog otherwise. Closing it is the start gesture
 * (closeStartDialog), whichever it is.
 */
export function startupDialog(buildNumber: string, search: string): StartupDialog {
  const collabCode = new URLSearchParams(search).get('collab');
  if (collabCode && collabCode.length >= 6) return { modal: 'collab', collabCode };
  return { modal: 'tips', ...startupTipsModal(buildNumber) };
}

/**
 * Open the one start dialog, unless the policy says none (setting off, ?quiet). A ?collab=CODE link opens the collaboration modal,
 * joins the room and drops the parameter so a refresh does not join again.
 */
export function openStartDialog(buildNumber: string): void {
  if (!currentPolicy().openDialog) return;
  const dialog = startupDialog(buildNumber, window.location.search);
  const { openModal } = useUIStore.getState();
  if (dialog.modal === 'collab') {
    const url = new URL(window.location.href);
    url.searchParams.delete('collab');
    window.history.replaceState({}, '', url.pathname + url.search);
    openModal(dialog.modal);
    useCollaborationStore.getState().joinRoom(dialog.collabCode);
  } else {
    openModal(dialog.modal, { initialTab: dialog.initialTab });
  }
}

/**
 * Close the open dialog and, in the same click, start the jingle. The jingle's
 * AudioContext unlock must run synchronously inside the user gesture, so this
 * is the only close handler the start dialogs and dismiss_modal use. Safe to
 * call for any later modal: startStartupJingle ignores everything after the
 * first gesture.
 */
export function closeStartDialog(): void {
  void startStartupJingle();
  useUIStore.getState().closeModal();
  void showStartPunchLine();
}

/** True while song loads must wait: the jingle is pending or playing. */
export function isStartupHolding(stage: StartupJingleStage): boolean {
  return stage === 'awaiting-gesture' || stage === 'playing';
}

/**
 * Resolves once no startup jingle is pending: immediately when the jingle is
 * off or already done, otherwise when it ends (or fails). Every song load
 * (openSong, the one door) awaits this, so no song loads before the jingle.
 */
export function whenStartupJingleDone(): Promise<void> {
  if (!isStartupHolding(useUIStore.getState().startupJingleStage)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const unsubscribe = useUIStore.subscribe((state) => {
      if (isStartupHolding(state.startupJingleStage)) return;
      unsubscribe();
      resolve();
    });
  });
}

function whenStatusFree(): Promise<void> {
  const free = () => useUIStore.getState().statusMessage === 'All Right';
  if (free()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const unsubscribe = useUIStore.subscribe(() => {
      if (!free()) return;
      unsubscribe();
      resolve();
    });
  });
}

function setStage(stage: StartupJingleStage): void {
  useUIStore.getState().setStartupJingleStage(stage);
}

function finish(): void {
  const ui = useUIStore.getState();
  ui.setJingleActive(false);
  ui.setPostJingleActive(true);
  teardownMouthPatterns();
  setStage('done');
}

/**
 * End the jingle, played or not, and release the song loads that wait for it. For a load an agent asks for:
 * nobody may be there to click the start dialog away, and without a real click the audio stays locked and
 * the jingle never ends, so the load would wait for ever.
 */
export function skipStartupJingle(): void {
  if (!isStartupHolding(useUIStore.getState().startupJingleStage)) return;
  getJingleEngine().stop();
  finish();
}

/**
 * Page load: when the jingle is enabled, start fetching and decoding it and
 * mark the sequence as waiting for a gesture. Safe to call more than once.
 */
export function beginStartupSequence(): void {
  if (began) return;
  began = true;
  if (!currentPolicy().runJingle) return;
  setStage('awaiting-gesture');
  const jingle = getJingleEngine();
  jingle.onEnd(finish); // the start line follows (showStartPunchLine)
  loading = jingle
    .preload(STARTUP_JINGLE_URL)
    .then(() => true)
    .catch((error: unknown) => {
      // The app continues without the jingle, but a missing or undecodable asset is reported.
      console.warn('[startup jingle]', error);
      return false;
    });
}

/**
 * The gesture: start the jingle now. Synchronous when the asset is already
 * decoded; never awaits the audio engine.
 */
export async function startStartupJingle(): Promise<void> {
  if (gestureHandled || useUIStore.getState().startupJingleStage !== 'awaiting-gesture') return;
  gestureHandled = true;
  const jingle = getJingleEngine();
  jingle.unlock();
  setStage('playing');
  const ok = jingle.isReady() ? true : await (loading ?? Promise.resolve(false));
  if (!ok) {
    setStage('done');
    return;
  }
  // The lips are overlay channels in the current pattern: draw them in the
  // restored song, after the boot restore, never in the placeholder it replaces.
  await whenBootRestoreDone();
  if (useUIStore.getState().startupJingleStage !== 'playing') return; // skipped meanwhile
  injectMouthPatterns();
  jingle.play();
  useUIStore.getState().setJingleActive(true);
}
