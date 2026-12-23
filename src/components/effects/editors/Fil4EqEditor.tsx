/**
 * Fil4EqEditor — visual effect editor for a Fil4EQ effect, on any chain.
 * Fil4EqPanel owns the presets, the frequency curve with its live spectrum and
 * the band controls. The live Fil4EqEffect nodes are retrieved directly
 * via ToneEngine: an edit is heard at once on the node, and is then written to
 * the effect's stored parameters, which every rebuilt or new node starts from.
 */

import React, { useState, useEffect, useRef } from 'react';
import type { VisualEffectEditorProps } from './shared';
import { Fil4EqPanel } from '../Fil4EqPanel';
import { Fil4EqEffect, type Fil4Params } from '@engine/effects/Fil4EqEffect';
import { getToneEngine } from '@engine/ToneEngine';

export const Fil4EqEditor: React.FC<VisualEffectEditorProps> = ({ effect, onUpdateParameter, onUpdateParameters }) => {
  // Every playing copy (an instrument has one per instance); the panel drives the first.
  const [nodes, setNodes] = useState<readonly Fil4EqEffect[]>([]);

  // The nodes are created during an asynchronous chain rebuild, and a
  // rebuild can replace them. Keep resolving while mounted: a 1 s cap left the card
  // on "Initialising EQ" for good when a chain of WASM EQs took longer to build
  // (owner test 2026-12-16). Returning the same list does not re-render.
  useEffect(() => {
    const resolve = () => {
      const live = getToneEngine().getEffectNodes(effect.id).filter((n) => n instanceof Fil4EqEffect);
      setNodes((held) => {
        if (live.length === 0 || (live.length === held.length && live.every((n) => held.includes(n)))) return held;
        // A copy already edited stays first: a new one starts flat and must take its curve, not give it.
        return [...held.filter((n) => live.includes(n)), ...live.filter((n) => !held.includes(n))];
      });
    };
    resolve();
    const interval = setInterval(resolve, 250);
    return () => clearInterval(interval);
  }, [effect.id]);

  useEffect(() => {
    const [lead, ...copies] = nodes;
    if (copies.length === 0) return;
    const mirror = (params: Fil4Params) => copies.forEach((c) => c.setParams(params));
    mirror(lead.getParams());
    lead.on('params', mirror);
    return () => { lead.off('params', mirror); };
  }, [nodes]);

  const store = useRef<(bands: Record<string, number>) => void>(() => {});
  useEffect(() => {
    store.current = (bands) => {
      if (onUpdateParameters) onUpdateParameters(bands);
      else for (const [key, value] of Object.entries(bands)) onUpdateParameter(key, value);
    };
  }, [onUpdateParameter, onUpdateParameters]);
  const lead = nodes[0];
  useEffect(() => {
    if (!lead) return;
    const onEdit = (bands: Record<string, number>) => store.current(bands);
    lead.on('edit', onEdit);
    return () => { lead.off('edit', onEdit); };
  }, [lead]);

  if (nodes.length === 0) {
    return (
      <div className="flex items-center justify-center py-8 text-text-muted text-xs font-mono">
        Initialising EQ…
      </div>
    );
  }

  return <Fil4EqPanel effect={nodes[0]} copies={nodes} />;
};
