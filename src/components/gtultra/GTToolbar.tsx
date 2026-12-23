/**
 * GTToolbar — Transport controls, song info, SID config for GoatTracker Ultra.
 * Uses FT2 theme classes for visual consistency with the rest of DEViLBOX.
 */

import { TutorialHelpButton } from '@components/tour/TutorialHelpButton';
import { Toggle } from '@components/controls/Toggle';
import React, { useCallback, useState, useEffect } from 'react';
import { CustomSelect } from '@components/common/CustomSelect';
import { useGTUltraStore, type GTSidModel, type GTViewMode } from '../../stores/useGTUltraStore';
import { useUIStore } from '../../stores/useUIStore';
import { getGTUltraASIDBridge } from '../../engine/gtultra/GTUltraASIDBridge';
import { SIDHardwareToggle } from '../common/SIDHardwareToggle';
import { withKey } from './gtKeyTable';
import { setGTSpeedMultiplier } from '@/lib/gtultra/sid303';

const SPEED_OPTIONS = [
  { value: '1', label: '1x (50 Hz)' },
  { value: '2', label: '2x (100 Hz)' },
  { value: '4', label: '4x (200 Hz)' },
];
import { AUTO_ADVANCE_LABEL } from './GTKeyboardHandler';

const BTN = 'px-2 py-0.5 text-[10px] font-mono border cursor-pointer transition-colors';
const BTN_DEFAULT = `${BTN} bg-ft2-header text-ft2-textDim border-ft2-border hover:bg-ft2-border hover:text-ft2-text`;
const SEL = 'bg-ft2-header text-ft2-text border border-ft2-border font-mono text-[11px] px-1 py-0';

/** View mode toggle (Pro / Studio / DAW) — DAW mode auto-switches to WebGL rendering */
const ViewModeSwitch: React.FC = () => {
  const viewMode = useGTUltraStore((s) => s.viewMode);
  const setViewMode = useGTUltraStore((s) => s.setViewMode);

  const handleSwitch = useCallback((mode: GTViewMode) => {
    setViewMode(mode);
  }, [setViewMode]);

  const modes: { id: GTViewMode; label: string }[] = [
    { id: 'pro', label: 'PRO' },
    { id: 'studio', label: 'Studio' },
    { id: 'daw', label: 'DAW' },
  ];

  return (
    <div className="flex gap-0.5">
      {modes.map(({ id, label }) => (
        <button
          key={id}
          data-tutorial-target={`gt-view-${id}`}
          onClick={() => handleSwitch(id)}
          className={`${BTN} ${viewMode === id
            ? 'bg-accent-highlight text-text-inverse border-accent-highlight'
            : BTN_DEFAULT
          }`}
          title={id === 'daw' ? 'Switch to DAW mode (visual editor)' : id === 'studio' ? 'Switch to Studio mode (sound designer and table Waveform Studio)' : 'Switch to Pro mode (hex tracker)'}
        >
          {label}
        </button>
      ))}
    </div>
  );
};

