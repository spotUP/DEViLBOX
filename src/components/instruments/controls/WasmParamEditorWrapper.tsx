/**
 * WasmParamEditorWrapper.tsx — Connects WasmParamEditor to a WASM engine's worklet
 *
 * Uses postMessage to request/set instrument params via the worklet's string-based API.
 * Each format's engine singleton is accessed to get the worklet port.
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { WasmParamEditor, WASM_FORMAT_DESCRIPTORS } from './WasmParamEditor';
import type { SynthType } from '@/types/instrument/base';
import type { InstrumentConfig } from '@/types/instrument';

interface WasmParamEditorWrapperProps {
  synthType: SynthType;
  instrumentCount?: number;
  instrumentNames?: string[];
  /** The edited instrument: a bank preset (no song loaded) owns its keys in `parameters`. */
  instrument?: InstrumentConfig;
  onChange?: (updates: Partial<InstrumentConfig>) => void;
}

// Map synthType to engine module + accessor
type EngineAccessor = {
  getEngine: () => { workletPort: MessagePort | null } | null;
  /** Load the format's template module when no song is loaded, so the editor has instruments. */
  prepare?: () => void;
  /** The keyboard voice, when it is not the song's own engine: it takes the edits too. */
  keyEngine?: () => { setInstrumentParam(instrument: number, param: string, value: number): void };
};

const noRequest = () => {};

