/**
 * SIDHardwareManager.ts
 *
 * Unified manager for SID hardware output — abstracts over the transports:
 *   1. ASID over Web MIDI (ASIDMidiTransport: start + per-frame register snapshots)
 *   2. USBSID-Pico over WebUSB or Web Serial (USBSIDPico facade, cycled writes)
 * Mode 'webusb' means "USB board"; the USB transport (WebUSB or Web Serial) is a
 * separate choice persisted by USBSIDPico (getUSBTransportKind).
 *
 * SID engines call this manager instead of ASID/WebUSB directly.
 * The manager routes writes to whichever transport is active.
 */

import { getASIDDeviceManager, isASIDSupported } from './ASIDDeviceManager';
import { ASIDMidiTransport } from './ASIDMidiTransport';
import {
  getUSBSIDPico,
  USBSIDPicoDevice,
  ClockRate,
  getUSBTransportKind,
  isUSBTransportSupported,
  type ClockRateValue,
  type USBTransportKind,
} from './USBSIDPico';

export type SIDHardwareMode = 'off' | 'asid' | 'webusb';

export interface SIDHardwareStatus {
  mode: SIDHardwareMode;
  /** Our own driver holds the board (or an ASID output is selected): register writes reach it */
  connected: boolean;
  /** USBSID-Player holds the board and has it open (see lendBoard) */
  heldByPlayer: boolean;
  deviceName: string | null;
  writeCount: number;
  /** Active or chosen transport: 'webusb' | 'webserial' for the USB board, 'asid', or null when off */
  transport: USBTransportKind | 'asid' | null;
  /** Whether WebUSB is supported by the browser */
  webusbSupported: boolean;
  /** Whether Web Serial is supported by the browser */
  webserialSupported: boolean;
  /** Whether Web MIDI (ASID) is supported by the browser */
  asidSupported: boolean;
  /** Firmware version string (WebUSB only) */
  firmwareVersion?: string | null;
  /** Detected SID chip info (WebUSB only) */
  detectedChips?: Array<{ slot: number; detected: boolean; type?: string }> | null;
}

/** Longest wait for USBSID-Player to close the board */
const BOARD_RELEASE_LIMIT_MS = 5000;

/** What USBSID-Player does with the board it was lent, when the board or its transport changes. */
export interface BoardBorrower {
  /** Close their driver. */
  release(): Promise<void>;
  /** Open the board again on the transport chosen now, and go on playing. */
  reopen(): Promise<void>;
}

type StatusChangeCallback = (status: SIDHardwareStatus) => void;

/**
 * Unified SID hardware output manager.
 * Singleton — use getSIDHardwareManager().
 */
class SIDHardwareManager {
  private _mode: SIDHardwareMode = 'off';
  private listeners = new Set<StatusChangeCallback>();
  private lastRegisters = new Map<number, number>(); // global reg → value (for diff writes)
  private _writeCount = 0;
  private unsubUSBState: (() => void) | null = null;
  private _firmwareVersion: string | null = null;
  private _detectedChips: Array<{ slot: number; detected: boolean; type?: string }> | null = null;
  private flushScheduled = false;
  private asid = new ASIDMidiTransport();
  private asidPort: MIDIOutput | null = null;
  /** Board opens and closes run one after another: two drivers must never overlap on one device */
  private boardQueue: Promise<unknown> = Promise.resolve();
  private playerLoans = 0;
  private playerHasBoard: (() => boolean) | null = null;
  private borrower: BoardBorrower | null = null;

  get mode(): SIDHardwareMode { return this._mode; }
  get writeCount(): number { return this._writeCount; }

  get isActive(): boolean {
    if (this._mode === 'webusb') return getUSBSIDPico().isConnected;
    if (this._mode === 'asid') return getASIDDeviceManager().isDeviceReady();
    return false;
  }

  // ─── Board Ownership ─────────────────────────────────────

  private exclusive<T>(step: () => Promise<T>): Promise<T> {
    const run = this.boardQueue.then(step);
    this.boardQueue = run.catch(() => undefined);
    return run;
  }

  private watchBoard(): void {
    this.unsubUSBState ??= getUSBSIDPico().onStateChange(() => this.notifyListeners());
  }

  /**
   * Lend the USB board to USBSID-Player, which has its own driver. Resolves when the board is
   * free: an earlier player has released it and our driver has closed it. The mode stays.
   * Every call needs one returnBoard().
   */
  lendBoard(isOpen: () => boolean, borrower: BoardBorrower | null = null): Promise<void> {
    this.playerLoans++;
    this.playerHasBoard = isOpen;
    this.borrower = borrower;
    return this.exclusive(() => getUSBSIDPico().close());
  }

