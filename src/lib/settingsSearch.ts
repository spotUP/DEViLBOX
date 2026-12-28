/**
 * Settings dialog search: one pure predicate plus the searchable index.
 * Each entry is one visible section of the Settings dialog. `keywords` holds the
 * row labels and description texts of that section (kept beside the section name
 * so the filter has a single source of searchable text).
 */

export interface SettingsSearchEntry {
  /** Stable id; SettingsSection in SettingsModal uses it to look itself up. */
  id: string;
  /** Tab the section lives in (matches SettingsTab). */
  tab: string;
  /** Section name as shown in the dialog. */
  section: string;
  /** Row labels and descriptions of the section. */
  keywords: string[];
}

/** True when the trimmed, lower-cased query is empty or occurs in any text. */
export function matchesSettingsQuery(query: string, texts: readonly string[]): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return texts.some((t) => t.toLowerCase().includes(q));
}

/** Entries whose section name or any keyword contains the query. Empty query returns all. */
export function filterSettingsEntries(
  entries: readonly SettingsSearchEntry[],
  query: string,
): SettingsSearchEntry[] {
  return entries.filter((e) => matchesSettingsQuery(query, [e.section, ...e.keywords]));
}

export const SETTINGS_SEARCH_INDEX: readonly SettingsSearchEntry[] = [
  { id: 'startup', tab: 'general', section: 'Startup', keywords: ['Startup Jingle', 'Disable when using MCP', 'Welcome Dialog', 'Tips and what is new at start'] },
  { id: 'modland', tab: 'general', section: 'Modland Integration', keywords: ['Contribution modal for unknown modules', 'Clear dismissed files'] },
  { id: 'plugins', tab: 'general', section: 'Plugins', keywords: ['Allowed plugins', 'Web Audio Module', 'WAM', 'Remove permission', 'other servers'] },
  { id: 'danger-zone', tab: 'general', section: 'Reset', keywords: ['Danger Zone', 'Clear all state', 'reset to factory defaults', 'reload'] },
  { id: 'theme', tab: 'appearance', section: 'Theme', keywords: ['Theme', 'Modern Dark', 'Modern Light', 'Dark mode', 'Light mode', 'Silver 303', 'Silver 303 Day', 'Silver 303 Night', 'Silver 303 Night Colour', 'Worn finish', 'Grit', 'Wear', 'Format theme', 'Follow the song', 'Keep format theme', 'Dark', 'Light', 'Copy colors from', 'custom colors'] },
  { id: 'display', tab: 'appearance', section: 'Pattern Display', keywords: ['Number Format', 'Hexadecimal', 'Decimal', 'Blank Empty Cells', 'Hide empty rows', 'Ghost Patterns', 'Show adjacent patterns dimmed behind current', 'Smooth Scrolling', 'Interpolated scrolling instead of stepped rows', 'Fade Pattern Edges', 'Edge Fade', 'Barrel effect: top and bottom rows fade out'] },
  { id: 'pattern-views', tab: 'appearance', section: 'Channel Fit', keywords: ['Pattern Views', 'Fit all channels in the tracker', 'Shrinks the pattern text so every channel fits the width', 'Fit all channels on the decks', 'Same for the DJ deck pattern views', 'Show unused channels', 'channels with no data in any pattern are hidden'] },
  { id: 'colors', tab: 'appearance', section: 'Colors', keywords: ['Instrument Colors', 'Color By', 'Palette', 'Channel Role Colors', 'Channels take the color of their role', 'Channel Colors on Meters and Labels', 'Scopes always draw in the channel color', 'VU meters and channel labels keep the theme colors', 'Channel Color Blend', 'Part Colors', 'Auto Dub'] },
  { id: 'vu', tab: 'appearance', section: 'VU Meters', keywords: ['Mode', 'Style', 'Swing Animation', 'Mirror (both directions)'] },
  { id: 'visual-background', tab: 'appearance', section: 'Visual Background', keywords: ['Enable', 'WebGL audio-reactive effects', 'Mode'] },
  { id: 'layout', tab: 'appearance', section: 'Layout', keywords: ['Knob Panel', 'Fullscreen'] },
  { id: 'engine', tab: 'audio', section: 'Engine', keywords: ['Master Tuning', 'A4', '440 Hz', 'Sample Interpolation', 'smooth (clean)', 'none (crunchy)', 'BLEP Synthesis', 'Band-limited (reduces aliasing)', 'Next Subsong at End', 'the song stops when its subsong ends'] },
  { id: 'stereo', tab: 'audio', section: 'Stereo Separation', keywords: ['Algorithm', 'Separation', 'Headphones'] },
  { id: 'bus-gain', tab: 'audio', section: 'Bus Gain Balance', keywords: ['Auto-balance', 'Samples', 'Synths'] },
  { id: 'recording', tab: 'recording', section: 'Recording', keywords: ['Edit Step', 'Edit Mode', 'Record Key-Off', 'Record === when keys are released', 'Quantization'] },
  { id: 'keyboard', tab: 'input', section: 'Keyboard', keywords: ['Scheme', 'Edit behaviour', 'Where the cursor goes after typing an instrument, volume or effect', 'Platform', 'Override Cmd/Ctrl detection', 'Keyboard shortcuts', 'Key bindings'] },
  { id: 'vinyl-scratch', tab: 'input', section: 'Vinyl Scratch', keywords: ['Always On', 'Scratch when stopped', 'Velocity Curve', 'Smooth momentum', 'Platter Weight', 'Scratch Sensitivity', 'How fast the record responds to drag'] },
  { id: 'midi-devices', tab: 'midi', section: 'MIDI Devices', keywords: ['input device', 'output device'] },
  { id: 'midi-settings', tab: 'midi', section: 'MIDI Settings', keywords: ['Polyphonic Mode', 'Play multiple notes simultaneously'] },
  { id: 'midi-tools', tab: 'midi', section: 'MIDI Tools', keywords: ['Controller Setup Wizard', 'Detect and configure MIDI controller', 'Controller Mapper', 'Visual mapping editor for knobs, faders, buttons', 'NKS'] },
  { id: 'kk-light-guide', tab: 'midi', section: 'Komplete Kontrol Light Guide', keywords: ['KK Light Guide', 'Komplete Kontrol', 'keyboard lights'] },
  { id: 'sid-engine', tab: 'sid', section: 'SID Player Engine', keywords: ['Choose emulation engine for C64 SID music', '.sid files', 'Commodore 64'] },
  { id: 'sid-playback', tab: 'sid', section: 'SID Playback', keywords: ['Chip Model Override', 'MOS 6581', 'MOS 8580', 'Clock Speed Override', 'PAL', 'NTSC', 'Audio Buffer Size', 'latency'] },
  { id: 'sid-filter', tab: 'sid', section: 'SID Filter', keywords: ['filter curve', 'SID Revision', '6581 filter', 'WebSID', 'cutoff'] },
  { id: 'sid-stereo', tab: 'sid', section: 'SID Stereo', keywords: ['Stereo Enhance', 'Headphones', 'voice pan', 'Reverb', 'panning'] },
  { id: 'sid-hardware', tab: 'sid', section: 'SID Hardware Output', keywords: ['Route to real MOS 6581/8580 chips via USB-SID-Pico', 'Transport', 'ASID', 'USB', 'WebUSB', 'USBSID', 'USBSID-Pico', 'USBSID-Player', 'usPlayer'] },
  { id: 'about', tab: 'about', section: 'About', keywords: ['DEViLBOX', 'TB-303 Acid Tracker', 'Settings are saved automatically', 'version'] },
  { id: 'workbench', tab: 'about', section: 'Workbench', keywords: ['Tab', 'hold for Expose (fit all windows)'] },
];
