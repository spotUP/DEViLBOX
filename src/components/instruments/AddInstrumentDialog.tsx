/**
 * AddInstrumentDialog — Unified dialog for adding instruments.
 *
 * Five tabs:
 *   Synth   — Browse synth types (CategorizedSynthSelector)
 *   Preset  — Browse factory/user presets (LoadPresetModal embedded)
 *   Sample  — Browse sample packs (SamplePackBrowser embedded)
 *   Library — Browse NKS/DEViLBOX preset library (NKSLibraryBrowser)
 *   AU      — Browse and load native AudioUnit plugins via bridge
 */

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Music2, FolderOpen, Package, Library, Plug } from 'lucide-react';
import { CategorizedSynthSelector } from './shared/CategorizedSynthSelector';
import { LoadPresetModal } from './presets';
import { SamplePackBrowser } from './SamplePackBrowser';
import { AUPluginPicker } from './AUPluginPicker';
import { NKSLibraryBrowser, type PresetLoadEvent } from '@components/midi/NKSLibraryBrowser';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useKontaktStore } from '@stores/useKontaktStore';
import { notify } from '@stores/useNotificationStore';
import { setPendingPresetData } from '@lib/pendingPresetData';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import { Modal } from '@components/ui/Modal';

import { Button } from '../ui/Button';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
type AddTab = 'synth' | 'preset' | 'sample' | 'library' | 'au';

interface AddInstrumentDialogProps {
  onClose: () => void;
  onCreateWithSynthType: (synthType: SynthType) => void;
}

const TABS: { id: AddTab; label: string; icon: React.ReactNode }[] = [
  { id: 'synth', label: 'Built-in', icon: <Music2 size={14} /> },
  { id: 'preset', label: 'Presets', icon: <FolderOpen size={14} /> },
  { id: 'sample', label: 'Samples', icon: <Package size={14} /> },
  { id: 'library', label: 'Library', icon: <Library size={14} /> },
  { id: 'au', label: 'VST', icon: <Plug size={14} /> },
];

