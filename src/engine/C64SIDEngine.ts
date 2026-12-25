/**
 * C64SIDEngine.ts
 * 
 * Unified C64 SID playback engine that uses DeepSID emulators.
 * Handles playback while SIDParser extracts patterns for the tracker.
 * 
 * Architecture:
 * - SIDParser: 6502 emulation to extract NOTE data for tracker patterns
 * - C64SIDEngine: Real SID chip emulation for audio playback
 */

import { DEFAULT_ENGINE, deepSIDManager, playbackSidEngine, type SIDEngineType } from './deepsid/DeepSIDEngineManager';
import { JSSIDEngine } from './deepsid/engines/JSSIDEngine';
import { ScriptNodePlayerEngine } from './deepsid/engines/ScriptNodePlayerEngine';
import { JSIDPlay2Engine } from './deepsid/engines/JSIDPlay2Engine';
import { USPlayerEngine } from './deepsid/engines/USPlayerEngine';
import { useSettingsStore } from '@stores/useSettingsStore';
import { notify } from '@stores/useNotificationStore';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { ChannelMeterFeed } from './tone/channelMeterFeed';
import { outputLatencySec } from './audioLatency';
import { parseSIDHeader, sidPlaybackModel, sidPlaybackClock, sidBufferFrames, type SIDHeaderInfo } from '@/lib/sid/SIDHeaderParser';

type EngineInstance = JSSIDEngine | ScriptNodePlayerEngine | JSIDPlay2Engine | USPlayerEngine;

export interface C64SIDMetadata {
  title: string;
  author: string;
  copyright: string;
  subsongs: number;
  defaultSubsong: number;
  chipModel: '6581' | '8580';
  clockSpeed: number; // PAL: 985248, NTSC: 1022727
}

/**
 * C64SIDEngine - High-level wrapper for DeepSID playback
 */
// Per-engine volume compensation (linear gain multipliers).
// Tuned so all engines produce roughly the same perceived loudness.
const ENGINE_GAIN: Record<SIDEngineType, number> = {
  jssid: 0.7,
  websid: 1.0,
  tinyrsid: 0.65,
  websidplay: 0.8,
  jsidplay2: 0.75,
  usplayer: 1.0, // reaches gainNode in software only; a board or ASID sounds outside the app
};

type FilterConfig6581 = Parameters<ScriptNodePlayerEngine['setFilterConfig6581']>;

/**
 * Tunes that use what USBSID-Player cannot do in software (one voice out of the mix, the 6581 filter curve,
 * RAM writes) and so play on WebSID when USBSID-Player is the chosen engine. Keyed on the file's bytes,
 * which outlive the engine built at each play.
 * shortcut: a tune stays there until it is loaded again, also when the effect is removed; upgrade when
 * USBSID-Player gives out its voices.
 */
const webSidTunes = new WeakMap<Uint8Array, { filter?: FilterConfig6581; resumeAt?: number; subsong?: number }>();

type HardwareChangeCallback = (enabled: boolean) => void;

export class C64SIDEngine {
  private engine: EngineInstance | null = null;
  private engineType: SIDEngineType | null = null;
  private audioContext: AudioContext | null = null;
  private metadata: C64SIDMetadata | null = null;
  private header: SIDHeaderInfo | null = null;
  private unsubscribeChipModel: (() => void) | null = null;
  /** The model 'auto' plays when an editor (SF2 toolbar) owns it instead of the header. */
  private autoChipModel: '6581' | '8580' | null = null;
  private sidData: Uint8Array;
  private gainNode: GainNode | null = null;
  private masterVolume = 1.0; // 0-1 linear

  // ── Stereo processor (Haas effect + headphone crossfeed) ────────────────
  // Inserted between gainNode and destination. gainNode → splitter →
  //   L: direct → merger L
  //   R: haasDelay → merger R
  // → crossfeed (when headphones=true) → stereoOut → destination
  private _stereoSplitter: ChannelSplitterNode | null = null;
  private _stereoMerger: ChannelMergerNode | null = null;
  private _haasDelay: DelayNode | null = null;
  private _stereoOut: GainNode | null = null;   // final node before destination
  private _stereoEnhance: 'none' | 'low' | 'medium' | 'high' = 'none';
  private _headphonesEnabled = false;
  private playbackRate = 1.0; // pitch multiplier (1.0 = normal)
  private songSpeed = 1; // the instrument's Speed knob, apart from the pitch slider and scratch above
  private dubBoost = 1.0; // dub-mode make-up gain multiplier on top of ENGINE_GAIN

