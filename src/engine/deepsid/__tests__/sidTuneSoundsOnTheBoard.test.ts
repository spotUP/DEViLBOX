/**
 * LouD (USBSID-Pico): "it connects and pairs, doesnt play over it". The real vendored USBSID-Player
 * and our own driver share one fake board here; the test counts the register writes that reach it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const errors = vi.hoisted(() => [] as string[]);
vi.mock('@stores/useNotificationStore', () => ({ notify: { error: (m: string) => { errors.push(m); }, success: vi.fn(), warning: vi.fn() } }));
vi.mock('/usbsid-player/usplayer-adapter.js', () => import('../../../../public/usbsid-player/usplayer-adapter.js' as string));

import { getSIDHardwareManager } from '@lib/sid/SIDHardwareManager';
import { getUSBTransportKind, setUSBTransportKind } from '@lib/sid/USBSIDPico';
import { playbackSidEngine } from '../DeepSIDEngineManager';
import { USPlayerEngine } from '../engines/USPlayerEngine';

const sid = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/data/songs/sid/galway-wizball.sid')));
const playerDir = resolve(__dirname, '../../../../public/usbsid-player');
type PlayerFactory = (options: { locateFile: (name: string) => string }) => Promise<unknown>;

// The adapter takes the player from the page when it is there; Node has to read the wasm from disk.
beforeAll(async () => {
  const url = pathToFileURL(resolve(playerDir, 'usbsid.esm.js')).href;
  const { default: factory } = (await import(/* @vite-ignore */ url)) as { default: PlayerFactory };
  (window as unknown as { USBSIDPlayer: PlayerFactory }).USBSIDPlayer = () => factory({ locateFile: (name) => resolve(playerDir, name) });
});

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** One board as Chrome shows it: a single device object, and no open or close during another one. */
function fakeBoard() {
  const iface = {
    interfaceNumber: 2,
    alternates: [{ interfaceClass: 0xff, endpoints: [{ endpointNumber: 3, direction: 'out' }, { endpointNumber: 4, direction: 'in' }] }],
  };
  let changing = false;
  let claimed = false;
  const change = async (after: () => void): Promise<void> => {
    if (changing) throw new DOMException('An operation that changes the device state is in progress.', 'InvalidStateError');
    changing = true;
    await pause(20);
    changing = false;
    after();
  };
  const board = {
    vendorId: 0xcafe, productId: 0x4011, productName: 'USBSID-Pico', serialNumber: '1',
    opened: false,
    pluggedIn: true,
    configuration: { interfaces: [iface] },
    writes: 0,
    open: () => (board.pluggedIn ? change(() => { board.opened = true; }) : Promise.reject(new DOMException('gone', 'NetworkError'))),
    close: () => change(() => { board.opened = false; claimed = false; }),
    async selectConfiguration() {},
    async claimInterface() { if (!board.opened) throw new DOMException('closed', 'InvalidStateError'); claimed = true; },
    releaseInterface: () => change(() => { claimed = false; }),
    async controlTransferOut() { return { status: 'ok' }; },
    async transferOut(_endpoint: number, data: Uint8Array) {
      if (!board.opened || !claimed) throw new DOMException('closed', 'InvalidStateError');
      if ((data[0] & 0xc0) === 0x80) board.writes++; // cycled register writes
      return { status: 'ok', bytesWritten: data.length };
    },
    transferIn: () => new Promise<never>(() => {}), // a board that answers no query
  };
  return board;
}

let board: ReturnType<typeof fakeBoard>;
const unplugListeners = new Set<() => void>();

/** The cable comes out and goes in again: Chrome shows a new device object. */
async function replug(): Promise<void> {
  board.pluggedIn = false;
  board.opened = false;
  for (const l of [...unplugListeners]) l();
  await pause(100);
  board = fakeBoard();
}
const engines: USPlayerEngine[] = [];

async function start(): Promise<USPlayerEngine> {
  const engine = new USPlayerEngine(sid, { mode: 'webusb', chipModel: '6581', clockSpeed: 985248 });
  engines.push(engine);
  await engine.init(null);
  await engine.play();
  return engine;
}

const writesDuring = async (ms: number): Promise<number> => {
  const before = board.writes;
  await pause(ms);
  return board.writes - before;
};

beforeEach(() => {
  errors.length = 0;
  board = fakeBoard();
  Object.defineProperty(navigator, 'usb', {
    configurable: true,
    value: { getDevices: async () => [board], requestDevice: async () => board,
      addEventListener: (type: string, l: () => void) => { if (type === 'disconnect') unplugListeners.add(l); },
      removeEventListener: (_type: string, l: () => void) => { unplugListeners.delete(l); } },
  });
  setUSBTransportKind('webusb');
  URL.createObjectURL = () => 'blob:sid';
  URL.revokeObjectURL = () => {};
  vi.stubGlobal('fetch', async () => new Response(sid.slice().buffer));
});

afterEach(async () => {
  for (const e of engines.splice(0)) e.dispose();
  await getSIDHardwareManager().deactivate();
  await pause(150);
  vi.unstubAllGlobals();
});

