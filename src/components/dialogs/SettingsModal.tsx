/**
 * SettingsModal - Global application settings
 * Organized into logical tabs for easier navigation.
 */

import React, { useState } from 'react';
import { X, Keyboard, Search } from 'lucide-react';
import { useUIStore } from '@stores/useUIStore';
import { themes, hardcoreThemes, THEME_TOKEN_GROUPS } from '@stores/useThemeStore';
import { type SIDEngineType } from '@stores/useSettingsStore';
import { MASTER_TUNING_DEFAULT, MASTER_TUNING_MAX, MASTER_TUNING_MIN } from '@engine/masterTuning';
import { SID_ENGINES } from '@engine/deepsid/DeepSIDEngineManager';
import { useModlandContributionModal } from '@stores/useModlandContributionModal';
import { Toggle } from '@components/controls/Toggle';
import { Knob } from '@components/controls/Knob';
import { ORIGINAL_SCHEME_LABELS } from '@lib/tracker/formatModeKeyOwnership';
import { KeyboardShortcutSheet } from '@components/tracker/KeyboardShortcutSheet';
import { MacroSlotsPanel } from '@components/tracker/MacroSlotsPanel';
import { BG_MODES, getBgModeLabel } from '@/components/tracker/TrackerVisualBackground';
import { getASIDDeviceManager } from '@lib/sid/ASIDDeviceManager';
import { useModalClose } from '@hooks/useDialogKeyboard';
import { KKLightGuidePanel } from '@components/midi/KKLightGuidePanel';
import { MIDIToolbarDropdown } from '@components/midi/MIDIToolbarDropdown';
import {
  useSettingsDialog,
  themePickerOptions,
  themePickerValue,
  FORMAT_THEME_KEYS,
  SETTINGS_TABS,
  KEYBOARD_SCHEMES,
} from '@hooks/dialogs/useSettingsDialog';
import { KeyBindingEditor } from '@components/dialogs/KeyBindingEditor';
import { EDIT_BEHAVIOUR_OPTIONS, ENTRY_PROFILES, type EditBehaviourChoice } from '@/lib/tracker/entryAdvanceProfiles';
import { KeyboardNormalizer } from '@engine/keyboard/KeyboardNormalizer';
import { CustomSelect } from '@components/common/CustomSelect';
import type { InstrumentColorMode } from '@stores/instrumentCategoryColors';
import { AIKeysPanel } from '@components/ai/AIKeysPanel';
import { PlaybackEnginesPanel } from '@components/dialogs/PlaybackEnginesPanel';
import { SettingsSection, SettingRow, SettingsVisibleSectionsContext } from '@components/dialogs/SettingsSection';
import { notify } from '@stores/useNotificationStore';
import { showConfirm } from '@stores/useConfirmStore';
import { SIDPlaybackSettings } from '@components/dialogs/SIDPlaybackSettings';
import { SIDFilterSettings } from '@components/dialogs/SIDFilterSettings';
import { SIDStereoSettings } from '@components/dialogs/SIDStereoSettings';
import { filterSettingsEntries, SETTINGS_SEARCH_INDEX } from '@/lib/settingsSearch';

import { Button } from '../ui/Button';
import { useXyPadStore } from '@stores/useXyPadStore';
/** Normalize any CSS color to #RRGGBB for <input type="color"> */
function normalizeToHex6(color: string | undefined): string {
  if (!color) return 'var(--color-bg)';
  const s = color.trim();
  const rgbaMatch = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgbaMatch) {
    const r = parseInt(rgbaMatch[1], 10);
    const g = parseInt(rgbaMatch[2], 10);
    const b = parseInt(rgbaMatch[3], 10);
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  }
  if (s.startsWith('#') && s.length === 9) return s.slice(0, 7);
  if (s.startsWith('#') && s.length === 4) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  if (s.startsWith('#')) return s.slice(0, 7);
  return 'var(--color-bg)';
}

interface SettingsModalProps {
  onClose: () => void;
}

