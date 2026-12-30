/**
 * Control lists for the round 3 mock screens: dub deck, piano roll, arrangement, song information, help and save.
 * Every row names the real file and a text that stands at that control in it (`anchor`), so a test can prove the
 * row is a real control (__tests__/round3Inventories.test.tsx). The mock screens are drawn from these lists, so a
 * listed control cannot be left out by accident. Mock data only: nothing here reaches the engine.
 */

/** `gesture`: a touch on a drawn surface, shown as a line of instruction. `tab`: the control is a tab of the mock. */
export type ControlKind = 'button' | 'hold' | 'toggle' | 'select' | 'fader' | 'knob' | 'text' | 'area' | 'gesture' | 'tab';

export interface ViewControl {
  id: string;
  label: string;
  kind: ControlKind;
  /** The page (tab) of the mock the control stands on; `pinned` never leaves the screen. */
  page: string;
  section?: string;
  /** Real source file, from src/components. */
  file: string;
  /** A text that stands at this control in `file`. */
  anchor: string;
  options?: readonly string[];
  /** `each`: drawn once per channel. `aimed`: drawn once, for the aimed channel. */
  channel?: 'each' | 'aimed';
  danger?: boolean;
  /** Why the control has no place on a phone or tablet. Such a row is never drawn. */
  notApplicable?: string;
}

export interface MockPage { id: string; label: string }

type Extra = Partial<Pick<ViewControl, 'section' | 'options' | 'channel' | 'danger' | 'notApplicable'>>;
const from = (file: string) => (id: string, label: string, kind: ControlKind, page: string, anchor: string, extra: Extra = {}): ViewControl =>
  ({ id, label, kind, page, file, anchor, ...extra });

/** Rows a screen draws: not a tab, and with a place on a touch screen. */
export const drawnControls = (controls: readonly ViewControl[], page?: string): ViewControl[] =>
  controls.filter((c) => !c.notApplicable && c.kind !== 'tab' && (page === undefined || c.page === page));

/** "N of M" of a screen: every row that has a place (drawn or a tab) against every row. */
export const placedCount = (controls: readonly ViewControl[]): { placed: number; total: number } =>
  ({ placed: controls.filter((c) => !c.notApplicable).length, total: controls.length });

/* --------------------------------------------------------------- Dub deck */

export const DUB_PAGES: readonly MockPage[] = [
  { id: 'moves', label: 'Moves' }, { id: 'channels', label: 'Channels' }, { id: 'bus', label: 'Bus' },
  { id: 'deck', label: 'Deck' }, { id: 'auto', label: 'Auto Dub' }, { id: 'school', label: 'School' },
];

export interface DubMove { id: string; label: string; group: 'click' | 'rate' | 'hold' | 'toggle' }

/** GLOBAL_MOVES of DubDeckStrip.tsx, in its order, with the short labels written out. */
export const DUB_MOVES: readonly DubMove[] = [
  { id: 'springSlam', label: 'Slam', group: 'click' }, { id: 'springKick', label: 'Kick', group: 'click' },
  { id: 'snareCrack', label: 'Crack', group: 'click' }, { id: 'sonarPing', label: 'Ping', group: 'click' },
  { id: 'radioRiser', label: 'Radio', group: 'click' }, { id: 'subSwell', label: 'Sub', group: 'click' },
  { id: 'transportTapeStop', label: 'Tape Stop', group: 'hold' },
  { id: 'reverseEcho', label: 'Reverse', group: 'click' }, { id: 'backwardReverb', label: 'Backward', group: 'click' },
  { id: 'delayTimeThrow', label: 'Throw', group: 'click' },
  { id: 'delayPreset380', label: '380 ms', group: 'rate' }, { id: 'delayPresetDotted', label: 'Dotted', group: 'rate' },
  { id: 'delayPresetQuarter', label: '1/4', group: 'rate' }, { id: 'delayPreset8th', label: '1/8', group: 'rate' },
  { id: 'delayPresetTriplet', label: 'Triplet', group: 'rate' }, { id: 'delayPreset16th', label: '1/16', group: 'rate' },
  { id: 'delayPresetDoubler', label: 'Doubler', group: 'rate' },
  { id: 'hpfRise', label: 'Rise', group: 'hold' }, { id: 'filterDrop', label: 'Filter', group: 'hold' },
  { id: 'tapeStop', label: 'Dub Mute', group: 'hold' }, { id: 'masterDrop', label: 'Drop', group: 'hold' },
  { id: 'versionDrop', label: 'Version Drop', group: 'hold' }, { id: 'riddimSection', label: 'Riddim', group: 'hold' },
  { id: 'toast', label: 'Toast', group: 'hold' }, { id: 'dubSiren', label: 'Siren', group: 'hold' },
  { id: 'tubbyScream', label: 'Scream', group: 'hold' }, { id: 'oscBass', label: 'Bass', group: 'hold' },
  { id: 'crushBass', label: 'Crush Bass', group: 'hold' }, { id: 'ghostReverb', label: 'Ghost', group: 'hold' },
  { id: 'stereoDoubler', label: 'Wide', group: 'toggle' }, { id: 'tapeWobble', label: 'Wobble', group: 'toggle' },
  { id: 'subHarmonic', label: 'Sub Harmonic', group: 'toggle' }, { id: 'combSweep', label: 'Liquid', group: 'toggle' },
  { id: 'eqSweep', label: 'Sweep', group: 'toggle' }, { id: 'ringMod', label: 'Ring', group: 'toggle' },
  { id: 'voltageStarve', label: 'Starve', group: 'toggle' }, { id: 'madProfPingPong', label: 'Ping-Pong', group: 'toggle' },
];

