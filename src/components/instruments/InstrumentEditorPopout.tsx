/**
 * InstrumentEditorPopout - Standalone instrument editor for pop-out window.
 *
 * Renders the same editor content as EditInstrumentModal but without the
 * modal overlay. Reads directly from stores (same JS context as main window).
 */

import React, { useState, useCallback, useEffect } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { getSynthInfo, getInstrumentSynthInfo } from '@constants/synthCategories';
import { UnifiedInstrumentEditor } from './editors';
import { TestKeyboard } from './shared';
import { useVibePanelShown } from './hardware/vibeView';
import { InstrumentEffectsModal } from '@components/effects/InstrumentEffectsModal';
import { SavePresetDialog } from './presets';
import * as LucideIcons from 'lucide-react';
import { Settings, Sparkles, Save, Keyboard, ChevronDown, ChevronUp, ChevronLeft, ChevronRight } from 'lucide-react';
import type { InstrumentConfig } from '@typedefs/instrument';
import { instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';

import { Button } from '../ui/Button';
type EditorTab = 'sound' | 'effects';

export const InstrumentEditorPopout: React.FC = () => {
  const { nameLength } = useSongCapabilities();
  const instruments = useInstrumentStore((state) => state.instruments);
  const currentInstrumentId = useInstrumentStore((state) => state.currentInstrumentId);
  const updateInstrument = useInstrumentStore((state) => state.updateInstrument);
  const updateInstrumentRealtime = useInstrumentStore((state) => state.updateInstrumentRealtime);
  const setCurrentInstrument = useInstrumentStore((state) => state.setCurrentInstrument);

  const currentInstrument = instruments.find((inst) => inst.id === currentInstrumentId) || null;
  const vibePanelShown = useVibePanelShown(currentInstrument?.synthType);

  // Debug: verify store is shared (log on mount)
  useEffect(() => {
    console.log('[InstrumentEditorPopout] Mounted with currentInstrumentId:', currentInstrumentId);
    console.log('[InstrumentEditorPopout] Store instruments count:', instruments.length);
  }, []);

  const [activeTab, setActiveTab] = useState<EditorTab>('sound');
  // Effects opens the same full FX editor as Ctrl+Shift+F, rendered inside this window (portal target).
  const [showFx, setShowFx] = useState(false);
  // null = no click yet: a SuperCollider instrument has no other way to be heard, so it opens.
  const [keyboardChoice, setShowKeyboard] = useState<boolean | null>(null);
  const showKeyboard = keyboardChoice ?? currentInstrument?.synthType === 'SuperCollider';
  const [showSaveDialog, setShowSaveDialog] = useState(false);

  // Navigate instruments
  const sortedInstruments = [...instruments].sort((a, b) => a.id - b.id);
  const currentIndex = sortedInstruments.findIndex((i) => i.id === currentInstrumentId);

  const handlePrevInstrument = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentInstrument(sortedInstruments[currentIndex - 1].id);
    } else if (sortedInstruments.length > 0) {
      setCurrentInstrument(sortedInstruments[sortedInstruments.length - 1].id);
    }
  }, [currentIndex, sortedInstruments, setCurrentInstrument]);

  const handleNextInstrument = useCallback(() => {
    if (currentIndex < sortedInstruments.length - 1) {
      setCurrentInstrument(sortedInstruments[currentIndex + 1].id);
    } else if (sortedInstruments.length > 0) {
      setCurrentInstrument(sortedInstruments[0].id);
    }
  }, [currentIndex, sortedInstruments, setCurrentInstrument]);

  const synthInfo = currentInstrument?.synthType
    ? getInstrumentSynthInfo(currentInstrument)
    : getSynthInfo('Sampler');

  const tabs = [
    { id: 'sound' as const, label: 'Sound', icon: Settings },
    { id: 'effects' as const, label: 'Effects', icon: Sparkles },
  ];

  if (!currentInstrument) {
    return (
      <div
        className="flex items-center justify-center h-screen"
        style={{ background: 'var(--color-bg)', color: 'var(--color-text)' }}
      >
        <div className="text-center">
          <LucideIcons.Music2 size={48} className="mx-auto mb-4 opacity-50 text-text-muted" />
          <p className="text-text-secondary mb-2">No instrument selected</p>
          <p className="text-text-muted text-sm">Select an instrument in the main window</p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-dark-bg w-full h-screen flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-dark-border bg-dark-bgSecondary shrink-0">
        <div className="flex items-center gap-2">
          <Button variant="default" size="sm"
            onClick={handlePrevInstrument}
            className="p-1.5 rounded hover:bg-dark-bgTertiary text-text-muted hover:text-text-primary transition-colors"
            title="Previous instrument"
          >
            <ChevronLeft size={20} />
          </Button>

          <div className={`p-2 rounded-lg bg-dark-bg ${synthInfo?.color || 'text-text-primary'}`}>
            <SynthIconDisplay iconName={synthInfo.icon} size={20} />
          </div>
          <div>
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={currentInstrument.name}
                maxLength={nameLength ?? undefined}
                placeholder={instrumentDisplayName(currentInstrument)}
                onChange={(e) => updateInstrument(currentInstrument.id, { name: e.target.value })}
                className="bg-transparent text-text-primary font-semibold text-lg focus:outline-none focus:ring-1 focus:ring-accent-primary rounded px-1 -ml-1"
              />
              <span className="text-xs text-text-muted font-mono">
                ({currentIndex + 1}/{sortedInstruments.length})
              </span>
            </div>
            <p className="text-xs text-text-muted">
              {synthInfo?.name || currentInstrument.synthType}{' '}
              <span className="opacity-50">|</span> ID:{' '}
              {currentInstrument.id.toString(16).toUpperCase().padStart(2, '0')}
            </p>
          </div>

          <Button variant="default" size="sm"
            onClick={handleNextInstrument}
            className="p-1.5 rounded hover:bg-dark-bgTertiary text-text-muted hover:text-text-primary transition-colors"
            title="Next instrument"
          >
            <ChevronRight size={20} />
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="default" size="sm" data-ui="button"
            onClick={() => setShowSaveDialog(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-dark-bg hover:bg-dark-bgTertiary text-text-primary transition-colors text-sm border border-dark-border"
            title="Save as preset"
          >
            <Save size={14} />
            Save
          </Button>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="flex items-center gap-1 px-4 py-2 border-b border-dark-border bg-dark-bg shrink-0">
        {tabs.map((tab) => {
          const TabIcon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <Button variant="default" size="sm" data-ui="button" aria-pressed={isActive}
              key={tab.id}
              onClick={() => (tab.id === 'effects' ? setShowFx(true) : setActiveTab(tab.id))}
              className={`
                flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all border
                ${isActive
                  ? 'bg-dark-bgSecondary text-accent-primary border-accent-primary'
                  : 'text-text-muted hover:text-text-primary hover:bg-dark-bgSecondary border-transparent'
                }
              `}
            >
              <TabIcon size={16} />
              {tab.label}
            </Button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto scrollbar-modern">
        {activeTab === 'sound' && (
          <UnifiedInstrumentEditor
            instrument={currentInstrument}
            onChange={(updates: Partial<InstrumentConfig>) => {
              console.log('[InstrumentEditorPopout] onChange called with updates:', updates);
              updateInstrumentRealtime(currentInstrument.id, updates);
            }}
          />
        )}

      </div>
      <InstrumentEffectsModal isOpen={showFx} onClose={() => setShowFx(false)} />

      {/* Test Keyboard (Collapsible) — the VIBE FM panel draws its own */}
      {!vibePanelShown && <div className="border-t border-dark-border shrink-0">
        <Button variant="default" size="sm"
          onClick={() => setShowKeyboard(!showKeyboard)}
          className="w-full px-4 py-2 flex items-center justify-between text-sm text-text-muted hover:text-text-primary hover:bg-dark-bgHover transition-colors"
        >
          <span className="flex items-center gap-2">
            <Keyboard size={14} />
            Test Keyboard
          </span>
          {showKeyboard ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </Button>

        {showKeyboard && (
          <div className="p-4 bg-dark-bgSecondary">
            <TestKeyboard instrument={currentInstrument} />
          </div>
        )}
      </div>}

      {/* Save Preset Dialog */}
      {showSaveDialog && (
        <SavePresetDialog
          instrument={currentInstrument}
          onClose={() => setShowSaveDialog(false)}
        />
      )}
    </div>
  );
};

/** Static sub-component to avoid creating components during render */
const SynthIconDisplay: React.FC<{ iconName: string; size: number }> = ({ iconName, size }) => {
  const Icon = (LucideIcons as unknown as Record<string, LucideIcons.LucideIcon>)[iconName] || LucideIcons.Music2;
  return <Icon size={size} />;
};

export default InstrumentEditorPopout;