const percent = (v: number) => `${Math.round(v)}%`;
const fractionPercent = (v: number) => `${Math.round(v * 100)}%`;
const decibel = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)} dB`;

function editBehaviourDescription(choice: EditBehaviourChoice): string {
  if (choice === 'follow-keymap') return 'The keyboard scheme decides: ProTracker, Impulse Tracker and OpenMPT edit like the original; the others use the DEViLBOX default.';
  if (choice === 'follow-format') return 'The loaded song decides: .mod like ProTracker, .xm like FastTracker 2, .it and .s3m like Impulse Tracker; otherwise the keyboard scheme.';
  return ENTRY_PROFILES[choice].description;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose }) => {
  const s = useSettingsDialog({ isOpen: true }); // DOM unmounts when closed
  const padKey = useXyPadStore((state) => state.padKey);
  const setPadKey = useXyPadStore((state) => state.setPadKey);
  const [showShortcuts, setShowShortcuts] = useState(false); // DOM-only
  const [query, setQuery] = useState(''); // DOM-only search text
  const searching = query.trim() !== '';
  const visibleSections = searching
    ? new Set(filterSettingsEntries(SETTINGS_SEARCH_INDEX, query).map((e) => e.id))
    : null;
  // While searching, every tab renders so matches in other tabs are reachable
  const showTab = (id: string) => searching || s.activeTab === id;

  // Standard modal keyboard handling (Enter/Escape to close)
  useModalClose({ isOpen: true, onClose });

  const openTool = (modal: Parameters<ReturnType<typeof useUIStore.getState>['openModal']>[0]) => {
    onClose();
    useUIStore.getState().openModal(modal);
  };
  const sidEngine = Object.values(SID_ENGINES).find((engine) => engine.id === s.sidEngine);

  return (
    // No backdrop (owner 2026-12-17): settings apply live, so the app behind stays visible and clickable.
    <div className="fixed inset-0 flex items-center justify-center z-[99990] p-4 pointer-events-none">
      <div
        role="dialog"
        aria-modal="false"
        tabIndex={-1}
        className="bg-dark-bg border border-dark-border rounded w-full max-w-2xl shadow-xl outline-none pointer-events-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2 bg-dark-bgSecondary border-b border-dark-border">
          <h2 className="text-text-primary font-medium text-xs">Settings</h2>
          <Button variant="icon" size="icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </Button>
        </div>

        {/* Search */}
        <div className="px-4 py-2 border-b border-dark-border relative">
          <Search size={12} className="absolute left-6 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search settings"
            aria-label="Search settings"
            autoFocus
            className="w-full bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] pl-6 pr-6 py-1 focus:outline-none focus:ring-1 focus:ring-accent-primary"
          />
          {searching && (
            <Button variant="icon" size="icon"
              onClick={() => setQuery('')}
              className="absolute right-5 top-1/2 -translate-y-1/2"
              aria-label="Clear search"
            >
              <X size={12} />
            </Button>
          )}
        </div>

        {/* Tab Bar */}
        {/* overflow-x-auto makes overflow-y auto too: nothing may reach past the row bottom (the old -mb-px did) */}
        <div className="flex border-b border-dark-border bg-dark-bgSecondary px-2 overflow-x-auto overflow-y-hidden">
          {SETTINGS_TABS.map((tab) => (
            <Button variant="ghost" size="sm"
              key={tab.id}
              onClick={() => s.setActiveTab(tab.id)}
              aria-pressed={s.activeTab === tab.id}
              className={`rounded-none whitespace-nowrap text-[11px] font-normal border-b-2 ${
                s.activeTab === tab.id
                  ? 'text-accent-primary border-accent-primary'
                  : 'text-text-muted border-transparent hover:text-text-primary'
              }`}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        {/* Content: every tab is sections of SettingRow (label left, control right) */}
        <div className="p-4 space-y-5 h-[60vh] overflow-y-auto scroll-list">
          <SettingsVisibleSectionsContext.Provider value={visibleSections}>
          {visibleSections && visibleSections.size === 0 && (
            <p className="text-text-muted text-[11px]">No settings match</p>
          )}

          {/* GENERAL */}
          {showTab('general') && (
            <>
              <SettingsSection id="startup" title="Startup">
                <SettingRow label="Startup Jingle" description="Disable when using MCP">
                  <Toggle label="" value={s.welcomeJingleEnabled} onChange={s.setWelcomeJingleEnabled} size="sm" />
                </SettingRow>
                <SettingRow label="Welcome Dialog" description="Tips and what is new at start; the tips button still opens it. Add ?quiet to the URL to skip it once">
                  <Toggle label="" value={s.welcomeDialogEnabled} onChange={s.setWelcomeDialogEnabled} size="sm" />
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="modland" title="Modland Integration">
                <SettingRow label="Dismissed Files" description="The contribution dialog for unknown modules skips files you dismissed. Clear them to see it again">
                  <Button variant="default" size="sm"
                    onClick={() => { useModlandContributionModal.getState().clearDismissedHashes(); notify.success('Dismissed files cleared'); }}>
                    Clear Dismissed Files
                  </Button>
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="danger-zone" title="Reset">
                <SettingRow label="Clear All State" description="Clears all state and resets to factory defaults. Your project is lost if not exported">
                  <Button variant="danger" size="sm"
                    onClick={async () => {
                      const ok = await showConfirm({
                        title: 'Clear all state',
                        message: 'This clears all state and resets to factory defaults. Your project is lost if not exported.',
                        confirmLabel: 'Clear and Reload',
                        danger: true,
                      });
                      if (ok) s.handleClearState();
                    }}>
                    Clear All State and Reload
                  </Button>
                </SettingRow>
              </SettingsSection>
            </>
          )}

          {/* APPEARANCE */}
          {showTab('appearance') && (
            <>
              <SettingsSection id="theme" title="Theme">
                <SettingRow label="Theme">
                  <CustomSelect
                    value={themePickerValue(s)}
                    onChange={(v) => s.pickTheme(v)}
                    options={themePickerOptions(themes)}
                  />
                </SettingRow>

                {/* Hardcore mode is set aside for now (owner 2026-12-07): shown only while it is
                    still on, so a user who has it on can turn it off. */}
                {s.hardcoreMode && (
                  <>
                    <SettingRow label="Hardcore mode">
                      <Toggle label="" value={s.hardcoreMode} onChange={s.setHardcoreMode} size="sm" />
                    </SettingRow>
                    <SettingRow label="Skin">
                      <CustomSelect
                        value={s.hardcoreSkinId}
                        onChange={(v) => s.setHardcoreSkin(v)}
                        options={hardcoreThemes.map((skin) => ({ value: skin.id, label: skin.name }))}
                      />
                    </SettingRow>
                  </>
                )}

                {/* Silver 303 looks only: the row stays in place under every theme, usable while a silver theme is current. */}
                <SettingRow label="Worn finish" description="Silver 303 themes: paint rubbed off around the knobs, worn key edges with dirt in the seams, rubbed knob labels">
                  <Toggle label="" value={s.silverWornFinish} onChange={s.setSilverWornFinish} disabled={!s.silverLight} size="sm" />
                </SettingRow>

                {/* On: a loaded song's format editor keeps its own format theme. Off: the theme above applies everywhere. */}
                <SettingRow label="Format themes" description="On: each format editor keeps its own theme. Off: the theme above is used everywhere">
                  <Toggle label="" value={s.formatThemesEnabled} onChange={s.setFormatThemesEnabled} size="sm" />
                </SettingRow>

                {/* Try a format theme without loading a song of that format. */}
                <SettingRow label="Format theme" description="Try a format theme without loading a song of that format">
                  <CustomSelect
                    value={s.formatThemeKey}
                    onChange={(v) => s.tryFormatTheme(v)}
                    options={[{ value: '', label: 'None' }, ...FORMAT_THEME_KEYS.map((key) => ({ value: key, label: key }))]}
                  />
                </SettingRow>
                <SettingRow label="Keep format theme">
                  <Toggle label="" value={s.keepFormatTheme} onChange={s.setKeepFormatTheme} size="sm" />
                </SettingRow>

                {/* Custom Theme Editor */}
                {s.currentThemeId === 'custom' && s.customThemeColors && (
                  <div className="border border-dark-border rounded p-2 space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-[10px] text-text-muted shrink-0">Copy colors from</span>
                      <div className="flex gap-1 flex-wrap justify-end">
                        {themes.filter(t => t.id !== 'custom').map(t => (
                          <Button variant="compact" size="sm" key={t.id} onClick={() => s.copyThemeToCustom(t.id)}>
                            {t.name}
                          </Button>
                        ))}
                        <Button variant="compact" size="sm" onClick={s.resetCustomTheme}>
                          Reset
                        </Button>
                      </div>
                    </div>
                    <div className="max-h-[200px] overflow-y-auto space-y-2">
                      {THEME_TOKEN_GROUPS.map(group => (
                        <div key={group.label}>
                          <span className="text-[10px] text-text-secondary font-medium">{group.label}</span>
                          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 mt-0.5">
                            {group.tokens.map(({ key, label }) => (
                              <div key={key} className="flex items-center gap-1.5">
                                {/* No design-system colour picker exists; the native one is the control here */}
                                <input
                                  type="color"
                                  aria-label={label}
                                  value={normalizeToHex6(s.customThemeColors![key])}
                                  onChange={(e) => s.setCustomColor(key, e.target.value)}
                                  className="w-5 h-4 border border-dark-borderLight rounded cursor-pointer bg-transparent [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
                                />
                                <span className="text-[10px] text-text-muted truncate">{label}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </SettingsSection>

              <SettingsSection id="display" title="Pattern Display">
                <SettingRow label="Number Format">
                  <CustomSelect
                    value={s.useHexNumbers ? 'hex' : 'dec'}
                    onChange={(v) => s.setUseHexNumbers(v === 'hex')}
                    options={[
                      { value: 'hex', label: 'Hexadecimal' },
                      { value: 'dec', label: 'Decimal' },
                    ]}
                  />
                </SettingRow>
                <SettingRow label="Blank Empty Cells" description="Hide ---, .., ... on empty rows">
                  <Toggle label="" value={s.blankEmptyCells} onChange={s.setBlankEmptyCells} size="sm" />
                </SettingRow>
                <SettingRow label="Ghost Patterns" description="Show adjacent patterns dimmed behind current">
                  <Toggle label="" value={s.showGhostPatterns} onChange={s.setShowGhostPatterns} size="sm" />
                </SettingRow>
                <SettingRow label="Smooth Scrolling" description="Interpolated scrolling instead of stepped rows">
                  <Toggle label="" value={s.smoothScrolling} onChange={s.setSmoothScrolling} size="sm" />
                </SettingRow>
                <SettingRow label="Fade Pattern Edges" description="Barrel effect: rows fade in a curve from the centre row to the top and bottom">
                  <Toggle label="" value={s.patternEdgeFade} onChange={s.setPatternEdgeFade} size="sm" />
                </SettingRow>
                {s.patternEdgeFade && (
                  <SettingRow label="Edge Fade" description="How far the edge shade curves in towards the centre row">
                    <Knob
                      value={s.patternEdgeFadeAmount}
                      min={0.05}
                      max={1}
                      step={0.01}
                      defaultValue={0.35}
                      onChange={s.setPatternEdgeFadeAmount}
                      size="sm"
                      formatValue={fractionPercent}
                    />
                  </SettingRow>
                )}
              </SettingsSection>

              <SettingsSection id="pattern-views" title="Channel Fit">
                <SettingRow label="Fit all channels in the tracker" description="Shrinks the pattern text so every channel fits the width. Changing the zoom turns it off.">
                  <Toggle label="" value={s.fitAllChannelsTracker} onChange={s.setFitAllChannelsTracker} size="sm" />
                </SettingRow>
                <SettingRow label="Fit all channels on the decks" description="Same for the DJ deck pattern views.">
                  <Toggle label="" value={s.fitAllChannelsDeck} onChange={s.setFitAllChannelsDeck} size="sm" />
                </SettingRow>
                <SettingRow label="Show unused channels" description="Off: channels with no data in any pattern are hidden (never deleted). Moving the cursor right past the last channel shows the next one.">
                  <Toggle label="" value={s.showUnusedChannels} onChange={s.setShowUnusedChannels} size="sm" />
                </SettingRow>
                <SettingRow label="Show all effect columns in the cursor's channel only" description="For songs with 3 or more effect columns. The other channels show the first column, and a small dot marks a row with more commands.">
                  <Toggle label="" value={s.effectColumnsAtCursorOnly} onChange={s.setEffectColumnsAtCursorOnly} size="sm" />
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="colors" title="Colors">
                <SettingRow label="Instrument Colors" description="Notes, instrument numbers and effect commands take the instrument's color">
                  <Toggle label="" value={s.instrumentColors} onChange={s.setInstrumentColors} size="sm" />
                </SettingRow>
                {s.instrumentColors && (
                  <SettingRow label="Color By" description="Palettes from ProTracker 2.3FC, by instrument number">
                    <CustomSelect
                      value={s.instrumentColorMode}
                      onChange={(v) => s.setInstrumentColorMode(v as InstrumentColorMode)}
                      options={[
                        { value: 'category', label: 'Category' },
                        { value: 'c64', label: 'C64 Palette' },
                        { value: 'fantasy', label: 'Fantasy Palette' },
                        { value: 'nanner', label: 'Nanner Palette' },
                      ]}
                    />
                  </SettingRow>
                )}
                <SettingRow label="Channel Role Colors" description="Channels take the color of their role (bass, drums, lead); a channel's own color wins">
                  <Toggle label="" value={s.channelRoleColors} onChange={s.setChannelRoleColors} size="sm" />
                </SettingRow>
                <SettingRow label="Channel Colors on Meters and Labels" description="Scopes always draw in the channel color. Off: VU meters and channel labels keep the theme colors">
                  <Toggle label="" value={s.channelColorAccents} onChange={s.setChannelColorAccents} size="sm" />
                </SettingRow>
                <SettingRow label="Channel Color Blend" description="Track color tint on the channel header background">
                  <Knob value={s.channelColorBlend} min={0} max={50} step={1} size="sm" formatValue={percent}
                    onChange={(v) => s.setChannelColorBlend(Math.round(v))} />
                </SettingRow>
                <SettingRow label="Part Colors" description="Tint notes by the song part Auto Dub reads them as">
                  <Toggle label="" value={s.showPartColors} onChange={s.setShowPartColors} size="sm" />
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="vu" title="VU Meters">
                <SettingRow label="Mode" description={s.vuMeterMode === 'realtime' ? 'Continuous audio levels' : 'Triggered on note-on'}>
                  <CustomSelect value={s.vuMeterMode} onChange={(v) => s.setVuMeterMode(v as 'trigger' | 'realtime')}
                    options={[{ value: 'trigger', label: 'Trigger' }, { value: 'realtime', label: 'Realtime' }]} />
                </SettingRow>
                <SettingRow label="Style">
                  <CustomSelect value={s.vuMeterStyle} onChange={(v) => s.setVuMeterStyle(v as 'segments' | 'fill')}
                    options={[{ value: 'segments', label: 'Segments' }, { value: 'fill', label: 'Fill' }]} />
                </SettingRow>
                <SettingRow label="Swing Animation">
                  <Toggle label="" value={s.vuMeterSwing} onChange={s.setVuMeterSwing} size="sm" />
                </SettingRow>
                <SettingRow label="Mirror (both directions)">
                  <Toggle label="" value={s.vuMeterMirror} onChange={s.setVuMeterMirror} size="sm" />
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="visual-background" title="Visual Background">
                <SettingRow label="Enable" description="WebGL audio-reactive effects">
                  <Toggle label="" value={s.trackerVisualBg} onChange={s.setTrackerVisualBg} size="sm" />
                </SettingRow>
                {s.trackerVisualBg && (
                  <SettingRow label="Mode">
                    <CustomSelect value={String(s.trackerVisualMode)} onChange={(v) => s.setTrackerVisualMode(Number(v))}
                      options={BG_MODES.map((bg, i) => ({ value: String(i), label: getBgModeLabel(bg) }))} />
                  </SettingRow>
                )}
              </SettingsSection>

              <SettingsSection id="layout" title="Layout">
                <SettingRow label="Knob Panel">
                  <Toggle label="" value={!s.knobPanelCollapsed} onChange={(v) => s.setKnobPanelCollapsed(!v)} size="sm" />
                </SettingRow>
                <SettingRow label="Fullscreen">
                  <Toggle label="" value={s.isFullscreen} onChange={s.toggleFullscreen} size="sm" />
                </SettingRow>
              </SettingsSection>
            </>
          )}

          {/* AUDIO */}
          {showTab('audio') && (
            <>
              <SettingsSection id="engine" title="Engine">
                <SettingRow label="Master Tuning" description="The pitch of A4 for synths, samples, Furnace, Hively and libopenmpt songs. Does not reach C64 SID songs, songs played by their own Amiga or chip replayer, plugins, drum pad samples or DJ decks">
                  <Knob value={s.masterTuning} min={MASTER_TUNING_MIN} max={MASTER_TUNING_MAX} step={1} defaultValue={MASTER_TUNING_DEFAULT} size="sm"
                    formatValue={(hz) => `${Math.round(hz)} Hz`} onChange={s.setMasterTuning} />
                </SettingRow>
                <SettingRow label="Sample Interpolation" description="On: smooth (clean). Off: none (crunchy). Reaches libopenmpt playback only">
                  <Toggle label="" value={s.linearInterpolation} onChange={s.setLinearInterpolation} size="sm" />
                </SettingRow>
                <SettingRow label="BLEP Synthesis" description="Band-limited (reduces aliasing)">
                  <Toggle label="" value={s.useBLEP} onChange={s.setUseBLEP} size="sm" />
                </SettingRow>
                <SettingRow label="Next Subsong at End" description="Off: the song stops when its subsong ends">
                  <Toggle label="" value={s.autoAdvanceSubsongs} onChange={s.setAutoAdvanceSubsongs} size="sm" />
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="stereo" title="Stereo Separation">
                <SettingRow label="Algorithm">
                  <CustomSelect value={s.stereoSeparationMode} onChange={(v) => s.setStereoMode(v as 'pt2' | 'modplug')}
                    options={[{ value: 'pt2', label: 'PT2-Clone' }, { value: 'modplug', label: 'ModPlug' }]} />
                </SettingRow>
                {s.stereoSeparationMode === 'pt2' ? (
                  <SettingRow label="Separation" description="0% mono, 20% Amiga, 100% full">
                    <Knob value={s.stereoSeparation} min={0} max={100} step={5} size="sm" formatValue={percent}
                      onChange={(v) => s.setStereoSeparationValue(Math.round(v))} />
                  </SettingRow>
                ) : (
                  <SettingRow label="Separation" description="0% mono, 100% normal, 200% wide">
                    <Knob value={s.modplugSeparation} min={0} max={200} step={5} size="sm" formatValue={percent}
                      onChange={(v) => s.setModplugSeparationValue(Math.round(v))} />
                  </SettingRow>
                )}
                <SettingRow label="Headphones" description="Snaps separation to 35%, reduces SID Haas">
                  <Toggle label="" value={s.headphonesMode} onChange={s.setHeadphonesMode} size="sm" />
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="bus-gain" title="Bus Gain Balance">
                <SettingRow label="Auto-balance"
                  description={s.autoGain ? 'Auto-balancing active: plays at least 1 second to calibrate' : 'Balance sample against synth and chip engine levels'}>
                  <Toggle label="" value={s.autoGain} onChange={s.setAutoGain} size="sm" />
                </SettingRow>
                <SettingRow label="Samples">
                  <Knob value={s.sampleBusGain} min={-12} max={12} step={1} bipolar defaultValue={0} size="sm" disabled={s.autoGain}
                    formatValue={decibel} onChange={(v) => s.setSampleBusGain(Math.round(v))} />
                </SettingRow>
                <SettingRow label="Synths">
                  <Knob value={s.synthBusGain} min={-12} max={12} step={1} bipolar defaultValue={0} size="sm" disabled={s.autoGain}
                    formatValue={decibel} onChange={(v) => s.setSynthBusGain(Math.round(v))} />
                </SettingRow>
              </SettingsSection>
            </>
          )}

          {/* RECORDING */}
          {showTab('recording') && (
            <SettingsSection id="recording" title="Recording">
              <SettingRow label="Edit Step" description="Rows the cursor moves after a note">
                <CustomSelect value={String(s.editStep)} onChange={(v) => s.setEditStep(Number(v))}
                  options={Array.from({ length: 17 }, (_, i) => ({ value: String(i), label: i === 1 ? '1 row' : `${i} rows` }))} />
              </SettingRow>
              <SettingRow label="Edit Mode">
                <CustomSelect value={s.insertMode ? 'insert' : 'overwrite'}
                  onChange={(v) => { const wantInsert = v === 'insert'; if (wantInsert !== s.insertMode) s.toggleInsertMode(); }}
                  options={[
                    { value: 'overwrite', label: 'Overwrite' },
                    { value: 'insert', label: 'Insert (Shift Rows)' },
                  ]} />
              </SettingRow>
              <SettingRow label="Record Key-Off" description="Record === when keys are released">
                <Toggle label="" value={s.recReleaseEnabled} onChange={s.setRecReleaseEnabled} size="sm" />
              </SettingRow>
              <SettingRow label="Quantization">
                <Toggle label="" value={s.recQuantEnabled} onChange={s.setRecQuantEnabled} size="sm" />
                <CustomSelect value={String(s.recQuantRes)} onChange={(v) => s.setRecQuantRes(Number(v))} disabled={!s.recQuantEnabled}
                  options={[
                    { value: '1', label: '1 row' },
                    { value: '2', label: '2 rows' },
                    { value: '4', label: '4 rows (1/4)' },
                    { value: '8', label: '8 rows (1/2)' },
                    { value: '16', label: '16 rows (1 beat)' },
                  ]} />
              </SettingRow>
            </SettingsSection>
          )}

          {/* INPUT */}
          {showTab('input') && (
            <>
              <SettingsSection id="keyboard" title="Keyboard">
                <SettingRow label="Scheme" description={KEYBOARD_SCHEMES.find(sc => sc.id === s.activeScheme)?.description}>
                  <Button variant="icon" size="icon" onClick={() => setShowShortcuts(true)} title="View keybindings" aria-label="View keybindings">
                    <Keyboard size={14} />
                  </Button>
                  <CustomSelect value={s.activeScheme} onChange={(v) => s.setActiveScheme(v)}
                    options={KEYBOARD_SCHEMES.map((scheme) => ({ value: scheme.id, label: scheme.name }))} />
                </SettingRow>

                <SettingRow label="Edit behaviour"
                  description={<>Where the cursor goes after typing an instrument, volume or effect. {editBehaviourDescription(s.editBehaviour)}</>}>
                  <CustomSelect value={s.editBehaviour} onChange={(v) => s.setEditBehaviour(v as EditBehaviourChoice)}
                    options={EDIT_BEHAVIOUR_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} />
                </SettingRow>
                <SettingRow label="Effect pad key"
                  description="Hold it and move the pointer to play the effect pad. One symbol key: letters and digits belong to note entry. Typed in a text field it stays text">
                  <input type="text" aria-label="Effect pad key" maxLength={1} value={padKey}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setPadKey(e.target.value)}
                    className="w-10 h-6 text-center bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary" />
                </SettingRow>

                {Object.entries(ORIGINAL_SCHEME_LABELS).map(([schemeId, editorName]) => (
                  <SettingRow key={schemeId} label={`${editorName}: Use global keyboard scheme`}
                    description={`Off: the ${editorName} editor uses the original ${editorName} keys`}>
                    <Toggle label="" value={!!s.useGlobalSchemeFor[schemeId]} onChange={(v) => s.setUseGlobalSchemeFor(schemeId, v)} size="sm" />
                  </SettingRow>
                ))}

                <SettingRow label="Platform" description="Override Cmd/Ctrl detection">
                  <CustomSelect value={s.platformOverride} onChange={(v) => s.setPlatformOverride(v as 'auto' | 'mac' | 'pc')}
                    options={[
                      { value: 'auto', label: 'Auto-detect' },
                      { value: 'mac', label: 'Mac (Cmd)' },
                      { value: 'pc', label: 'PC (Ctrl)' },
                    ]} />
                </SettingRow>

                {/* Custom key binding editor */}
                {s.activeScheme === 'custom' && (
                  <div className="pt-3 border-t border-dark-border space-y-2">
                    <h4 className="text-[11px] font-medium text-text-secondary">Custom Bindings</h4>
                    <KeyBindingEditor platform={s.platformOverride === 'auto' ? (KeyboardNormalizer.isMac() ? 'mac' : 'pc') : s.platformOverride} />
                  </div>
                )}

                {/* FT2 macro slots: written/read from the keyboard, shown here */}
                <div className="pt-3 border-t border-dark-border">
                  <MacroSlotsPanel />
                </div>
              </SettingsSection>

              <SettingsSection id="vinyl-scratch" title="Vinyl Scratch">
                <SettingRow label="Always On" description="Scratch when stopped">
                  <Toggle label="" value={s.scratchEnabled} onChange={(v) => s.setScratchEnabled(v)} size="sm" />
                </SettingRow>
                <SettingRow label="Velocity Curve" description="Smooth momentum">
                  <Toggle label="" value={s.scratchAcceleration} onChange={(v) => s.setScratchAcceleration(v)} size="sm" />
                </SettingRow>
                <SettingRow label="Platter Weight">
                  <Knob value={s.platterMass} min={0} max={1} step={0.01} size="sm" formatValue={fractionPercent} onChange={s.setPlatterMass} />
                </SettingRow>
                <SettingRow label="Scratch Sensitivity" description="How fast the record responds to drag">
                  <Knob value={s.jogWheelSensitivity} min={0.5} max={2} step={0.01} size="sm" formatValue={fractionPercent} onChange={s.setJogWheelSensitivity} />
                </SettingRow>
                <p className="text-[10px] text-text-muted">
                  How to scratch: scroll wheel or trackpad during playback. Hold <span className="font-mono text-text-primary">Z</span> for fader cut, <span className="font-mono text-text-primary">X</span> for crab.
                </p>
              </SettingsSection>
            </>
          )}

          {/* MIDI */}
          {showTab('midi') && (
            <>
              <SettingsSection id="midi-devices" title="MIDI Devices">
                <div className="bg-dark-bgSecondary border border-dark-border rounded p-3">
                  <MIDIToolbarDropdown inline />
                </div>
              </SettingsSection>

              <SettingsSection id="midi-settings" title="MIDI Settings">
                <SettingRow label="Polyphonic Mode" description="Play multiple notes simultaneously">
                  <Toggle label="" value={s.midiPolyphonic} onChange={s.setMidiPolyphonic} size="sm" />
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="midi-tools" title="MIDI Tools">
                <SettingRow label="Controller Setup Wizard" description="Detect and configure MIDI controller">
                  <Button variant="default" size="sm" onClick={() => openTool('midi-wizard')}>Open</Button>
                </SettingRow>
                <SettingRow label="Controller Mapper" description="Visual mapping editor for knobs, faders, buttons">
                  <Button variant="default" size="sm" onClick={() => openTool('midi-mapper')}>Open</Button>
                </SettingRow>
                <SettingRow label="NKS Performance Setup" description="Parameter pages, hardware integration">
                  <Button variant="default" size="sm" onClick={() => openTool('nks-wizard')}>Open</Button>
                </SettingRow>
                <SettingRow label="NKS Library Browser" description="Browse Komplete Kontrol preset library">
                  <Button variant="default" size="sm" onClick={() => openTool('nks-library')}>Open</Button>
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="kk-light-guide" title="Komplete Kontrol Light Guide">
                <div className="bg-dark-bgSecondary border border-dark-border rounded p-3">
                  <KKLightGuidePanel />
                </div>
              </SettingsSection>
            </>
          )}

          {/* SID */}
          {showTab('sid') && (
            <>
              <SettingsSection id="sid-engine" title="SID Player Engine">
                <SettingRow label="Engine"
                  description={<>Emulation engine for C64 SID music (.sid files). A playing tune starts again from its beginning on the new engine. {sidEngine?.description}</>}>
                  <CustomSelect value={s.sidEngine} onChange={(v) => s.setSidEngine(v as SIDEngineType)}
                    options={Object.values(SID_ENGINES).map((engine) => ({
                      value: engine.id,
                      label: `${engine.name} (${engine.size})${engine.id === 'websid' ? ', recommended' : ''}`,
                    }))} />
                </SettingRow>
              </SettingsSection>

              <SettingsSection id="sid-playback" title="SID Playback">
                <SIDPlaybackSettings />
              </SettingsSection>

              <SettingsSection id="sid-filter" title="SID Filter">
                <SIDFilterSettings />
              </SettingsSection>

              <SettingsSection id="sid-stereo" title="SID Stereo">
                <SIDStereoSettings />
              </SettingsSection>

              <SettingsSection id="sid-hardware" title="SID Hardware Output">
                <p className="text-text-muted text-[10px]">Route to real MOS 6581/8580 chips via USBSID-Pico (WebUSB) or ASID (MIDI). With an output on, .sid files play through USBSID-Player (usPlayer); the engine picked above plays in software only.</p>
                {!s.webusbSupported && (
                  <p className="text-accent-warning text-[10px]">This browser has no WebUSB. Use Chrome or Edge for USBSID-Pico, or ASID over MIDI.</p>
                )}
                {!s.webusbConnected && (
                  <SettingRow label="USBSID-Pico" description="Guided setup of the USB device">
                    <Button variant="default" size="sm" onClick={() => openTool('usb-sid-wizard')}>Set Up USBSID-Pico</Button>
                  </SettingRow>
                )}
                <SettingRow label="Transport">
                  <CustomSelect value={s.sidHardwareMode}
                    onChange={(v) => { const mode = v as 'off' | 'asid' | 'webusb'; s.setSidHardwareMode(mode); s.setAsidEnabled(mode === 'asid'); }}
                    options={[
                      { value: 'off', label: 'Off (Software Only)' },
                      { value: 'webusb', label: 'WebUSB (Direct USB)' },
                      { value: 'asid', label: 'ASID (MIDI SysEx)' },
                    ]} />
                </SettingRow>

                {s.sidHardwareMode === 'webusb' && s.webusbConnected && (
                  <SettingRow label="Device" description={s.webusbDeviceName ? `Connected: ${s.webusbDeviceName}` : undefined}>
                    <Button variant="danger" size="sm"
                      onClick={async () => {
                        const { getSIDHardwareManager } = await import('@lib/sid/SIDHardwareManager');
                        await getSIDHardwareManager().deactivate(); s.setSidHardwareMode('off'); s.setWebusbConnected(false); s.setWebusbDeviceName(null);
                      }}>
                      Disconnect
                    </Button>
                  </SettingRow>
                )}

                {s.sidHardwareMode === 'asid' && s.asidSupported && (
                  <SettingRow label="ASID Device">
                    <CustomSelect value={s.asidDeviceId || ''} onChange={(v) => { s.setAsidDeviceId(v || null); getASIDDeviceManager().selectDevice(v || null); }}
                      options={s.asidDevices.length === 0
                        ? [{ value: '', label: 'No ASID devices' }]
                        : [{ value: '', label: 'Select device...' }, ...s.asidDevices.map((d) => ({ value: d.id, label: d.name }))]
                      } />
                  </SettingRow>
                )}
              </SettingsSection>
            </>
          )}

          {!searching && s.activeTab === 'engines' && <PlaybackEnginesPanel />}
          {!searching && s.activeTab === 'ai' && <AIKeysPanel />}

          {/* ABOUT */}
          {showTab('about') && (
            <>
              <SettingsSection id="about" title="About">
                <div className="text-[11px] text-text-muted space-y-1">
                  <div className="text-text-primary">DEViLBOX v1.0.0</div>
                  <div>TB-303 Acid Tracker</div>
                  <div>Settings are saved automatically</div>
                </div>
              </SettingsSection>

              <SettingsSection id="workbench" title="Workbench">
                <p className="text-[10px] text-text-muted">
                  Hold <span className="font-mono text-text-primary">Tab</span> for Exposé (fit all windows); release to restore.
                </p>
              </SettingsSection>
            </>
          )}
          </SettingsVisibleSectionsContext.Provider>
        </div>

        {/* Footer */}
        <div className="px-4 py-2 bg-dark-bgSecondary border-t border-dark-border flex justify-end">
          <Button variant="primary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      {/* Keyboard Shortcut Sheet */}
      <KeyboardShortcutSheet isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
    </div>
  );
};
