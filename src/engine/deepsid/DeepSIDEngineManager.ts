/**
 * DeepSIDEngineManager.ts
 * 
 * Manages the C64 SID playback engines (jsSID to JSIDPlay2 come from DeepSID):
 * - jsSID: Pure JavaScript
 * - WebSID: Fast WASM reSID emulator; stands in where usPlayer cannot (single voices, RAM writes)
 * - TinyRSID: Lightweight WASM reSID
 * - WebSIDPlay: Best quality WASM reSID
 * - JSIDPlay2: Perfect C64 emulation (largest)
 * - USBSID-Player: SID hardware (WebUSB, Web Serial, ASID) and software reSIDfp
 * 
 * Handles lazy loading, WASM fallback, and IndexedDB caching.
 */

export type SIDEngineType = 'jssid' | 'websid' | 'tinyrsid' | 'websidplay' | 'jsidplay2' | 'usplayer';

export interface SIDEngineInfo {
  id: SIDEngineType;
  name: string;
  description: string;
  size: string;
  sizeBytes: number;
  accuracy: 'Good' | 'Very Good' | 'Excellent' | 'Perfect';
  speed: 'Fast' | 'Very Fast' | 'Slower';
  requiresWASM: boolean;
  features: {
    fastForward: boolean;
    encoding: boolean;
    seeking: boolean;
    loopDetection: boolean;
    forceSIDModel: boolean;
    ciaTimerRead: boolean;
    asidHardware: boolean;
    oplSupport: boolean;
  };
}

export const SID_ENGINES: Record<SIDEngineType, SIDEngineInfo> = {
  jssid: {
    id: 'jssid',
    name: 'jsSID',
    description: 'Pure JavaScript SID emulator by Hermit. No WASM required. Supports OPL/FM chips. Software only: hardware output plays through USBSID-Player.',
    size: '92KB',
    sizeBytes: 92 * 1024,
    accuracy: 'Good',
    speed: 'Fast',
    requiresWASM: false,
    features: {
      fastForward: true,
      encoding: false,
      seeking: false,
      loopDetection: true,
      forceSIDModel: false,
      ciaTimerRead: true,
      asidHardware: false,
      oplSupport: true,
    },
  },
  websid: {
    id: 'websid',
    name: 'WebSID',
    description: 'Fast WASM reSID emulator. Best balance of accuracy and performance. Plays single voices to effects.',
    size: '154KB',
    sizeBytes: 154 * 1024,
    accuracy: 'Very Good',
    speed: 'Very Fast',
    requiresWASM: true,
    features: {
      fastForward: true,
      encoding: true,
      seeking: false,
      loopDetection: true,
      forceSIDModel: false,
      ciaTimerRead: true,
      asidHardware: false,
      oplSupport: false,
    },
  },
  tinyrsid: {
    id: 'tinyrsid',
    name: 'TinyRSID',
    description: 'Lightweight WASM reSID emulator. Smallest WASM option for mobile/low-bandwidth.',
    size: '100KB',
    sizeBytes: 100 * 1024,
    accuracy: 'Good',
    speed: 'Very Fast',
    requiresWASM: true,
    features: {
      fastForward: true,
      encoding: false,
      seeking: false,
      loopDetection: true,
      forceSIDModel: false,
      ciaTimerRead: true,
      asidHardware: false,
      oplSupport: false,
    },
  },
  websidplay: {
    id: 'websidplay',
    name: 'WebSIDPlay',
    description: 'Best quality WASM reSID emulator. Most accurate SID chip emulation available.',
    size: '385KB',
    sizeBytes: 385 * 1024,
    accuracy: 'Excellent',
    speed: 'Fast',
    requiresWASM: true,
    features: {
      fastForward: true,
      encoding: true,
      seeking: false,
      loopDetection: true,
      forceSIDModel: false,
      ciaTimerRead: true,
      asidHardware: false,
      oplSupport: false,
    },
  },
  jsidplay2: {
    id: 'jsidplay2',
    name: 'JSIDPlay2',
    description: 'Perfect C64 emulation. Full accuracy but slower and much larger. Best for archival/research.',
    size: '3.6MB',
    sizeBytes: 3.6 * 1024 * 1024,
    accuracy: 'Perfect',
    speed: 'Slower',
    requiresWASM: true,
    features: {
      fastForward: true,
      encoding: true,
      seeking: true,
      loopDetection: true,
      forceSIDModel: true,
      ciaTimerRead: true,
      asidHardware: false,
      oplSupport: false,
    },
  },
  usplayer: {
    id: 'usplayer',
    name: 'USBSID-Player (usPlayer)',
    description: 'LouD\'s USBSID-Player (reSIDfp). Plays to a USBSID-Pico over WebUSB or Web Serial, to ASID over MIDI, or in software, per SID Hardware Output. Recommended default.',
    size: '700KB',
    sizeBytes: 700 * 1024,
    accuracy: 'Excellent',
    speed: 'Fast',
    requiresWASM: true,
    features: {
      fastForward: false,
      encoding: false,
      seeking: true,
      loopDetection: false,
      forceSIDModel: true,
      ciaTimerRead: true,
      asidHardware: true,
      oplSupport: false,
    },
  },
};

