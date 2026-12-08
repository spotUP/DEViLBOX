import React, { useEffect, useRef, useState } from 'react';
import { Download, Search, Upload, X } from 'lucide-react';
import { MASTER_FX_PRESETS, type MasterFxPreset } from '@constants/fxPresets';
import { groupMasterPresets, filterUserPresets } from './masterPresetSearch';
import { Button } from '../ui/Button';
import { notify } from '@stores/useNotificationStore';
import { useMasterFxUserPresetStore } from '@stores/useMasterFxUserPresetStore';
import { downloadBytes } from '@lib/export/Cinter4ModSave';

export interface MasterPresetMenuProps<U extends { name: string }> {
  userPresets: readonly U[];
  onLoadPreset: (preset: MasterFxPreset) => void;
  onLoadUserPreset: (preset: U) => void;
  onDeleteUserPreset: (name: string) => void;
  /** Shows a "No FX" row first when given. */
  onClear?: () => void;
  /** The name of the preset the current chain fingerprint-matches, for highlighting. */
  currentPresetName: string | null;
  /** True when the current chain is empty — highlights the "No FX" row instead. */
  noFxActive: boolean;
  /** Called on Escape when the search box is already empty — the caller closes the menu. */
  onRequestClose: () => void;
  /** Attached to the menu's root element so callers can detect outside clicks. */
  containerRef?: React.RefObject<HTMLDivElement | null>;
  className: string;
  style?: React.CSSProperties;
}

const activeRowClass = 'bg-accent-primary/10 text-accent-primary';

/**
 * The master FX preset list: a search box on top, then user presets, then the
 * factory presets by category. One list for the Master FX dialog and the
 * master effects panel.
 *
 * Stays open across preset selections so the owner can click through presets
 * and listen (2026-09-29 ask); the caller closes it on outside click / Escape
 * via `onRequestClose` and its own click-outside handling.
 */
export function MasterPresetMenu<U extends { name: string }>({
  userPresets, onLoadPreset, onLoadUserPreset, onDeleteUserPreset, onClear,
  currentPresetName, noFxActive, onRequestClose, containerRef, className, style,
}: MasterPresetMenuProps<U>) {
  const [query, setQuery] = useState('');
  const groups = groupMasterPresets(MASTER_FX_PRESETS, query);
  const users = filterUserPresets(userPresets, query);

  // Scrolls the current preset's row into view once, when the menu opens.
  const activeRowRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    activeRowRef.current?.scrollIntoView?.({ block: 'center' });
  }, []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportPresets = () => {
    const text = useMasterFxUserPresetStore.getState().exportPresets();
    downloadBytes(new TextEncoder().encode(text), 'devilbox-master-fx-presets.json');
    notify.success(`Exported ${useMasterFxUserPresetStore.getState().presets.length} presets`);
  };
  const importPresets = async (file: File) => {
    const count = useMasterFxUserPresetStore.getState().importPresets(await file.text());
    if (count === null) notify.error('Not a master FX preset file');
    else notify.success(`Imported ${count} presets`);
  };
  const setActiveRow = (active: boolean) => (active ? (el: HTMLElement | null) => { activeRowRef.current = el; } : undefined);

  return (
    <div ref={containerRef} className={`${className} flex flex-col`} style={style}>
      <div className="p-2 border-b border-dark-border bg-dark-bgSecondary">
        <div className="relative">
          <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            autoFocus
            type="text"
            placeholder="Search presets or effects..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              if (query) setQuery('');
              else onRequestClose();
            }}
            className="w-full pl-7 pr-7 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs placeholder-text-muted focus:outline-none focus:ring-1 focus:ring-accent-primary"
          />
          {query && (
            <Button variant="ghost" size="sm"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
              title="Clear search"
            >
              <X size={12} />
            </Button>
          )}
        </div>
        <div className="flex gap-2 mt-2">
          <Button variant="ghost" size="sm" onClick={exportPresets} title="Save all user presets to a file">
            <Download size={12} /> Export Presets
          </Button>
          <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} title="Load presets from a file">
            <Upload size={12} /> Import Presets
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void importPresets(f);
            }}
          />
        </div>
      </div>

      <div className="overflow-y-auto scrollbar-modern">
        {onClear && !query && (
          <button data-ui="button"
            ref={setActiveRow(noFxActive)}
            onClick={onClear}
            className={`w-full px-3 py-2 text-left text-xs font-mono border-b border-dark-border transition-colors ${
              noFxActive ? activeRowClass : 'text-text-muted hover:bg-dark-bgHover hover:text-text-primary'
            }`}
          >
            No FX
          </button>
        )}

        {users.length > 0 && (
          <>
            <div className="px-3 py-2 text-xs text-text-muted font-medium uppercase tracking-wide bg-dark-bgTertiary sticky top-0">
              User Presets
            </div>
            {users.map((preset) => {
              const active = preset.name === currentPresetName;
              return (
                <div
                  key={preset.name}
                  ref={setActiveRow(active)}
                  className={`flex items-center justify-between px-3 py-2 cursor-pointer group ${active ? activeRowClass : 'hover:bg-dark-bgHover'}`}
                >
                  <span onClick={() => onLoadUserPreset(preset)} className={`text-sm flex-1 ${active ? 'text-accent-primary' : 'text-text-primary'}`}>
                    {preset.name}
                  </span>
                  <Button variant="ghost" size="sm"
                    onClick={(e) => { e.stopPropagation(); onDeleteUserPreset(preset.name); }}
                    className="text-text-muted hover:text-accent-error"
                    title="Delete preset"
                  >
                    <X size={12} />
                  </Button>
                </div>
              );
            })}
            <div className="border-t border-dark-border" />
          </>
        )}

        {groups.map(([category, presets]) => (
          <div key={category}>
            <div className="px-3 py-2 text-xs text-text-muted font-medium uppercase tracking-wide bg-dark-bgTertiary sticky top-0">
              {category}
            </div>
            {presets.map((preset) => {
              const active = preset.name === currentPresetName;
              return (
                <div
                  key={preset.name}
                  ref={setActiveRow(active)}
                  onClick={() => onLoadPreset(preset)}
                  className={`px-3 py-2 cursor-pointer ${active ? activeRowClass : 'hover:bg-dark-bgHover'}`}
                >
                  <div className={`text-sm ${active ? 'text-accent-primary' : 'text-text-primary'}`}>{preset.name}</div>
                  <div className="text-xs text-text-muted">{preset.description}</div>
                </div>
              );
            })}
          </div>
        ))}

        {groups.length === 0 && users.length === 0 && (
          <div className="px-3 py-4 text-center text-xs text-text-muted">No presets match "{query}"</div>
        )}
      </div>
    </div>
  );
}