  // Hardware SID output — reads emulated SID registers at audio-clock rate
  // and forwards them to SIDHardwareManager (USB-SID-Pico / ASID). Skipped
  // when the jsSID backend is active since it has its own cycle-exact bridge.
  private hwEnabled = false;
  private hwEngineGain = 1.0; // saved gain before mute
  private hwListeners = new Set<HardwareChangeCallback>();
  /** The register dump the hardware bridge runs after each audio-process callback (null = bridge off). */
  private hwProcess: (() => void) | null = null;
  /** Unsubscribes the SID Hardware Output follower set up in init. */
  private unsubscribeHardware: (() => void) | null = null;
  private readonly meterFeed = new ChannelMeterFeed();
  /** Scope slices held until they are heard (tapVoices); cleared on stop. */
  private readonly scopeTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor(sidData: Uint8Array) {
    this.sidData = sidData;
    this.extractMetadata();
  }

  /**
   * Metadata from the SID header, read by the one header parser (SIDHeaderParser).
   */
  private extractMetadata(): void {
    const info = parseSIDHeader(this.sidData);
    if (!info) throw new Error('Invalid SID file: missing PSID/RSID magic');
    this.header = info;
    this.metadata = {
      title: info.title.trim(),
      author: info.author.trim(),
      copyright: info.copyright.trim(),
      subsongs: info.subsongs,
      defaultSubsong: info.defaultSubsong,
      chipModel: sidPlaybackModel(info),
      clockSpeed: info.clockSpeed === 'NTSC' ? 1022727 : 985248,
    };
  }

  /**
   * Initialize the SID engine
   */
  async init(audioContext: AudioContext, destination?: AudioNode): Promise<void> {
    this.audioContext = audioContext;
    
    // Share Tone.js's already-unlocked AudioContext with ScriptNodePlayer.
    // Always overwrite to ensure we use Tone.js's context (which is unlocked).
    (window as any)._gPlayerAudioCtx = audioContext;
    console.log('[C64SIDEngine] AudioContext state:', audioContext.state, 'sampleRate:', audioContext.sampleRate);
    
    // Create a master GainNode for volume control + per-engine level compensation.
    // All engine outputs connect here instead of directly to destination.
    this.gainNode = audioContext.createGain();
    // jsSID feeds one mono channel: upmix to L=R here, else the discrete splitter
    // below hands the Haas delay a silent right channel and Stereo Enhance does nothing.
    this.gainNode.channelCount = 2;
    this.gainNode.channelCountMode = 'explicit';
    this.gainNode.channelInterpretation = 'speakers';
    const dest = destination ?? audioContext.destination;

    // ── Stereo processor (Haas + crossfeed) ──────────────────────────────
    // gainNode → splitter → [L direct, R+haasDelay] → merger → stereoOut → dest
    this._stereoSplitter = audioContext.createChannelSplitter(2);
    this._stereoMerger = audioContext.createChannelMerger(2);
    this._haasDelay = audioContext.createDelay(0.03); // max 30 ms
    this._haasDelay.delayTime.value = 0; // off by default
    this._stereoOut = audioContext.createGain();
    this.gainNode.connect(this._stereoSplitter);
    this._stereoSplitter.connect(this._stereoMerger, 0, 0); // L → L (direct)
    this._stereoSplitter.connect(this._haasDelay, 1);       // R → delay
    this._haasDelay.connect(this._stereoMerger, 0, 1);      // delayed → R
    this._stereoMerger.connect(this._stereoOut);
    this._stereoOut.connect(dest);

    // The user's engine; with SID Hardware Output on, USBSID-Player. An editor host (SF2 sets
    // its own chip model before init) keeps the RAM-writable engine and its register bridge.
    const { sidEngine, sidHardwareMode } = useSettingsStore.getState();
    const hardware = sidHardwareMode ?? 'off';
    const needsWebSid = this.autoChipModel !== null || (hardware === 'off' && webSidTunes.has(this.sidData));
    const engineType = playbackSidEngine(sidEngine || DEFAULT_ENGINE, hardware, needsWebSid);
    
    console.log('[C64SIDEngine] Loading engine:', engineType);
    
    // Load the engine module
    const engineModule = await deepSIDManager.loadEngine(engineType);
    
    // Create engine instance
    this.engineType = engineType;

    // Apply per-engine gain compensation only (master volume handled by ToneEngine)
    const engineGain = ENGINE_GAIN[engineType] ?? 1.0;
    this.gainNode.gain.value = engineGain;
    
    // SID Settings every backend plays by: the forced chip model, else the header's; the forced
    // clock, else the header's; the forced audio buffer, else the engine's own. Clock and buffer
    // are the engine's at its construction: a change reaches the tune from its next play.
    const settings = useSettingsStore.getState();
    const chipSetting = settings.sidChipModel ?? 'auto';
    const chipModel = sidPlaybackModel(this.autoModelInfo(), chipSetting);
    const clockSetting = settings.sidClockSpeed ?? 'auto';
    const forceClock = clockSetting === 'auto' ? undefined : clockSetting;

    switch (engineType) {
      case 'jssid':
        this.engine = new JSSIDEngine(this.sidData, {
          chipModel,
          // jsSID reads no clock from the header: it runs the header's (or the forced) one.
          clock: sidPlaybackClock(this.header, clockSetting),
          bufferSize: sidBufferFrames(settings.sidBufferSize, 16384),
          sampleRate: audioContext.sampleRate,
        });
        break;
      
      case 'websid':
      case 'tinyrsid':
      case 'websidplay':
        this.engine = new ScriptNodePlayerEngine(this.sidData, engineType, {
          chipModel,
          forceChipModel: chipSetting === 'auto' ? undefined : chipModel,
          forceClock,
          bufferSize: sidBufferFrames(settings.sidBufferSize, 1024),
          sampleRate: audioContext.sampleRate,
        });
        break;

      case 'jsidplay2':
        // JSIDPlay2 uses its own worker-based architecture (not ScriptNodePlayer)
        this.engine = new JSIDPlay2Engine(this.sidData, {
          chipModel,
          forceChipModel: chipSetting === 'auto' ? undefined : chipModel,
          forceClock,
          bufferSize: sidBufferFrames(settings.sidBufferSize, 4096),
          sampleRate: audioContext.sampleRate,
        });
        break;
      case 'usplayer':
        this.engine = new USPlayerEngine(this.sidData, {
          mode: settings.sidHardwareMode,
          chipModel,
          forceChipModel: chipSetting === 'auto' ? undefined : chipModel,
          forceClock,
          clockSpeed: sidPlaybackClock(this.header, clockSetting) === 'NTSC' ? 1022727 : 985248,
        });
        break;
    }
    
    // Initialize the engine with the loaded module
    // jsSID gets the shared AudioContext for per-voice output routing
    if (engineType === 'jssid') {
      await (this.engine as JSSIDEngine).init(engineModule, audioContext);
    } else {
      await this.engine!.init(engineModule);
    }
    
    console.log('[C64SIDEngine] Engine initialized:', engineType);

    // A change in SID Settings reaches the playing engine.
    this.unsubscribeChipModel?.();
    this.unsubscribeChipModel = useSettingsStore.subscribe((state, prev) => {
      if (state.sidChipModel !== prev.sidChipModel) this.engine?.setChipModel(sidPlaybackModel(this.autoModelInfo(), state.sidChipModel));
    });

    // Every C64SIDEngine (editor host .sid, SF2, SID-Wizard, preview) follows SID Hardware Output.
    this.unsubscribeHardware?.();
    const { followSIDHardware } = await import('@/lib/sid/followSIDHardware');
    this.unsubscribeHardware = followSIDHardware((on) => {
      void (on ? this.enableHardwareOutput() : this.disableHardwareOutput());
    });
  }