export const DEFAULT_ENGINE: SIDEngineType = 'usplayer';

/**
 * The engine a .sid plays on. With SID Hardware Output on, USBSID-Player writes the registers
 * (the USBSID-Pico author's player; jsSID's hardware bridge is deprecated for USBSID). An editor
 * host (SID Factory II) keeps its engine: it needs RAM writes and the register bridge that reads
 * them back. jsSID has neither RAM access nor a hardware output (USBSID or ASID), so WebSID stands in for it there;
 * USBSID-Player has no RAM access, so WebSID stands in for it always. The same goes for a tune
 * that needs more than USBSID-Player offers (C64SIDEngine, webSidTunes): pass it as editorHost.
 */
export function playbackSidEngine(
  engine: SIDEngineType,
  hardwareMode: 'off' | 'asid' | 'webusb',
  editorHost = false,
): SIDEngineType {
  if (editorHost && engine === 'usplayer') return 'websid';
  if (hardwareMode === 'off') return engine;
  if (!editorHost) return 'usplayer';
  return engine === 'jssid' ? 'websid' : engine;
}

interface LoadedEngine {
  type: SIDEngineType;
  module: any;
  loadedAt: number;
}

/**
 * DeepSIDEngineManager - Lazy loads and caches SID engines
 */
export class DeepSIDEngineManager {
  private static instance: DeepSIDEngineManager;
  private loadedEngines: Map<SIDEngineType, LoadedEngine> = new Map();
  private loadingPromises: Map<SIDEngineType, Promise<any>> = new Map();
  private wasmSupported: boolean;

  private constructor() {
    this.wasmSupported = typeof WebAssembly !== 'undefined';
    if (!this.wasmSupported) {
      console.warn('[DeepSID] WebAssembly not supported, will use jsSID fallback');
    }
  }

  static getInstance(): DeepSIDEngineManager {
    if (!DeepSIDEngineManager.instance) {
      DeepSIDEngineManager.instance = new DeepSIDEngineManager();
    }
    return DeepSIDEngineManager.instance;
  }

  /**
   * Check if WebAssembly is supported
   */
  isWASMSupported(): boolean {
    return this.wasmSupported;
  }

  /**
   * Get engine info
   */
  getEngineInfo(type: SIDEngineType): SIDEngineInfo {
    return SID_ENGINES[type];
  }

  /**
   * Get all available engines (filters out WASM engines if not supported)
   */
  getAvailableEngines(): SIDEngineInfo[] {
    return Object.values(SID_ENGINES).filter(
      (engine) => !engine.requiresWASM || this.wasmSupported
    );
  }

  /**
   * Get recommended engine for current environment
   */
  getRecommendedEngine(): SIDEngineType {
    if (!this.wasmSupported) {
      return 'jssid';
    }
    return DEFAULT_ENGINE;
  }

  /**
   * Check if engine is already loaded
   */
  isEngineLoaded(type: SIDEngineType): boolean {
    return this.loadedEngines.has(type);
  }

  /**
   * Load a SID engine (lazy loading with caching)
   */
  async loadEngine(type: SIDEngineType): Promise<any> {
    // Check if already loaded
    if (this.loadedEngines.has(type)) {
      console.log(`[DeepSID] Engine ${type} already loaded`);
      return this.loadedEngines.get(type)!.module;
    }

    // Check if currently loading
    if (this.loadingPromises.has(type)) {
      console.log(`[DeepSID] Engine ${type} is loading, waiting...`);
      return this.loadingPromises.get(type)!;
    }

    const engineInfo = SID_ENGINES[type];

    // Check WASM support
    if (engineInfo.requiresWASM && !this.wasmSupported) {
      console.warn(`[DeepSID] Engine ${type} requires WASM, falling back to jsSID`);
      return this.loadEngine('jssid');
    }

    console.log(`[DeepSID] Loading engine: ${type} (${engineInfo.size})`);

    // Create loading promise
    const loadPromise = this.loadEngineImpl(type);
    this.loadingPromises.set(type, loadPromise);

    try {
      const module = await loadPromise;
      
      // Cache the loaded engine
      this.loadedEngines.set(type, {
        type,
        module,
        loadedAt: Date.now(),
      });

      console.log(`[DeepSID] Engine ${type} loaded successfully`);
      return module;
    } catch (error) {
      console.error(`[DeepSID] Failed to load engine ${type}:`, error);
      throw error;
    } finally {
      this.loadingPromises.delete(type);
    }
  }