/** CHANNEL_OPS of dub/channelOps.ts: the moves fired on the aimed channel. */
export const DUB_CHANNEL_OPS: ReadonlyArray<{ id: string; label: string; hold?: boolean }> = [
  { id: 'channelMute', label: 'Mute', hold: true }, { id: 'channelThrow', label: 'Throw' }, { id: 'echoThrow', label: 'Echo' },
  { id: 'skankEchoThrow', label: 'Skank' }, { id: 'skankFloatThrow', label: 'Float' }, { id: 'dubStab', label: 'Dub Stab' },
  { id: 'echoBuildUp', label: 'Build' }, { id: 'bassEmphasis', label: 'Bass Emphasis' },
];

/** AUTO_DUB_RULE_MOVES of engine/dub/AutoDub.ts: one "may fire" switch each in the Auto Dub settings. */
export const AUTO_DUB_MOVES: readonly string[] = [
  'backwardReverb', 'channelMute', 'channelShape', 'channelThrow', 'combSweep', 'delayPreset16th', 'delayPreset380',
  'delayPreset8th', 'delayPresetDotted', 'delayPresetDoubler', 'delayPresetQuarter', 'delayPresetTriplet', 'delayTimeThrow',
  'dubSiren', 'dubStab', 'echoBuildUp', 'echoThrow', 'eqSweep', 'filterDrop', 'ghostReverb', 'hpfRise', 'madProfPingPong',
  'masterDrop', 'radioRiser', 'reverseEcho', 'riddimSection', 'ringMod', 'skankEchoThrow', 'skankFloatThrow', 'snareCrack',
  'sonarPing', 'springKick', 'springSlam', 'stereoDoubler', 'subHarmonic', 'subSwell', 'tapeStop', 'tapeWobble',
  'transportTapeStop', 'versionDrop', 'voltageStarve',
];

const MOVE_SECTION: Record<DubMove['group'], string> = {
  click: 'Tap: fires once', rate: 'Echo rate: tap to set, tap again to restore', hold: 'Hold: sounds while pressed', toggle: 'Switch: stays on',
};
const deck = from('dub/DubDeckStrip.tsx');
const shape = from('dub/ChannelShapeSlot.tsx');
const preset = from('dub/DubBusPresetBar.tsx');
const auto = from('dub/AutoDubPanel.tsx');
const school = from('dub/DubSchoolPanel.tsx');
const ONCE = 'The same control as the one on the Auto Dub page; drawn once';

