import React, { useState, useEffect, useRef, useCallback } from 'react';
import { getToneEngine } from '@engine/ToneEngine';
import { WAMSynth } from '@engine/wam/WAMSynth';
import { wakeMaster } from '@engine/audio/masterIdle';
import { Globe, RefreshCw, AlertCircle, Sliders, ChevronDown } from 'lucide-react';
import { CustomSelect } from '@components/common/CustomSelect';
import type { InstrumentConfig, WAMConfig } from '@typedefs/instrument';
import { WAM_SYNTH_PLUGINS, WAM_SYNTH_URLS, type WAMPluginEntry } from '@constants/wamPlugins';
import { pluginAddress } from '@engine/wam/pluginAddress';
import { usePluginPermissionStore } from '@stores/usePluginPermissionStore';
import { PluginPermissionNotice } from '@components/plugins/PluginPermissionNotice';
import { usePluginLoadState } from '@components/plugins/usePluginLoadState';
import { Knob } from '@components/controls/Knob';

import { Button } from '../../ui/Button';
interface WAMControlsProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

interface WAMParamInfo {
  label?: string;
  minValue?: number;
  maxValue?: number;
  defaultValue?: number;
}

export const WAMControls: React.FC<WAMControlsProps> = ({
  instrument,
  onChange,
}) => {
  const [url, setUrl] = useState(instrument.wam?.moduleUrl || '');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallbackParams, setFallbackParams] = useState<Record<string, WAMParamInfo> | null>(null);
  const [paramValues, setParamValues] = useState<Record<string, number>>({});
  const [hasNativeGui, setHasNativeGui] = useState(false);
  const [pluginWarning, setPluginWarning] = useState<string | null>(null);
  const guiContainerRef = useRef<HTMLDivElement>(null);
  const engine = getToneEngine();
  // What the person typed into the address field. The field starts with the song's address, which nobody typed.
  const typedUrl = useRef<string | null>(null);
  // A named plugin (OB-Xd...) has its address in our list, whatever the song says.
  const pluginUrl = WAM_SYNTH_URLS[instrument.synthType] ?? instrument.wam?.moduleUrl ?? '';
  const { state: loadState } = usePluginLoadState(pluginUrl);
  const blocked = pluginUrl !== '' && loadState !== 'load';

  // Handle parameter change from fallback sliders
  const handleParamChange = useCallback((id: string, value: number) => {
    setParamValues(prev => ({ ...prev, [id]: value }));
    const synth = engine.getInstrument(instrument.id, instrument, -1);
    if (synth instanceof WAMSynth) {
      synth.setParameter(id, value);
    }
    onChange({
      wam: { ...instrument.wam, parameterValues: { ...instrument.wam?.parameterValues, [id]: value } } as WAMConfig,
    });
  }, [engine, instrument, onChange]);

  // Load and mount WAM GUI
  useEffect(() => {
    let isMounted = true;
    let currentGui: HTMLElement | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const mountGui = async () => {
      if (!guiContainerRef.current) return;

      // Clear existing GUI
      guiContainerRef.current.innerHTML = '';
      setFallbackParams(null);
      setHasNativeGui(false);
      setPluginWarning(null);

      if (!pluginUrl) {
        console.log('[WAMControls] No URL provided yet');
        return;
      }
      setError(null);
      if (blocked) return;

      try {
        console.log(`[WAMControls] Attempting to mount GUI for ${pluginUrl}`);
        setIsLoading(true);
        setError(null);

        // Ensure the instrument exists in the engine
        const synth = engine.getInstrument(instrument.id, instrument, -1);

        if (!(synth instanceof WAMSynth)) {
          const errorMsg = `Instrument ${instrument.id} is not a WAMSynth (got ${synth?.constructor.name})`;
          console.warn('[WAMControls]', errorMsg);
          setError(errorMsg);
          return;
        }

        console.log('[WAMControls] Waiting for WAM initialization...');
        await synth.ensureInitialized();

        if (!isMounted) return;

        // Skip createGui() for plugins that declare "no GUI" in their descriptor
        const desc = synth.descriptor;
        const declaredNoGui = desc && /no gui/i.test(String(desc.name || ''));

        console.log('[WAMControls] Creating native GUI...');
        const gui = declaredNoGui ? null : await synth.createGui();
        if (gui && isMounted && guiContainerRef.current) {
          console.log('[WAMControls] GUI created, mounting to DOM');
          currentGui = gui;
          setHasNativeGui(true);
          guiContainerRef.current.appendChild(gui);

          // Auto-scale plugin GUI to fill available container space.
          // Re-measures on each attempt since WAM GUIs (shadow DOM, WASM) may
          // load progressively and change size.
          let guiNaturalW = 0, guiNaturalH = 0;
          const scaleToFit = () => {
            const container = guiContainerRef.current;
            if (!container || !gui) return;
            // Reset transform to measure natural size
            gui.style.transform = '';
            gui.style.position = '';
            gui.style.left = '';
            gui.style.top = '';
            // Capture natural dimensions (re-measure each time for progressively-loading plugins)
            const w = gui.offsetWidth || gui.scrollWidth || gui.clientWidth;
            const h = gui.offsetHeight || gui.scrollHeight || gui.clientHeight;
            if (!w || !h) return; // Not rendered yet, retry later
            guiNaturalW = w;
            guiNaturalH = h;
            const cw = container.clientWidth;
            const ch = container.clientHeight;
            if (!cw || !ch) return;
            // Scale to fill container (both up and down), maintaining aspect ratio
            const scale = Math.min(cw / guiNaturalW, ch / guiNaturalH);
            const scaledW = guiNaturalW * scale;
            const scaledH = guiNaturalH * scale;
            gui.style.position = 'absolute';
            gui.style.transformOrigin = 'top left';
            gui.style.transform = `scale(${scale})`;
            gui.style.left = `${(cw - scaledW) / 2}px`;
            gui.style.top = `${(ch - scaledH) / 2}px`;
          };
          resizeObserver = new ResizeObserver(scaleToFit);
          resizeObserver.observe(guiContainerRef.current);
          requestAnimationFrame(scaleToFit);
          setTimeout(scaleToFit, 300);
          setTimeout(scaleToFit, 800);
          setTimeout(scaleToFit, 1500);

          // Info banner for effects plugins
          if (synth.pluginType === 'effect') {
            setPluginWarning(
              `"${synth.descriptor?.name || 'This plugin'}" is an audio effect. ` +
              `A built-in tone generator feeds audio through it so you can play it from the keyboard.`
            );
          }
        } else if (isMounted) {
          console.warn('[WAMControls] Plugin did not provide a usable GUI, trying parameter discovery');
          // No native GUI — try parameter discovery for fallback UI
          try {
            const params = await synth.getParameters() as Record<string, WAMParamInfo>;
            if (params && Object.keys(params).length > 0 && isMounted) {
              setFallbackParams(params);
              const initialValues: Record<string, number> = {};
              Object.entries(params).forEach(([id, info]) => {
                initialValues[id] = instrument.wam?.parameterValues?.[id] ?? info.defaultValue ?? info.minValue ?? 0;
              });
              setParamValues(initialValues);
            } else if (isMounted && guiContainerRef.current) {
              const pluginName = synth.descriptor?.name || 'This plugin';
              guiContainerRef.current.innerHTML =
                `<div class="text-text-muted text-sm p-6 text-center">` +
                `<p class="font-semibold mb-2">${pluginName}</p>` +
                `<p class="text-xs italic">This plugin does not provide a GUI or discoverable parameters.<br/>` +
                `It can still be played from the keyboard.</p></div>`;
            }
          } catch (paramErr) {
            console.warn('[WAMControls] Parameter discovery failed:', paramErr);
            if (isMounted && guiContainerRef.current) {
              guiContainerRef.current.innerHTML =
                '<div class="text-text-muted text-xs p-4 italic">Plugin does not provide a native GUI</div>';
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[WAMControls] Failed to load GUI:', err);
        if (isMounted) setError(msg);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    mountGui();

    return () => {
      isMounted = false;
      resizeObserver?.disconnect();
      if (currentGui && currentGui.parentElement) {
        currentGui.parentElement.removeChild(currentGui);
      }
    };
  }, [instrument.id, pluginUrl, engine, blocked]);

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = url.trim();
    if (!trimmedUrl) return;
    const address = pluginAddress(trimmedUrl);
    if (address.kind === 'refused') { setError(address.reason); return; }
    setError(null);
    const permissions = usePluginPermissionStore.getState();
    // Typing an address and pressing Load is the permission. The song's own address in the field is not.
    if (typedUrl.current === url) permissions.allow(trimmedUrl);
    else permissions.decide(trimmedUrl);

    onChange({
      wam: {
        ...instrument.wam,
        moduleUrl: trimmedUrl,
        pluginState: null, // Reset state on URL change
        parameterValues: undefined,
      } as WAMConfig
    });

    // Force engine to recreate the synth
    engine.invalidateInstrument(instrument.id);
  };

  const loadPlugin = useCallback((chosenUrl: string) => {
    setUrl(chosenUrl);
    typedUrl.current = null;
    usePluginPermissionStore.getState().request(chosenUrl);
    onChange({
      wam: {
        ...instrument.wam,
        moduleUrl: chosenUrl,
        pluginState: null,
        parameterValues: undefined,
      } as WAMConfig
    });
    engine.invalidateInstrument(instrument.id);
  }, [instrument, onChange, engine]);

  const handlePluginSelect = useCallback((selectedUrl: string) => {
    if (!selectedUrl) return;
    loadPlugin(selectedUrl);
  }, [loadPlugin]);

  // Named WAM synths skip the dropdown — they have a preconfigured URL
  const isNamedWAM = ['WAMOBXd', 'WAMSynth101', 'WAMTinySynth', 'WAMFaustFlute'].includes(instrument.synthType);

  // Group plugins by type for the dropdown (synths only — effects now live in the effect browser)
  const groupedPlugins = WAM_SYNTH_PLUGINS
    .filter(p => p.type === 'instrument')
    .reduce<Record<string, WAMPluginEntry[]>>((acc, p) => {
      const groupKey = 'Synthesizers';
      if (!acc[groupKey]) acc[groupKey] = [];
      acc[groupKey].push(p);
      return acc;
    }, {});

  return (
    <div className="flex flex-col min-h-full bg-dark-bgSecondary p-4 space-y-4">
      {/* Plugin Browser — hidden for named WAM synths which have a preconfigured URL */}
      {!isNamedWAM && (
        <div className="flex flex-col gap-2">
          <label className="text-xs font-bold text-text-muted uppercase tracking-wider flex items-center gap-2">
            <Globe size={14} />
            Web Audio Module
          </label>

          {/* Plugin dropdown (synths only — effects are in the effect browser) */}
          <div className="relative">
            <CustomSelect
              value={instrument.wam?.moduleUrl || ''}
              onChange={handlePluginSelect}
              disabled={isLoading}
              className="w-full bg-dark-bg border border-dark-border rounded px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-primary transition-colors cursor-pointer disabled:opacity-50"
              placeholder="Select a WAM plugin..."
              options={Object.entries(groupedPlugins).map(([group, plugins]) => ({
                label: group,
                options: plugins.map(p => ({
                  value: p.url,
                  label: `${p.name} — ${p.description}`,
                })),
              }))}
            />
          </div>

          {/* Custom URL (collapsible) */}
          <details className="group">
            <summary className="text-[10px] text-text-muted cursor-pointer hover:text-text-secondary select-none flex items-center gap-1">
              <ChevronDown size={10} className="group-open:rotate-180 transition-transform" />
              Custom URL
            </summary>
            <div className="mt-2 space-y-2">
              <form onSubmit={handleUrlSubmit} className="flex gap-2">
                <input
                  type="text"
                  value={url}
                  onChange={(e) => { typedUrl.current = e.target.value; setUrl(e.target.value); }}
                  placeholder="https://example.com/my-wam-plugin/index.js"
                  className="flex-1 bg-dark-bg border border-dark-border rounded px-3 py-1.5 text-sm text-text-primary focus:outline-none focus:border-accent-primary transition-colors"
                />
                <Button variant="primary" size="sm" data-ui="button"
                  type="submit"
                  disabled={isLoading}
                  className="bg-accent-primary hover:bg-accent-primary/90 disabled:opacity-50 text-text-inverse px-4 py-1.5 rounded text-sm transition-all flex items-center gap-2"
                >
                  {isLoading ? <RefreshCw size={14} className="animate-spin" /> : 'LOAD'}
                </Button>
              </form>
              <p className="text-[10px] text-text-muted italic">
                Enter any WAM 2.0 module URL. Browse more at{' '}
                <a href="https://www.webaudiomodules.com/" target="_blank" rel="noreferrer" className="text-accent-primary hover:underline">webaudiomodules.com</a>
              </p>
            </div>
          </details>
        </div>
      )}

      {blocked && (
        <PluginPermissionNotice
          moduleUrl={pluginUrl}
          meanwhile="Until then this instrument is silent. Its settings stay in the song."
        />
      )}

      {/* Error State */}
      {error && (
        <div className="bg-accent-error/10 border border-accent-error/30 rounded-lg p-4 flex items-start gap-3">
          <AlertCircle size={18} className="text-accent-error flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <h4 className="text-sm font-bold text-accent-error uppercase">Loading Error</h4>
            <p className="text-xs text-text-secondary mt-1 select-text cursor-text">{error}</p>
          </div>
        </div>
      )}

      {/* Plugin type info (effects plugin with tone generator) */}
      {pluginWarning && !error && (
        <div className="bg-accent-primary/10 border border-accent-primary/30 rounded-lg px-4 py-2.5 flex items-center gap-3">
          <AlertCircle size={14} className="text-accent-primary flex-shrink-0" />
          <p className="text-xs text-text-secondary">{pluginWarning}</p>
        </div>
      )}

      {/* Loading Overlay */}
      {isLoading && !error && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-dark-bg/20 rounded-xl border border-dark-border border-dashed">
          <RefreshCw size={32} className="text-accent-primary animate-spin" />
          <p className="text-sm text-text-muted font-mono animate-pulse">Initializing Web Audio Module...</p>
        </div>
      )}

      {/* GUI Container — always rendered so the ref stays stable during async WAM loading */}
      <div
        className={`flex-1 flex flex-col min-h-0 ${
          !isLoading && !error && !blocked && pluginUrl && (hasNativeGui || !fallbackParams) ? '' : 'hidden'
        }`}
      >
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-bold text-text-muted uppercase">Plugin Interface</span>
          <Button variant="ghost" size="sm"
            onClick={() => engine.invalidateInstrument(instrument.id)}
            className="text-[10px] text-text-muted hover:text-text-primary flex items-center gap-1"
          >
            <RefreshCw size={10} /> Reload
          </Button>
        </div>
        <div
          ref={guiContainerRef}
          // the plugin's own keys and Play go straight to it, not through ToneEngine
          onPointerDownCapture={wakeMaster}
          onKeyDownCapture={wakeMaster}
          className="flex-1 bg-dark-bg rounded-lg border border-dark-border overflow-x-hidden overflow-y-auto relative min-h-[300px]"
        />
      </div>

      {/* Fallback Parameter UI (when plugin has no native GUI but has discoverable params) */}
      {fallbackParams && !hasNativeGui && !isLoading && !error && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-text-muted uppercase flex items-center gap-1.5">
              <Sliders size={12} />
              Plugin Parameters
            </span>
            <Button variant="ghost" size="sm"
              onClick={() => engine.invalidateInstrument(instrument.id)}
              className="text-[10px] text-text-muted hover:text-text-primary flex items-center gap-1"
            >
              <RefreshCw size={10} /> Reload
            </Button>
          </div>
          <div className="flex-1 overflow-auto space-y-1.5 p-3 bg-dark-bg rounded-lg border border-dark-border">
            {Object.entries(fallbackParams).map(([id, info]) => {
              const min = info.minValue ?? 0;
              const max = info.maxValue ?? 1;
              const step = (max - min) > 10 ? 1 : 0.01;
              const value = paramValues[id] ?? info.defaultValue ?? min;
              return (
                <div key={id} className="flex items-center gap-3">
                  <label className="text-xs text-text-secondary w-32 truncate" title={info.label || id}>
                    {info.label || id}
                  </label>
                  <Knob value={value} min={min} max={max} step={step} onChange={(v) => handleParamChange(id, v)} size="sm" hideValue />
                  <span className="text-[10px] text-text-muted w-12 text-right font-mono">
                    {value.toFixed(2)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Placeholder when no URL */}
      {!pluginUrl && !isLoading && (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center p-8 bg-dark-bg/10 rounded-xl border border-dark-border border-dashed">
          <div className="p-4 rounded-full bg-dark-bgTertiary text-text-muted">
            <Globe size={48} />
          </div>
          <div>
            <h3 className="text-lg font-bold text-text-primary">No WAM Loaded</h3>
            <p className="text-sm text-text-muted max-w-xs mx-auto mt-2">
              Web Audio Modules are external plugins. Enter a URL above to load a synthesizer or effect.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