  /** What SID Settings 'auto' plays: the editor's model when one is set, else the header's. */
  private autoModelInfo(): Pick<SIDHeaderInfo, 'chipModel'> | null {
    return this.autoChipModel ? { chipModel: this.autoChipModel } : this.header;
  }

  /** An editor's own model choice (SF2 toolbar) for 'auto'; a forced SID Settings model still wins. */
  setAutoChipModel(model: '6581' | '8580'): void {
    this.autoChipModel = model;
    this.engine?.setChipModel(sidPlaybackModel(this.autoModelInfo(), useSettingsStore.getState().sidChipModel ?? 'auto'));
  }

  /**
   * Start playback
   */
  /** afterInit: see ScriptNodePlayerEngine.play (websid / tinyrsid only; other backends ignore it). */
  async play(afterInit?: () => void): Promise<void> {
    if (!this.engine || !this.audioContext) {
      throw new Error('Engine not initialized');
    }

    const subsong = webSidTunes.get(this.sidData)?.subsong;
    if (subsong && this.engine instanceof ScriptNodePlayerEngine) this.engine.setSubsong(subsong);
    if (this.engine instanceof ScriptNodePlayerEngine) await this.engine.play(this.audioContext, this.gainNode ?? undefined, afterInit);
    else await this.engine.play(this.audioContext, this.gainNode ?? undefined);
    // Each voice as an isolation output for the master-effect channel targets (websid only).
    if (this.engine instanceof ScriptNodePlayerEngine) {
      await this.engine.installVoiceSplit(this.audioContext, 3 * (this.header?.chipCount ?? 1));
    }
    // Each audio-process callback: the voices to the channel meters and scopes, then the hardware bridge.
    this.setAfterProcessCallback(() => { this.tapVoices(); this.hwProcess?.(); });

    // Apply initial volume for jsSID (uses separate AudioContext)
    if (this.engineType === 'jssid') {
      const engineGain = ENGINE_GAIN.jssid;
      (this.engine as JSSIDEngine).setVolume(this.masterVolume * engineGain);
    }
    this.restoreSpeed();
    this.takeOverFromUsPlayer();
  }

  /** This tune needs WebSID (see webSidTunes). Before init(). */
  needWebSid(): void {
    if (!webSidTunes.has(this.sidData)) webSidTunes.set(this.sidData, {});
  }

  /** USBSID-Player in software sounds, and WebSID can take the tune over. */
  canSwitchForIsolation(): boolean { return this.engine instanceof USPlayerEngine && this.engine.isSoftware; }

