/**
 * SIDPlaybackSettings — C64 SID playback overrides in the Settings dialog's SID tab:
 * chip model, clock speed and audio buffer size.
 *
 * Engine choice and hardware output (ASID / USB) have their own sections in the
 * same tab; per-voice muting is the tracker's channel mute.
 */

import React from 'react';
import { useSettingsStore } from '@stores/useSettingsStore';
import { CustomSelect } from '@components/common/CustomSelect';
import type { SidBufferSizeSetting, SidChipModelSetting, SidClockSetting } from '@/lib/sid/SIDHeaderParser';

const labelClass = 'text-ft2-text text-[9px] font-mono';
const hintClass = 'text-ft2-textDim text-[9px] font-mono';

export const SIDPlaybackSettings: React.FC = () => {
  const chipModel = useSettingsStore((s) => s.sidChipModel);
  const setChipModel = useSettingsStore((s) => s.setSidChipModel);
  const clockSpeed = useSettingsStore((s) => s.sidClockSpeed);
  const setClockSpeed = useSettingsStore((s) => s.setSidClockSpeed);
  const bufferSize = useSettingsStore((s) => s.sidBufferSize);
  const setBufferSize = useSettingsStore((s) => s.setSidBufferSize);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <label className={labelClass}>Chip Model Override:</label>
        <CustomSelect
          value={chipModel}
          onChange={(v) => setChipModel(v as SidChipModelSetting)}
          options={[
            { value: 'auto', label: 'Auto (use file header)' },
            { value: '6581', label: 'MOS 6581' },
            { value: '8580', label: 'MOS 8580' },
          ]}
        />
        <p className={hintClass}>
          {chipModel === 'auto'
            ? 'Uses the chip model specified in the SID file header.'
            : chipModel === '6581'
              ? 'Original SID chip (1982). Brighter, grittier sound with filter quirks.'
              : 'Revised SID chip (1985). Cleaner sound, improved filters, lower noise.'}
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label className={labelClass}>Clock Speed Override:</label>
        <CustomSelect
          value={clockSpeed}
          onChange={(v) => setClockSpeed(v as SidClockSetting)}
          options={[
            { value: 'auto', label: 'Auto (use file header)' },
            { value: 'PAL', label: 'PAL (50 Hz)' },
            { value: 'NTSC', label: 'NTSC (60 Hz)' },
          ]}
        />
        <p className={hintClass}>
          {clockSpeed === 'auto'
            ? 'Uses the clock speed specified in the SID file header.'
            : clockSpeed === 'PAL'
              ? 'European PAL timing (985248 Hz CPU). Most C64 music is composed for PAL.'
              : 'American NTSC timing (1022727 Hz CPU). Slightly faster playback.'}
          {' '}A playing tune starts again from its beginning on the new clock. A DJ deck plays a tune rendered at load, so a deck picks it up at its next load.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label className={labelClass}>Audio Buffer Size:</label>
        <CustomSelect
          value={String(bufferSize)}
          onChange={(v) => setBufferSize((v === 'auto' ? 'auto' : Number(v)) as SidBufferSizeSetting)}
          options={[
            { value: 'auto', label: 'Auto (each engine\'s own)' },
            { value: '1024', label: '1024 samples (~23 ms)' },
            { value: '2048', label: '2048 samples (~46 ms)' },
            { value: '4096', label: '4096 samples (~93 ms)' },
            { value: '8192', label: '8192 samples (~186 ms)' },
            { value: '16384', label: '16384 samples (~372 ms)' },
          ]}
        />
        <p className={hintClass}>Smaller buffers reduce latency but may cause audio glitches on slower devices. A playing tune starts again from its beginning with the new buffer.</p>
      </div>
    </div>
  );
};
