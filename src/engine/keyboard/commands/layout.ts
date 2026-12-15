/**
 * Layout Commands - Window layout presets (Renoise-style)
 */

import { useUIStore } from '@stores/useUIStore';
import { activeSongCapabilities } from '@hooks/useSongCapabilities';
import { notify } from '@stores/useNotificationStore';
import { useDockLayoutStore } from '@stores/useDockLayoutStore';
import type { PanelType } from '@typedefs/project';

interface LayoutPreset {
  panels: PanelType[];
  view: 'tracker' | 'dj' | 'drumpad' | 'vj';
  label: string;
}

const LAYOUT_PRESETS: Record<number, LayoutPreset> = {
  1: { panels: ['tracker', 'pattern-list'], view: 'tracker', label: 'Pattern Editor' },
  2: { panels: ['tracker', 'pattern-list', 'oscilloscope'], view: 'tracker', label: 'Pattern + Scopes' },
  3: { panels: ['tracker', 'pattern-list', 'instrument-editor'], view: 'tracker', label: 'Pattern + Instruments' },
  4: { panels: ['instrument-editor'], view: 'tracker', label: 'Instrument Editor' },
  5: { panels: ['tracker', 'automation'], view: 'tracker', label: 'Pattern + Automation' },
  6: { panels: ['tracker', 'pattern-list', 'oscilloscope', 'instrument-editor'], view: 'tracker', label: 'Full View' },
  7: { panels: ['tracker', 'pattern-list'], view: 'tracker', label: 'Tracker Compact' },
  8: { panels: ['tracker', 'oscilloscope', 'instrument-editor', 'automation', 'pattern-list'], view: 'tracker', label: 'All Panels' },
};

function applyLayoutPreset(index: number): boolean {
  const preset = LAYOUT_PRESETS[index];
  if (!preset) {
    useUIStore.getState().setStatusMessage(`Layout ${index} not defined`, false, 1000);
    return true;
  }
  useUIStore.setState({
    visiblePanels: preset.panels,
    activeView: preset.view,
    activePanel: preset.panels[0],
  });
  useUIStore.getState().setStatusMessage(`Layout: ${preset.label}`, false, 1000);
  return true;
}

export function loadLayout1(): boolean { return applyLayoutPreset(1); }
export function loadLayout2(): boolean { return applyLayoutPreset(2); }
export function loadLayout3(): boolean { return applyLayoutPreset(3); }
export function loadLayout4(): boolean { return applyLayoutPreset(4); }
export function loadLayout5(): boolean { return applyLayoutPreset(5); }
export function loadLayout6(): boolean { return applyLayoutPreset(6); }
export function loadLayout7(): boolean { return applyLayoutPreset(7); }
export function loadLayout8(): boolean { return applyLayoutPreset(8); }

// Save layouts — record current panel state to a simple in-memory store
const savedLayouts: Record<number, LayoutPreset> = {};

function saveLayoutPreset(index: number): boolean {
  const { visiblePanels, activeView } = useUIStore.getState();
  savedLayouts[index] = { panels: [...visiblePanels], view: activeView, label: `Custom ${index}` };
  useUIStore.getState().setStatusMessage(`Layout ${index} saved`, false, 1000);
  return true;
}

export function saveLayout1(): boolean { return saveLayoutPreset(1); }
export function saveLayout2(): boolean { return saveLayoutPreset(2); }
export function saveLayout3(): boolean { return saveLayoutPreset(3); }
export function saveLayout4(): boolean { return saveLayoutPreset(4); }
export function saveLayout5(): boolean { return saveLayoutPreset(5); }
export function saveLayout6(): boolean { return saveLayoutPreset(6); }
export function saveLayout7(): boolean { return saveLayoutPreset(7); }
export function saveLayout8(): boolean { return saveLayoutPreset(8); }

export function toggleDiskBrowser(): boolean {
  useUIStore.getState().setShowFileBrowser(true);
  return true;
}

export function toggleInstrumentPanel(): boolean {
  useUIStore.getState().togglePanel('instrument-editor');
  const visible = useUIStore.getState().visiblePanels.includes('instrument-editor');
  useUIStore.getState().setStatusMessage(`Instrument panel: ${visible ? 'shown' : 'hidden'}`, false, 1000);
  return true;
}

export function toggleSamplePanel(): boolean {
  useUIStore.getState().togglePanel('instrument-editor');
  useUIStore.getState().setStatusMessage('Sample panel (instrument editor)', false, 1000);
  return true;
}