  /**
   * Internal engine loading implementation
   */
  private async loadEngineImpl(type: SIDEngineType): Promise<any> {
    switch (type) {
      case 'jssid':
        return this.loadJSSID();
      case 'websid':
        return this.loadWebSID();
      case 'tinyrsid':
        return this.loadTinyRSID();
      case 'websidplay':
        return this.loadWebSIDPlay();
      case 'jsidplay2':
        return this.loadJSIDPlay2();
      case 'usplayer':
        // The vendored adapter is imported by USPlayerEngine.init(); nothing to preload.
        return { type: 'usplayer' };
      default:
        throw new Error(`Unknown SID engine type: ${type}`);
    }
  }

  /**
   * Ensure ScriptNodePlayer base library is loaded (needed by all WASM backends)
   */
  private async ensureScriptNodePlayer(): Promise<void> {
    // Set WASM search path before any backend scripts load
    (window as any).WASM_SEARCH_PATH = '/deepsid/';
    await this.loadScript('/deepsid/scriptprocessor_player.min.js');
  }

  /**
   * Load jsSID (pure JavaScript)
   */
  private async loadJSSID(): Promise<any> {
    // Load jsSID script
    await this.loadScript('/deepsid/jsSID-modified.js');

    // Check if jsSID is available globally
    if (typeof (window as any).jsSID === 'undefined') {
      throw new Error('jsSID not loaded');
    }

    return {
      type: 'jssid',
      jsSID: (window as any).jsSID,
    };
  }

  /**
   * Load WebSID (WASM) — uses ScriptNodePlayer architecture
   */
  private async loadWebSID(): Promise<any> {
    await this.ensureScriptNodePlayer();
    await this.loadScript('/deepsid/backend_websid.js');
    return { type: 'websid' };
  }

  /**
   * Load TinyRSID (WASM) — uses ScriptNodePlayer architecture
   */
  private async loadTinyRSID(): Promise<any> {
    await this.ensureScriptNodePlayer();
    await this.loadScript('/deepsid/backend_tinyrsid.js');
    return { type: 'tinyrsid' };
  }

  /**
   * Load WebSIDPlay (WASM) — uses ScriptNodePlayer architecture
   */
  private async loadWebSIDPlay(): Promise<any> {
    await this.ensureScriptNodePlayer();
    await this.loadScript('/deepsid/backend_websidplay.js');
    return { type: 'websidplay' };
  }

  /**
   * Load JSIDPlay2 (WASM with workers) — Worker-based, not ScriptNodePlayer.
   * The actual Worker is created by JSIDPlay2Engine.init(), so we just
   * return a marker module. No scripts need loading in the main thread.
   */
  private async loadJSIDPlay2(): Promise<any> {
    return { type: 'jsidplay2' };
  }

  /**
   * Helper to load a script dynamically
   */
  private loadScript(src: string): Promise<void> {
    return new Promise((resolve, reject) => {
      // Check if already loaded
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        resolve();
        return;
      }

      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Failed to load script: ${src}`));
      document.head.appendChild(script);
    });
  }

  /**
   * Unload an engine to free memory
   */
  unloadEngine(type: SIDEngineType): void {
    if (this.loadedEngines.has(type)) {
      console.log(`[DeepSID] Unloading engine: ${type}`);
      this.loadedEngines.delete(type);
    }
  }

  /**
   * Clear all loaded engines
   */
  clearAll(): void {
    console.log('[DeepSID] Clearing all loaded engines');
    this.loadedEngines.clear();
    this.loadingPromises.clear();
  }

  /**
   * Get memory usage info
   */
  getMemoryInfo(): { loaded: SIDEngineType[]; totalSize: number } {
    const loaded = Array.from(this.loadedEngines.keys());
    const totalSize = loaded.reduce(
      (sum, type) => sum + SID_ENGINES[type].sizeBytes,
      0
    );
    return { loaded, totalSize };
  }
}

// Export singleton instance
export const deepSIDManager = DeepSIDEngineManager.getInstance();