  /** Wait for their driver to close. A wedged board must not block every later open. */
  private async untilReleased(released: Promise<unknown>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise((resolve) => { timer = setTimeout(resolve, BOARD_RELEASE_LIMIT_MS); });
    await Promise.race([released.catch(() => undefined), limit]);
    clearTimeout(timer);
  }

  /** USBSID-Player gives the board back; `released` settles when its driver has closed. */
  returnBoard(released: Promise<unknown>): Promise<void> {
    return this.exclusive(async () => {
      await this.untilReleased(released);
      if (--this.playerLoans > 0) return;
      this.playerHasBoard = null;
      this.borrower = null;
      if (this._mode === 'webusb') {
        this.lastRegisters.clear();
        // Their driver drops its queue on close: silence a note that may still sound.
        if (await getUSBSIDPico().reconnect()) await getUSBSIDPico().resetSID();
      }
      this.notifyListeners();
    });
  }

  /**
   * The browser reports a USBSID-Pico plugged in on this transport. Whoever had it before gets it back:
   * the playing tune starts again on it, else our driver opens it.
   */
  async boardPluggedIn(kind: USBTransportKind): Promise<void> {
    if (this._mode !== 'webusb' || kind !== getUSBTransportKind()) return;
    const player = this.playerLoans > 0 ? this.borrower : null;
    if (!player) { await this.setMode('webusb'); return; }
    await this.exclusive(() => this.untilReleased(player.release()));
    await player.reopen();
  }

  /** USBSID-Player opened the board it was lent. */
  playerStateChanged(): void {
    this.notifyListeners();
  }

  private get heldByPlayer(): boolean {
    return this._mode === 'webusb' && this.playerLoans > 0 && !!this.playerHasBoard?.();
  }

  // ─── Mode Management ─────────────────────────────────────

  /**
   * Activate a specific hardware mode.
   * For WebUSB: attempts reconnect to previously paired device.
   * For ASID: initializes Web MIDI.
   */
  async setMode(mode: SIDHardwareMode): Promise<boolean> {
    // Deactivate current mode first
    if (this._mode !== 'off' && this._mode !== mode) {
      await this.deactivate();
    }

    this._mode = mode;
    this._writeCount = 0;
    this.lastRegisters.clear();

    if (mode === 'off') {
      this.notifyListeners();
      return true;
    }

    if (mode === 'webusb') {
      const pico = getUSBSIDPico();
      this.watchBoard();
      // Try reconnect to previously paired device; a board lent to USBSID-Player stays there
      const ok = await this.exclusive(async () => (this.playerLoans > 0 ? this.heldByPlayer : pico.reconnect()));
      if (ok) void this.queryDeviceInfo();
      this.notifyListeners();
      return ok;
    }

    if (mode === 'asid') {
      const mgr = getASIDDeviceManager();
      const ok = await mgr.init();
      // Without an output nothing would sound: the first one until the user picks another
      const first = mgr.getDevices().find((d) => d.state === 'connected');
      if (ok && !mgr.isDeviceReady() && first) mgr.selectDevice(first.id);
      if (ok) this.asidOutput();
      this.notifyListeners();
      return ok;
    }

    return false;
  }

  /** Show the WebUSB or Web Serial picker and connect (needs a user gesture) */
  async connectWebUSB(kind: USBTransportKind = getUSBTransportKind()): Promise<boolean> {
    const pico = getUSBSIDPico();
    if (this._mode === 'asid') await this.deactivate();
    if (this.heldByPlayer && kind === getUSBTransportKind()) return true;
    this.watchBoard();
    // A tune holds the board: its driver closes first, and opens it again on the transport picked here.
    const player = this.playerLoans > 0 ? this.borrower : null;
    const ok = await this.exclusive(async () => {
      if (player) await this.untilReleased(player.release());
      const opened = await pico.init(kind);
      if (player) await pico.close();
      return opened;
    });
    if (ok) {
      this._mode = 'webusb';
      this.lastRegisters.clear();
      void this.queryDeviceInfo();
    }
    // Also after a cancelled picker: the tune goes on where it was.
    await player?.reopen().catch((err) => console.warn('[SIDHardware] board not reopened:', err));
    this.notifyListeners();
    return ok;
  }