const ENGINE_MAP: Record<string, () => Promise<EngineAccessor>> = {
  ActivisionProWasmSynth: async () => {
    const { ActivisionProEngine } = await import('@/engine/activisionpro/ActivisionProEngine');
    return { getEngine: () => ActivisionProEngine.hasInstance() ? getWorkletPort(ActivisionProEngine.getInstance()) : null };
  },
  FutureComposerWasmSynth: async () => {
    const { FutureComposerEngine } = await import('@/engine/futurecomposer/FutureComposerEngine');
    return { getEngine: () => FutureComposerEngine.hasInstance() ? getWorkletPort(FutureComposerEngine.getInstance()) : null };
  },
  ActionamicsWasmSynth: async () => {
    const { ActionamicsEngine } = await import('@/engine/actionamics/ActionamicsEngine');
    return { getEngine: () => ActionamicsEngine.hasInstance() ? getWorkletPort(ActionamicsEngine.getInstance()) : null };
  },
  SoundControlWasmSynth: async () => {
    const { SoundControlEngine } = await import('@/engine/soundcontrol/SoundControlEngine');
    return { getEngine: () => SoundControlEngine.hasInstance() ? getWorkletPort(SoundControlEngine.getInstance()) : null };
  },
  FaceTheMusicWasmSynth: async () => {
    const { FaceTheMusicEngine } = await import('@/engine/facethemusic/FaceTheMusicEngine');
    return { getEngine: () => FaceTheMusicEngine.hasInstance() ? getWorkletPort(FaceTheMusicEngine.getInstance()) : null };
  },
  QuadraComposerWasmSynth: async () => {
    const { QuadraComposerEngine } = await import('@/engine/quadracomposer/QuadraComposerEngine');
    return { getEngine: () => QuadraComposerEngine.hasInstance() ? getWorkletPort(QuadraComposerEngine.getInstance()) : null };
  },
  DssWasmSynth: async () => {
    const { DssEngine } = await import('@/engine/dss/DssEngine');
    return { getEngine: () => DssEngine.hasInstance() ? getWorkletPort(DssEngine.getInstance()) : null };
  },
  SynthesisWasmSynth: async () => {
    const { SynthesisEngine } = await import('@/engine/synthesis/SynthesisEngine');
    return { getEngine: () => SynthesisEngine.hasInstance() ? getWorkletPort(SynthesisEngine.getInstance()) : null };
  },
  T0astWasmSynth: async () => {
    const { T0astEngine } = await import('@/engine/t0ast/T0astEngine');
    const { T0astKeyEngine } = await import('@/engine/t0ast/T0astKeyEngine');
    return {
      keyEngine: () => T0astKeyEngine.getInstance(),
      getEngine: () => T0astEngine.hasInstance() ? getWorkletPort(T0astEngine.getInstance()) : null,
      prepare: () => { T0astEngine.getInstance().ensureModule().catch((err) => console.error('[T0astEngine] template', err)); },
    };
  },
  AxsWasmSynth: async () => {
    const { AxsEngine } = await import('@/engine/axs/AxsEngine');
    return {
      getEngine: () => AxsEngine.hasInstance() ? getWorkletPort(AxsEngine.getInstance()) : null,
      prepare: () => { AxsEngine.getInstance().ensureModule().catch((err) => console.error('[AxsEngine] template', err)); },
    };
  },
  BeRoTrackerWasmSynth: async () => {
    const { BeRoTrackerEngine } = await import('@/engine/berotracker/BeRoTrackerEngine');
    const { BeRoTrackerKeyEngine } = await import('@/engine/berotracker/BeRoTrackerKeyEngine');
    return {
      keyEngine: () => BeRoTrackerKeyEngine.getInstance(),
      getEngine: () => BeRoTrackerEngine.hasInstance() ? getWorkletPort(BeRoTrackerEngine.getInstance()) : null,
      prepare: () => { BeRoTrackerEngine.getInstance().ensureModule().catch((err) => console.error('[BeRoTrackerEngine] template', err)); },
    };
  },
  RonKlarenWasmSynth: async () => {
    const { RonKlarenEngine } = await import('@/engine/ronklaren/RonKlarenEngine');
    return {
      getEngine: () => RonKlarenEngine.hasInstance() ? getWorkletPort(RonKlarenEngine.getInstance()) : null,
      prepare: () => { RonKlarenEngine.getInstance().ensureModule().catch((err) => console.error('[RonKlarenEngine] template', err)); },
    };
  },
  SoundFactory2WasmSynth: async () => {
    const { SoundFactory2Engine } = await import('@/engine/soundfactory/SoundFactory2Engine');
    return { getEngine: () => SoundFactory2Engine.hasInstance() ? getWorkletPort(SoundFactory2Engine.getInstance()) : null };
  },
  OktalyzerWasmSynth: async () => {
    const { OktalyzerEngine } = await import('@/engine/oktalyzer/OktalyzerEngine');
    return { getEngine: () => OktalyzerEngine.hasInstance() ? getWorkletPort(OktalyzerEngine.getInstance()) : null };
  },
  FredReplayerWasmSynth2: async () => {
    const { FredReplayerEngine } = await import('@/engine/fred-replayer/FredReplayerEngine');
    return { getEngine: () => FredReplayerEngine.hasInstance() ? getWorkletPort(FredReplayerEngine.getInstance()) : null };
  },
  GmcWasmSynth: async () => {
    const { GmcEngine } = await import('@/engine/gmc/GmcEngine');
    return { getEngine: () => GmcEngine.hasInstance() ? getWorkletPort(GmcEngine.getInstance()) : null };
  },
  SoundFxWasmSynth: async () => {
    const { SoundFxEngine } = await import('@/engine/soundfx/SoundFxEngine');
    return { getEngine: () => SoundFxEngine.hasInstance() ? getWorkletPort(SoundFxEngine.getInstance()) : null };
  },
  VoodooWasmSynth: async () => {
    const { VoodooEngine } = await import('@/engine/voodoo/VoodooEngine');
    return {
      getEngine: () => VoodooEngine.hasInstance() ? getWorkletPort(VoodooEngine.getInstance()) : null,
      prepare: () => { VoodooEngine.getInstance().ensureModule().catch((err) => console.error('[VoodooEngine] template', err)); },
    };
  },
  BuzWasmSynth: async () => {
    const { BuzEngine } = await import('@/engine/buz/BuzEngine');
    return {
      getEngine: () => BuzEngine.hasInstance() ? getWorkletPort(BuzEngine.getInstance()) : null,
      prepare: () => { BuzEngine.getInstance().ensureModule().catch((err) => console.error('[BuzEngine] template', err)); },
    };
  },
  ArtOfNoiseSynth: async () => {
    const { ArtOfNoiseEngine } = await import('@/engine/artofnoise/ArtOfNoiseEngine');
    return { getEngine: () => ArtOfNoiseEngine.hasInstance() ? getWorkletPort(ArtOfNoiseEngine.getInstance()) : null };
  },
  MusicAssemblerSynth: async () => {
    const { MaEngine } = await import('@/engine/ma/MaEngine');
    const { MaKeyEngine } = await import('@/engine/ma/MaKeyEngine');
    return {
      keyEngine: () => MaKeyEngine.getInstance(),
      getEngine: () => MaEngine.hasInstance() ? getWorkletPort(MaEngine.getInstance()) : null,
    };
  },
  BenDaglishSynth: async () => {
    const { BdEngine } = await import('@/engine/bd/BdEngine');
    return { getEngine: () => BdEngine.hasInstance() ? getWorkletPort(BdEngine.getInstance()) : null };
  },
};

// Helper: engines store workletNode privately, but we need the port.
// All engines follow the pattern: this.workletNode?.port
// We access it via the engine's output node (connected to workletNode)
function getWorkletPort(engine: unknown): { workletPort: MessagePort | null } {
  // All engines have a private workletNode. Access via any public path or reflection.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const e = engine as any;
  const node = e.workletNode as AudioWorkletNode | null;
  return { workletPort: node?.port ?? null };
}

