/**
 * Joins the X/Y effect pad's store to its sound: builds the engine while the pad is open, puts it
 * in the target (master, one tracker channel or one DJ deck), and follows the touch, the slots,
 * Hold and the tempo. It lives outside any view, so a held effect survives a view change.
 */
import { useXyPadStore } from '../../stores/useXyPadStore';
import { useTransportStore } from '../../stores/useTransportStore';
import { notify } from '../../stores/useNotificationStore';
import { pressedDrumPads } from '../drumpad/drumPadInstance';
import { XyPadEngine, type XyPadDeps } from './XyPadEngine';
import { BANKS_NOT_SAVED } from '../../lib/xypad/padPrograms';
import { onSongRow, songBeatBpm } from '../songClock';

type Detach = () => void;

let engine: XyPadEngine | null = null;
let detach: Detach | null = null;
let opening = 0;
/** Goes up with every new place for the pad, so an attach that was overtaken takes itself out. */
let aim = 0;
let attaching: Promise<void> = Promise.resolve();
/** The open or the slot change under way. */
let loading: Promise<void> = Promise.resolve();

/** Resolves when the pad that was asked for is built and in its place: a touch after it is heard from its first sample. */
export async function padLoaded(): Promise<void> {
  await loading;
  await attaching;
}
let attachPad: typeof attach;

/** The pad aimed at a tracker channel: read by the channel effect rebuild in useMixerStore. */
let channelPad: { channel: number; engine: XyPadEngine } | null = null;
export const PAD_CHANNEL_EFFECT = 'XyPad';

export function padChannelTarget(): number | null {
  return channelPad ? channelPad.channel : null;
}

/** A fresh pair of nodes around the pad for one build of the channel graph. */
export function padChannelNode(): { input: AudioNode; output: AudioNode; dispose(): void } | null {
  if (!channelPad) return null;
  const pad = channelPad.engine;
  const input = pad.input.context.createGain();
  const output = pad.input.context.createGain();
  input.connect(pad.input);
  pad.output.connect(output);
  return { input, output, dispose: () => { input.disconnect(); try { pad.output.disconnect(output); } catch { /* gone */ } output.disconnect(); } };
}

/** Set while the audio export captures: where the master pad sits for that time. */
let exportPoint: { before: AudioNode; tap: AudioNode } | null = null;

/** Put the pad between two nodes that are joined directly; the returned call joins them again. */
export function wireBetween(before: AudioNode, tap: AudioNode, pad: { input: AudioNode; output: AudioNode }): Detach {
  try { before.disconnect(tap); } catch { /* not joined */ }
  before.connect(pad.input);
  pad.output.connect(tap);
  return () => {
    try { before.disconnect(pad.input); } catch { /* gone */ }
    try { pad.output.disconnect(tap); } catch { /* gone */ }
    before.connect(tap);
  };
}

/**
 * For the audio export. The master pad sits behind the master volume, after the export tap, so a
 * capture of the tap held the song without the pad. While the capture runs the pad sits in front
 * of the tap (`before` feeds `tap`), also one that the pad lanes open later. Returns the way back.
 */
export function padIntoExport(before: AudioNode, tap: AudioNode): () => void {
  const again = (): void => {
    if (engine && useXyPadStore.getState().target === 'master') void putIn('master', engine).then(followTouch, () => {});
  };
  exportPoint = { before, tap };
  again();
  return () => { exportPoint = null; again(); };
}

async function attach(target: string, pad: XyPadEngine): Promise<Detach> {
  const [kind, id] = target.split(':');
  if (kind === 'deck') {
    const { getDJEngineIfActive } = await import('../dj/DJEngine');
    const deck = getDJEngineIfActive()?.getDeck(id as 'A' | 'B' | 'C');
    if (!deck?.setOutputInsert(pad)) throw new Error(`Deck ${id} is not running`);
    return () => { deck.setOutputInsert(null); };
  }
  if (kind === 'channel') {
    // shortcut: a channel is reached only where the song's engine gives each channel its own
    // output (the same limit as master effects aimed at channels); elsewhere the pad stays dry
    // and its bar says so (XyPadBar channelProblem). Upgrade when every engine has isolation slots.
    const { scheduleWasmEffectRebuild } = await import('../../stores/useMixerStore');
    channelPad = { channel: Number(id), engine: pad };
    scheduleWasmEffectRebuild();
    return () => { channelPad = null; scheduleWasmEffectRebuild(); };
  }
  if (exportPoint) return wireBetween(exportPoint.before, exportPoint.tap, pad);
  const { getMasterOutputNode, insertOnMaster } = await import('../drumpad/DjFxActions');
  const master = getMasterOutputNode();
  if (!master) throw new Error('No master output');
  const restore = insertOnMaster(master, pad.input);
  pad.output.connect(pad.output.context.destination);
  return () => { restore(); try { pad.output.disconnect(pad.output.context.destination); } catch { /* gone */ } };
}