export const DUB_DECK_CONTROLS: readonly ViewControl[] = [
  // The deck's own four tabs, and where each lands here.
  deck('tab-perform', 'Perform', 'tab', 'moves', "'perform'"),
  deck('tab-eq', 'Equalizer', 'tab', 'bus', "'eq'"),
  deck('tab-bus', 'Bus', 'tab', 'bus', "'bus'"),
  deck('tab-school', 'School', 'tab', 'school', "'school'"),

  // Never leaves the screen.
  deck('hold-all', 'Hold All Channels', 'hold', 'pinned', 'HOLD all channels'),
  deck('move:transportTapeStop', 'Tape Stop', 'hold', 'pinned', "moveId: 'transportTapeStop'"),
  deck('kill', 'Kill', 'button', 'pinned', 'Drain the bus + disarm recording', { danger: true }),

  // Moves page: the pads, in the deck's four groups.
  ...DUB_MOVES.filter((m) => m.id !== 'transportTapeStop').map((m) =>
    deck(`move:${m.id}`, m.label, m.group === 'hold' ? 'hold' : m.group === 'click' ? 'button' : 'toggle', 'moves', `moveId: '${m.id}'`, { section: MOVE_SECTION[m.group] })),

  // Channels page.
  deck('aim', 'Aim', 'button', 'channels', 'title={isTarget', { section: 'Aim the channel moves', channel: 'each' }),
  deck('aim-all', 'Every Channel', 'button', 'channels', 'targetChannels.length === 1', { section: 'Aim the channel moves' }),
  ...DUB_CHANNEL_OPS.map((op) => from('dub/channelOps.ts')(`op:${op.id}`, op.label, op.hold ? 'hold' : 'button', 'channels', `moveId: '${op.id}'`, { section: 'Moves on the aimed channel' })),
  deck('role', 'Role', 'select', 'channels', 'DUB_ROLE_OPTIONS', { section: 'The aimed channel', channel: 'aimed' }),
  shape('shape', 'Sound Shaping', 'select', 'channels', 'sound shaping', { section: 'The aimed channel', channel: 'aimed' }),
  shape('shape-amount', 'Shaping Amount', 'knob', 'channels', 'spec.paramLabel', { section: 'The aimed channel', channel: 'aimed' }),
  deck('spring-send', 'Spring Send', 'fader', 'channels', 'dry spring reverb send', { section: 'The aimed channel', channel: 'aimed' }),
  deck('comb-sweep', 'Comb Sweep', 'fader', 'channels', 'per-channel comb sweep', { section: 'The aimed channel', channel: 'aimed' }),
  deck('send', 'Dub Send', 'fader', 'channels', 'dub send —', { section: 'Dub sends', channel: 'each' }),
  deck('master-send', 'Master Dub Send', 'fader', 'channels', 'Master dub send', { section: 'Dub sends' }),
  deck('all-none', 'All or None', 'button', 'channels', 'Zero all channel sends', { section: 'Dub sends' }),

  // Bus page.
  deck('bass', 'Bass', 'fader', 'bus', 'label="Bass"', { section: 'Master: shapes the whole mix' }),
  deck('mid', 'Mid', 'fader', 'bus', 'label="Mid"', { section: 'Master: shapes the whole mix' }),
  deck('width', 'Width', 'fader', 'bus', 'label="Width"', { section: 'Master: shapes the whole mix' }),
  deck('sweep', 'Sweep', 'fader', 'bus', 'label="Sweep"', { section: 'Sweep' }),
  deck('sweep-rate', 'Sweep Rate', 'fader', 'bus', 'label="Rate"', { section: 'Sweep' }),
  deck('sweep-mode', 'Sweep Mode', 'select', 'bus', 'Sweep mode — Phaser or Comb', { section: 'Sweep', options: ['Phaser', 'Comb'] }),
  deck('equalizer', 'Open the Return Equalizer', 'button', 'bus', 'Fil4EqPanel', { section: 'Equalizer' }),

  // Deck page: the header row of the real deck.
  deck('bus-on', 'Dub Bus', 'toggle', 'deck', 'Dub Bus is on — click to switch it off', { section: 'Bus' }),
  deck('record', 'Record', 'toggle', 'deck', 'Arm recording (clears previous dub curves)', { section: 'Bus' }),
  deck('compare', 'Compare', 'toggle', 'deck', 'dubBusStash', { section: 'Bus' }),
  deck('bleed', 'Bus Bleed', 'toggle', 'deck', 'Bus Bleed ON', { section: 'Bus' }),
  deck('chorus', 'Chorus', 'toggle', 'deck', 'Master Chorus ON', { section: 'Bus' }),
  deck('club', 'Club Simulator', 'toggle', 'deck', 'Club Simulator ON', { section: 'Bus' }),
  deck('quantize', 'Quantize', 'toggle', 'deck', 'Quantize ON', { section: 'Bus' }),
  deck('audition', 'Audition Send', 'hold', 'deck', 'Hold to hear the send without its colour stages', { section: 'Bus' }),
  deck('style', 'Dub Style', 'select', 'deck', 'title="Dub style', { section: 'Sound',
    options: ['Custom', 'King Tubby', 'Scientist', 'Lee "Scratch" Perry', 'Mad Professor', 'Prince Jammy'] }),
  deck('style-audition', 'Audition Style', 'button', 'deck', 'Audition ${currentStyle.label}', { section: 'Sound' }),
  deck('engine', 'Echo Engine', 'select', 'deck', 'title="Echo engine', { section: 'Sound',
    options: ['Space Echo', 'RE-201 Tape', 'AnotherDelay', 'BBD Echo', 'Tape Echo 2', 'Tape Echo (Loop Wear)'] }),
  deck('chain', 'Chain Order', 'select', 'deck', 'Chain order: echo, then spring', { section: 'Sound',
    options: ['Echo, then Spring', 'Spring, then Echo', 'Echo and Spring Side by Side'] }),
  deck('sub-mode', 'Sub Harmonic Mode', 'select', 'deck', 'SUB_HARMONIC_MODE_OPTIONS', { section: 'Sound', options: ['Pulse', 'Bed'] }),
  deck('siren-voice', 'Siren Voice', 'select', 'deck', 'Voice the Siren pad plays on a manual fire', { section: 'Sound' }),
  deck('deck-shape', 'Deck Shape', 'select', 'deck', 'Dub Deck shape: the generic deck', { section: 'Sound' }),
  deck('return-gain', 'Return Gain', 'fader', 'deck', "DUB_BUS_PARAMS['dub.returnGain'].label", { section: 'Levels' }),
  deck('echo-intensity', 'Echo Intensity', 'fader', 'deck', "DUB_BUS_PARAMS['dub.echoIntensity'].label", { section: 'Levels' }),
  deck('vinyl', 'Vinyl Wear', 'fader', 'deck', 'Vinyl wear:', { section: 'Levels' }),
  deck('microphone', 'Microphone', 'toggle', 'deck', 'Microphone off — click to', { section: 'Levels' }),
  deck('microphone-gain', 'Microphone Gain', 'fader', 'deck', 'Mic gain:', { section: 'Levels' }),
  preset('preset', 'Bus Preset', 'select', 'deck', 'Set the whole bus: echo, spring', { section: 'Presets' }),
  preset('preset-save', 'Save Preset', 'button', 'deck', 'Save the current bus as a preset', { section: 'Presets' }),
  preset('preset-delete', 'Delete Preset', 'button', 'deck', 'Delete "${userMatch.name}"', { section: 'Presets', danger: true }),
  preset('preset-name', 'Preset Name', 'text', 'deck', 'Save Bus Preset', { section: 'Save preset sheet' }),
  preset('preset-cancel', 'Cancel', 'button', 'deck', 'setSaving(false)}>Cancel', { section: 'Save preset sheet' }),
  preset('preset-confirm', 'Save', 'button', 'deck', 'disabled={!name.trim()}>Save', { section: 'Save preset sheet' }),
  deck('expand', 'Expand Dub Deck', 'button', 'deck', 'setStripCollapsed(false)', { notApplicable: 'The deck is a full page here, so it has no collapsed state' }),
  deck('collapse', 'Collapse Dub Deck', 'button', 'deck', '<BottomPanelClose panel="dub"', { notApplicable: 'The deck is a full page here, so it has no collapsed state' }),
  deck('resize', 'Resize the Dub Deck', 'fader', 'deck', 'label="Resize the Dub Deck"', { notApplicable: 'The deck is a full page here, so it has no height to drag' }),

  // Auto Dub page: the header's Auto Dub controls and the settings panel in one place.
  deck('auto-settings', 'Auto Dub Settings', 'tab', 'auto', 'aria-label="Auto Dub settings"'),
  auto('auto-open', 'Auto Dub', 'tab', 'auto', 'Auto Dub — autonomous dub performer'),
  deck('auto-on', 'Auto Dub', 'toggle', 'auto', 'title={autoDubEnabled', { section: 'Performer' }),
  deck('auto-intensity', 'Auto Dub Intensity', 'fader', 'auto', 'Auto Dub intensity:', { section: 'Performer' }),
  deck('auto-equalizer', 'Auto Dub Equalizer', 'select', 'auto', 'Auto Dub EQ: ${autoDubEqMode}', { section: 'Performer', options: ['Off', 'Sweeps', 'Improv', 'Both'] }),
  auto('auto-depth', 'Equalizer Depth', 'fader', 'auto', 'setEqDepthMult(Number(e.target.value))', { section: 'Performer' }),
  auto('auto-clear-sends', 'Clear All Sends', 'button', 'auto', 'Clear all channel dub sends to 0', { section: 'Performer' }),
  auto('auto-reset-moves', 'Allow Every Move', 'button', 'auto', 'setBlacklist([])', { section: 'Moves Auto Dub may fire' }),
  ...AUTO_DUB_MOVES.map((m) => auto(`auto-move:${m}`, m, 'toggle', 'auto', 'AUTO_DUB_RULE_MOVES', { section: 'Moves Auto Dub may fire' })),
  auto('auto-school', 'Dub School', 'tab', 'school', 'Dub School</Button>'),
  auto('auto-on-panel', 'Auto Dub', 'toggle', 'auto', 'label="Auto Dub"', { notApplicable: ONCE }),
  auto('auto-intensity-panel', 'Intensity', 'fader', 'auto', '(intensity * 100).toFixed(0)', { notApplicable: ONCE }),
  auto('auto-equalizer-panel', 'Equalizer Mode', 'select', 'auto', 'data-ui="button"', { notApplicable: ONCE }),

  // School page.
  school('school-lesson', 'Lesson', 'select', 'school', '<CustomSelect'),
  school('school-watch', 'Watch', 'button', 'school', 'startWatch()'),
  school('school-try', 'Try', 'button', 'school', 'onClick={startTry}'),
  school('school-retry', 'Retry', 'button', 'school', 'onClick={retry}'),
  school('school-close', 'Close', 'button', 'school', 'onClick={onClose}>Close', { notApplicable: 'The school is a tab here, so it has nothing to close' }),
];

