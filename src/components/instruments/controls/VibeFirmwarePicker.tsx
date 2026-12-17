/**
 * VibeFirmwarePicker.tsx - the VIBE host firmware button (opens VibeFirmwareBrowser) plus its licence and source line. One picker for the
 * standard editor (VibeHostControls) and the hardware view (VibeHostHardwareUI, compact, in the VibePanel slot under the
 * DATA knob, since the real VIBE has no firmware selector), so both switch firmware the same way.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { VibeHostConfig } from '@/engine/vibe/VibeHostSynth';
import { useVibeFirmwareList } from '@/engine/vibe/vibeFirmwareParams';
import { Button } from '@components/ui/Button';
import { VibeFirmwareBrowser } from '../hardware/VibeFirmwareBrowser';

export interface VibeFirmwarePickerProps {
  firmwareId: string;
  onChange: (updates: Partial<VibeHostConfig>) => void;
  /** the button alone, full width of its box (the hardware view's slot under the DATA knob) */
  compact?: boolean;
}

export const VibeFirmwarePicker: React.FC<VibeFirmwarePickerProps> = ({ firmwareId, onChange, compact }) => {
  const firmwares = useVibeFirmwareList();
  const firmware = firmwares.find((f) => f.id === firmwareId);
  const [open, setOpen] = useState(false);
  const idRef = useRef(firmwareId);
  useEffect(() => { idRef.current = firmwareId; }, [firmwareId]);

  // Param indexes and store files belong to one firmware, so a switch starts from the new firmware's defaults
  const setFirmware = useCallback((id: string) => {
    if (id !== idRef.current) onChange({ firmwareId: id, params: {}, store: {} });
  }, [onChange]);

  const button = (
    <>
      <Button variant="default" fullWidth title="Browse firmwares" onClick={() => setOpen(true)}>
        <span className="truncate">{firmware?.name ?? firmwareId}</span>
      </Button>
      <VibeFirmwareBrowser isOpen={open} onClose={() => setOpen(false)} firmwareId={firmwareId} onSelect={setFirmware} />
    </>
  );
  if (compact) return button;

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1 w-72">
        <span className="text-[10px] text-text-secondary">Firmware</span>
        {button}
      </div>
      {firmware && (
        <div className="text-[10px] text-text-muted">
          Licence {firmware.licence}.
          {firmware.sourceUrl && <> Source: <a className="text-accent-primary underline" href={firmware.sourceUrl} target="_blank" rel="noreferrer">{firmware.sourceUrl.replace(/^https?:\/\//, '')}</a></>}
        </div>
      )}
    </div>
  );
};

export default VibeFirmwarePicker;
