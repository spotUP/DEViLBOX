/**
 * ModuleInfoButton — info button for non-SID modules with metadata. The format
 * name itself shows in the active project tab (ActiveTabSongInfo).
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
  // SID files get the docked DeepSID panel in the tracker view instead of the modal
  if (sidMetadata || !(songDBInfo || importMeta?.modData)) return null;

  return (
    <>
      <Button variant="ghost" size="sm"
        onClick={() => setShowInfo(true)}
        className="text-text-secondary hover:text-accent-primary transition-colors p-0.5"
        title="Module Info"
      >
        <Info size={14} />
      </Button>
      <ModuleInfoModal isOpen={showInfo} onClose={() => setShowInfo(false)} />
    </>
  );
});

ModuleInfoButton.displayName = 'ModuleInfoButton';