/* ------------------------------------------------------------- Piano roll */

const roll = from('tracker/PianoRollView.tsx');
/**
 * The real piano roll is one canvas with five mouse actions. Each has a touch form here. Removing has two forms
 * (owner 2026-12-23: "Both"): a tap on a note, as on the desktop, and the Erase switch, under which a dragged
 * finger wipes every note it crosses. Undo is the Undo of the main menu, pinned beside Erase.
 */
export const PIANO_ROLL_CONTROLS: readonly ViewControl[] = [
  roll('place', 'Tap an empty cell to place a note', 'gesture', 'main', 'Click empty cell: place note'),
  roll('remove', 'Tap a note to remove it', 'gesture', 'main', 'Click existing note: remove note'),
  roll('erase-drag', 'With Erase on, drag a finger over notes to wipe them', 'gesture', 'main', 'Click existing note: remove note'),
  roll('erase', 'Erase', 'toggle', 'pinned', 'Click existing note: remove note'),
  from('layout/MainMenu.tsx')('undo', 'Undo', 'button', 'pinned', "id: 'undo'"),
  roll('resize', 'Drag the grip on the right edge of a note to change its length', 'gesture', 'main', 'Drag right edge: resize note length'),
  roll('zoom', 'Pitch Zoom', 'fader', 'main', 'Scroll wheel: zoom vertically'),
  roll('scroll', 'Drag the grid sideways to move in time', 'gesture', 'main', 'Shift+scroll: scroll horizontally'),
];