  /** Something asked for a voice on its own: the tune goes on on WebSID, which can give it out. */
  switchForIsolation(): boolean {
    return this.switchToWebSid('Effects on single voices play this song on WebSID: USBSID-Player only gives out the whole mix.');
  }

  /** Play this tune on WebSID from here on. False when the playing engine is not USBSID-Player in software. */
  private switchToWebSid(why: string): boolean {
    if (!this.canSwitchForIsolation()) return false;
    if (webSidTunes.has(this.sidData)) return true; // on its way
    webSidTunes.set(this.sidData, { resumeAt: this.getCurrentTime(), subsong: this.getSubsong() });
    void this.restartSong(why).catch((err) => console.error('[C64SIDEngine] restart on WebSID failed:', err));
    return true;
  }

  /** Start the song again, as a changed engine setting does (settingsLiveApply). A preview keeps its engine. */
  private async restartSong(why: string): Promise<void> {
    const [{ useTransportStore }, { getActiveC64SidEngine }] = await Promise.all([
      import('@stores/useTransportStore'), import('@engine/replayer/NativeEngineRouting'),
    ]);
    const transport = useTransportStore.getState();
    if (!transport.isPlaying || getActiveC64SidEngine() !== this) return;
    notify.warning(why);
    transport.stop();
    await transport.play({ countIn: false });
  }

  /** On WebSID in place of USBSID-Player: the subsong, time and filter curve the tune had there. */
  private takeOverFromUsPlayer(): void {
    const tune = webSidTunes.get(this.sidData);
    if (!tune || !(this.engine instanceof ScriptNodePlayerEngine)) return;
    if (tune.filter) this.engine.setFilterConfig6581(...tune.filter);
    if (tune.resumeAt) this.engine.seek(tune.resumeAt);
    tune.resumeAt = undefined;
    tune.subsong = undefined;
  }

  /**
   * Set per-voice mute mask (SID has 3 voices per chip, bit N=1 means voice N active).
   * Delegates to the active DeepSID engine's setVoiceMask().
   */
  setMuteMask(mask: number): void {
    if (!this.engine) return;
    // Every chip's voices: the song's channel k is chip k / 3, voice k % 3.
    const voices = 3 * (this.header?.chipCount ?? 1);
    for (let v = 0; v < voices; v++) {
      const muted = (mask & (1 << v)) === 0;
      this.engine.setVoiceMask(v, muted);
    }
  }

  // ── Channel isolation (IsolationCapableEngine, ChannelRoutedEffects) ──
  // Voice v (chip v / 3, voice v % 3) is bit v of a slot mask; see SIDVoiceRouter.worklet.js.

  supportsIsolationSlots(): boolean { return this.getWorkletNode() !== null; }
  supportsDubSends(): boolean { return false; } // the SID dub bus has its own voice taps (connectDubSend)
  maxIsolationSlots(): number { return 4; }

  getWorkletNode(): AudioWorkletNode | null {
    return this.engine instanceof ScriptNodePlayerEngine ? this.engine.getVoiceRouter() : null;
  }

  getAudioContext(): AudioContext | null { return this.audioContext; }

  isAvailable(): boolean { return this.getWorkletNode() !== null; }

  addIsolation(slotIndex: number, channelMask: number): void {
    if (this.engine instanceof ScriptNodePlayerEngine) this.engine.setIsolation(slotIndex, channelMask);
  }

  removeIsolation(slotIndex: number): void {
    if (this.engine instanceof ScriptNodePlayerEngine) this.engine.setIsolation(slotIndex, 0);
  }

  /** Seconds from render to output: a script-processor backend plays each chunk one buffer after it renders it. */
  getRenderLatencySec(): number {
    const ctx = this.audioContext;
    const engine = this.engine;
    if (!ctx || !(engine instanceof ScriptNodePlayerEngine || engine instanceof JSSIDEngine)) return 0;
    return engine.getBufferFrames() / ctx.sampleRate;
  }

  /** The voices' output over the chunk just rendered, to the channel meters and scopes. */
  private tapVoices(): void {
    const ctx = this.audioContext;
    const engine = this.engine;
    if (!ctx || !(engine instanceof ScriptNodePlayerEngine || engine instanceof JSSIDEngine || engine instanceof USPlayerEngine)) return;
    const frames = engine.readVoiceTraces(3 * (this.header?.chipCount ?? 1));
    if (!frames) return;
    // A processor buffer is up to 16384 frames (~340 ms): one peak over it pins the meters at the
    // attack. Report it in ~20 ms slices, each held until it is heard (one buffer plus output latency).
    const len = frames.reduce((n, f) => Math.max(n, f?.length ?? 0), 0);
    const slice = Math.max(1, Math.round(ctx.sampleRate / 50));
    const now = ctx.currentTime;
    const heard = now + engine.getBufferFrames() / ctx.sampleRate + outputLatencySec(ctx) - len / ctx.sampleRate;
    for (let start = 0; start < len; start += slice) {
      const end = Math.min(len, start + slice);
      const levels = frames.map((f) => {
        if (!f) return 0;
        let peak = 0;
        for (let i = start; i < end && i < f.length; i++) { const a = Math.abs(f[i]); if (a > peak) peak = a; }
        return Math.min(1, peak / 32768);
      });
      const at = heard + end / ctx.sampleRate;
      this.meterFeed.reportAt(levels, null, at, now);
      // The scopes drop frames older than SCOPE_FRAME_MAX_AGE_MS: one frame per buffer blanked them
      // between buffers (flicker). Each slice goes to the scopes when it is heard.
      const scope = frames.map((f) => f?.subarray(start, end) ?? null);
      const timer = setTimeout(() => {
        this.scopeTimers.delete(timer);
        useOscilloscopeStore.getState().updateChannelData(scope);
      }, Math.max(0, (at - now) * 1000));
      this.scopeTimers.add(timer);
    }
  }