async function targetBpm(target: string): Promise<number> {
  const [kind, id] = target.split(':');
  if (kind === 'deck') {
    const [{ useDJStore }, { heardDeckBpm }] = await Promise.all([import('../../stores/useDJStore'), import('../dj/DJPhase')]);
    const deck = useDJStore.getState().decks[id as 'A' | 'B' | 'C'];
    const bpm = deck ? heardDeckBpm(deck) : 0;
    if (bpm > 0) return bpm;
  }
  return songBeatBpm(useTransportStore.getState().bpm || 120);
}

function fail(message: string): void {
  // Any error: back to dry, and say why.
  useXyPadStore.getState().endTouch();
  useXyPadStore.getState().setError(message);
}

function takeOut(): void {
  aim++;
  detach?.();
  detach = null;
}

/** Move the pad to a target. One attach at a time, and only the newest stays: never in two places. */
async function putIn(target: string, pad: XyPadEngine): Promise<void> {
  takeOut();
  const mine = aim;
  const turn = attaching.then(async () => {
    if (mine !== aim) return;
    const undo = await attachPad(target, pad);
    if (mine !== aim) undo(); else detach = undo;
  });
  attaching = turn.catch(() => {});
  try {
    await turn;
  } catch (error) {
    if (mine === aim) throw error;
  }
  // The song's beat is not the beat of a deck.
  if (mine === aim) pad.banks?.post({ type: 'set', deck: target.startsWith('deck:') });
  if (mine === aim) pad.setBpm(await targetBpm(target));
}

/** Bring the sound to where the store's touch is. Safe to call at any time. */
function followTouch(): void {
  if (!engine) return;
  const { touch, target } = useXyPadStore.getState();
  if (!touch) engine.release();
  else if (engine.engaged) engine.move(touch.x, touch.y);
  else {
    engine.down(touch.x, touch.y);
    void targetBpm(target).then((bpm) => engine?.setBpm(bpm));
  }
}

/** Level and loop of the four banks, from the store to the sound. */
function sendBankSettings(): void {
  const { banks } = useXyPadStore.getState();
  engine?.banks?.post({ type: 'set', levels: banks.map((b) => b.level), loops: banks.map((b) => b.loop) });
}

/**
 * The bank's one button, and every other way to press it: record when empty, end the recording on the
 * next beat, then stop and play. While the song plays, the banks start a recording on its next beat
 * and playing on its next bar, and a press while one waits calls that off.
 */
export function pressBank(index: number): void {
  const bank = useXyPadStore.getState().banks[index];
  if (!bank) return;
  const act = bank.state === 'empty' ? 'record' : bank.state === 'waiting' ? 'cancel' : bank.state === 'recording' ? 'finish' : bank.state === 'playing' ? 'stop' : 'play';
  // shortcut: a deck has no song clock here, so on a deck the banks start at the press; upgrade when the decks tell their beat.
  engine?.banks?.post({ type: 'bank', bank: index, do: act, now: useXyPadStore.getState().target.startsWith('deck:') });
}

export function clearBank(index: number): void {
  engine?.banks?.post({ type: 'bank', bank: index, do: 'clear' });
}

function close(): void {
  opening++;
  takeOut();
  engine?.dispose();
  engine = null;
}

async function open(makeDeps: (onError: (m: string) => void) => Promise<XyPadDeps>): Promise<void> {
  close();
  const mine = opening;
  try {
    const deps = await makeDeps(fail);
    if (mine !== opening) return;
    const pad = new XyPadEngine(deps);
    engine = pad;
    const state = useXyPadStore.getState();
    pad.setSpace(state.space);
    pad.banks?.onStates((states) => useXyPadStore.getState().setBankStates(states));
    sendBankSettings();
    await pad.setSlots(state.slots);
    if (mine !== opening) return;
    // The target may have changed while the slots loaded.
    await putIn(useXyPadStore.getState().target, pad);
    if (mine === opening) followTouch(); // pressed while loading, and still down
  } catch (error) {
    if (mine !== opening) return;
    close();
    fail(error instanceof Error ? error.message : String(error));
    useXyPadStore.getState().setOpen(false);
  }
}