/* ------------------------------------------------------------ Arrangement */

export const ARRANGEMENT_PAGES: readonly MockPage[] = [{ id: 'order', label: 'Order' }, { id: 'matrix', label: 'Matrix' }];
/** Context menu ids of the real files; a held finger opens the same menu as a sheet. */
export const ORDER_MENU: ReadonlyArray<{ id: string; label: string; danger?: boolean }> = [
  { id: 'duplicate-sel', label: 'Duplicate Selected Positions' }, { id: 'delete-sel', label: 'Remove Selected Positions', danger: true },
  { id: 'duplicate', label: 'Duplicate Position' }, { id: 'insert', label: 'Insert Empty Pattern' }, { id: 'set-pattern', label: 'Set Pattern...' },
  { id: 'pattern-scale-volume', label: 'Scale Pattern Volume...' }, { id: 'pattern-fade-volume', label: 'Fade Pattern Volume...' },
  { id: 'pattern-remap-instrument', label: 'Remap Instrument in Pattern...' }, { id: 'song-remap-instrument', label: 'Remap Instrument in Song...' },
  { id: 'find-replace', label: 'Find and Replace...' }, { id: 'song-cleanup', label: 'Song Cleanup...' },
  { id: 'export-pattern-xp', label: 'Export Pattern (.xp)' }, { id: 'export-track-xt', label: 'Export Cursor Channel (.xt)' },
  { id: 'import-pattern-xp', label: 'Import Pattern (.xp)' }, { id: 'import-track-xt', label: 'Import into Cursor Channel (.xt)' },
  { id: 'delete', label: 'Remove Position', danger: true },
];
export const MATRIX_MENU: ReadonlyArray<{ id: string; label: string; danger?: boolean }> = [
  { id: 'mute-slots', label: 'Mute or Unmute Slots' }, { id: 'mute-track', label: 'Mute or Unmute Track' }, { id: 'clear-all-mutes', label: 'Clear All Slot Mutes' },
  { id: 'duplicate', label: 'Duplicate Position' }, { id: 'clone-to-new', label: 'Clone to New Pattern' }, { id: 'insert', label: 'Insert Empty Pattern' },
  { id: 'delete', label: 'Remove Position', danger: true },
];
const order = from('arrangement/PatternOrderSidebar.tsx');
const matrix = from('arrangement/PatternMatrix.tsx');
export const ARRANGEMENT_CONTROLS: readonly ViewControl[] = [
  order('order-select', 'Tap a position to go to it', 'gesture', 'order', 'Shift-click to select range'),
  order('order-several', 'Select Several', 'toggle', 'order', '⌘-click to toggle'),
  order('order-open', 'Tap a position twice to open its pattern', 'gesture', 'order', 'handleDoubleClick(posIdx)'),
  order('order-move', 'Hold a position and drag it to reorder', 'gesture', 'order', 'draggable'),
  order('order-menu', 'Hold a position for its menu', 'gesture', 'order', 'handleContextMenu(e, posIdx)'),
  order('order-add', 'Add Current Pattern to Order', 'button', 'order', 'title="Add current pattern to order"'),
  ...ORDER_MENU.map((m) => order(`order-menu:${m.id}`, m.label, 'button', 'order', `id: '${m.id}'`, { section: 'Menu of a held position', danger: m.danger })),
  matrix('matrix-mute', 'Mute Track', 'toggle', 'matrix', 'Click to mute/unmute', { section: 'Tracks', channel: 'each' }),
  matrix('matrix-position', 'Tap a position number to go to it', 'gesture', 'matrix', 'Position ${posIdx} → Pattern'),
  matrix('matrix-slot', 'Tap a slot to select it; drag to select a block', 'gesture', 'matrix', 'handleCellPointerDown'),
  matrix('matrix-menu', 'Hold a slot for its menu', 'gesture', 'matrix', 'handleContextMenu(e, posIdx, ch)'),
  matrix('matrix-add', 'Add Current Pattern to Order', 'button', 'matrix', 'Add current pattern to order (appends to end)'),
  ...MATRIX_MENU.map((m) => matrix(`matrix-menu:${m.id}`, m.label, 'button', 'matrix', `id: '${m.id}'`, { section: 'Menu of a held slot', danger: m.danger })),
];

