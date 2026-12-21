/**
 * SettingsModal - Global application settings
 * Organized into logical tabs for easier navigation.
 */

import React, { useState } from 'react';
import { X, Maximize2, Keyboard, Usb, Search } from 'lucide-react';
import { useUIStore } from '@stores/useUIStore';
import { themes, hardcoreThemes, THEME_TOKEN_GROUPS } from '@stores/useThemeStore';
import { SILVER_LIGHTS, SILVER_LIGHT_LABELS, type SilverLight } from '@components/mobile-mock/mobileMockFlag';
import { type SIDEngineType } from '@stores/useSettingsStore';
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
  SILVER_THEME_OPTION,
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
import { SettingsSection, SettingsVisibleSectionsContext } from '@components/dialogs/SettingsSection';
import { SIDPlaybackSettings } from '@components/dialogs/SIDPlaybackSettings';
import { SIDFilterSettings } from '@components/dialogs/SIDFilterSettings';
import { SIDStereoSettings } from '@components/dialogs/SIDStereoSettings';
import { filterSettingsEntries, SETTINGS_SEARCH_INDEX } from '@/lib/settingsSearch';

import { Button } from '../ui/Button';
import { THEME_MODES, type ThemeMode } from '@stores/themeMode';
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

function editBehaviourDescription(choice: EditBehaviourChoice): string {
  if (choice === 'follow-keymap') return 'The keyboard scheme decides: ProTracker, Impulse Tracker and OpenMPT edit like the original; the others use the DEViLBOX default.';
  if (choice === 'follow-format') return 'The loaded song decides: .mod like ProTracker, .xm like FastTracker 2, .it and .s3m like Impulse Tracker; otherwise the keyboard scheme.';
  return ENTRY_PROFILES[choice].description;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose }) => {
  const s = useSettingsDialog({ isOpen: true }); // DOM unmounts when closed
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

  return (
    // No backdrop (owner 2026-12-17): settings apply live, so the app behind stays visible and clickable.
    <div className="fixed inset-0 flex items-center justify-center z-[99990] p-4 pointer-events-none">
      <div
        role="dialog"
        aria-modal="false"
        tabIndex={-1}
        className="bg-ft2-bg border-2 border-ft2-border w-full max-w-2xl shadow-xl outline-none pointer-events-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-ft2-header border-b-2 border-ft2-border">
          <h2 className="text-ft2-highlight font-bold text-sm tracking-wide">SETTINGS</h2>
          <Button variant="ghost" size="sm"
            onClick={onClose}
            className="p-1 hover:bg-ft2-border transition-colors text-ft2-text hover:text-ft2-highlight focus:outline-none"
            aria-label="Close"
          >
            <X size={16} />
          </Button>
        </div>

        {/* Search */}
        <div className="px-4 py-2 border-b border-ft2-border relative">
          <Search size={12} className="absolute left-6 top-1/2 -translate-y-1/2 text-ft2-textDim pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search settings"
            aria-label="Search settings"
            autoFocus
            className="w-full bg-ft2-bg border border-ft2-border text-ft2-text text-xs font-mono pl-6 pr-6 py-1 focus:outline-none focus:border-ft2-highlight"
          />
          {searching && (
            <Button variant="ghost" size="sm"
              onClick={() => setQuery('')}
              className="absolute right-6 top-1/2 -translate-y-1/2 text-ft2-textDim hover:text-ft2-highlight focus:outline-none"
              aria-label="Clear search"
            >
              <X size={12} />
            </Button>
          )}
        </div>

        {/* Tab Bar */}
        {/* overflow-x-auto makes overflow-y auto too: nothing may reach past the row bottom (the old -mb-px did) */}
        <div className="flex border-b border-ft2-border bg-ft2-header/50 px-2 overflow-x-auto overflow-y-hidden scrollbar-ft2">
          {SETTINGS_TABS.map((tab) => (
            <Button variant="ghost" size="sm"
              key={tab.id}
              onClick={() => s.setActiveTab(tab.id)}
              className={`px-3 py-2 text-[10px] font-mono tracking-wide transition-colors whitespace-nowrap ${
                s.activeTab === tab.id
                  ? 'text-ft2-highlight border-b-2 border-ft2-highlight'
                  : 'text-ft2-textDim hover:text-ft2-text'
              }`}
            >
              {tab.label.toUpperCase()}
            </Button>
          ))}
        </div>

        {/* Content */}
        <div className="p-4 space-y-4 max-h-[60vh] overflow-y-auto scrollbar-ft2">
          <SettingsVisibleSectionsContext.Provider value={visibleSections}>
          {visibleSections && visibleSections.size === 0 && (
            <p className="text-ft2-textDim text-xs font-mono">No settings match</p>
          )}
          
          {/* ═══════════════════════════════════════════════════════════════════
              GENERAL TAB
              ═══════════════════════════════════════════════════════════════════ */}
          {showTab('general') && (
            <>
              {/* Theme */}
              <SettingsSection id="theme">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">THEME</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Theme:</label>
                    <CustomSelect
                      value={s.silverLight ? SILVER_THEME_OPTION : s.hardcoreMode ? s.previousThemeId : s.currentThemeId}
                      onChange={(v) => s.pickTheme(v)}
                      options={[...themes.map((theme) => ({ value: theme.id, label: theme.name })), { value: SILVER_THEME_OPTION, label: 'Silver 303' }]}
                      className="bg-ft2-bg border border-ft2-border text-ft2-text text-xs font-mono px-2 py-1"
                    />
                  </div>

                  {/* The Silver 303 look's light. It replaces the theme, so theme mode and format themes are off with it. */}
                  {s.silverLight && (
                    <div className="flex items-center justify-between">
                      <label className="text-ft2-text text-xs font-mono">Panel light:</label>
                      <CustomSelect
                        value={s.silverLight}
                        onChange={(v) => void s.showSilverLight(v as SilverLight)}
                        options={SILVER_LIGHTS.map((light) => ({ value: light, label: SILVER_LIGHT_LABELS[light] }))}
                        className="bg-ft2-bg border border-ft2-border text-ft2-text text-xs font-mono px-2 py-1"
                      />
                    </div>
                  )}

                  {/* "As designed" leaves every theme's own colours untouched; Dark and Light
                      generate the other variant of a theme that is not in that mode. */}
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Theme mode:</label>
                    <CustomSelect
                      value={s.themeMode}
                      onChange={(v) => s.setThemeMode(v as ThemeMode)}
                      options={THEME_MODES.map((mode) => ({ value: mode.value, label: mode.label }))}
                      className="bg-ft2-bg border border-ft2-border text-ft2-text text-xs font-mono px-2 py-1"
                    />
                  </div>

                  {/* Hardcore mode is set aside for now (owner 2026-12-07): shown only while it is
                      still on, so a user who has it on can turn it off. */}
                  {s.hardcoreMode && (
                    <>
                      <div className="flex items-center justify-between">
                        <label className="text-ft2-text text-xs font-mono">Hardcore mode:</label>
                        <Toggle label="" value={s.hardcoreMode} onChange={s.setHardcoreMode} size="sm" />
                      </div>
                      <div className="flex items-center justify-between">
                        <label className="text-ft2-text text-xs font-mono">Skin:</label>
                        <CustomSelect
                          value={s.hardcoreSkinId}
                          onChange={(v) => s.setHardcoreSkin(v)}
                          options={hardcoreThemes.map((skin) => ({ value: skin.id, label: skin.name }))}
                          className="bg-ft2-bg border border-ft2-border text-ft2-text text-xs font-mono px-2 py-1"
                        />
                      </div>
                    </>
                  )}

                  {/* Off: a loaded song's format theme applies. On: the theme above applies to every format. */}
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Use default theme everywhere:</label>
                    <Toggle label="" value={s.defaultThemeEverywhere} onChange={(v) => s.setFormatThemesEnabled(!v)} size="sm" />
                  </div>

                  {/* Try a format theme without loading a song of that format. */}
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Format theme:</label>
                    <CustomSelect
                      value={s.formatThemeKey}
                      onChange={(v) => s.tryFormatTheme(v)}
                      options={[{ value: '', label: 'None' }, ...FORMAT_THEME_KEYS.map((key) => ({ value: key, label: key }))]}
                      className="bg-ft2-bg border border-ft2-border text-ft2-text text-xs font-mono px-2 py-1"
                    />
                  </div>

                  {/* Custom Theme Editor */}
                  {s.currentThemeId === 'custom' && s.customThemeColors && (
                    <div className="border border-ft2-border rounded p-2 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] text-ft2-textDim font-mono">Copy colors from:</span>
                        <div className="flex gap-1 flex-wrap">
                          {themes.filter(t => t.id !== 'custom').map(t => (
                            <Button variant="ghost" size="sm"
                              key={t.id}
                              onClick={() => s.copyThemeToCustom(t.id)}
                              className="text-[8px] font-mono px-1.5 py-0.5 rounded border border-ft2-border text-ft2-textDim hover:border-ft2-text hover:text-ft2-text transition-colors"
                            >
                              {t.name}
                            </Button>
                          ))}
                          <Button variant="ghost" size="sm"
                            onClick={s.resetCustomTheme}
                            className="text-[8px] font-mono px-1.5 py-0.5 rounded border border-ft2-border text-ft2-textDim hover:border-accent-error hover:text-accent-error transition-colors"
                          >
                            Reset
                          </Button>
                        </div>
                      </div>
                      <div className="max-h-[200px] overflow-y-auto scrollbar-ft2 space-y-2">
                        {THEME_TOKEN_GROUPS.map(group => (
                          <div key={group.label}>
                            <span className="text-[9px] text-ft2-highlight font-mono font-bold">{group.label}</span>
                            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 mt-0.5">
                              {group.tokens.map(({ key, label }) => (
                                <div key={key} className="flex items-center gap-1.5">
                                  <input
                                    type="color"
                                    value={normalizeToHex6(s.customThemeColors![key])}
                                    onChange={(e) => s.setCustomColor(key, e.target.value)}
                                    className="w-5 h-4 border border-ft2-border rounded cursor-pointer bg-transparent [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
                                  />
                                  <span className="text-[8px] text-ft2-textDim font-mono truncate">{label}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </SettingsSection>

              {/* Display */}
              <SettingsSection id="display">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">DISPLAY</h3>
                <div className="space-y-3">
                  {/* Number Format */}
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Number Format:</label>
                    <CustomSelect
                      value={s.useHexNumbers ? 'hex' : 'dec'}
                      onChange={(v) => s.setUseHexNumbers(v === 'hex')}
                      options={[
                        { value: 'hex', label: 'Hexadecimal' },
                        { value: 'dec', label: 'Decimal' },
                      ]}
                      className="bg-ft2-bg border border-ft2-border text-ft2-text text-xs font-mono px-2 py-1"
                    />
                  </div>

                  {/* Blank Empty Cells */}
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Blank Empty Cells:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Hide ---, .., ... on empty rows</span>
                    </div>
                    <Toggle label="" value={s.blankEmptyCells} onChange={s.setBlankEmptyCells} size="sm" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Instrument Colors:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Notes, instrument numbers and effect commands take the instrument's color</span>
                    </div>
                    <Toggle label="" value={s.instrumentColors} onChange={s.setInstrumentColors} size="sm" />
                  </div>
                  {s.instrumentColors && (
                    <div className="flex items-center justify-between">
                      <div className="flex flex-col">
                        <label className="text-ft2-text text-xs font-mono">Color By:</label>
                        <span className="text-[9px] text-ft2-textDim font-mono">Palettes from ProTracker 2.3FC, by instrument number</span>
                      </div>
                      <CustomSelect
                        value={s.instrumentColorMode}
                        onChange={(v) => s.setInstrumentColorMode(v as InstrumentColorMode)}
                        options={[
                          { value: 'category', label: 'Category' },
                          { value: 'c64', label: 'C64 Palette' },
                          { value: 'fantasy', label: 'Fantasy Palette' },
                          { value: 'nanner', label: 'Nanner Palette' },
                        ]}
                        className="bg-ft2-bg border border-ft2-border text-ft2-text text-xs font-mono px-2 py-1"
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Channel Role Colors:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Channels take the color of their role (bass, drums, lead); a channel's own color wins</span>
                    </div>
                    <Toggle label="" value={s.channelRoleColors} onChange={s.setChannelRoleColors} size="sm" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Channel Colors on Meters and Labels:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Scopes always draw in the channel color. Off: VU meters and channel labels keep the theme colors</span>
                    </div>
                    <Toggle label="" value={s.channelColorAccents} onChange={s.setChannelColorAccents} size="sm" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Fade Pattern Edges:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Barrel effect: rows fade in a curve from the centre row to the top and bottom</span>
                    </div>
                    <Toggle label="" value={s.patternEdgeFade} onChange={s.setPatternEdgeFade} size="sm" />
                  </div>
                  {s.patternEdgeFade && (
                    <div className="flex items-center justify-between">
                      <div className="flex flex-col">
                        <label className="text-ft2-text text-xs font-mono">Edge Fade:</label>
                        <span className="text-[9px] text-ft2-textDim font-mono">How far the edge shade curves in towards the centre row</span>
                      </div>
                      <Knob
                        value={s.patternEdgeFadeAmount}
                        min={0.05}
                        max={1}
                        step={0.01}
                        defaultValue={0.35}
                        onChange={s.setPatternEdgeFadeAmount}
                        size="sm"
                        formatValue={(v) => `${Math.round(v * 100)}%`}
                      />
                    </div>
                  )}

                  {/* Fullscreen */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Maximize2 size={14} className="text-ft2-textDim" />
                      <label className="text-ft2-text text-xs font-mono">Fullscreen:</label>
                    </div>
                    <Toggle label="" value={s.isFullscreen} onChange={s.toggleFullscreen} size="sm" />
                  </div>

                  {/* Ghost Patterns */}
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Ghost Patterns:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Show adjacent patterns dimmed behind current</span>
                    </div>
                    <Toggle label="" value={s.showGhostPatterns} onChange={s.setShowGhostPatterns} size="sm" />
                  </div>
                  {/* Part Colors */}
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Part Colors:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Tint notes by the song part Auto Dub reads them as</span>
                    </div>
                    <Toggle label="" value={s.showPartColors} onChange={s.setShowPartColors} size="sm" />
                  </div>
                  {/* Smooth Scrolling */}
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Smooth Scrolling:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Interpolated scrolling instead of stepped rows</span>
                    </div>
                    <Toggle label="" value={s.smoothScrolling} onChange={s.setSmoothScrolling} size="sm" />
                  </div>
                </div>
              </SettingsSection>

              {/* Layout */}
              <SettingsSection id="layout">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">LAYOUT</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Knob Panel:</label>
                    <Toggle label="" value={!s.knobPanelCollapsed} onChange={(v) => s.setKnobPanelCollapsed(!v)} size="sm" />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Oscilloscope:</label>
                    <Toggle label="" value={s.oscilloscopeVisible} onChange={s.setOscilloscopeVisible} size="sm" />
                  </div>
                </div>
              </SettingsSection>
            </>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              AUDIO TAB
              ═══════════════════════════════════════════════════════════════════ */}
          {showTab('audio') && (
            <>
              {/* Engine */}
              <SettingsSection id="engine">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">ENGINE</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Sample Interpolation:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">On: smooth (clean). Off: none (crunchy). Reaches libopenmpt playback only</span>
                    </div>
                    <Toggle label="" value={s.linearInterpolation} onChange={s.setLinearInterpolation} size="sm" />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">BLEP Synthesis:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Band-limited (reduces aliasing)</span>
                    </div>
                    <Toggle label="" value={s.useBLEP} onChange={s.setUseBLEP} size="sm" />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Startup Jingle:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Disable when using MCP</span>
                    </div>
                    <Toggle label="" value={s.welcomeJingleEnabled} onChange={s.setWelcomeJingleEnabled} size="sm" />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Welcome Dialog:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Tips and what is new at start; the tips button still opens it. Add ?quiet to the URL to skip it once</span>
                    </div>
                    <Toggle label="" value={s.welcomeDialogEnabled} onChange={s.setWelcomeDialogEnabled} size="sm" />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Next Subsong at End:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Off: the song stops when its subsong ends</span>
                    </div>
                    <Toggle label="" value={s.autoAdvanceSubsongs} onChange={s.setAutoAdvanceSubsongs} size="sm" />
                  </div>
                </div>
              </SettingsSection>

              {/* Stereo */}
              <SettingsSection id="stereo">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">STEREO SEPARATION</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Algorithm:</label>
                    <div className="flex gap-1">
                      {(['pt2', 'modplug'] as const).map((m) => (
                        <Button variant="ghost" size="sm"
                          key={m}
                          onClick={() => s.setStereoMode(m)}
                          className={`text-[9px] font-mono px-2 py-0.5 rounded border transition-colors ${
                            s.stereoSeparationMode === m
                              ? 'bg-ft2-cursor border-ft2-cursor text-text-inverse'
                              : 'bg-transparent border-ft2-border text-ft2-textDim hover:border-ft2-text'
                          }`}
                        >
                          {m === 'pt2' ? 'PT2-Clone' : 'ModPlug'}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {s.stereoSeparationMode === 'pt2' ? (
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] text-ft2-textDim font-mono">0% mono · 20% Amiga · 100% full</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range" min={0} max={100} step={5} value={s.stereoSeparation}
                          onChange={(e) => s.setStereoSeparationValue(Number(e.target.value))}
                          className="w-20 accent-ft2-cursor"
                        />
                        <span className="text-ft2-text text-[10px] font-mono w-8 text-right">{s.stereoSeparation}%</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] text-ft2-textDim font-mono">0% mono · 100% normal · 200% wide</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range" min={0} max={200} step={5} value={s.modplugSeparation}
                          onChange={(e) => s.setModplugSeparationValue(Number(e.target.value))}
                          className="w-20 accent-ft2-cursor"
                        />
                        <span className="text-ft2-text text-[10px] font-mono w-8 text-right">{s.modplugSeparation}%</span>
                      </div>
                    </div>
                  )}

                  {/* Headphones mode */}
                  <div className="flex items-center justify-between pt-2 border-t border-ft2-border/40">
                    <div>
                      <span className="text-ft2-text text-[10px] font-mono">Headphones</span>
                      <span className="text-[9px] text-ft2-textDim font-mono ml-2">— snaps separation to 35%, reduces SID Haas</span>
                    </div>
                    <Toggle
                      value={s.headphonesMode}
                      label=""
                      onChange={s.setHeadphonesMode}
                    />
                  </div>
                </div>
              </SettingsSection>

              {/* Bus Gain */}
              <SettingsSection id="bus-gain">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">BUS GAIN BALANCE</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-ft2-text text-xs font-mono">Auto-balance:</span>
                    <Toggle label="" value={s.autoGain} onChange={s.setAutoGain} size="sm" />
                  </div>
                  <span className="text-[9px] text-ft2-textDim font-mono block">
                    {s.autoGain ? 'Auto-balancing active — plays at least 1s to calibrate' : 'Balance sample vs synth/chip engine levels'}
                  </span>
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] text-ft2-textDim font-mono w-16">Samples</span>
                    <div className="flex items-center gap-2">
                      <input type="range" min={-12} max={12} step={1} value={s.sampleBusGain}
                        onChange={(e) => s.setSampleBusGain(Number(e.target.value))} disabled={s.autoGain}
                        className="w-20 accent-ft2-cursor disabled:opacity-40" />
                      <span className="text-ft2-text text-[10px] font-mono w-10 text-right">
                        {s.sampleBusGain > 0 ? `+${s.sampleBusGain}` : s.sampleBusGain} dB
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] text-ft2-textDim font-mono w-16">Synths</span>
                    <div className="flex items-center gap-2">
                      <input type="range" min={-12} max={12} step={1} value={s.synthBusGain}
                        onChange={(e) => s.setSynthBusGain(Number(e.target.value))} disabled={s.autoGain}
                        className="w-20 accent-ft2-cursor disabled:opacity-40" />
                      <span className="text-ft2-text text-[10px] font-mono w-10 text-right">
                        {s.synthBusGain > 0 ? `+${s.synthBusGain}` : s.synthBusGain} dB
                      </span>
                    </div>
                  </div>
                </div>
              </SettingsSection>
            </>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              VISUAL TAB
              ═══════════════════════════════════════════════════════════════════ */}
          {showTab('visual') && (
            <>
              {/* VU Meters */}
              <SettingsSection id="vu">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">VU METERS</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Mode:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">
                        {s.vuMeterMode === 'realtime' ? 'Continuous audio levels' : 'Triggered on note-on'}
                      </span>
                    </div>
                    <div className="flex gap-1">
                      {(['trigger', 'realtime'] as const).map((m) => (
                        <Button variant="ghost" size="sm" key={m} onClick={() => s.setVuMeterMode(m)}
                          className={`text-[9px] font-mono px-2 py-0.5 rounded border transition-colors ${
                            s.vuMeterMode === m ? 'bg-ft2-cursor border-ft2-cursor text-text-inverse' : 'bg-transparent border-ft2-border text-ft2-textDim hover:border-ft2-text'
                          }`}>{m === 'trigger' ? 'Trigger' : 'Realtime'}</Button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Style:</label>
                    <div className="flex gap-1">
                      {(['segments', 'fill'] as const).map((style) => (
                        <Button variant="ghost" size="sm" key={style} onClick={() => s.setVuMeterStyle(style)}
                          className={`text-[9px] font-mono px-2 py-0.5 rounded border transition-colors ${
                            s.vuMeterStyle === style ? 'bg-ft2-cursor border-ft2-cursor text-text-inverse' : 'bg-transparent border-ft2-border text-ft2-textDim hover:border-ft2-text'
                          }`}>{style === 'segments' ? 'Segments' : 'Fill'}</Button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Swing Animation:</label>
                    <Toggle label="" value={s.vuMeterSwing} onChange={s.setVuMeterSwing} size="sm" />
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Mirror (both directions):</label>
                    <Toggle label="" value={s.vuMeterMirror} onChange={s.setVuMeterMirror} size="sm" />
                  </div>
                </div>
              </SettingsSection>

              {/* Pattern views */}
              <SettingsSection id="pattern-views">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">PATTERN VIEWS</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Fit all channels in the tracker:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Shrinks the pattern text so every channel fits the width. Changing the zoom turns it off.</span>
                    </div>
                    <Toggle label="" value={s.fitAllChannelsTracker} onChange={s.setFitAllChannelsTracker} size="sm" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Fit all channels on the decks:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Same for the DJ deck pattern views.</span>
                    </div>
                    <Toggle label="" value={s.fitAllChannelsDeck} onChange={s.setFitAllChannelsDeck} size="sm" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Show unused channels:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Off: channels with no data in any pattern are hidden (never deleted). Moving the cursor right past the last channel shows the next one.</span>
                    </div>
                    <Toggle label="" value={s.showUnusedChannels} onChange={s.setShowUnusedChannels} size="sm" />
                  </div>
                </div>
              </SettingsSection>

              {/* Visual Background */}
              <SettingsSection id="visual-background">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">VISUAL BACKGROUND</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Enable:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">WebGL audio-reactive effects</span>
                    </div>
                    <Toggle label="" value={s.trackerVisualBg} onChange={s.setTrackerVisualBg} size="sm" />
                  </div>
                  {s.trackerVisualBg && (
                    <div className="flex items-center justify-between">
                      <label className="text-ft2-text text-xs font-mono">Mode:</label>
                      <CustomSelect value={String(s.trackerVisualMode)} onChange={(v) => s.setTrackerVisualMode(Number(v))}
                        options={BG_MODES.map((bg, i) => ({ value: String(i), label: getBgModeLabel(bg) }))}
                        className="bg-ft2-bg border border-ft2-border text-ft2-text text-xs font-mono px-2 py-1" />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Channel Color Blend:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Track color tint on header background ({s.channelColorBlend}%)</span>
                    </div>
                    <input type="range" min={0} max={50} step={1} value={s.channelColorBlend}
                      onChange={(e) => s.setChannelColorBlend(Number(e.target.value))}
                      className="w-24 accent-accent-primary" />
                  </div>
                </div>
              </SettingsSection>

            </>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              RECORDING TAB
              ═══════════════════════════════════════════════════════════════════ */}
          {showTab('recording') && (
            <>
              <SettingsSection id="recording">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">RECORDING</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Edit Step:</label>
                    <div className="flex items-center gap-2">
                      <input type="number" value={s.editStep} onChange={(e) => s.setEditStep(Number(e.target.value))} min={0} max={16}
                        className="bg-ft2-bg border border-ft2-border text-ft2-text text-[10px] font-mono w-12 px-1 py-0.5" />
                      <span className="text-[9px] text-ft2-textDim font-mono">rows</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Edit Mode:</label>
                    <CustomSelect value={s.insertMode ? 'insert' : 'overwrite'}
                      onChange={(v) => { const wantInsert = v === 'insert'; if (wantInsert !== s.insertMode) s.toggleInsertMode(); }}
                      options={[
                        { value: 'overwrite', label: 'Overwrite' },
                        { value: 'insert', label: 'Insert (Shift Rows)' },
                      ]}
                      className="bg-ft2-bg border border-ft2-border text-ft2-text text-[10px] font-mono px-2 py-1" />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Record Key-Off:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Record === when keys are released</span>
                    </div>
                    <Toggle label="" value={s.recReleaseEnabled} onChange={s.setRecReleaseEnabled} size="sm" />
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Quantization:</label>
                    <div className="flex items-center gap-2">
                      <Toggle label="" value={s.recQuantEnabled} onChange={s.setRecQuantEnabled} size="sm" />
                      <CustomSelect value={String(s.recQuantRes)} onChange={(v) => s.setRecQuantRes(Number(v))} disabled={!s.recQuantEnabled}
                        options={[
                          { value: '1', label: '1 row' },
                          { value: '2', label: '2 rows' },
                          { value: '4', label: '4 rows (1/4)' },
                          { value: '8', label: '8 rows (1/2)' },
                          { value: '16', label: '16 rows (1 beat)' },
                        ]}
                        className="bg-ft2-bg border border-ft2-border text-ft2-text text-[10px] font-mono px-2 py-1" />
                    </div>
                  </div>
                </div>
              </SettingsSection>
            </>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              INPUT TAB
              ═══════════════════════════════════════════════════════════════════ */}
          {showTab('input') && (
            <>
              {/* Keyboard */}
              <SettingsSection id="keyboard">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">KEYBOARD</h3>
                <div className="space-y-3">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <label className="text-ft2-text text-xs font-mono">Scheme:</label>
                      <div className="flex items-center gap-2">
                        <Button variant="ghost" size="sm" onClick={() => setShowShortcuts(true)}
                          className="p-1.5 bg-ft2-bg border border-ft2-border text-ft2-text hover:text-ft2-highlight hover:border-ft2-highlight transition-colors" title="View keybindings">
                          <Keyboard size={14} />
                        </Button>
                        <CustomSelect value={s.activeScheme} onChange={(v) => s.setActiveScheme(v)}
                          options={KEYBOARD_SCHEMES.map((scheme) => ({ value: scheme.id, label: scheme.name }))}
                          className="bg-ft2-bg border border-ft2-border text-ft2-text text-[10px] font-mono px-2 py-1" />
                      </div>
                    </div>
                    <span className="text-[9px] text-ft2-textDim font-mono">{KEYBOARD_SCHEMES.find(sc => sc.id === s.activeScheme)?.description}</span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <div className="flex flex-col">
                        <label className="text-ft2-text text-xs font-mono">Edit behaviour:</label>
                        <span className="text-[9px] text-ft2-textDim font-mono">Where the cursor goes after typing an instrument, volume or effect</span>
                      </div>
                      <CustomSelect value={s.editBehaviour} onChange={(v) => s.setEditBehaviour(v as EditBehaviourChoice)}
                        options={EDIT_BEHAVIOUR_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                        className="bg-ft2-bg border border-ft2-border text-ft2-text text-[10px] font-mono px-2 py-1" />
                    </div>
                    <span className="text-[9px] text-ft2-textDim font-mono">{editBehaviourDescription(s.editBehaviour)}</span>
                  </div>

                  {Object.entries(ORIGINAL_SCHEME_LABELS).map(([schemeId, editorName]) => (
                    <div key={schemeId} className="flex items-center justify-between">
                      <div className="flex flex-col">
                        <label className="text-ft2-text text-xs font-mono">{editorName}: Use global keyboard scheme</label>
                        <span className="text-[9px] text-ft2-textDim font-mono">Off: the {editorName} editor uses the original {editorName} keys</span>
                      </div>
                      <Toggle label="" value={!!s.useGlobalSchemeFor[schemeId]} onChange={(v) => s.setUseGlobalSchemeFor(schemeId, v)} size="sm" />
                    </div>
                  ))}

                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Platform:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Override Cmd/Ctrl detection</span>
                    </div>
                    <CustomSelect value={s.platformOverride} onChange={(v) => s.setPlatformOverride(v as 'auto' | 'mac' | 'pc')}
                      options={[
                        { value: 'auto', label: 'Auto-detect' },
                        { value: 'mac', label: 'Mac (Cmd)' },
                        { value: 'pc', label: 'PC (Ctrl)' },
                      ]}
                      className="bg-ft2-bg border border-ft2-border text-ft2-text text-[10px] font-mono px-2 py-1" />
                  </div>
                </div>

                {/* Custom key binding editor */}
                {s.activeScheme === 'custom' && (
                  <div className="mt-4 pt-3 border-t border-ft2-border/30">
                    <h4 className="text-ft2-highlight text-[10px] font-bold mb-2 tracking-wide">CUSTOM BINDINGS</h4>
                    <KeyBindingEditor platform={s.platformOverride === 'auto' ? (KeyboardNormalizer.isMac() ? 'mac' : 'pc') : s.platformOverride} />
                  </div>
                )}

                {/* FT2 macro slots: written/read from the keyboard, shown here */}
                <div className="mt-4 pt-3 border-t border-ft2-border/30">
                  <MacroSlotsPanel />
                </div>
              </SettingsSection>

              {/* Vinyl Scratch */}
              <SettingsSection id="vinyl-scratch">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">VINYL SCRATCH</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Always On:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Scratch when stopped</span>
                    </div>
                    <Toggle label="" value={s.scratchEnabled} onChange={(v) => s.setScratchEnabled(v)} size="sm" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Velocity Curve:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Smooth momentum</span>
                    </div>
                    <Toggle label="" value={s.scratchAcceleration} onChange={(v) => s.setScratchAcceleration(v)} size="sm" />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="text-ft2-text text-xs font-mono">Platter Weight:</label>
                    <div className="flex items-center gap-2">
                      <input type="range" min="0" max="100" value={Math.round(s.platterMass * 100)}
                        onChange={(e) => s.setPlatterMass(parseInt(e.target.value) / 100)} className="w-20 accent-ft2-cursor" />
                      <span className="text-ft2-text text-[10px] font-mono w-8 text-right">{Math.round(s.platterMass * 100)}%</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Scratch Sensitivity:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">How fast the record responds to drag</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input type="range" min="50" max="200" value={Math.round(s.jogWheelSensitivity * 100)}
                        onChange={(e) => s.setJogWheelSensitivity(parseInt(e.target.value) / 100)} className="w-20 accent-ft2-cursor" />
                      <span className="text-ft2-text text-[10px] font-mono w-8 text-right">{Math.round(s.jogWheelSensitivity * 100)}%</span>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-ft2-border/30 text-ft2-textDim text-[9px] font-mono">
                    <div className="text-ft2-highlight font-bold">How to scratch:</div>
                    <div>Scroll wheel/trackpad during playback</div>
                    <div>Hold <kbd className="px-1 py-0.5 bg-ft2-border text-ft2-text rounded text-[8px]">Z</kbd> = fader cut · <kbd className="px-1 py-0.5 bg-ft2-border text-ft2-text rounded text-[8px]">X</kbd> = crab</div>
                  </div>
                </div>
              </SettingsSection>
            </>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              MIDI TAB
              ═══════════════════════════════════════════════════════════════════ */}
          {showTab('midi') && (
            <>
              {/* MIDI Devices */}
              <SettingsSection id="midi-devices">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">MIDI DEVICES</h3>
                <div className="bg-dark-bgSecondary/40 border border-dark-border/50 rounded p-3">
                  <MIDIToolbarDropdown inline />
                </div>
              </SettingsSection>

              {/* MIDI Settings */}
              <SettingsSection id="midi-settings">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">MIDI SETTINGS</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <label className="text-ft2-text text-xs font-mono">Polyphonic Mode:</label>
                      <span className="text-[9px] text-ft2-textDim font-mono">Play multiple notes simultaneously</span>
                    </div>
                    <Toggle label="" value={s.midiPolyphonic} onChange={s.setMidiPolyphonic} size="sm" />
                  </div>
                </div>
              </SettingsSection>

              {/* MIDI Tools */}
              <SettingsSection id="midi-tools">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">MIDI TOOLS</h3>
                <div className="space-y-2">
                  <Button variant="ghost" size="sm" onClick={() => { onClose(); useUIStore.getState().openModal('midi-wizard'); }}
                    className="w-full flex items-center gap-2 px-3 py-2 bg-accent-secondary/10 border border-accent-secondary/30 rounded text-left hover:bg-accent-secondary/20 transition-colors">
                    <span className="text-accent-secondary text-xs">🎛</span>
                    <div className="flex-1">
                      <p className="text-xs text-ft2-highlight font-mono">Controller Setup Wizard</p>
                      <p className="text-[9px] text-ft2-textDim font-mono">Detect and configure MIDI controller</p>
                    </div>
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { onClose(); useUIStore.getState().openModal('midi-mapper'); }}
                    className="w-full flex items-center gap-2 px-3 py-2 bg-accent-primary/10 border border-accent-primary/30 rounded text-left hover:bg-accent-primary/20 transition-colors">
                    <span className="text-accent-primary text-xs">🎚</span>
                    <div className="flex-1">
                      <p className="text-xs text-ft2-highlight font-mono">Controller Mapper</p>
                      <p className="text-[9px] text-ft2-textDim font-mono">Visual mapping editor for knobs, faders, buttons</p>
                    </div>
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { onClose(); useUIStore.getState().openModal('nks-wizard'); }}
                    className="w-full flex items-center gap-2 px-3 py-2 bg-accent-warning/10 border border-accent-warning/30 rounded text-left hover:bg-accent-warning/20 transition-colors">
                    <span className="text-accent-warning text-xs">🎹</span>
                    <div className="flex-1">
                      <p className="text-xs text-ft2-highlight font-mono">NKS Performance Setup</p>
                      <p className="text-[9px] text-ft2-textDim font-mono">Parameter pages, hardware integration</p>
                    </div>
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { onClose(); useUIStore.getState().openModal('nks-library'); }}
                    className="w-full flex items-center gap-2 px-3 py-2 bg-accent-secondary/10 border border-accent-secondary/30 rounded text-left hover:bg-accent-secondary/20 transition-colors">
                    <span className="text-accent-secondary text-xs">📚</span>
                    <div className="flex-1">
                      <p className="text-xs text-ft2-highlight font-mono">NKS Library Browser</p>
                      <p className="text-[9px] text-ft2-textDim font-mono">Browse Komplete Kontrol preset library</p>
                    </div>
                  </Button>
                </div>
              </SettingsSection>

              {/* KK Light Guide */}
              <SettingsSection id="kk-light-guide">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">KK LIGHT GUIDE</h3>
                <div className="bg-dark-bgSecondary/40 border border-dark-border/50 rounded p-3">
                  <KKLightGuidePanel />
                </div>
              </SettingsSection>
            </>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              SID TAB
              ═══════════════════════════════════════════════════════════════════ */}
          {showTab('sid') && (
            <>
              {/* SID Engine */}
              <SettingsSection id="sid-engine">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">SID PLAYER ENGINE</h3>
                <p className="text-ft2-textDim text-[9px] font-mono mb-2">Choose emulation engine for C64 SID music (.sid files). A playing tune starts again from its beginning on the new engine.</p>
                <div className="space-y-2">
                  {Object.values(SID_ENGINES).map((engine) => (
                    <label key={engine.id}
                      className={`block p-2 border cursor-pointer transition-colors ${s.sidEngine === engine.id ? 'bg-ft2-rowEven border-ft2-highlight' : 'bg-transparent border-ft2-border hover:bg-ft2-rowEven/50'}`}>
                      <div className="flex items-center gap-2">
                        <input type="radio" name="sidEngine" value={engine.id} checked={s.sidEngine === engine.id}
                          onChange={(e) => s.setSidEngine(e.target.value as SIDEngineType)} className="accent-ft2-highlight" />
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-ft2-text text-[10px] font-mono font-bold">{engine.name}</span>
                            <span className="text-ft2-textDim text-[9px] font-mono">{engine.size}</span>
                            {engine.id === 'websid' && <span className="text-ft2-highlight text-[9px] font-mono">(Recommended)</span>}
                          </div>
                          <div className="text-ft2-textDim text-[9px] font-mono mt-0.5">{engine.description}</div>
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </SettingsSection>

              {/* SID Hardware */}
              <SettingsSection id="sid-playback">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">SID PLAYBACK</h3>
                <SIDPlaybackSettings />
              </SettingsSection>

              <SettingsSection id="sid-filter">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">SID FILTER</h3>
                <SIDFilterSettings />
              </SettingsSection>

              <SettingsSection id="sid-stereo">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide">SID STEREO</h3>
                <SIDStereoSettings />
              </SettingsSection>

              <SettingsSection id="sid-hardware">
                <h3 className="text-ft2-highlight text-xs font-bold mb-3 tracking-wide flex items-center gap-2">
                  <Usb size={14} className="text-ft2-highlight" />
                  SID HARDWARE OUTPUT
                </h3>
                <p className="text-ft2-textDim text-[9px] font-mono mb-2">Route to real MOS 6581/8580 chips via USBSID-Pico (WebUSB) or ASID (MIDI). With an output on, .sid files play through USBSID-Player (usPlayer); the engine picked above plays in software only.</p>
                {!s.webusbConnected && (
                  <Button variant="default" size="sm" className="mb-2 text-[10px] font-mono"
                    onClick={() => { onClose(); useUIStore.getState().openModal('usb-sid-wizard'); }}>
                    Set Up USBSID-Pico
                  </Button>
                )}
                {!s.webusbSupported && (
                  <p className="text-accent-warning text-[9px] font-mono mb-2">This browser has no WebUSB. Use Chrome or Edge for USBSID-Pico, or ASID over MIDI.</p>
                )}
                <div className="flex flex-col gap-1 mb-2">
                  <label className="text-ft2-text text-[9px] font-mono">Transport:</label>
                  <CustomSelect value={s.sidHardwareMode}
                    onChange={(v) => { const mode = v as 'off' | 'asid' | 'webusb'; s.setSidHardwareMode(mode); s.setAsidEnabled(mode === 'asid'); }}
                    options={[
                      { value: 'off', label: 'Off — Software Only' },
                      { value: 'webusb', label: 'WebUSB — Direct USB' },
                      { value: 'asid', label: 'ASID — MIDI SysEx' },
                    ]}
                    className="bg-ft2-bg border border-ft2-border text-ft2-text text-[10px] font-mono px-2 py-1" />
                </div>

                {s.sidHardwareMode === 'webusb' && s.webusbConnected && (
                  <div className="pl-2 space-y-2 border-l border-ft2-border ml-1">
                    <Button variant="ghost" size="sm"
                      onClick={async () => {
                        const { getSIDHardwareManager } = await import('@lib/sid/SIDHardwareManager');
                        await getSIDHardwareManager().deactivate(); s.setSidHardwareMode('off'); s.setWebusbConnected(false); s.setWebusbDeviceName(null);
                      }}
                      className="px-3 py-1 text-[10px] font-mono border border-accent-error text-accent-error">
                      Disconnect
                    </Button>
                    {s.webusbConnected && s.webusbDeviceName && <span className="text-ft2-highlight text-[9px] font-mono">Connected: {s.webusbDeviceName}</span>}
                  </div>
                )}

                {s.sidHardwareMode === 'asid' && s.asidSupported && (
                  <div className="pl-2 space-y-2 border-l border-ft2-border ml-1">
                    <CustomSelect value={s.asidDeviceId || ''} onChange={(v) => { s.setAsidDeviceId(v || null); getASIDDeviceManager().selectDevice(v || null); }}
                      options={s.asidDevices.length === 0
                        ? [{ value: '', label: 'No ASID devices' }]
                        : [{ value: '', label: 'Select device...' }, ...s.asidDevices.map((d) => ({ value: d.id, label: d.name }))]
                      }
                      className="bg-ft2-bg border border-ft2-border text-ft2-text text-[10px] font-mono px-2 py-1" />
                  </div>
                )}
              </SettingsSection>
            </>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              ABOUT TAB
              ═══════════════════════════════════════════════════════════════════ */}
          {!searching && s.activeTab === 'engines' && <PlaybackEnginesPanel />}
          {!searching && s.activeTab === 'ai' && <AIKeysPanel />}

          {showTab('about') && (
            <>
              <SettingsSection id="about">
                <div className="text-ft2-textDim text-[10px] font-mono space-y-1 mb-4">
                  <div className="text-ft2-highlight font-bold">DEViLBOX v1.0.0</div>
                  <div>TB-303 Acid Tracker</div>
                  <div className="text-ft2-highlight">Settings are saved automatically</div>
                </div>
              </SettingsSection>

              <SettingsSection id="modland">
                <h3 className="text-ft2-highlight text-xs font-bold mb-2 tracking-wide">MODLAND INTEGRATION</h3>
                <p className="text-ft2-textDim text-[9px] font-mono mb-2">Contribution modal for unknown modules. Clear dismissed files to re-enable.</p>
                <Button variant="ghost" size="sm" onClick={() => { useModlandContributionModal.getState().clearDismissedHashes(); alert('Cleared'); }}
                  className="px-3 py-1.5 bg-transparent border border-ft2-border text-ft2-text text-[10px] font-mono hover:bg-ft2-rowEven transition-colors">
                  CLEAR DISMISSED FILES
                </Button>
              </SettingsSection>

              <SettingsSection id="workbench">
                <h3 className="text-ft2-highlight text-xs font-bold mb-2 tracking-wide">WORKBENCH</h3>
                <div className="text-[9px] text-ft2-textDim font-mono">
                  <span className="text-ft2-highlight">Tab</span> — hold for Exposé (fit all windows) · release to restore
                </div>
              </SettingsSection>

              <SettingsSection id="danger-zone">
                <h3 className="text-accent-error text-xs font-bold mb-2 tracking-wide">DANGER ZONE</h3>
                <p className="text-ft2-textDim text-[9px] font-mono mb-2">Clear all state and reset to factory defaults. Your project will be lost if not exported.</p>
                <Button variant="ghost" size="sm"
                  onClick={() => {
                    if (!confirm('Clear all app state and reload?')) return;
                    s.handleClearState();
                  }}
                  className="px-3 py-1.5 bg-transparent border border-accent-error/60 text-accent-error text-[10px] font-mono hover:bg-accent-error/10 transition-colors">
                  CLEAR ALL STATE & RELOAD
                </Button>
              </SettingsSection>
            </>
          )}
          </SettingsVisibleSectionsContext.Provider>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-ft2-header border-t-2 border-ft2-border flex justify-end">
          <Button variant="ghost" size="sm" onClick={onClose}
            className="px-4 py-1.5 bg-ft2-cursor border border-ft2-cursor text-ft2-bg text-xs hover:bg-ft2-highlight hover:border-ft2-highlight transition-colors focus:outline-none">
            CLOSE
          </Button>
        </div>
      </div>

      {/* Keyboard Shortcut Sheet */}
      <KeyboardShortcutSheet isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
    </div>
  );
};
