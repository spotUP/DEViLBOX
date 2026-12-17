/**
 * VibeRenderButton.tsx - "Render" for a generative VIBE firmware: pick a bar count, the firmware's own notes
 * (its MIDI out) go into new patterns at the song end (vibeNoteCapture.ts). Shown only for firmwares whose
 * info.json says generative, the same test the firmware browser uses.
 */
import React, { useEffect, useState } from 'react';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { ModalFooter } from '@components/ui/ModalFooter';
import { ModalHeader } from '@components/ui/ModalHeader';
import { CustomSelect } from '@components/common/CustomSelect';
import { notify } from '@stores/useNotificationStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useCursorStore } from '@stores/useCursorStore';
import { loadVibeFirmwareInfo } from '@/engine/vibe/vibeFirmwareParams';
import { renderVibeToPatterns } from '@/engine/vibe/vibeNoteCapture';
import type { VibeHostConfig } from '@/engine/vibe/VibeHostSynth';

export interface VibeRenderButtonProps {
  instrumentId: number;
  config: VibeHostConfig;
}

const BAR_OPTIONS = [1, 2, 4, 8, 16, 32, 64].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? 'bar' : 'bars'}` }));

export const VibeRenderButton: React.FC<VibeRenderButtonProps> = ({ instrumentId, config }) => {
  const [generative, setGenerative] = useState(false);
  const [open, setOpen] = useState(false);
  const [bars, setBars] = useState('4');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setGenerative(false);
    void loadVibeFirmwareInfo(config.firmwareId).then((info) => { if (live) setGenerative(!!info?.generative); });
    return () => { live = false; };
  }, [config.firmwareId]);

  if (!generative) return null;

  const render = async () => {
    setBusy(true);
    try {
      const { bpm, speed } = useTransportStore.getState();
      const r = await renderVibeToPatterns(instrumentId, config, Number(bars), bpm, speed, useCursorStore.getState().cursor.channelIndex);
      if (!r.notes) notify.warning(`${config.firmwareId} sent no notes: it plays without MIDI out, so there is nothing to render`);
      else {
        notify.success(`Rendered ${r.notes} notes on ${r.lanes - r.droppedLanes} channels into ${r.patterns} new patterns`);
        if (r.droppedLanes) notify.warning(`${r.droppedLanes} voices did not fit the song's channels`);
      }
      setOpen(false);
    } catch (err) {
      notify.error(`Render failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="default" size="sm" onClick={() => setOpen(true)} title="Render the firmware's own notes into new patterns">Render</Button>
      <Modal isOpen={open} onClose={() => setOpen(false)} size="sm">
        <ModalHeader title="Render to patterns" subtitle={config.firmwareId} onClose={() => setOpen(false)} />
        <div className="flex items-center gap-2 p-3 bg-dark-bg">
          <span className="text-[10px] text-text-secondary">Length</span>
          <CustomSelect value={bars} onChange={setBars} options={BAR_OPTIONS} disabled={busy} />
        </div>
        <ModalFooter>
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={() => void render()} disabled={busy}>{busy ? 'Rendering' : 'Render'}</Button>
        </ModalFooter>
      </Modal>
    </>
  );
};