/* ------------------------------------------------------- Song information */

/** SONG_INFO_FIELDS of lib/song/songInfo.ts, in its order. */
export const SONG_FIELDS: ReadonlyArray<{ key: string; label: string; multiline?: boolean }> = [
  { key: 'album', label: 'Album' }, { key: 'albumArtist', label: 'Album Artist' }, { key: 'trackNumber', label: 'Track Number' },
  { key: 'releaseDate', label: 'Release Date' }, { key: 'genre', label: 'Genre' }, { key: 'tags', label: 'Tags' },
  { key: 'composer', label: 'Composer' }, { key: 'arranger', label: 'Arranger' }, { key: 'group', label: 'Group' },
  { key: 'label', label: 'Label' }, { key: 'copyright', label: 'Copyright' }, { key: 'license', label: 'License' },
  { key: 'website', label: 'Website' }, { key: 'contact', label: 'Contact' }, { key: 'platform', label: 'Original Platform' },
  { key: 'bpm', label: 'BPM' }, { key: 'duration', label: 'Duration' }, { key: 'sourceFormat', label: 'Original Format' },
  { key: 'musicalKey', label: 'Key' }, { key: 'language', label: 'Language' },
  { key: 'lyrics', label: 'Lyrics', multiline: true }, { key: 'greetings', label: 'Greetings', multiline: true },
];
const meta = from('dialogs/SongMetadataModal.tsx');
const songField = (f: (typeof SONG_FIELDS)[number]): ViewControl =>
  meta(`field:${f.key}`, f.label, f.multiline ? 'area' : 'text', 'main', 'SONG_INFO_FIELDS', { section: f.multiline ? 'Text' : 'Details' });
