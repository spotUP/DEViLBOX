/**
 * Main mix output device (AudioContext.setSinkId, Chrome 110+).
 *
 * Owner decision 2026-11-29 (gig): pick the interface (e.g. Focusrite Scarlett
 * Solo) in the app while the macOS default output stays on the built-in
 * speakers. '' means the system default device.
 *
 * Stored per browser in localStorage. The stored id survives a missing device,
 * so re-plugging the interface restores it on the next context resume.
 */
import { notify } from '@stores/useNotificationStore';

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
  const current = typeof sink.sinkId === 'string' ? sink.sinkId : '';
  if (current === deviceId) return;
  try {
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
