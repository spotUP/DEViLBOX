/**
 * InstrumentEffectsPanel - Inline visual effects chain for the studio canvas view.
 *
 * Shows each effect as a visual pedal enclosure with knobs and oscilloscopes,
 * matching the style of the Master Effects modal. Supports add, remove, toggle,
 * wet/dry, and inline parameter editing.
 */

import { useState, useCallback, useImperativeHandle, forwardRef, useRef, useEffect } from 'react';
import type { EffectConfig } from '@typedefs/instrument';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { Plus, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { VisualEffectEditorWrapper } from './VisualEffectEditors';
import type { AvailableEffect } from '@constants/unifiedEffects';
import { EffectBrowserModal } from './EffectBrowser';
import { buildEffectConfigFromAvailable } from '@/lib/effects/buildEffectConfigFromAvailable';

interface InstrumentEffectsPanelProps {
  instrumentId: number;
  instrumentName: string;
  effects: EffectConfig[];
  hideHeader?: boolean;
}

export interface InstrumentEffectsPanelHandle {
  toggleBrowser: () => void;
}

export const InstrumentEffectsPanel = forwardRef<InstrumentEffectsPanelHandle, InstrumentEffectsPanelProps>(({
  instrumentId,
  instrumentName,
  effects,
  hideHeader = false,
}, ref) => {
  const [showBrowser, setShowBrowser] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Keep effects ref in sync to avoid stale closures in callbacks (critical for smooth knobs)
  const effectsRef = useRef(effects);
  useEffect(() => {
    effectsRef.current = effects;
  }, [effects]);

  useImperativeHandle(ref, () => ({
    toggleBrowser: () => setShowBrowser(prev => !prev),
  }), []);


  const addEffectConfig = useInstrumentStore((s) => s.addEffectConfig);
  const removeEffect = useInstrumentStore((s) => s.removeEffect);
  const updateEffect = useInstrumentStore((s) => s.updateEffect);

  const handleAddEffect = useCallback((availableEffect: AvailableEffect) => {
    addEffectConfig(instrumentId, buildEffectConfigFromAvailable(availableEffect));
  }, [instrumentId, addEffectConfig]);

  const handleToggle = useCallback((effectId: string) => {
    const effect = effectsRef.current.find(fx => fx.id === effectId);
    if (effect) {
      updateEffect(instrumentId, effectId, { enabled: !effect.enabled });
    }
  }, [instrumentId, updateEffect]);

  const handleRemove = useCallback((effectId: string) => {
    removeEffect(instrumentId, effectId);
  }, [instrumentId, removeEffect]);

  // Send only the changed keys: the store merges them over its own state, so a
  // stale copy here cannot overwrite keys another call set in the same frame.
  const handleUpdateParameters = useCallback((effectId: string, params: Record<string, number | string>) => {
    updateEffect(instrumentId, effectId, { parameters: params });
  }, [instrumentId, updateEffect]);

  const handleUpdateParameter = useCallback((effectId: string, key: string, value: number | string) => {
    handleUpdateParameters(effectId, { [key]: value });
  }, [handleUpdateParameters]);

  const handleUpdateWet = useCallback((effectId: string, wet: number) => {
    updateEffect(instrumentId, effectId, { wet });
  }, [instrumentId, updateEffect]);

  return (
    <div ref={rootRef} className="flex flex-col h-full min-h-0 bg-dark-bg">
      {/* Header */}
      {!hideHeader && (
        <div className="flex items-center justify-between px-3 py-2 bg-dark-bgSecondary border-b border-dark-border shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-mono text-text-muted truncate">{instrumentName}</span>
            <span data-ui="badge" className="text-[10px] text-text-muted px-1.5 py-0.5 bg-dark-bg rounded">
              {effects.length} FX
            </span>
          </div>
          <Button variant="ghost" size="sm"
            onClick={() => setShowBrowser(!showBrowser)}
            className="flex items-center gap-1 px-2 py-1 text-[10px] font-bold uppercase rounded
                     bg-accent-primary/10 text-accent-primary hover:bg-accent-primary/20 transition-colors"
          >
            <Plus size={11} />
            Add
          </Button>
        </div>
      )}

      <EffectBrowserModal
        isOpen={showBrowser}
        onClose={() => setShowBrowser(false)}
        onSelect={handleAddEffect}
        targetLabel={`Instrument: ${instrumentName}`}
        anchor={rootRef.current}
      />

      {/* hideHeader drops the header Add button; without this the empty-state button was the only add path, so a chain stopped at one effect.
          Above the chain and outside its scroller: at the bottom it was off screen in a short window (owner 2026-12-29). */}
      {hideHeader && effects.length > 0 && (
        <div className="px-3 pt-3 shrink-0">
          <Button variant="ghost" size="sm" fullWidth icon={<Plus size={12} />} onClick={() => setShowBrowser(true)}>
            Add Effect
          </Button>
        </div>
      )}
      {/* Effects Chain — visual pedal enclosures */}
      <div data-fx-chain className="flex-1 min-h-0 overflow-y-auto scrollbar-modern p-3 space-y-3">
        {effects.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-text-muted">
            <div className="text-xs mb-2">No effects on this instrument</div>
            <Button variant="default" size="sm"
              onClick={() => setShowBrowser(true)}
              className="px-3 py-1.5 text-xs rounded border border-dashed border-dark-border
                       hover:border-accent-primary hover:text-accent-primary transition-colors"
            >
              + Add Effect
            </Button>
          </div>
        ) : (
          effects.map((effect) => {
            return (
              <div key={effect.id} className="relative group">
                {/* Card buttons in their own row above the pedal, so they never cover its title */}
                <div data-fx-card-bar className="flex justify-end gap-1 mb-1">
                {/* Toggle button */}
                <Button variant="default" size="sm"
                  onClick={() => handleToggle(effect.id)}
                  className={`shrink-0 p-1 rounded-lg
                           hover:bg-dark-bgHover ${effect.enabled ? 'text-accent-success' : 'text-text-muted'}`}
                  aria-pressed={effect.enabled}
                  title={effect.enabled ? 'Disable' : 'Enable'}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M18.36 6.64a9 9 0 1 1-12.73 0" />
                    <line x1="12" y1="2" x2="12" y2="12" />
                  </svg>
                </Button>
                {/* Remove button */}
                <Button variant="default" size="sm"
                  onClick={() => handleRemove(effect.id)}
                  className="shrink-0 p-1 rounded-lg
                           hover:bg-dark-bgHover text-accent-error"
                  
                  title="Remove effect"
                >
                  <X size={14} />
                </Button>
                </div>

                {/* Visual Effect Editor (full pedal enclosure with knobs) */}
                <div style={{ opacity: effect.enabled ? 1 : 0.45, transition: 'opacity 0.2s' }}>
                  <VisualEffectEditorWrapper
                    effect={effect}
                    onUpdateParameter={(key, value) => handleUpdateParameter(effect.id, key, value)}
                    onUpdateParameters={(params) => handleUpdateParameters(effect.id, params)}
                    onUpdateWet={(wet) => handleUpdateWet(effect.id, wet)}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>

    </div>
  );
});
InstrumentEffectsPanel.displayName = 'InstrumentEffectsPanel';