  /** Deactivate current mode and disconnect */
  async deactivate(): Promise<void> {
    if (this._mode === 'webusb') {
      await this.exclusive(() => getUSBSIDPico().close());
      if (this.unsubUSBState) {
        this.unsubUSBState();
        this.unsubUSBState = null;
      }
    }
    if (this._mode === 'asid') {
      // Leaving ASID mode silences the receiver
      this.asid.close();
      this.asidPort = null;
    }

    this._mode = 'off';
    this._writeCount = 0;
    this._firmwareVersion = null;
    this._detectedChips = null;
    this.lastRegisters.clear();
    this.notifyListeners();
  }

  // ─── Register Writes ─────────────────────────────────────

  /**
   * Write a SID register. Routes to active transport.
   * @param chip SID chip index (0-3)
   * @param reg SID register (0x00-0x18)
   * @param value Register value (0x00-0xFF)
   */
  writeRegister(chip: number, reg: number, value: number): void {
    // Diff-based: skip if unchanged
    const globalReg = (chip * 0x20) | reg;
    if (this.lastRegisters.get(globalReg) === value) return;
    this.lastRegisters.set(globalReg, value);

    if (this._mode === 'webusb') {
      const pico = getUSBSIDPico();
      if (pico.isConnected) {
        pico.write(chip, reg, value);
        this._writeCount++;
        this.scheduleFlush();
      }
    } else if (this._mode === 'asid') {
      if (this.asidOutput()) {
        this.asid.writeCycled(globalReg, value);
        this._writeCount++;
        this.scheduleFlush();
      }
    }
  }

  /** ASID transport bound to the selected MIDI output; null when none is selected */
  private asidOutput(): ASIDMidiTransport | null {
    const port = getASIDDeviceManager().getSelectedPort();
    if (!port) return null;
    if (port !== this.asidPort || !this.asid.isOpen) {
      this.asid.open(port);
      this.asidPort = port;
    }
    return this.asid;
  }

  /**
   * Cycle-exact register write (WebUSB only).
   * Falls back to simple write for ASID mode.
   * @param cycles C64 clock cycles since last write
   * @param chip SID chip index (0-3)
   * @param reg SID register (0x00-0x18)
   * @param value Register value (0x00-0xFF)
   */
  writeCycled(cycles: number, chip: number, reg: number, value: number): void {
    const globalReg = (chip * 0x20) | reg;
    this.lastRegisters.set(globalReg, value);

    if (this._mode === 'webusb') {
      const pico = getUSBSIDPico();
      if (pico.isConnected) {
        pico.writeCycled(cycles, chip, reg, value);
        this._writeCount++;
      }
    } else {
      // Fall back to non-cycled write for ASID
      this.writeRegister(chip, reg, value);
    }
  }

  /**
   * Write a full frame of SID registers (25 bytes).
   * Only changed registers are sent.
   */
  writeFrame(chip: number, registers: Uint8Array): void {
    for (let i = 0; i < 25 && i < registers.length; i++) {
      this.writeRegister(chip, i, registers[i]);
    }
    this.flush();
  }

  /** Frame boundary: push buffered writes (USB packet or ASID snapshot) */
  flush(): void {
    if (this._mode === 'webusb') {
      getUSBSIDPico().flush();
    } else if (this._mode === 'asid' && this.asid.isOpen) {
      this.asid.flush();
    }
  }

