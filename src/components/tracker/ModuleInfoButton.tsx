/**
 * ModuleInfoButton — Format name badge for any loaded module, plus the info
 * button for non-SID modules with metadata.
 */

import React, { useState } from 'react';
import { useTrackerStore , useFormatStore } from '@stores';
import { Info } from 'lucide-react';
import { ModuleInfoModal } from '@components/dialogs/ModuleInfoModal';
import { Button } from '../ui/Button';
import { loadedFormatName } from '@lib/import/formatFilenameMatcher';

export const ModuleInfoButton: React.FC = React.memo(() => {
  const sidMetadata = useFormatStore((s) => s.sidMetadata);
  const songDBInfo = useFormatStore((s) => s.songDBInfo);
  const formatName = loadedFormatName(useFormatStore((s) => s.sourceFileName));
  const patterns = useTrackerStore((s) => s.patterns);
  const [showInfo, setShowInfo] = useState(false);

  const importMeta = patterns[0]?.importMetadata;
  const hasMetadata = !!(songDBInfo || importMeta?.modData);

  // SID files get the docked DeepSID panel in the tracker view instead of the modal
  const canShowInfo = !sidMetadata && hasMetadata;
  const format = formatName ?? (canShowInfo ? importMeta?.sourceFormat ?? songDBInfo?.format ?? '' : '');
  if (!format && !canShowInfo) return null;
  const badgeClass = 'h-6 px-1.5 flex items-center text-[10px] font-mono text-accent-primary bg-accent-primary/20 border border-accent-primary/40 rounded';

  return (
    <>
      <div className="flex items-center gap-1">
        {format && (canShowInfo ? (
          <Button variant="default" size="sm"
            onClick={() => setShowInfo(true)}
            className={`${badgeClass} hover:bg-accent-primary/30 transition-colors`}
            title="Loaded module format"
          >
            {format}
          </Button>
        ) : (
          <span className={badgeClass} title="Loaded module format">{format}</span>
        ))}
        {canShowInfo && (
          <Button variant="ghost" size="sm"
            onClick={() => setShowInfo(true)}
            className="text-text-secondary hover:text-accent-primary transition-colors p-0.5"
            title="Module Info"
          >
            <Info size={14} />
          </Button>
        )}
      </div>
      <ModuleInfoModal isOpen={showInfo} onClose={() => setShowInfo(false)} />
    </>
  );
});

ModuleInfoButton.displayName = 'ModuleInfoButton';