  /**
   * Stop playback
   */
  stop(): void {
    this.meterFeed.clearHeld();
    for (const t of this.scopeTimers) clearTimeout(t);
    this.scopeTimers.clear();
    if (this.engine) {
      this.engine.stop();
    }
  }

  /**
   * Pause playback
   */
  pause(): void {
    if (this.engine) {
      this.engine.pause();
    }
  }

  /**
   * Resume playback
   */
  resume(): void {
    if (this.engine) {
      this.engine.resume();
    }
  }

  /**
   * Set subsong
   */
  setSubsong(subsong: number): void {
    if (this.engine) {
      this.engine.setSubsong(subsong);
      this.restoreSpeed();
    }
  }

  /**
   * Get current subsong
   */
  getSubsong(): number {
    return this.engine?.getSubsong() ?? 0;
  }

  /**
   * Get metadata
   */
  getMetadata(): C64SIDMetadata | null {
    return this.metadata;
  }

  /**
   * Get engine metadata (may have more details)
   */
  getEngineMetadata(): any {
    return this.engine?.getMetadata() ?? null;
  }

  /**
   * Check if playing
   */
  isPlaying(): boolean {
    return this.engine?.isActive() ?? false;
  }

  /**
   * Get current engine type
   */
  getEngineType(): SIDEngineType | null {
    return this.engineType;
  }
  
  /**
   * Check if ASID hardware output is active
   * Only jsSID engine supports ASID
   */
  isASIDActive(): boolean {
    if (this.engineType === 'jssid' && this.engine) {
      return (this.engine as JSSIDEngine).isASIDActive();
    }
    return false;
  }
  
  /**
   * Get engine info including ASID status
   */
  getEngineInfo(): { name: string; type: SIDEngineType | null; asid: boolean } {
    return {
      name: this.engineType || 'none',
      type: this.engineType,
      asid: this.isASIDActive(),
    };
  }

  /**
   * Seek to a time position. True when the engine seeked: websid and websidplay do (emu_seek_position), and
   * USBSID-Player in software (a silent run); jssid, tinyrsid and JSIDPlay2 have no seek (JSIDPlay2Engine.seek only records the time), so they keep playing from 0.
   */
  seek(timeSeconds: number): boolean {
    return this.engine instanceof ScriptNodePlayerEngine || this.engine instanceof USPlayerEngine ? this.engine.seek(timeSeconds) : false;
  }

  /**
   * Get current playback time (JSIDPlay2 and USBSID-Player only)
   */
  getCurrentTime(): number {
    if (this.engine instanceof JSIDPlay2Engine || this.engine instanceof USPlayerEngine) {
      return this.engine.getCurrentTime();
    }
    return 0;
  }

  /**
   * Set playback speed multiplier
   */
  setSpeed(multiplier: number): void {
    if (this.engine && 'setSpeed' in this.engine) {
      (this.engine as any).setSpeed(multiplier);
    }
  }

  /**
   * Set playback rate for pitch control (1.0 = normal, 2.0 = +1 octave).
   * Adjusts both the emulation speed and the effective BPM.
   */
  setPlaybackRate(rate: number): void {
    this.playbackRate = Math.max(0.25, Math.min(4.0, rate));
    this.applySpeed();
  }

  /** The Speed knob of the song's C64 SID instruments, 0.25 to 4 (1 = as written). The pitch slider multiplies on top. */
  setSongSpeed(speed: number): void {
    this.songSpeed = Math.max(0.25, Math.min(4, speed));
    this.applySpeed();
  }

  /** What the Speed knob does to the playing tune: 1 on a backend without a speed (a USB SID board). */
  getSongSpeed(): number {
    const engine = this.engine;
    if (!engine || !('setSpeed' in engine)) return 1;
    return engine instanceof USPlayerEngine && !engine.hasSpeed() ? 1 : this.songSpeed;
  }

  /** Both speeds to the backend: varispeed where it has one, else one multiplier (jsSID). */
  private applySpeed(): void {
    const engine = this.engine;
    if (!engine || !('setSpeed' in engine)) return;
    if ('setVarispeed' in engine) {
      engine.setVarispeed(this.songSpeed);
      engine.setSpeed(this.playbackRate);
    } else {
      engine.setSpeed(Math.max(0.25, Math.min(4, this.playbackRate * this.songSpeed)));
    }
  }

