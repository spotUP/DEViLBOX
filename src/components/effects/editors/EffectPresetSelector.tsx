import React, { useContext, useState, useRef, useEffect } from 'react';
import { EffectRegistry } from '@engine/registry/EffectRegistry';
import { getDefaultEffectParameters } from '@engine/factories/effectDefaultParameters';
import { getUserPresets, saveUserPreset, deleteUserPreset } from '@lib/effectPresetStorage';
import type { EffectPreset, EffectConfig } from '@typedefs/instrument';
import { ChevronDown, Save, Trash2, X } from 'lucide-react';
import { Button } from '../../ui/Button';
import { BottomSheet } from '@components/ui/BottomSheet';
import { EffectPageBareContext } from '../effectPageChrome';

interface Props {
  effect: EffectConfig;
  onApply?: (params: Record<string, number | string>) => void;
  onUpdateParameter?: (key: string, value: number | string) => void;
}

/** The list's frame: a menu under the button, or on the phone a sheet with finger-high rows. */
const PresetShell: React.FC<{ phone: boolean; onClose: () => void; children: React.ReactNode }> = ({ phone, onClose, children }) => (phone ? (
  <BottomSheet isOpen onClose={onClose} title="Presets" snapPoints={[0.6]}>
    <div data-effect-preset-list="" className="[&_button]:min-h-[44px] [&_button]:!justify-start [&_button]:!text-[13px] [&_input]:h-11 [&_input]:!text-[13px]">{children}</div>
  </BottomSheet>
) : (
  <div className="absolute top-full left-0 mt-1 w-52 bg-dark-bgSecondary border border-dark-border rounded-lg shadow-xl z-50 overflow-hidden max-h-[60vh] overflow-y-auto">{children}</div>
));

