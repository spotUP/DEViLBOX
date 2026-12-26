/** Render Pattern to Sample: records the selected rows and channels, or the whole pattern, as they sound now. */
import React, { useEffect, useRef, useState } from 'react';
import { Disc } from 'lucide-react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Toggle } from '@components/controls/Toggle';
import { useDialogKeyboard } from '@hooks/useDialogKeyboard';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { notify } from '@stores/useNotificationStore';
import { currentRenderTarget, currentSlotRefusal, recordRows, storeTake, type RenderTarget, type TakeDestination } from '@/lib/export/renderRowsToSample';

interface RenderToSampleDialogProps { onClose: () => void }

type Phase = { name: 'ready' } | { name: 'recording'; row: number | null } | { name: 'saving' };

function range(one: string, many: string, from: number, to: number): string {
  return from === to ? `${one} ${from}` : `${many} ${from} to ${to}`;
}

export const RenderToSampleDialog: React.FC<RenderToSampleDialogProps> = ({ onClose }) => {
  const instrument = useInstrumentStore((s) => s.instruments.find((inst) => inst.id === s.currentInstrumentId) ?? null);
  const [target, setTarget] = useState<RenderTarget | string | null>(null);
  const [destination, setDestination] = useState<TakeDestination>('new');
  const [mono, setMono] = useState(false);
  const [phase, setPhase] = useState<Phase>({ name: 'ready' });
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { void currentRenderTarget().then(setTarget); }, []);
  // The view that holds the dialog can go away (another view opens): the take ends with it.
  useEffect(() => () => abort.current?.abort(), []);

  const span = target && typeof target !== 'string' ? target : null;
  const busy = phase.name !== 'ready';
  const canRecord = span !== null && !busy && currentSlotRefusal(instrument, destination) === null;

  const cancel = () => {
    if (phase.name === 'recording') abort.current?.abort();
    else if (phase.name === 'ready') onClose();
  };

  const record = async () => {
    if (!span || !canRecord) return;
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setPhase({ name: 'recording', row: null });
    try {
      const take = await recordRows(span, { signal: controller.signal, onRow: (row) => setPhase({ name: 'recording', row }) });
      setPhase({ name: 'saving' });
      const stored = await storeTake(take, destination, { name: `Pattern ${span.patternIndex}`, mono });
      // No free slot: the store has said so, and the choice of another destination stays open.
      if (!stored) { setPhase({ name: 'ready' }); return; }
      const turnedDown = stored.gain < 1 ? ` The mix was turned down by ${(-20 * Math.log10(stored.gain)).toFixed(1)} dB to fit.` : '';
      notify.success(`Recorded ${take.duration.toFixed(2)} s into instrument ${stored.id}.${turnedDown}`);
      onClose();
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'The recording failed.');
      setPhase({ name: 'ready' });
    }
  };

  useDialogKeyboard({ isOpen: true, onConfirm: () => { void record(); }, onCancel: cancel, confirmDisabled: !canRecord });

  const slotOption = (value: TakeDestination, label: string) => {
    const refusal = currentSlotRefusal(instrument, value);
    return { value, label: refusal ? `${label} (not possible)` : label, disabled: refusal !== null };
  };
  const slotName = instrument ? `${instrument.id} ${instrument.name}` : 'current instrument';
  const rows = span ? span.endRow - span.startRow + 1 : 0;
  const done = span && phase.name === 'recording' && phase.row !== null ? (phase.row - span.startRow + 1) / rows : phase.name === 'saving' ? 1 : 0;

  return (
    <Modal isOpen onClose={cancel} size="md" theme="modern" closeOnBackdropClick={!busy} closeOnEscape={false}>
      <ModalHeader title="Render Pattern to Sample" icon={<Disc size={18} />} onClose={cancel} theme="modern" />
      <div className="p-4 space-y-3">
        {typeof target === 'string' && <p className="text-xs text-accent-warning">{target}</p>}
        {span && (
          <p className="text-xs text-text-primary">
            {`Pattern ${span.patternIndex}, ${range('row', 'rows', span.startRow, span.endRow)}, `}
            {span.startChannel === 0 && span.endChannel === span.channelCount - 1
              ? 'all channels' : range('channel', 'channels', span.startChannel + 1, span.endChannel + 1)}
          </p>
        )}
        {busy ? (
          <div role="status" className="space-y-2">
            <p className="text-xs text-text-primary">
              {phase.name === 'saving' ? 'Saving the sample...'
                : phase.row === null ? 'Starting playback...' : `Recording row ${phase.row} of ${span?.endRow}. The song plays once in real time.`}
            </p>
            <div className="h-1.5 rounded bg-dark-bgTertiary overflow-hidden">
              <div className="h-full bg-accent-error" style={{ width: `${Math.round(done * 100)}%` }} />
            </div>
          </div>
        ) : (
          <>
            <p className="text-xs text-text-muted">
              Plays these rows once and records them with mutes, solos and channel effects. Master effects are left out, because they play on the sample again. Select a block first to record less than the pattern.
            </p>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-text-secondary">Save to</span>
              <CustomSelect
                value={destination}
                onChange={(value) => setDestination(value as TakeDestination)}
                options={[
                  { value: 'new', label: 'New instrument' },
                  slotOption('replace', `Replace the sample of ${slotName}`),
                  slotOption('overdub', `Overdub onto the sample of ${slotName}`),
                ]}
              />
            </div>
            <div className="flex"><Toggle label="Mono" value={mono} onChange={setMono} size="sm" /></div>
          </>
        )}
        {error && <p role="alert" className="text-xs text-accent-error">{error}</p>}
      </div>
      <ModalFooter theme="modern" align="right">
        <Button variant="ghost" onClick={cancel} disabled={phase.name === 'saving'}>{phase.name === 'recording' ? 'Cancel Recording' : 'Cancel'}</Button>
        <Button variant="primary" onClick={() => { void record(); }} disabled={!canRecord}>Record</Button>
      </ModalFooter>
    </Modal>
  );
};