  /** After each start: a speed set before init() had no engine to go to, and jsSID drops it with every tune or subsong. */
  private restoreSpeed(): void {
    if (this.playbackRate !== 1 || this.songSpeed !== 1) this.applySpeed();
  }

  /**
   * Get current playback rate
   */
  getPlaybackRate(): number {
    return this.playbackRate;
  }

  /**
   * Reconnect GainNode output to a new destination (e.g. synthBus for master FX).
   * Disconnects from all previous destinations first.
   */
  connectTo(destination: AudioNode): void {
    if (!this.gainNode) return;
    try { this.gainNode.disconnect(); } catch { /* already disconnected */ }

    if (this._stereoOut) {
      // Route through stereo processor
      try { this._stereoOut.disconnect(); } catch { /* ok */ }
      this.gainNode.connect(this._stereoSplitter!);
      this._stereoOut.connect(destination);
    } else {
      this.gainNode.connect(destination);
    }
    if (this.dubSendGain) {
      try { this.gainNode.connect(this.dubSendGain); } catch { /* ok */ }
    }
  }

  /** Stereo enhance via Haas effect — small delay on R creates stereo spread
   *  from SID's essentially mono output. */
  setStereoEnhance(level: 'none' | 'low' | 'medium' | 'high'): void {
    this._stereoEnhance = level;
    const delayMs = { none: 0, low: 5, medium: 12, high: 22 }[level];
    const delaySec = this._headphonesEnabled ? delayMs * 0.4 / 1000 : delayMs / 1000;
    this._haasDelay?.delayTime.setTargetAtTime(delaySec, this._haasDelay.context.currentTime, 0.02);
  }

  /** Headphones mode — reduces Haas delay (less extreme widening is more
   *  comfortable on cans) and swaps the delayed channel to L instead of R
   *  to match typical headphone psychoacoustics. */
  setHeadphones(enabled: boolean): void {
    this._headphonesEnabled = enabled;
    // Re-apply current enhance level with updated delay
    this.setStereoEnhance(this._stereoEnhance);
  }

  /**
   * Set the 6581 filter curve shape. Only effective when the active engine
   * backend is WebSID — jsSID has a hardcoded filter curve with no API, and a
   * tune on USBSID-Player in software goes over to WebSID.
   * Parameters match the DeepSID filter curve UI (SIDFilterSettings, Settings > SID):
   *   minimum, maximum, steepness, xOffset, kink,
   *   distortion, distOffset, distScale, distThreshold
   */
  setFilterConfig6581(
    minimum: number, maximum: number, steepness: number, xOffset: number,
    kink: number, distortion: number, distOffset: number, distScale: number,
    distThreshold: number,
  ): void {
    this.switchToWebSid('The 6581 filter curve plays this song on WebSID: USBSID-Player has a filter model of its own.');
    const tune = webSidTunes.get(this.sidData);
    if (tune) {
      tune.filter = [minimum, maximum, steepness, xOffset, kink, distortion, distOffset, distScale, distThreshold];
    }
    if (this.engine instanceof ScriptNodePlayerEngine) {
      this.engine.setFilterConfig6581(
        minimum, maximum, steepness, xOffset,
        kink, distortion, distOffset, distScale, distThreshold,
      );
    }
    // JSSIDEngine: no filter curve API — parameters have no effect
  }

  // ── Dub bus send ─────────────────────────────────────────────────────
  private dubSendGain: GainNode | null = null;

  /**
   * Connect a parallel dub bus send. SID audio feeds both the synthBus
   * (for master FX / main output) AND the dub bus input (for echo/spring).
   * The send starts at gain=0 (silent) — echo throws ramp it up.
   * This is a WET SEND: audio entering the dub bus goes through echo+reverb.
   */
  connectDubSend(dubBusInput: AudioNode, amount = 0): void {
    if (!this.gainNode) return;
    // Tear down existing send if present
    this.disconnectDubSend();
    const ctx = this.gainNode.context;
    this.dubSendGain = ctx.createGain();
    this.dubSendGain.gain.value = amount;
    this.gainNode.connect(this.dubSendGain);
    this.dubSendGain.connect(dubBusInput);
  }

  /** Set the dub send level (0-1). */
  setDubSendAmount(amount: number): void {
    if (!this.dubSendGain) return;
    const now = this.dubSendGain.context.currentTime;
    this.dubSendGain.gain.cancelScheduledValues(now);
    this.dubSendGain.gain.setTargetAtTime(
      Math.max(0, Math.min(1, amount)), now, 0.02,
    );
  }

  /** Disconnect the dub bus send. */
  disconnectDubSend(): void {
    if (!this.dubSendGain) return;
    try { this.dubSendGain.disconnect(); } catch { /* ok */ }
    // Disconnect the specific connection from gainNode to dubSendGain
    if (this.gainNode) {
      try { this.gainNode.disconnect(this.dubSendGain); } catch { /* ok */ }
    }
    this.dubSendGain = null;
  }