  /**
   * Debounced flush — coalesces a burst of writes into one USB transfer.
   *
   * GoatTracker dumps 25 register writes per audio quantum via postMessage,
   * which arrive as 25 separate main-thread events. Without draining the
   * pico buffer between events, writes sit there until MAX_WRITE_BUFFER (31)
   * is hit — typically ~100+ ms of lag at normal song pacing.
   *
   * setTimeout(0) queues a macrotask that runs AFTER all currently-pending
   * message events, so a full frame's worth of writes batch into one flush.
   */
  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    setTimeout(() => {
      this.flushScheduled = false;
      this.flush();
    }, 0);
  }

  /**
   * Clear the diff cache. Call before starting a new playback session so
   * the first frame's register dump is sent in full rather than being
   * filtered against stale values from a previous song.
   */
  clearDiffCache(): void {
    this.lastRegisters.clear();
  }

  /** Apply the persisted clock rate setting to the hardware (WebUSB only). */
  async applyClockFromSettings(): Promise<void> {
    if (this._mode !== 'webusb') return;
    try {
      const { useSettingsStore } = await import('@stores/useSettingsStore');
      const rate = useSettingsStore.getState().webusbClockRate;
      if (rate >= 0 && rate <= 3) {
        getUSBSIDPico().setClock(rate as ClockRateValue);
      }
    } catch (err) {
      console.warn('[SIDHardware] Apply clock from settings failed:', err);
    }
  }

  // ─── Device Commands ─────────────────────────────────────

  /** Reset all SID chips to silent state */
  async resetSID(): Promise<void> {
    this.lastRegisters.clear();

    if (this._mode === 'webusb') {
      await getUSBSIDPico().resetSID();
    } else if (this._mode === 'asid') {
      this.asid.resetSID();
    }
  }

  /** Pause hardware output (WebUSB only) */
  pause(): void {
    if (this._mode === 'webusb') getUSBSIDPico().pause();
  }

  /** Unpause hardware output (WebUSB only) */
  unpause(): void {
    if (this._mode === 'webusb') getUSBSIDPico().unpause();
  }

  /** Set SID clock rate (WebUSB only) */
  setClock(rate: ClockRateValue): void {
    if (this._mode === 'webusb') getUSBSIDPico().setClock(rate);
  }

  /** Set audio mode (WebUSB only, v1.3+ boards) */
  setAudioMode(stereo: boolean): void {
    if (this._mode === 'webusb') getUSBSIDPico().setAudioMode(stereo);
  }

  // ─── Device Info ──────────────────────────────────────────

  /**
   * Read the socket config from the board (bounded wait; a silent board must not
   * block connect). Firmware version is not queried: the old version read had no
   * timeout and hung the connect flow.
   */
  async queryDeviceInfo(): Promise<void> {
    if (this._mode !== 'webusb') return;
    const pico = getUSBSIDPico();
    if (!pico.isConnected) return;

    try {
      const cfg = await pico.readBoardConfig();
      if (!cfg) return;
      const total = cfg.sidsSocketOne + cfg.sidsSocketTwo;
      this._detectedChips = Array.from({ length: total }, (_, slot) => ({
        slot,
        detected: true,
        type: slot < cfg.sidsSocketOne ? 'Socket 1' : 'Socket 2',
      }));
      this.notifyListeners();
    } catch (err) {
      console.warn('[SIDHardwareManager] Device info query failed:', err);
    }
  }

  get firmwareVersion(): string | null { return this._firmwareVersion; }
  get detectedChips() { return this._detectedChips; }

  // ─── Status ──────────────────────────────────────────────

  getStatus(): SIDHardwareStatus {
    let deviceName: string | null = null;
    let transport: SIDHardwareStatus['transport'] = null;

    if (this._mode === 'webusb') {
      const pico = getUSBSIDPico();
      deviceName = pico.deviceInfo?.productName ?? null;
      transport = pico.transportKind ?? getUSBTransportKind();
    } else if (this._mode === 'asid') {
      const dev = getASIDDeviceManager().getSelectedDevice();
      deviceName = dev?.name ?? null;
      transport = 'asid';
    }

    return {
      mode: this._mode,
      connected: this.isActive,
      heldByPlayer: this.heldByPlayer,
      deviceName,
      writeCount: this._writeCount,
      transport,
      webusbSupported: isUSBTransportSupported('webusb'),
      webserialSupported: isUSBTransportSupported('webserial'),
      asidSupported: isASIDSupported(),
      firmwareVersion: this._firmwareVersion,
      detectedChips: this._detectedChips,
    };
  }

  onStatusChange(cb: StatusChangeCallback): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notifyListeners(): void {
    const status = this.getStatus();
    this.listeners.forEach(cb => cb(status));
  }
}

// ─── Singleton ───────────────────────────────────────────

let instance: SIDHardwareManager | null = null;

export function getSIDHardwareManager(): SIDHardwareManager {
  if (!instance) {
    instance = new SIDHardwareManager();
  }
  return instance;
}

/**
 * Auto-reconnect to USB-SID-Pico if mode was 'webusb' on last session.
 * Call this once during app startup.
 */
export async function initSIDHardwareFromSettings(): Promise<void> {
  try {
    const { useSettingsStore } = await import('@stores/useSettingsStore');
    const mode = useSettingsStore.getState().sidHardwareMode;
    if (mode === 'webusb' && USBSIDPicoDevice.isSupported()) {
      console.log(`[SIDHardware] Auto-reconnecting USB board (${getUSBTransportKind()}) from saved settings...`);
      const mgr = getSIDHardwareManager();
      const ok = await mgr.setMode('webusb');
      console.log(`[SIDHardware] Auto-reconnect ${ok ? 'succeeded' : 'failed (no paired device)'}`);
    } else if (mode === 'asid') {
      const mgr = getSIDHardwareManager();
      await mgr.setMode('asid');
    }
  } catch (err) {
    console.warn('[SIDHardware] Auto-init failed:', err);
  }
}

// Re-export for convenience
export { ClockRate };