export const EffectPresetSelector: React.FC<Props> = ({ effect, onApply, onUpdateParameter }) => {
  const [open, setOpen] = useState(false);
  const [showSave, setShowSave] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [userPresets, setUserPresets] = useState<EffectPreset[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  // The phone's effect page: a 44 px button in its top row, and the list as a sheet that fits the screen.
  const phone = useContext(EffectPageBareContext);
  const effectType = effect.type ?? '';

  const factoryPresets = EffectRegistry.getPresets(effectType);

  // Refresh user presets when opening
  useEffect(() => {
    if (open) setUserPresets(getUserPresets(effectType));
  }, [open, effectType]);

  // Detect which preset matches current parameters
  const activePresetName = React.useMemo(() => {
    const params = effect.parameters;
    const allPresets = [...factoryPresets, ...userPresets];
    for (const p of allPresets) {
      const match = Object.entries(p.params).every(([key, val]) => {
        const cur = params[key];
        if (cur === undefined) return false;
        // Compare with tolerance for floating point
        return typeof val === 'number' && typeof cur === 'number'
          ? Math.abs(val - Number(cur)) < 0.001
          : val === cur;
      });
      if (match) return p.name;
    }
    return null;
  }, [effect.parameters, factoryPresets, userPresets]);

  // Close on click outside
  useEffect(() => {
    // The phone's list is a sheet with its own way out; it is not inside `ref`.
    if (!open || phone) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setShowSave(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open, phone]);

  const hasPresets = factoryPresets.length > 0 || userPresets.length > 0;

  const applyPreset = (params: Record<string, number | string>) => {
    // Merge preset over defaults so all params are reset — prevents stale values
    // from a previously applied preset leaking through (e.g. scFilterType: 'highpass'
    // persisting when switching to a preset that doesn't specify it)
    const defaults = getDefaultEffectParameters(effectType); // registry, else the EffectFactory defaults
    const merged = { ...defaults, ...params };
    if (onApply) {
      onApply(merged);
    } else if (onUpdateParameter) {
      for (const [key, value] of Object.entries(merged)) {
        onUpdateParameter(key, value);
      }
    }
  };

  const handleSave = () => {
    if (!saveName.trim()) return;
    saveUserPreset(effectType, { name: saveName.trim(), params: { ...effect.parameters } });
    setUserPresets(getUserPresets(effectType));
    setSaveName('');
    setShowSave(false);
  };

  const handleDelete = (name: string) => {
    deleteUserPreset(effectType, name);
    setUserPresets(getUserPresets(effectType));
  };

  return (
    <div ref={ref} className={phone ? 'relative flex flex-1 min-w-0' : 'relative inline-block'}>
      {phone ? (
        <Button variant="default" size="sm" data-effect-preset-toggle=""
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-haspopup="dialog"
          title="Presets of this effect"
          className="h-11 min-w-0 flex-1 !justify-start gap-1.5 !px-2.5 text-[11px] font-normal"
        >
          <span className="text-text-muted shrink-0">Preset</span>
          <span className="truncate flex-1 text-left">{activePresetName ?? 'None'}</span>
          <ChevronDown size={12} className="shrink-0 text-text-muted" />
        </Button>
      ) : (
      <Button variant="default" size="sm"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={`px-2 text-[9px] ${activePresetName || open ? 'btn-selected' : ''}`}
      >
        {activePresetName ?? 'Presets'} ▾
      </Button>
      )}
      {open && (
        <PresetShell phone={phone} onClose={() => { setOpen(false); setShowSave(false); }}>
          {/* Factory Presets */}
          {factoryPresets.length > 0 && (
            <>
              <div className="px-3 py-1.5 text-[8px] text-text-muted font-bold uppercase tracking-wider bg-dark-bgTertiary">
                Factory
              </div>
              {factoryPresets.map(p => (
                <Button variant="default" size="sm" key={p.name} onClick={() => { applyPreset(p.params); setOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 text-[11px] transition-colors ${
                    p.name === activePresetName ? 'text-accent-primary bg-accent-primary/10 font-bold' : 'text-text-primary hover:bg-dark-bgHover'
                  }`}>
                  {p.name === activePresetName ? `● ${p.name}` : p.name}
                </Button>
              ))}
            </>
          )}
          {/* User Presets */}
          {userPresets.length > 0 && (
            <>
              <div className="px-3 py-1.5 text-[8px] text-text-muted font-bold uppercase tracking-wider bg-dark-bgTertiary border-t border-dark-border">
                User
              </div>
              {userPresets.map(p => (
                <div key={p.name} className="flex items-center hover:bg-dark-bgHover group">
                  <Button variant="ghost" size="sm" onClick={() => { applyPreset(p.params); setOpen(false); }}
                    className={`flex-1 text-left px-3 py-1.5 text-[11px] ${
                      p.name === activePresetName ? 'text-accent-primary font-bold' : 'text-text-primary'
                    }`}>
                    {p.name === activePresetName ? `● ${p.name}` : p.name}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => handleDelete(p.name)}
                    className="px-2 text-text-muted hover:text-accent-error">
                    <Trash2 size={10} />
                  </Button>
                </div>
              ))}
            </>
          )}
          {/* Save Current */}
          <div className="border-t border-dark-border">
            {showSave ? (
              <div className="p-2 flex gap-1">
                <input value={saveName} onChange={e => setSaveName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleSave()}
                  placeholder="Preset name" autoFocus
                  className="flex-1 bg-dark-bg border border-dark-border rounded px-2 py-1 text-[10px] text-text-primary" />
                <Button variant="ghost" size="sm" onClick={handleSave} className="px-2 py-1 bg-accent-primary/20 text-accent-primary rounded text-[10px]">
                  <Save size={10} />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setShowSave(false)} className="px-1 text-text-muted">
                  <X size={10} />
                </Button>
              </div>
            ) : (
              <Button variant="default" size="sm" onClick={() => setShowSave(true)}
                className="w-full text-left px-3 py-1.5 text-[10px] text-accent-primary hover:bg-dark-bgHover transition-colors flex items-center gap-1">
                <Save size={10} /> Save Current
              </Button>
            )}
          </div>
          {/* No presets message */}
          {!hasPresets && !showSave && (
            <div className="px-3 py-3 text-[10px] text-text-muted text-center">
              No presets yet — save your first!
            </div>
          )}
        </PresetShell>
      )}
    </div>
  );
};