describe('a .sid with the USB board connected', () => {
  it('sounds on the board right after Connect, and the app says who has the board', async () => {
    const manager = getSIDHardwareManager();
    expect(await manager.connectWebUSB('webusb')).toBe(true);
    await start();
    expect(await writesDuring(400)).toBeGreaterThan(0);
    expect(manager.getStatus()).toMatchObject({ mode: 'webusb', connected: false, heldByPlayer: true });
  }, 20000);

  it('sounds again when the next tune starts at once after the last one', async () => {
    await getSIDHardwareManager().connectWebUSB('webusb');
    const first = await start();
    first.dispose(); // what stopC64SidEngine does: no wait before the next start
    await start();
    expect(await writesDuring(400)).toBeGreaterThan(0);
  }, 20000);

  it('sounds when the tune starts while the saved board is still being reopened after a reload', async () => {
    void getSIDHardwareManager().setMode('webusb');
    await start();
    expect(await writesDuring(400)).toBeGreaterThan(0);
  }, 20000);

  it('gives the board back to tracker songs when the tune stops', async () => {
    const manager = getSIDHardwareManager();
    await manager.connectWebUSB('webusb');
    (await start()).dispose();
    await vi.waitFor(() => expect(manager.isActive).toBe(true), { timeout: 3000 });
    const before = board.writes;
    manager.writeRegister(0, 0x18, 0x0f);
    await pause(20);
    expect(board.writes).toBeGreaterThan(before);
  }, 20000);

  it('tells the user when the board cannot be reached instead of playing in silence', async () => {
    await getSIDHardwareManager().connectWebUSB('webusb');
    await getSIDHardwareManager().deactivate();
    board.pluggedIn = false;
    await expect(start().then(() => 'played in silence')).rejects.toThrow(/USBSID-Pico not reachable/);
    expect(errors).toHaveLength(1);
  }, 20000);

  it('sounds again when the board is unplugged and plugged in during a tune', async () => {
    const manager = getSIDHardwareManager();
    await manager.connectWebUSB('webusb');
    await start();
    await replug();
    expect(await writesDuring(200)).toBe(0);
    await manager.boardPluggedIn('webusb');
    expect(await writesDuring(400)).toBeGreaterThan(0);
  }, 20000);

  it('opens the board again when it is plugged in with no tune playing', async () => {
    const manager = getSIDHardwareManager();
    await manager.connectWebUSB('webusb');
    await replug();
    await manager.boardPluggedIn('webusb');
    manager.writeRegister(0, 0x18, 0x0f);
    await pause(20);
    expect(board.writes).toBeGreaterThan(0);
  }, 20000);

  it('closes the driver of the playing tune before another transport is chosen, and opens it after', async () => {
    const manager = getSIDHardwareManager();
    const calls: string[] = [];
    await manager.lendBoard(() => true, {
      release: async () => { calls.push('release'); },
      reopen: async () => { calls.push(`reopen on ${getUSBTransportKind()}`); },
    });
    Object.defineProperty(navigator, 'serial', { configurable: true, value: {
      getPorts: async () => [], requestPort: async () => { calls.push('picker'); throw new DOMException('cancelled', 'NotFoundError'); },
      addEventListener() {}, removeEventListener() {},
    } });
    await manager.connectWebUSB('webserial');
    await manager.returnBoard(Promise.resolve());
    Reflect.deleteProperty(navigator, 'serial');
    expect(calls[0]).toBe('release');
    expect(calls.at(-1)).toMatch(/^reopen on/);
  }, 20000);
});

describe('a .sid with ASID chosen while jsSID is the selected player', () => {
  /** The MIDI outputs the browser shows; `sent` counts ASID register messages (0x4E). */
  const midi = (names: string[]) => {
    const heard = { sent: 0 };
    const outputs = new Map(names.map((name) => [name, {
      id: name, name, type: 'output', state: 'connected',
      send: (data: ArrayLike<number>) => { if (data[1] === 0x2d && data[2] === 0x4e) heard.sent++; },
    }]));
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => ({ outputs, inputs: new Map() }) });
    return heard;
  };
  const playAsid = async (): Promise<void> => {
    expect(playbackSidEngine('jssid', 'asid')).toBe('usplayer');
    const engine = new USPlayerEngine(sid, { mode: 'asid', chipModel: '6581', clockSpeed: 985248 });
    engines.push(engine);
    await engine.init(null);
    await engine.play();
  };
  afterEach(() => { Reflect.deleteProperty(navigator, 'requestMIDIAccess'); });

  it('sends the tune to the MIDI output', async () => {
    const heard = midi(['USBSID-Pico MIDI']);
    await playAsid();
    await pause(400);
    expect(heard.sent).toBeGreaterThan(0);
  }, 20000);

  it('says so when there is no MIDI output', async () => {
    midi([]);
    await expect(playAsid()).rejects.toThrow(/ASID output not reachable/);
    expect(errors).toHaveLength(1);
  }, 20000);
});