export const SONG_INFORMATION_CONTROLS: readonly ViewControl[] = [
  meta('cover-add', 'Add or Replace Cover', 'button', 'main', "'Replace Cover' : 'Add Cover'", { section: 'Cover' }),
  meta('cover-design', 'Design Cover', 'button', 'main', 'Design Cover', { section: 'Cover' }),
  meta('cover-remove', 'Remove Cover', 'button', 'main', 'Remove Cover', { section: 'Cover' }),
  meta('name', 'Song Name', 'text', 'main', 'value={name}', { section: 'Song' }),
  meta('author', 'Author', 'text', 'main', 'value={author}', { section: 'Song' }),
  ...SONG_FIELDS.filter((f) => !f.multiline).map(songField),
  meta('description', 'Description', 'area', 'main', 'value={description}', { section: 'Text' }),
  ...SONG_FIELDS.filter((f) => f.multiline).map(songField),
  meta('cancel', 'Cancel', 'button', 'pinned', '>Cancel</Button>'),
  meta('save', 'Save', 'button', 'pinned', '>Save</Button>'),
];

/* ------------------------------------------------------------------- Help */

/** The five tabs of HelpModal.tsx, in its order. */
export const HELP_PAGES: readonly MockPage[] = [
  { id: 'manual', label: 'Manual' }, { id: 'shortcuts', label: 'Keyboard Shortcuts' }, { id: 'effects', label: 'Standard Effects' },
  { id: 'chip-effects', label: 'Chip Effects' }, { id: 'tutorial', label: 'Tutorial' },
];
const help = from('help/HelpModal.tsx');
const manual = from('help/ManualTab.tsx');
export const HELP_CONTROLS: readonly ViewControl[] = [
  ...HELP_PAGES.map((p) => help(`tab-${p.id}`, p.label, 'tab', p.id, `setActiveTab('${p.id}')`)),
  manual('manual-search', 'Search Manual', 'text', 'manual', 'placeholder="Search manual..."'),
  manual('manual-part', 'Tap a part heading in the contents to fold or unfold it', 'gesture', 'manual', 'togglePart(part.number)'),
  manual('manual-chapter', 'Tap a chapter in the contents to open it', 'gesture', 'manual', '`${ch.number}. ${ch.title}`'),
  manual('manual-previous', 'Previous Chapter', 'button', 'manual', 'Math.max(0, currentIndex - 1)'),
  manual('manual-next', 'Next Chapter', 'button', 'manual', 'Math.min(chapters.length - 1, currentIndex + 1)'),
  help('tutorial-previous', 'Previous', 'button', 'tutorial', 'h.prevTutorialStep'),
  help('tutorial-step', 'Tap a step number to go to that step', 'gesture', 'tutorial', 'h.setTutorialStep(idx)'),
  help('tutorial-next', 'Next', 'button', 'tutorial', 'h.nextTutorialStep'),
  help('close', 'Close', 'button', 'pinned', 'Close (Esc)'),
  help('close-corner', 'Close', 'button', 'pinned', 'title="Close (Esc)"', { notApplicable: 'The same action as Close at the bottom; drawn once' }),
];

/* ------------------------------------------------------------------- Save */