  /** Get the dub send GainNode (for DubBus to boost during echo throws). */
  getDubSendGain(): GainNode | null {
    return this.dubSendGain;
  }

  /**
   * Get per-voice output GainNodes (for per-channel dub echo throws).
   * Only available when using jsSID backend with external AudioContext.
   * Returns 3 GainNodes [voice0, voice1, voice2] or null if unavailable.
   */
  getVoiceOutputs(): GainNode[] | null {
    if (this.engineType === 'jssid' && this.engine) {
      return (this.engine as JSSIDEngine).getVoiceOutputs();
    }
    return null;
  }

  /** Whether per-voice output routing is available. */
  hasPerVoiceOutput(): boolean {
    if (this.engineType === 'jssid' && this.engine) {
      return (this.engine as JSSIDEngine).hasPerVoiceOutput();
    }
    return false;
  }

  /**
   * Get voice state for oscilloscope/pattern extraction
   */
  getVoiceState(voice: number): any {
    if (this.engine && 'getVoiceState' in this.engine) {
      return (this.engine as any).getVoiceState(voice);
    }
    return null;
  }

  // ── C64 Memory Access (for live editing) ─────────────────────────────

  /**
   * Read a byte from emulated C64 RAM.
   * Requires websid or tinyrsid backend.
   */
  readRAM(address: number): number | null {
    if (this.engine && 'readRAM' in this.engine) {
      return (this.engine as ScriptNodePlayerEngine).readRAM(address);
    }
    return null;
  }

  /**
   * Write a byte to emulated C64 RAM.
   * Requires websid backend (only one with setRAM).
   * Returns true if write succeeded.
   */
  writeRAM(address: number, value: number): boolean {
    if (this.engine && 'writeRAM' in this.engine) {
      return (this.engine as ScriptNodePlayerEngine).writeRAM(address, value);
    }
    this.switchToWebSid('Edits play this song on WebSID: USBSID-Player takes no memory writes.');
    return false;
  }

  /**
   * Read a block of bytes from emulated C64 RAM.
   */
  readRAMBlock(address: number, length: number): Uint8Array | null {
    if (this.engine && 'readRAMBlock' in this.engine) {
      return (this.engine as ScriptNodePlayerEngine).readRAMBlock(address, length);
    }
    return null;
  }

  /**
   * Write a block of bytes to emulated C64 RAM.
   */
  writeRAMBlock(address: number, data: Uint8Array): boolean {
    if (this.engine && 'writeRAMBlock' in this.engine) {
      return (this.engine as ScriptNodePlayerEngine).writeRAMBlock(address, data);
    }
    this.switchToWebSid('Edits play this song on WebSID: USBSID-Player takes no memory writes.');
    return false;
  }

  /**
   * Check if the current engine supports memory read access.
   */
  hasReadAccess(): boolean {
    if (this.engine && 'hasReadAccess' in this.engine) {
      return (this.engine as ScriptNodePlayerEngine).hasReadAccess();
    }
    return false;
  }

  /**
   * Check if the current engine supports memory write access.
   */
  hasWriteAccess(): boolean {
    if (this.engine && 'hasWriteAccess' in this.engine) {
      return (this.engine as ScriptNodePlayerEngine).hasWriteAccess();
    }
    return false;
  }

  /**
   * Install a callback that fires after each ScriptProcessorNode buffer fill.
   * The C64 emulator advances inside onaudioprocess, so RAM reads in this
   * callback see the freshest state — no polling jitter.
   */
  setAfterProcessCallback(cb: () => void): void {
    if (this.engine && 'setAfterProcessCallback' in this.engine) {
      (this.engine as ScriptNodePlayerEngine).setAfterProcessCallback(cb);
    }
  }

  removeAfterProcessCallback(): void {
    if (this.engine && 'removeAfterProcessCallback' in this.engine) {
      (this.engine as ScriptNodePlayerEngine).removeAfterProcessCallback();
    }
  }

