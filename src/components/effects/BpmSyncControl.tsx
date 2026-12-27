/**
 * BpmSyncControl — Compact inline control for BPM-synced effect parameters.
 *
 * Shows a Sync toggle, note-division dropdown, and the note and time that really sound.
 */

import React, { useMemo } from 'react';
import { Clock } from 'lucide-react';
import { useTransportStore } from '@stores/useTransportStore';
import {
  SYNC_DIVISIONS,
  syncedTimeThatSounds,
  type SyncDivision,
} from '@engine/bpmSync';
import { songBeatBpm } from '@engine/songClock';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '../ui/Button';

export interface BpmSyncControlProps {
  /** The effect type, as in SYNCABLE_EFFECT_PARAMS: it decides the time that fits */
  effectType: string;
  /** Current bpmSync value (0 or 1) */
  bpmSync: number;
  /** Current syncDivision value */
  syncDivision: SyncDivision;
  /** Called when user toggles sync on/off */
  onToggleSync: (enabled: boolean) => void;
  /** Called when user selects a new division */
  onChangeDivision: (division: SyncDivision) => void;
}

const FIT_WORDS = { halved: 'halved to fit', doubled: 'doubled to fit', limit: 'limit of the effect' } as const;

const timeText = (ms: number): string => (ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`);

export const BpmSyncControl: React.FC<BpmSyncControlProps> = ({
  effectType,
  bpmSync,
  syncDivision,
  onToggleSync,
  onChangeDivision,
}) => {
  const bpm = useTransportStore((s) => songBeatBpm(s.bpm, s.beatTicks));
  const isOn = bpmSync === 1;

  const sounds = isOn ? syncedTimeThatSounds(effectType, bpm, syncDivision) : null;

  // Group divisions for the dropdown
  const grouped = useMemo(() => {
    const groups: Record<string, typeof SYNC_DIVISIONS> = {};
    for (const d of SYNC_DIVISIONS) {
      (groups[d.category] ??= []).push(d);
    }
    return groups;
  }, []);

  return (
    <div className="flex items-center gap-2 mt-2">
      {/* SYNC toggle */}
      <Button variant="default" size="sm"
        onClick={() => onToggleSync(!isOn)}
        className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-normal transition-colors ${
          isOn
            ? 'bg-accent-success text-text-inverse'
            : 'bg-dark-bgTertiary text-text-muted hover:bg-dark-bgHover'
        }`}
        title={isOn ? 'BPM sync ON — click to disable' : 'Enable BPM sync'}
      >
        <Clock size={12} />
        Sync
      </Button>

      {isOn && (
        <>
          {/* Division dropdown */}
          <CustomSelect
            value={syncDivision}
            onChange={(v) => onChangeDivision(v as SyncDivision)}
            options={Object.entries(grouped).map(([cat, divs]) => ({
              label: cat,
              options: divs.map((d) => ({
                value: d.value,
                label: d.label,
              })),
            }))}
            className="bg-dark-bgTertiary text-text-secondary text-xs rounded px-2 py-1 border border-dark-borderLight focus:outline-none focus:border-accent-success"
          />

          {/* The note and time that sound. It takes the rest of the row, so a longer text moves nothing. */}
          <span
            className="flex-1 min-w-0 truncate text-[10px] text-accent-success"
            title={sounds?.fit
              ? `This effect cannot hold the chosen note. It plays ${sounds.note ?? 'the nearest time it can'}, ${timeText(sounds.ms)}.`
              : undefined}
          >
            {sounds && (
              <>
                <span className="font-mono tabular-nums">
                  {sounds.fit && sounds.note ? `${sounds.note} ` : ''}{timeText(sounds.ms)}
                </span>
                {sounds.fit && ` ${FIT_WORDS[sounds.fit]}`}
              </>
            )}
          </span>
        </>
      )}
    </div>
  );
};
