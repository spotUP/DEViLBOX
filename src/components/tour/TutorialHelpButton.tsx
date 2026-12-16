/**
 * TutorialHelpButton — the "?" of one editor panel. Opens the tutorial as context help
 * at the step for what that panel shows now. Does not load or reset a song.
 */
import React from 'react';
import { HelpCircle } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { openTutorial, type TutorialId } from '@/engine/tour/tutorials';

export interface TutorialHelpButtonProps {
  tutorialId: TutorialId;
  panel: string;
  /** Full English name of the panel, for the tooltip. */
  label: string;
}

export const TutorialHelpButton: React.FC<TutorialHelpButtonProps> = ({ tutorialId, panel, label }) => (
  <Button
    variant="ghost"
    size="sm"
    icon={<HelpCircle size={12} />}
    title={`Help: ${label}`}
    aria-label={`Help: ${label}`}
    onClick={() => openTutorial(tutorialId, panel)}
  />
);