  /**
   * Set master volume (0-1 linear). Combined with per-engine gain compensation.
   * NOTE: When routed through synthBus (default), the Tone.js masterChannel
   * handles the actual master volume. This method only applies per-engine
   * gain compensation. The volume param is retained for jsSID which manages
   * its own audio pipeline.
   */
  setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.engineType) {
      const engineGain = ENGINE_GAIN[this.engineType] ?? 1.0;
      const effective = engineGain * this.dubBoost;

      // jsSID uses its own AudioContext — control volume via its API
      if (this.engineType === 'jssid' && this.engine) {
        (this.engine as JSSIDEngine).setVolume(this.masterVolume * effective);
      }
      // For engines routed through synthBus, only apply engine-specific compensation.
      // Master volume is handled by ToneEngine's masterChannel.
      if (this.gainNode) {
        this.gainNode.gain.value = effective;
      }
    }
  }

  /**
   * Dub-boost make-up gain. When the user enables the dub deck in SID mode
   * the SID's dry signal often sits much quieter than the dub effects
   * (especially CheeseCutter/webSID imports). DubBus calls this with
   * boost > 1 on enable to bring the SID up to parity with the wet chain,
   * and 1 on disable to restore the baseline. Applied multiplicatively on
   * top of the engine-specific ENGINE_GAIN so per-engine calibration is
   * preserved.
   */
  setDubBoost(boost: number): void {
    const b = Math.max(0.25, Math.min(4, boost));
    this.dubBoost = b;
    if (!this.engineType) return;
    const engineGain = ENGINE_GAIN[this.engineType] ?? 1.0;
    const target = engineGain * b;
    if (this.engineType === 'jssid' && this.engine) {
      try { (this.engine as JSSIDEngine).setVolume(this.masterVolume * target); } catch { /* ok */ }
    }
    if (this.gainNode) {
      try {
        const ctx = this.gainNode.context;
        const now = ctx.currentTime;
        this.gainNode.gain.cancelScheduledValues(now);
        this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
        this.gainNode.gain.linearRampToValueAtTime(target, now + 0.12);
      } catch { /* ok */ }
    }
  }

  /**
   * Get the GainNode that all engine output routes through.
   * Can be used to reroute SID audio into the main mixer.
   */
  getOutputNode(): GainNode | null {
    return this.gainNode;
  }

  // ── Hardware SID Output ─────────────────────────────────────────────
  //
  // Reads the 25 SID registers ($D400-$D418) from emulated C64 RAM on
  // each audio-process callback (~43 Hz with a 1024-sample buffer at
  // 44.1 kHz) and forwards changed registers to SIDHardwareManager.
  //
  // A .sid played with hardware output on runs on USBSID-Player, which
  // writes the board itself, cycle-exact. This register-dump bridge is for
  // editor hosts (SID Factory II) on the backends that expose
  // readRAMBlock() (websid, tinyrsid, websidplay).

  get isHardwareOutputEnabled(): boolean { return this.hwEnabled; }

  onHardwareChange(cb: HardwareChangeCallback): () => void {
    this.hwListeners.add(cb);
    return () => this.hwListeners.delete(cb);
  }

  async enableHardwareOutput(): Promise<void> {
    if (this.hwEnabled) return;
    // jsSID writes ASID itself and USBSID-Player writes the board itself.
    if (this.engineType === 'jssid' || this.engineType === 'usplayer') return;
    this.hwEnabled = true;

    const { getSIDHardwareManager } = await import('@/lib/sid/SIDHardwareManager');
    const mgr = getSIDHardwareManager();
    mgr.clearDiffCache();
    void mgr.applyClockFromSettings();

    // Mute softsynth — hardware plays instead
    if (this.gainNode) {
      this.hwEngineGain = this.gainNode.gain.value;
      this.gainNode.gain.value = 0;
    }

    // The register dump play() runs after each audio-process callback, at audio-clock rate.
    this.hwProcess = () => {
      if (!this.hwEnabled) return;
      const regs = this.readRAMBlock(0xD400, 25);
      if (!regs) return;
      const m = getSIDHardwareManager();
      for (let r = 0; r < 25; r++) {
        m.writeRegister(0, r, regs[r]);
      }
    };

    console.log('[C64SIDEngine HW] Bridge enabled, mode:', mgr.mode);
    this.hwListeners.forEach(cb => cb(true));
  }

  async disableHardwareOutput(): Promise<void> {
    if (!this.hwEnabled) return;
    this.hwEnabled = false;
    this.hwProcess = null;

    // Restore softsynth gain
    if (this.gainNode) {
      this.gainNode.gain.value = this.hwEngineGain;
    }

    // Silence hardware
    try {
      const { getSIDHardwareManager } = await import('@/lib/sid/SIDHardwareManager');
      const mgr = getSIDHardwareManager();
      if (mgr.isActive) {
        mgr.writeRegister(0, 0x18, 0); // volume = 0
        mgr.flush();
      }
    } catch { /* ignore */ }

    console.log('[C64SIDEngine HW] Bridge disabled');
    this.hwListeners.forEach(cb => cb(false));
  }

  /**
   * Cleanup
   */
  dispose(): void {
    for (const t of this.scopeTimers) clearTimeout(t);
    this.scopeTimers.clear();
    this.unsubscribeChipModel?.();
    this.unsubscribeChipModel = null;
    this.unsubscribeHardware?.();
    this.unsubscribeHardware = null;
    void this.disableHardwareOutput();
    this.disconnectDubSend();
    if (this.engine) {
      this.engine.dispose();
      this.engine = null;
    }
    if (this.gainNode) {
      this.gainNode.disconnect();
      this.gainNode = null;
    }
    this.audioContext = null;
  }
}

/**
 * Create a C64 SID engine instance
 */
export function createC64SIDEngine(sidData: Uint8Array): C64SIDEngine {
  return new C64SIDEngine(sidData);
}
