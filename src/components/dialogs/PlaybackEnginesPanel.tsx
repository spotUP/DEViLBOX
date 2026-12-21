/**
 * Settings > Playback Engines: every format of the nuade table, plus our formats UADE also plays, with the engine it plays on and what was measured.
 * One FormatEngineSelect per row; the rows are enginePickerFormats.ts's, nothing is listed here by hand.
 */
import React, { useMemo, useState } from 'react';
import { FormatEngineSelect } from '@components/common/FormatEngineSelect';
import { ENGINE_PICKER_FORMATS } from '@/engine/nuade/enginePickerFormats';

export const PlaybackEnginesPanel: React.FC = () => {
  const [filter, setFilter] = useState('');
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return ENGINE_PICKER_FORMATS.filter((f) => !q || f.label.toLowerCase().includes(q) || f.id.includes(q))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [filter]);

  return (
    <section className="space-y-3">
      <h3 className="text-[11px] font-medium text-text-secondary border-b border-dark-border pb-1">Playback Engines</h3>
      <p className="text-[10px] text-text-muted">
        Which engine plays each format: our own, UADE, or nuade (emoon/nuade, native C ports of the UADE players). The
        default of a format is what was measured against UADE; both stay selectable.
      </p>
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter formats"
        aria-label="Filter formats"
        className="w-full px-2 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px]"
      />
      <div className="space-y-2">
        {rows.map((row) => (
          <div key={row.id} data-testid={`engine-row-${row.id}`} className="flex items-start justify-between gap-3 border-b border-dark-border pb-2">
            <div className="text-[11px] text-text-primary pt-1">{row.label}</div>
            <FormatEngineSelect row={row} />
          </div>
        ))}
      </div>
    </section>
  );
};