export const AddInstrumentDialog: React.FC<AddInstrumentDialogProps> = ({
  onClose,
  onCreateWithSynthType,
}) => {
  const [activeTab, setActiveTab] = useState<AddTab>('synth');
  // Phone: the title and a 44 px close button in one row, the five tabs in a row of their own below, each a fifth wide.
  // In one line with the title the tab row was cut at the fourth tab and Close was 30 px.
  const { isPhone } = useResponsiveSafe();

  const currentInstrumentId = useInstrumentStore((s) => s.currentInstrumentId);
  const instruments = useInstrumentStore((s) => s.instruments);
  const updateInstrument = useInstrumentStore((s) => s.updateInstrument);
  const createInstrument = useInstrumentStore((s) => s.createInstrument);

  // Auto-start the AU bridge when the dialog opens
  const bridgeStatus = useKontaktStore((s) => s.bridgeStatus);
  const connect = useKontaktStore((s) => s.connect);
  useEffect(() => {
    if (bridgeStatus === 'disconnected') {
      connect().catch(() => {/* bridge unavailable — user can retry from AU tab */});
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLibraryLoad = ({ preset, data }: PresetLoadEvent) => {
    // DEViLBOX-native synth presets (Helm, Surge, Dexed, etc.)
    if ('synth' in preset && preset.synth) {
      const synthTypeMap: Record<string, string> = {
        helm: 'Helm', surge: 'Surge', obxf: 'OBXf', odin2: 'Odin2', dexed: 'DX7',
      };
      const synthType = synthTypeMap[preset.synth];
      if (synthType) {
        const hasCurrentInstrument = currentInstrumentId !== null &&
          instruments.some(i => i.id === currentInstrumentId);
        if (hasCurrentInstrument) {
          updateInstrument(currentInstrumentId!, {
            name: preset.name,
            synthType: synthType as InstrumentConfig['synthType'],
          });
        } else {
          createInstrument({
            name: preset.name,
            synthType: synthType as InstrumentConfig['synthType'],
          });
        }
        if (data) {
          const presetType = preset.synth === 'helm' ? 'helm' : 'dexed';
          setPendingPresetData(presetType as 'helm' | 'dexed', data);
        }
        notify.success(`Loaded: ${preset.name}`);
        onClose();
        return;
      }
    }

    // NKS presets (Kontakt, Massive, FM8, etc.) — load via AU bridge
    if ('vendor' in preset && 'product' in preset) {
      const nksPreset = preset as { product: string; name: string; filePath?: string };
      const presetName = `${nksPreset.product}: ${preset.name}`;

      // Ensure bridge is connected, load Kontakt AU, then load the preset file
      const doNKSLoad = async () => {
        try {
          const { connect, bridgeStatus } = useKontaktStore.getState();
          console.log('[NKS] Starting load, bridgeStatus:', bridgeStatus, 'preset:', nksPreset.filePath);

          if (bridgeStatus !== 'ready') {
            console.log('[NKS] Connecting to bridge...');
            await connect();
          }

          const postConnect = useKontaktStore.getState();
          console.log('[NKS] Post-connect bridgeStatus:', postConnect.bridgeStatus);
          if (postConnect.bridgeStatus !== 'ready') {
            notify.error('Could not connect to AU bridge');
            return;
          }

          console.log('[NKS] Loading Kontakt AU plugin...');
          postConnect.loadPlugin('Kontakt');

          if (nksPreset.filePath) {
            // Wait for Kontakt to initialize before loading preset
            setTimeout(() => {
              console.log('[NKS] Loading preset:', nksPreset.filePath);
              useKontaktStore.getState().loadPreset(nksPreset.filePath!);
            }, 3000);
          }
        } catch (err) {
          console.error('[NKS] Load failed:', err);
          notify.error('Could not connect to AU bridge');
        }
      };

      void doNKSLoad();

      createInstrument({
        name: presetName,
        synthType: 'Kontakt' as InstrumentConfig['synthType'],
      });
      notify.success(`Loading: ${presetName}`);
      onClose();
      return;
    }

    notify.success(`Loaded: ${preset.name}`);
  };

  return createPortal(
    <Modal
      isOpen
      onClose={onClose}
      closeOnEnter={false}
      size="xl"
      backdropOpacity="dark"
      className="!max-w-5xl h-[85vh] max-h-[85vh]"
    >
        {/* Header with tabs */}
        {isPhone ? (
        <div data-add-instrument-header="" className="border-b border-dark-border flex-shrink-0">
          <div className="flex items-center justify-between pl-3 pr-1">
            <h3 className="text-sm font-medium text-text-primary flex items-center gap-2 min-w-0">
              <Music2 size={16} className="text-accent-primary shrink-0" />
              <span className="truncate">Add Instrument</span>
            </h3>
            <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close" title="Close" className="h-11 w-11 !p-0 justify-center shrink-0">
              <X size={20} />
            </Button>
          </div>
          <div role="tablist" aria-label="Kind of instrument" className="grid grid-cols-5 gap-1 px-1 pb-1">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`min-w-0 min-h-[44px] px-0.5 flex flex-col items-center justify-center gap-0.5 rounded border text-[10px] font-normal transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary ${
                  activeTab === tab.id
                    ? 'bg-accent-primary border-accent-primary text-text-inverse'
                    : 'bg-dark-bgTertiary border-dark-borderLight text-text-secondary'
                }`}
              >
                {tab.icon}
                <span className="max-w-full truncate">{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
        ) : (
        <div className="flex items-center justify-between px-4 py-3 border-b border-dark-border flex-shrink-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-w-0">
            <h3 className="text-sm font-medium text-text-primary flex items-center gap-2">
              <Music2 size={16} className="text-accent-primary" />
              Add Instrument
            </h3>
            <div className="flex bg-dark-bgSecondary rounded overflow-hidden border border-dark-border">
              {TABS.map(tab => (
                <Button variant="default" size="sm" data-ui="button" aria-pressed={activeTab === tab.id}
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-[11px] transition-colors ${
                    activeTab === tab.id
                      ? 'bg-accent-primary text-text-inverse'
                      : 'text-text-muted hover:text-text-primary hover:bg-dark-bgHover'
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                </Button>
              ))}
            </div>
          </div>
          <Button variant="default" size="sm"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-dark-bgHover text-text-muted hover:text-text-primary transition-colors"
          >
            <X size={18} />
          </Button>
        </div>
        )}

        {/* Tab content */}
        <div className="flex-1 overflow-hidden min-h-0 flex flex-col">
          {activeTab === 'synth' && (
            <div className="flex-1 overflow-y-auto p-4">
              <CategorizedSynthSelector
                onSelect={(type) => onCreateWithSynthType(type)}
                createMode
              />
            </div>
          )}
          {activeTab === 'preset' && (
            <LoadPresetModal onClose={onClose} embedded />
          )}
          {activeTab === 'sample' && (
            <SamplePackBrowser onClose={onClose} embedded />
          )}
          {activeTab === 'library' && (
            <div className="flex-1 min-h-0 overflow-hidden">
              <NKSLibraryBrowser onLoadPreset={handleLibraryLoad} />
            </div>
          )}
          {activeTab === 'au' && (
            <div className="flex-1 min-h-0">
              <AUPluginPicker onClose={onClose} />
            </div>
          )}
        </div>
    </Modal>,
    document.body
  );
};
