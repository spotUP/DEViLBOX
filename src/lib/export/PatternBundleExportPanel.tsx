/**
 * Export dialog body for a pattern library bundle (GF-5): choose library patterns, one file out.
 * The export button of the dialog runs handlerRef, as the other panels do.
 */
import React, { useEffect, useState } from 'react';
import { Toggle } from '@components/controls/Toggle';
import { usePatternLibraryStore } from '@stores/usePatternLibraryStore';

export interface PatternBundleExportPanelProps {
  handlerRef: React.MutableRefObject<(() => Promise<false | void>) | null>;
}

export const PatternBundleExportPanel: React.FC<PatternBundleExportPanelProps> = ({ handlerRef }) => {
  const entries = usePatternLibraryStore((s) => s.entries);
  const loaded = usePatternLibraryStore((s) => s.loaded);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => { if (!usePatternLibraryStore.getState().loaded) void usePatternLibraryStore.getState().load(); }, []);

  useEffect(() => {
    handlerRef.current = async () => {
      if (picked.length === 0) return false;
      usePatternLibraryStore.getState().exportBundle(picked);
    };
    return () => { handlerRef.current = null; };
  }, [handlerRef, picked]);

  return (
    <div className="bg-dark-bgSecondary border border-dark-border rounded-lg p-4 mb-4">
      <h3 className="text-xs font-medium text-text-primary mb-3">Pattern library bundle</h3>
      {loaded && entries.length === 0 ? (
        <div className="text-[11px] text-text-secondary">The pattern library is empty. Save a pattern in the Library panel of the tracker first.</div>
      ) : (
        <>
          <div className="max-h-56 overflow-y-auto rounded border border-dark-border bg-dark-bg">
            {entries.map((e) => (
              <div key={e.id} className="px-2 h-7 flex items-center gap-2 text-[11px] text-text-primary">
                <Toggle label={e.name} hideLabel size="sm" value={picked.includes(e.id)} onChange={(on) => setPicked((p) => (on ? [...p, e.id] : p.filter((x) => x !== e.id)))} />
                <span className="truncate">{e.name}</span>
                <span className="ml-auto flex-shrink-0 text-[10px] text-text-secondary"><span className="font-mono">{e.instruments.length}</span> {e.instruments.length === 1 ? 'instrument' : 'instruments'}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 text-[10px] text-text-secondary">
            One file with <span className="font-mono">{picked.length}</span> {picked.length === 1 ? 'pattern' : 'patterns'} and their instruments. Open or drop it in another browser to add them to its library.
          </div>
        </>
      )}
    </div>
  );
};
