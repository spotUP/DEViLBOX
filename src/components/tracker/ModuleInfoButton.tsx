/**
 * ModuleInfoButton — Format badge + info button for non-SID modules.
 * Displayed when a tracker module is loaded and metadata is available.
 */

import React, { useState } from 'react';
import { useTrackerStore , useFormatStore } from '@stores';
import { Info } from 'lucide-react';
import { ModuleInfoModal } from '@components/dialogs/ModuleInfoModal';
import { Button } from '../ui/Button';

export const ModuleInfoButton: React.FC = React.memo(() => {
  const sidMetadata = useFormatStore((s) => s.sidMetadata);
  const songDBInfo = useFormatStore((s) => s.songDBInfo);
  const patterns = useTrackerStore((s) => s.patterns);
  const [showInfo, setShowInfo] = useState(false);

  const importMeta = patterns[0]?.importMetadata;
  const hasMetadata = !!(songDBInfo || importMeta?.modData);

  // SID files get the docked DeepSID panel in the tracker view instead
  if (sidMetadata || !hasMetadata) return null;

  const format = importMeta?.sourceFormat ?? songDBInfo?.format ?? '';

  return (
    <>
      <div className="flex items-center gap-1">
        {format && (
          <Button variant="default" size="sm"
            onClick={() => setShowInfo(true)}
            className="h-6 px-1.5 text-[10px] text-accent-primary bg-accent-primary/20 border border-accent-primary/40 rounded hover:bg-accent-primary/30 transition-colors"
          >
            {format}
          </Button>
        )}
        <Button variant="ghost" size="sm"
          onClick={() => setShowInfo(true)}
          className="text-text-secondary hover:text-accent-primary transition-colors p-0.5"
          title="Module Info"
        >
          <Info size={14} />
        </Button>
      </div>
      <ModuleInfoModal isOpen={showInfo} onClose={() => setShowInfo(false)} />
    </>
  );
});

ModuleInfoButton.displayName = 'ModuleInfoButton';
