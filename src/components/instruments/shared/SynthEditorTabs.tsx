/**
 * SynthEditorTabs - Tab navigation for synth editor sections
 * Part of the no-scroll tracker UI implementation
 */

import React, { useCallback } from 'react';
import { useMIDIStore } from '../../../stores/useMIDIStore';

import { Button } from '../../ui/Button';
export type SynthEditorTab = 'oscillator' | 'envelope' | 'filter' | 'modulation' | 'output' | 'special';

interface TabDefinition {
  id: SynthEditorTab;
  label: string;
  shortLabel: string;
}

const SYNTH_TABS: TabDefinition[] = [
  { id: 'oscillator', label: 'Oscillator', shortLabel: 'OSCILLATOR' },
  { id: 'envelope', label: 'Envelope', shortLabel: 'ENVELOPE' },
  { id: 'filter', label: 'Filter', shortLabel: 'FILTER' },
  { id: 'modulation', label: 'Modulation', shortLabel: 'MODULATION' },
  { id: 'output', label: 'Output', shortLabel: 'OUTPUT' },
  { id: 'special', label: 'Parameters', shortLabel: 'PARAMETERS' },
];

interface SynthEditorTabsProps {
  activeTab: SynthEditorTab;
  onTabChange: (tab: SynthEditorTab) => void;
  /** Hide specific tabs (e.g., for sample-based synths) */
  hiddenTabs?: SynthEditorTab[];
  /** Show labels instead of short labels on wider screens */
  showFullLabels?: boolean;
}

export const SynthEditorTabs: React.FC<SynthEditorTabsProps> = ({
  activeTab,
  onTabChange,
  hiddenTabs = [],
  showFullLabels = false,
}) => {
  const setActiveEditorSection = useMIDIStore(s => s.setActiveEditorSection);
  const visibleTabs = SYNTH_TABS.filter(tab => !hiddenTabs.includes(tab.id));

  const handleTabChange = useCallback((tab: SynthEditorTab) => {
    onTabChange(tab);
    setActiveEditorSection(tab);
  }, [onTabChange, setActiveEditorSection]);

  return (
    <div className="synth-editor-tabs">
      {visibleTabs.map((tab) => (
        <Button variant="ghost" size="sm"
          key={tab.id}
          onClick={() => handleTabChange(tab.id)}
          className={`synth-editor-tab ${activeTab === tab.id ? 'active' : ''}`}
          title={tab.label}
        >
          {showFullLabels ? tab.label : tab.shortLabel}
        </Button>
      ))}
    </div>
  );
};

// TB-303 specific tabs
export type TB303Tab = 'main' | 'devilfish';

const TB303_TABS: { id: TB303Tab; label: string }[] = [
  { id: 'main', label: 'MAIN' },
  { id: 'devilfish', label: 'DEVIL FISH' },
];

interface TB303TabsProps {
  activeTab: TB303Tab;
  onTabChange: (tab: TB303Tab) => void;
  devilFishEnabled?: boolean;
}

export const TB303Tabs: React.FC<TB303TabsProps> = ({
  activeTab,
  onTabChange,
  devilFishEnabled = false,
}) => {
  const setActiveEditorSection = useMIDIStore(s => s.setActiveEditorSection);

  const handleTabChange = useCallback((tab: TB303Tab) => {
    onTabChange(tab);
    setActiveEditorSection(tab);
  }, [onTabChange, setActiveEditorSection]);

  return (
    <div className="synth-editor-tabs">
      {TB303_TABS.map((tab) => (
        <Button variant="ghost" size="sm"
          key={tab.id}
          onClick={() => handleTabChange(tab.id)}
          className={`synth-editor-tab ${activeTab === tab.id ? 'active' : ''} ${
            tab.id === 'devilfish' && devilFishEnabled ? 'devil-fish-active' : ''
          }`}
          title={tab.label}
        >
          {tab.label}
          {tab.id === 'devilfish' && devilFishEnabled && (
            <span className="ml-1 text-accent-error">*</span>
          )}
        </Button>
      ))}
    </div>
  );
};

export { SYNTH_TABS };
