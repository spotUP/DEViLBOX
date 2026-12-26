import React from 'react';
import { Loader } from 'lucide-react';
import { Button } from '@components/ui/Button';
import type { BridgeLoad } from './useBridgeSynth';

/** What a plug-in panel shows until its engine runs: one spinner, or why the load failed. */
export const BridgeLoadStatus: React.FC<{ name: string; load: BridgeLoad }> = ({ name, load }) =>
  load.error ? (
    <div role="alert" className="flex flex-col items-center gap-2 p-8 text-sm">
      <span className="text-accent-error">{name} could not be loaded</span>
      <span className="text-text-secondary">{load.error}</span>
      <Button size="sm" onClick={load.retry}>Try Again</Button>
    </div>
  ) : (
    <div role="status" className="flex items-center justify-center gap-2 p-8 text-text-secondary">
      <Loader size={16} className="animate-spin" />
      <span className="text-sm">Loading {name}...</span>
    </div>
  );