const menu = from('layout/MainMenu.tsx');
const files = from('dialogs/FileBrowser.tsx');
/** Save is one press (MainMenu). Save As opens the file browser in its save mode. */
export const SAVE_CONTROLS: readonly ViewControl[] = [
  menu('save', 'Save', 'button', 'main', "id: 'save'", { section: 'Save' }),
  menu('save-as', 'Save As...', 'button', 'main', "id: 'save-as'", { section: 'Save' }),
  files('source-demo', 'Demo Files', 'toggle', 'main', 'Demo Files', { section: 'Save As: where' }),
  files('source-mine', 'My Files', 'toggle', 'main', 'My Files', { section: 'Save As: where' }),
  files('source-online', 'Online', 'toggle', 'main', 'Online', { section: 'Save As: where' }),
  files('folder-access', 'Open Folder...', 'button', 'main', "'Filesystem' : 'Open Folder...'", { section: 'Save As: where' }),
  files('top-folder', 'Go to Top Folder', 'button', 'main', 'aria-label="Go to top folder"', { section: 'Save As: where' }),
  files('path', 'Tap a folder in the path to go to it', 'gesture', 'main', 'nav.setCurrentPath(target)', { section: 'Save As: where' }),
  files('filter', 'Filter This Folder', 'text', 'main', 'aria-label="Filter this folder"', { section: 'Save As: files' }),
  files('filter-clear', 'Clear Filter', 'button', 'main', 'aria-label="Clear filter"', { section: 'Save As: files' }),
  files('show-all', 'Show All Files', 'button', 'main', 'Show all files', { section: 'Save As: files' }),
  files('view-demo', 'View Demo Files Instead', 'button', 'main', 'View Demo Files Instead', { section: 'Save As: files' }),
  files('row', 'Tap a file to take its name; tap a folder to select it', 'gesture', 'main', 'nav.selectedFile', { section: 'Save As: files' }),
  files('open-folder', 'Open Folder', 'button', 'main', 'Open Folder', { section: 'Save As: files' }),
  files('select-folder', 'Select Folder', 'button', 'main', 'Select Folder', { section: 'Save As: files' }),
  files('history', 'Version History', 'button', 'main', 'aria-label="Version History"', { section: 'Save As: files' }),
  files('delete', 'Delete', 'button', 'main', 'aria-label="Delete"', { section: 'Save As: files', danger: true }),
  files('history-restore', 'Restore', 'button', 'main', 'Restore', { section: 'Version history sheet' }),
  files('history-close', 'Close Version History', 'button', 'main', 'nav.closeRevisions', { section: 'Version history sheet' }),
  files('filename', 'Filename', 'text', 'pinned', 'placeholder="Filename"'),
  files('cancel', 'Cancel', 'button', 'pinned', "'Close' : 'Cancel'"),
  files('confirm', 'Save', 'button', 'pinned', 'nav.handleSave'),
  files('close', 'Close', 'button', 'pinned', 'aria-label="Close"', { notApplicable: 'The same action as Cancel at the bottom; drawn once' }),
  files('from-disk', 'From Disk', 'button', 'main', 'From Disk', { notApplicable: 'Shown only while picking a file for another dialog, never while saving' }),
  files('browse-files', 'Browse Files...', 'button', 'main', 'Browse Files...', { notApplicable: 'Shown only while loading; the Browse tab does it' }),
];

/**
 * Change alarm: how many control tags each real file holds. When a real view gains or loses a control this
 * number moves, the test fails, and the list above has to be read against the file again.
 */
// DubDeckStrip 54 -> 52 (2026-12-28): its Expand button is now the Dub Deck button in tracker/EditorControlsBar.tsx
// (phone: the panel bar button the strip registers), its Collapse button is BottomPanelClose in ui/BottomPanel.tsx.
// 52 -> 53 (2026-12-28): the Layer A and B button of a controller shape came into the deck's header from
// ControllerShapedDeck.tsx; it is drawn only with a controller shape that has a second layer.
// PatternOrderSidebar 2 -> 4 (2026-12-29): the Order sheet of a phone held upright draws a row as a Button with a
// "..." Button beside it (the menu of the right button); its actions under the list are SheetAction from
// tracker/mobile/sheetParts.tsx. The sidebar itself is as it was.
export const REAL_CONTROL_TAGS: Readonly<Record<string, number>> = {
  'dub/DubDeckStrip.tsx': 53, 'dub/ChannelShapeSlot.tsx': 2, 'dub/DubBusPresetBar.tsx': 6, 'dub/AutoDubPanel.tsx': 9, 'dub/DubSchoolPanel.tsx': 5,
  'tracker/PianoRollView.tsx': 1, 'arrangement/PatternMatrix.tsx': 1, 'arrangement/PatternOrderSidebar.tsx': 4,
  'dialogs/SongMetadataModal.tsx': 11, 'help/HelpModal.tsx': 10, 'help/ManualTab.tsx': 7, 'dialogs/FileBrowser.tsx': 23,
};