export const WasmParamEditorWrapper: React.FC<WasmParamEditorWrapperProps> = ({
  synthType,
  instrumentCount: propCount,
  instrumentNames,
  instrument,
  onChange,
}) => {
  const descriptor = WASM_FORMAT_DESCRIPTORS[synthType];
  const [paramCache, setParamCache] = useState<Map<string, number>>(new Map());
  const [instrumentCount, setInstrumentCount] = useState(propCount ?? 0);
  const accessorRef = useRef<EngineAccessor | null>(null);
  const listenerRef = useRef<((ev: MessageEvent) => void) | null>(null);

  // Load engine accessor
  useEffect(() => {
    const loader = ENGINE_MAP[synthType];
    if (!loader) return;
    let cancelled = false;
    loader().then(acc => {
      if (!cancelled) accessorRef.current = acc;
    });
    return () => { cancelled = true; };
  }, [synthType]);

  // Listen for param value responses
  useEffect(() => {
    const check = () => {
      if (!propCount) accessorRef.current?.prepare?.();
      const eng = accessorRef.current?.getEngine();
      if (!eng?.workletPort) return;

      if (listenerRef.current) {
        eng.workletPort.removeEventListener('message', listenerRef.current);
      }

      const handler = (ev: MessageEvent) => {
        const data = ev.data;
        if (data.type === 'instrumentParamValue') {
          setParamCache(prev => {
            const next = new Map(prev);
            next.set(`${data.inst}:${data.param}`, data.value);
            return next;
          });
        }
        if (data.type === 'instrumentCount') {
          setInstrumentCount(data.count);
        }
      };
      listenerRef.current = handler;
      eng.workletPort.addEventListener('message', handler);
      // The count may have been posted before this listener: ask again (worklets without it ignore it).
      eng.workletPort.postMessage({ type: 'getInstrumentCount' });
    };

    // Retry a few times since engine may not be ready yet
    check();
    const t1 = setTimeout(check, 500);
    const t2 = setTimeout(check, 2000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [synthType, propCount]);

  const getParam = useCallback((inst: number, param: string): number | undefined => {
    return paramCache.get(`${inst}:${param}`);
  }, [paramCache]);

  const setParam = useCallback((inst: number, param: string, value: number) => {
    const eng = accessorRef.current?.getEngine();
    if (!eng?.workletPort) return;
    eng.workletPort.postMessage({ type: 'setInstrumentParam', instrument: inst, param, value });
    accessorRef.current?.keyEngine?.().setInstrumentParam(inst, param, value);
    // Optimistic update
    setParamCache(prev => {
      const next = new Map(prev);
      next.set(`${inst}:${param}`, value);
      return next;
    });
  }, []);

  const requestAllParams = useCallback((inst: number) => {
    const eng = accessorRef.current?.getEngine();
    if (!eng?.workletPort || !descriptor) return;
    for (const p of descriptor.params) {
      eng.workletPort.postMessage({ type: 'getInstrumentParam', inst, param: p.key });
    }
  }, [descriptor]);

  // A bank preset carries the replayer's own keys in instrument.parameters: with no song in the engine
  // the editor reads and writes those (the store), and the format's keyboard voice applies them on a key.
  const storeParams = instrument?.parameters as Record<string, unknown> | undefined;
  const ownsParams = !!onChange && !!descriptor && !!storeParams
    && descriptor.params.some((p) => typeof storeParams[p.key] === 'number');
  const getStoreParam = useCallback((_inst: number, param: string): number | undefined => {
    const v = storeParams?.[param];
    return typeof v === 'number' ? v : undefined;
  }, [storeParams]);
  const setStoreParam = useCallback((_inst: number, param: string, value: number) => {
    onChange?.({ parameters: { ...storeParams, [param]: value } });
  }, [onChange, storeParams]);

  if (!descriptor) {
    return <div className="p-4 text-text-muted text-sm">No editor available for {synthType}</div>;
  }

  if (descriptor.params.length === 0) {
    return (
      <div className="p-4 text-text-muted text-sm">
        {descriptor.name} — playback-only format (no editable instrument parameters)
      </div>
    );
  }

  return (
    <WasmParamEditor
      descriptor={descriptor}
      instrumentCount={ownsParams ? 1 : instrumentCount}
      getParam={ownsParams ? getStoreParam : getParam}
      setParam={ownsParams ? setStoreParam : setParam}
      requestAllParams={ownsParams ? noRequest : requestAllParams}
      instrumentNames={ownsParams ? [instrument?.name ?? ''] : instrumentNames}
    />
  );
};