async function retarget(target: string): Promise<void> {
  const pad = engine;
  if (!pad) return;
  pad.release();
  try {
    await putIn(target, pad);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    // A target that is not there: the pad goes back to the master.
    if (target !== 'master') useXyPadStore.getState().setTarget('master');
  }
}

let started = false;
/** Ends what startPadSession listens to; only the test reset uses it. */
let endListening: (() => void)[] = [];

/**
 * Start following the store. Called once by the pad's bar; safe to call again.
 * `makeDeps` is for tests; the app loads the real nodes on first open.
 */
export function startPadSession(
  makeDeps: (onError: (m: string) => void) => Promise<XyPadDeps> =
  async (onError) => (await import('./padNodes')).realPadDeps(onError),
  attachTo: typeof attach = attach,
): void {
  attachPad = attachTo;
  if (started) return;
  started = true;
  endListening.push(useXyPadStore.subscribe((state, prev) => {
    if (state.open !== prev.open) {
      if (state.open) loading = open(makeDeps); else close();
      return;
    }
    if (!engine) return;
    if (state.slots !== prev.slots) loading = engine.setSlots(state.slots).catch(() => {});
    if (state.space !== prev.space) engine.setSpace(state.space);
    if (state.banks !== prev.banks) sendBankSettings();
    if (state.target !== prev.target) void retarget(state.target);
    // Hold lives in the store: with Hold on, letting go keeps the touch, so no release comes here.
    // Release on any change with no touch, so a missed one heals; it does nothing when dry.
    if (state.touch !== prev.touch || !state.touch) followTouch();
  }));
  // A tempo change during a loop: the loop length follows.
  endListening.push(useTransportStore.subscribe((state, prev) => {
    if (engine && (state.bpm !== prev.bpm || state.beatTicks !== prev.beatTicks)) void targetBpm(useXyPadStore.getState().target).then((bpm) => engine?.setBpm(bpm));
    if (prev.isPlaying && !state.isPlaying) engine?.banks?.post({ type: 'set', song: null });
  }));
  // Where the song is, for the banks to start on its beat. Only rows that begin a beat: swing may have moved the others.
  endListening.push(onSongRow((row) => { if (row.sure) engine?.banks?.post({ type: 'set', song: row }); }));
  // A song load returns to dry.
  // shortcut: seen as a change of the loaded file's name, so loading the same file again keeps a
  // held effect. Upgrade when the loader has one "song loaded" signal.
  void import('../../stores/useFormatStore').then(({ useFormatStore }) => {
    endListening.push(useFormatStore.subscribe((state, prev) => {
      if (state.sourceFileName === prev.sourceFileName) return;
      useXyPadStore.getState().endTouch();
      // Another song was opened over banks that hold sound: they stay, and the owner is told they are in no song.
      if (useXyPadStore.getState().banks.some((b) => b.state !== 'empty')) notify.warning(BANKS_NOT_SAVED);
    }));
  });
}

/** For tests: forget the session so the next startPadSession subscribes again. */
export function resetPadSessionForTest(): void {
  close();
  for (const end of endListening) end();
  endListening = [];
  started = false;
}

/**
 * MIDI: the joystick that bends a held drum pad moves the effect pad while the pad's bar is open.
 * The drum pad under a finger is the button for down; letting it go ends the touch. A latched pad
 * is not under a finger: it never holds the touch.
 * Returns true when the pad took the values.
 */
let midiWatch: ReturnType<typeof setInterval> | null = null;
export function padMidiXY(x: number | null, y: number | null): boolean {
  const state = useXyPadStore.getState();
  if (!state.open || pressedDrumPads.size === 0) return false;
  const at = state.touch ?? { x: 0.5, y: 0.5 };
  state.touchAt(x ?? at.x, y ?? at.y);
  // shortcut: the release of the drum pad is polled, because the pad release has five call sites
  // and no event. Upgrade when the pad button is a MIDI-learnable action of its own.
  if (!midiWatch) {
    midiWatch = setInterval(() => {
      if (pressedDrumPads.size > 0) return;
      if (midiWatch) clearInterval(midiWatch);
      midiWatch = null;
      useXyPadStore.getState().letGo();
    }, 40);
  }
  return true;
}