export function toggleMixerPanel(): boolean {
  useUIStore.getState().setStatusMessage('Mixer: not available', false, 1000);
  return true;
}

export function toggleAutomationPanel(): boolean {
  useUIStore.getState().togglePanel('automation');
  const visible = useUIStore.getState().visiblePanels.includes('automation');
  useUIStore.getState().setStatusMessage(`Automation: ${visible ? 'shown' : 'hidden'}`, false, 1000);
  return true;
}

export function toggleLogViewer(): boolean {
  const ui = useUIStore.getState();
  if (ui.modalOpen === 'log-viewer') ui.closeModal(); else ui.openModal('log-viewer');
  return true;
}

export function toggleRegisterView(): boolean {
  const ui = useUIStore.getState();
  if (ui.modalOpen === 'register-view') { ui.closeModal(); return true; }
  const reason = activeSongCapabilities().reason('chip-registers');
  if (reason) { notify.warning(reason); return true; }
  ui.openModal('register-view');
  return true;
}

export function toggleTrackScopes(): boolean {
  useUIStore.getState().toggleOscilloscopeVisible();
  const visible = useUIStore.getState().oscilloscopeVisible;
  useUIStore.getState().setStatusMessage(`Track scopes: ${visible ? 'ON' : 'OFF'}`, false, 1000);
  return true;
}

export function toggleMasterSpectrum(): boolean {
  return toggleTrackScopes();
}

export function maximizePanel(): boolean {
  const { activePanel } = useUIStore.getState();
  useUIStore.setState({ visiblePanels: [activePanel] });
  useUIStore.getState().setStatusMessage('Panel maximized', false, 1000);
  return true;
}

export function restorePanelSizes(): boolean {
  useUIStore.setState({ visiblePanels: ['tracker', 'oscilloscope', 'pattern-list'] });
  useUIStore.getState().setStatusMessage('Panels restored', false, 1000);
  return true;
}

const PANEL_LABELS: Partial<Record<string, string>> = {
  'tracker': 'Pattern Editor',
  'pattern-list': 'Pattern List',
  'instrument-editor': 'Instrument Editor',
  'oscilloscope': 'Oscilloscope',
  'automation': 'Automation',

};

export function focusNextPanel(): boolean {
  const { visiblePanels, activePanel, setActivePanel, setStatusMessage } = useUIStore.getState();
  const idx = visiblePanels.indexOf(activePanel);
  const next = visiblePanels[(idx + 1) % visiblePanels.length];
  if (next) {
    setActivePanel(next);
    setStatusMessage(`Panel: ${PANEL_LABELS[next] ?? next}`, false, 1000);
  }
  return true;
}

export function focusPrevPanel(): boolean {
  const { visiblePanels, activePanel, setActivePanel, setStatusMessage } = useUIStore.getState();
  const idx = visiblePanels.indexOf(activePanel);
  const prev = visiblePanels[(idx - 1 + visiblePanels.length) % visiblePanels.length];
  if (prev) {
    setActivePanel(prev);
    setStatusMessage(`Panel: ${PANEL_LABELS[prev] ?? prev}`, false, 1000);
  }
  return true;
}

export function toggleBottomFrame(): boolean {
  useUIStore.getState().toggleKnobPanelCollapsed();
  const collapsed = useUIStore.getState().knobPanelCollapsed;
  useUIStore.getState().setStatusMessage(`Knob panel: ${collapsed ? 'hidden' : 'shown'}`, false, 1000);
  return true;
}

export function toggleUpperFrame(): boolean {
  useUIStore.getState().toggleOscilloscopeVisible();
  const visible = useUIStore.getState().oscilloscopeVisible;
  useUIStore.getState().setStatusMessage(`Oscilloscope: ${visible ? 'shown' : 'hidden'}`, false, 1000);
  return true;
}

export function cycleGlobalView(): boolean {
  useUIStore.getState().toggleActiveView();
  const view = useUIStore.getState().activeView;
  useUIStore.getState().setStatusMessage(`View: ${view}`, false, 1000);
  return true;
}

/** Every dockable panel of the active view back home and shown again (plan 2026-12-15-panel-docking phase 5). */
export function resetLayout(): boolean {
  const { activeView, setStatusMessage } = useUIStore.getState();
  useDockLayoutStore.getState().resetView(activeView);
  setStatusMessage('Layout reset', false, 1000);
  return true;
}