export const GTToolbar: React.FC<{ width?: number; height?: number }> = () => {
  const songAuthor = useGTUltraStore((s) => s.songAuthor);
  const sidCount = useGTUltraStore((s) => s.sidCount);
  const sidModel = useGTUltraStore((s) => s.sidModel);
  const playbackPos = useGTUltraStore((s) => s.playbackPos);
  const followPlay = useGTUltraStore((s) => s.followPlay);
  const setSidCount = useGTUltraStore((s) => s.setSidCount);
  const setSidModel = useGTUltraStore((s) => s.setSidModel);
  const multiplier = useGTUltraStore((s) => s.multiplier);
  const setFollowPlay = useGTUltraStore((s) => s.setFollowPlay);
  const recordMode = useGTUltraStore((s) => s.recordMode);
  const setRecordMode = useGTUltraStore((s) => s.setRecordMode);

  const autoAdvanceMode = useGTUltraStore((s) => s.autoAdvanceMode);
  const cycleAutoAdvanceMode = useGTUltraStore((s) => s.cycleAutoAdvanceMode);
  const viewMode = useGTUltraStore((s) => s.viewMode);
  const dawGridSnap = useGTUltraStore((s) => s.dawGridSnap);
  const setDawGridSnap = useGTUltraStore((s) => s.setDawGridSnap);
  const editorFullscreen = useUIStore((s) => s.editorFullscreen);
  // TrackerView drops the FT2 panel in DAW mode and in editor fullscreen; there this toolbar is the only Position/Speed readout.
  const ft2PanelShown = viewMode !== 'daw' && !editorFullscreen;

  return (
    <div className={`flex items-center gap-1.5 px-2 bg-ft2-header border-b border-ft2-border font-mono text-xs min-h-9 py-1 ${recordMode ? 'ring-1 ring-inset ring-accent-error/60' : ''}`}>
      {/* Controls wrap onto more rows when the column is narrow, so no label or value is hidden; the view switch stays pinned. */}
      <div className="flex flex-1 min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 [&>*]:flex-shrink-0">
      {/* Record */}
      <button
        data-tutorial-target="gt-record"
        onClick={() => setRecordMode(!recordMode)}
        className={`${BTN} border-transparent font-bold ${recordMode ? 'bg-accent-error text-text-inverse' : 'bg-ft2-header text-ft2-textDim border-ft2-border'}`}
        title={withKey('Record mode: typed notes and digits edit the pattern', 'Escape')}
      >
        Record
      </button>

      <button
        onClick={() => useGTUltraStore.getState().setKeyHelpOpen(true)}
        className={BTN_DEFAULT}
        title={withKey('Show all keyboard shortcuts', '?')}
      >
        Keys
      </button>

      <div className="w-px h-5 bg-ft2-border mx-0.5" />

      {/* Position and row: the FT2 panel shows both (Position, Row input); this readout is only for where TrackerView leaves it out. */}
      {!ft2PanelShown && (
        <span className="text-ft2-textDim" data-testid="gt-play-pos">
          Pos:<span className="text-ft2-text">{playbackPos.position.toString(16).toUpperCase().padStart(2, '0')}</span>{' '}
          Row:<span className="text-ft2-text">{playbackPos.row.toString(16).toUpperCase().padStart(2, '0')}</span>
        </span>
      )}

      {/* Song name lives in the project tab; only the author stays here. */}
      {songAuthor && <span className="text-ft2-textDim">by {songAuthor}</span>}

      <div className="flex-1" />

      {/* After entry */}
      <label className="flex items-center gap-1 text-ft2-textDim" title={withKey(`After entry: ${AUTO_ADVANCE_LABEL[autoAdvanceMode]}`, 'Shift+Z')}>
        After Entry:
        <button onClick={cycleAutoAdvanceMode} className={BTN_DEFAULT}>{autoAdvanceMode === 'note' ? 'Note' : autoAdvanceMode === 'all' ? 'All' : 'Off'}</button>
      </label>

      <div className="w-px h-5 bg-ft2-border mx-0.5" />

      {/* Follow */}
      <label className="flex items-center gap-1 cursor-pointer text-ft2-textDim" title="Follow playback">
        <Toggle label="Follow" hideLabel size="sm" value={followPlay} onChange={(v) => setFollowPlay(v)} />
        Follow
      </label>


      {/* SID config */}
      <span data-tutorial-target="gt-sid-model">
      <CustomSelect value={String(sidModel)} onChange={(v) => setSidModel(Number(v) as GTSidModel)} className={SEL} title="SID chip model"
        options={[
          { value: '0', label: '6581' },
          { value: '1', label: '8580' },
        ]}
      />
      </span>
      <CustomSelect value={String(multiplier)} onChange={(v) => setGTSpeedMultiplier(Number(v))} className={SEL}
        title="Player speed: player calls per frame. The song keeps its tempo; SID 303 envelopes and slides get finer steps"
        options={[
          ...(SPEED_OPTIONS.some((o) => o.value === String(multiplier)) ? [] : [{ value: String(multiplier), label: multiplier ? `${multiplier}x (${multiplier * 50} Hz)` : 'Half (25 Hz)' }]),
          ...SPEED_OPTIONS,
        ]}
      />
      {viewMode === 'daw' && (
        <CustomSelect value={String(dawGridSnap)} onChange={(v) => setDawGridSnap(Number(v) as typeof dawGridSnap)} className={SEL}
          title="Rows the left and right arrow keys move in the piano roll"
          options={[1, 2, 4, 8, 16].map((n) => ({ value: String(n), label: n === 1 ? 'Step 1 row' : `Step ${n} rows` }))}
        />
      )}

      <button
        onClick={() => setSidCount(sidCount === 1 ? 2 : 1)}
        title={sidCount === 1 ? 'Switch to dual SID (6ch)' : 'Switch to single SID (3ch)'}
        className={`${BTN} ${sidCount === 2 ? 'bg-accent-success text-text-inverse border-accent-success' : BTN_DEFAULT}`}
      >
        {sidCount === 2 ? '2xSID' : '1xSID'}
      </button>

      <ASIDToggle />
      <TutorialHelpButton tutorialId="gt-ultra" panel="song" label="song settings" />
      </div>

      <div className="w-px h-5 bg-ft2-border mx-0.5 flex-shrink-0" />

      {/* View mode switcher */}
      <div className="flex-shrink-0">
        <ViewModeSwitch />
      </div>
    </div>
  );
};

/** SID hardware output toggle — uses shared SIDHardwareToggle with GT ASID bridge */
const ASIDToggle: React.FC = () => {
  const [bridgeEnabled, setBridgeEnabled] = useState(() => getGTUltraASIDBridge().isEnabled);
  const [writeCount, setWriteCount] = useState(0);
  const engine = useGTUltraStore((s) => s.engine);

  useEffect(() => {
    const unsub = getGTUltraASIDBridge().onChange(setBridgeEnabled);
    setBridgeEnabled(getGTUltraASIDBridge().isEnabled);
    return unsub;
  }, []);

  useEffect(() => {
    if (!bridgeEnabled) { setWriteCount(0); return; }
    const interval = setInterval(() => {
      setWriteCount(getGTUltraASIDBridge().getWriteCount?.() ?? 0);
    }, 500);
    return () => clearInterval(interval);
  }, [bridgeEnabled]);

  const handleEnable = useCallback(() => {
    getGTUltraASIDBridge().enable();
    engine?.enableAsid(true);
  }, [engine]);

  const handleDisable = useCallback(() => {
    getGTUltraASIDBridge().disable();
    engine?.enableAsid(false);
  }, [engine]);

  return (
    <SIDHardwareToggle
      bridgeEnabled={bridgeEnabled}
      onEnable={handleEnable}
      onDisable={handleDisable}
      writeCount={writeCount}
    />
  );
};
