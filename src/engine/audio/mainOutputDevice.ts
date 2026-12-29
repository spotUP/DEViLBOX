/**
 * Main mix output device (AudioContext.setSinkId, Chrome 110+).
 *
 * Owner decision 2026-11-29 (gig): pick the interface (e.g. Focusrite Scarlett
 * Solo) in the app while the macOS default output stays on the built-in
 * speakers. '' means the system default device.
 *
 * Stored per browser in localStorage. The stored id survives a missing device,
 * so re-plugging the interface restores it.
 *
 * Also the one place that starts the main context for Play and follows its
 * faults: a resume() without a working output never settles, so nobody may
 * await it bare on a Play path (startMainOutput).
 */
import * as Tone from 'tone';
import { DJCueEngine } from '@engine/dj/DJCueEngine';
import { notify, useNotificationStore } from '@stores/useNotificationStore';

const STORAGE_KEY = 'devilbox-main-output-device-v1';

type SinkContext = BaseAudioContext & {
  sinkId?: string | object;
  setSinkId?: (id: string) => Promise<void>;
};

/** Whether the browser can route an AudioContext to a chosen device. */
export function supportsMainOutputDevice(): boolean {
  return typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
}

export function getMainOutputDeviceId(): string {
  try { return localStorage.getItem(STORAGE_KEY) ?? ''; } catch { return ''; }
}

// One toast per missing device, not one per resume.
let warnedDeviceId = '';

/** Route `ctx` to `deviceId`; a device that is gone falls back to the system default with a warning. */
export async function applyMainOutputDevice(ctx: BaseAudioContext, deviceId = getMainOutputDeviceId()): Promise<void> {
  const sink = ctx as SinkContext;
  if (typeof sink.setSinkId !== 'function') return;
  // sinkId keeps naming a device after it was removed. Without permission the ids are blank: unknown, not gone.
  const present = deviceId ? (await DJCueEngine.getOutputDevices()).map((d) => d.deviceId).filter(Boolean) : [];
  const gone = present.length > 0 && !present.includes(deviceId);
  const current = typeof sink.sinkId === 'string' ? sink.sinkId : '';
  if (current === deviceId && !gone) return;
  try {
    if (gone) throw new Error('the device is not connected');
    await sink.setSinkId(deviceId);
    warnedDeviceId = '';
  } catch (err) {
    if (!deviceId) return;
    console.warn('[mainOutputDevice] setSinkId failed, using the system default:', err);
    if (warnedDeviceId !== deviceId) {
      warnedDeviceId = deviceId;
      notify.warning('Main Output device not available. Playing on the system default output.');
    }
    if (current !== '') await sink.setSinkId('').catch(() => {});
  }
}

/** Persist the choice and apply it to `ctx`. */
export async function setMainOutputDevice(ctx: BaseAudioContext, deviceId: string): Promise<void> {
  try { localStorage.setItem(STORAGE_KEY, deviceId); } catch { /* private window: apply for this session only */ }
  await applyMainOutputDevice(ctx, deviceId);
}

const START_TIMEOUT_MS = 3000;

let mainContext: AudioContext | null = null;
let stopTransport: () => void = () => {};
let pendingStarts = 0;
/** The context reported an error, or a start failed, since it last ran. */
let errored = false;
let startFailed = false;
let noticeId = '';

/** The transport registers its stop here (it imports this module, so not the other way round). */
export function onMainOutputLost(stop: () => void): void {
  stopTransport = stop;
}

const userHasActed = (): boolean => navigator.userActivation?.hasBeenActive ?? true;

function dismissNotice(): void {
  if (noticeId) useNotificationStore.getState().removeNotification(noticeId);
  noticeId = '';
}

function reportLost(ctx: AudioContext): void {
  startFailed = true;
  dismissNotice();
  noticeId = notify.error(ctx.state === 'closed'
    ? 'The sound output stopped and cannot start again on this page. Check the sound output of the computer, then reload the page.'
    : 'The sound output did not start. Check the sound output of the computer, then press Play again.'
      + (errored ? ' If there is still no sound, reload the page.' : ''));
  stopTransport();
}

/**
 * Start the main context for Play. Call it inside the user gesture. False: it did not run in time;
 * the transport is stopped and the user is told, so the caller only has to give up.
 */
export async function startMainOutput(): Promise<boolean> {
  const resumed = Tone.start();
  const ctx = mainContext;
  if (!ctx) { await resumed; return true; } // no engine yet, nothing to follow
  resumed.catch(() => { /* the state below decides */ });
  if (ctx.state === 'running') return true;
  pendingStarts++;
  const running = await new Promise<boolean>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      ctx.removeEventListener('statechange', check);
      resolve(ok);
    };
    const check = () => {
      if (ctx.state === 'running') finish(true);
      else if (ctx.state === 'closed') finish(false);
    };
    // Before the first user gesture the browser holds the context back: that is no fault, so the time does not count.
    const arm = () => {
      const counts = userHasActed();
      timer = setTimeout(() => (counts ? finish(false) : arm()), START_TIMEOUT_MS);
    };
    ctx.addEventListener('statechange', check);
    arm();
    check();
  });
  pendingStarts--;
  if (!running) reportLost(ctx);
  return running;
}

/** Follow the main context's faults and the devices that come and go. Called once, by the owner of the context. */
export function followMainOutput(ctx: AudioContext): void {
  mainContext = ctx;
  void applyMainOutputDevice(ctx);
  ctx.addEventListener('error', () => {
    errored = true;
    // One attempt per fault: a failing resume() can raise the next error.
    if (!startFailed && !pendingStarts) void startMainOutput();
  });
  ctx.addEventListener('statechange', () => {
    if (ctx.state === 'running') {
      errored = startFailed = false;
      dismissNotice();
    } else if (ctx.state === 'closed' && !pendingStarts) {
      reportLost(ctx);
    }
  });
  navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    void applyMainOutputDevice(ctx).then(() => {
      if (ctx.state !== 'running' && userHasActed()) return ctx.resume();
    }).catch(() => { /* still no output: Play reports it */ });
  });
}
