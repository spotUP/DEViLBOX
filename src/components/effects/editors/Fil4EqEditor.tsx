/**
 * Fil4EqEditor — visual effect editor for Fil4EQ master FX slot.
 * Live spectrum (shared EffectSpectrum, like the other EQ cards) above
 * Fil4EqPanel, which owns the presets, frequency curve and band controls. The live Fil4EqEffect node is retrieved directly
 * via ToneEngine so all param writes bypass the generic store path.
 */

import React, { useState, useEffect } from 'react';
import type { VisualEffectEditorProps } from './shared';
import { Fil4EqPanel } from '../Fil4EqPanel';
import { Fil4EqEffect } from '@engine/effects/Fil4EqEffect';
import { getToneEngine } from '@engine/ToneEngine';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { EffectSpectrum } from '../EffectVisualizer';

export const Fil4EqEditor: React.FC<VisualEffectEditorProps> = ({ effect }) => {
  const [node, setNode] = useState<Fil4EqEffect | null>(null);

  const { pre, post } = useEffectAnalyser(effect.id, 'fft');

  // The node is created during the asynchronous master FX chain rebuild, and a
  // rebuild can replace it. Keep resolving while mounted: a 1 s cap left the card
  // on "Initialising EQ" for good when a chain of WASM EQs took longer to build
  // (owner test 2026-12-16). setNode with the same node does not re-render.
  useEffect(() => {
    const resolve = () => {
      const n = getToneEngine().getMasterEffectNode(effect.id);
      if (n instanceof Fil4EqEffect) setNode(n);
    };
    resolve();
    const interval = setInterval(resolve, 250);
    return () => clearInterval(interval);
  }, [effect.id]);

  if (!node) {
    return (
      <div className="flex items-center justify-center py-8 text-text-muted text-xs font-mono">
        Initialising EQ…
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <EffectSpectrum pre={pre} post={post} color="var(--color-accent)" height={60} />
      <Fil4EqPanel effect={node} />
    </div>
  );
};
