/**
 * Fm1DubGenerateDialog - run the DUB-1 Dub Techno Machine's own generator (in Fm1Dub.wasm) and open its piece as a
 * tracker song: DUB-1 instruments plus the events in the pattern cells (writeFm1DubSong.ts).
 */

import React, { useEffect, useState } from 'react';
import { Loader2, Wand2 } from 'lucide-react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { useDialogKeyboard } from '@hooks/useDialogKeyboard';
import { useProjectStore } from '@stores/useProjectStore';
import { loadFm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';
import { generateFm1DubSong } from '@/lib/fm1dub/writeFm1DubSong';

export interface Fm1DubGenerateDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

/** The Intro knob counts 8 bars a step */
const INTRO_STEP = 8;

const INPUT = 'w-full px-2 py-1.5 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary disabled:opacity-50';

export const Fm1DubGenerateDialog: React.FC<Fm1DubGenerateDialogProps> = ({ isOpen, onClose }) => {
  const [pieces, setPieces] = useState<string[]>([]);
  /** Each piece's own Intro knob (P_SINTRO, 8 bars a step) and the knob's top step */
  const [pieceIntros, setPieceIntros] = useState<number[]>([]);
  const [introMax, setIntroMax] = useState(0);
  const [piece, setPiece] = useState('0');
  const [intro, setIntro] = useState(32);
  const [seed, setSeed] = useState(1);
  const [bars, setBars] = useState(32);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = useProjectStore((s) => s.isDirty);

  useEffect(() => {
    if (!isOpen) return;
    let live = true;
    setError(null);
    setLoaded(false);
    loadFm1DubWasmData()
      .then((d) => {
        if (!live) return;
        const steps = d.pieces.map((p) => p.params[d.index.intro] ?? d.params[d.index.intro]?.def ?? 0);
        setPieces(d.pieces.map((p) => p.name));
        setPieceIntros(steps);
        setIntroMax(d.params[d.index.intro]?.max ?? 0);
        setIntro(INTRO_STEP * (steps[0] ?? 0));
        setPiece('0');
      })
      .catch((e: unknown) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [isOpen]);

  const seedValid = Number.isInteger(seed) && seed >= 0 && seed <= 9999;
  const barsValid = Number.isInteger(bars) && bars >= 1 && bars <= 256;
  const introValid = Number.isInteger(intro) && intro >= 0 && intro <= INTRO_STEP * introMax && intro % INTRO_STEP === 0;
  const canGenerate = !busy && pieces.length > 0 && seedValid && barsValid && introValid;

  const choosePiece = (value: string) => {
    setPiece(value);
    setIntro(INTRO_STEP * (pieceIntros[Number(value)] ?? 0));
  };

  const handleGenerate = async () => {
    if (!canGenerate) return;
    setBusy(true);
    setError(null);
    setLoaded(false);
    try {
      await generateFm1DubSong(Number(piece), seed, bars, intro / INTRO_STEP);
      setLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const { shortcuts } = useDialogKeyboard({ isOpen, onConfirm: handleGenerate, onCancel: onClose, confirmDisabled: !canGenerate });

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="sm" theme="modern" backdropOpacity="medium" closeOnBackdropClick={!busy} closeOnEscape={true}>
      <ModalHeader title="Generate Dub Techno Song" icon={<Wand2 size={18} />} onClose={onClose} theme="modern" />

      <div className="p-4 flex-1 min-h-0 space-y-4 overflow-y-auto">
        <p className="text-xs text-text-muted">
          The DUB-1 Dub Techno Machine writes a piece into the patterns and creates its instruments: chord, four pings, bass and drum kit.
        </p>
        {dirty && (
          <p className="text-[10px] font-mono text-accent-warning">
            The open song has unsaved changes. Generate replaces it; the open song is kept as a revision first.
          </p>
        )}

        <div className="grid grid-cols-3 gap-3 items-start">
          <div className="col-span-3">
            <span className="block text-[10px] font-mono text-text-muted mb-1">Piece</span>
            <CustomSelect
              value={piece}
              onChange={choosePiece}
              options={pieces.map((name, i) => ({ value: String(i), label: name }))}
              disabled={busy}
              title="Piece"
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="fm1dub-seed" className="block text-[10px] font-mono text-text-muted mb-1">Seed (0 to 9999)</label>
            <input id="fm1dub-seed" type="number" min={0} max={9999} step={1} value={seed}
              onChange={(e) => setSeed(e.target.valueAsNumber)} disabled={busy} className={INPUT} />
          </div>
          <div>
            <label htmlFor="fm1dub-bars" className="block text-[10px] font-mono text-text-muted mb-1">Bars</label>
            <input id="fm1dub-bars" type="number" min={1} max={256} step={1} value={bars}
              onChange={(e) => setBars(e.target.valueAsNumber)} disabled={busy} className={INPUT} />
          </div>
          <div>
            <label htmlFor="fm1dub-intro" className="block text-[10px] font-mono text-text-muted mb-1">Intro length (bars, 0 = none)</label>
            <input id="fm1dub-intro" type="number" min={0} max={INTRO_STEP * introMax} step={INTRO_STEP} value={intro}
              onChange={(e) => setIntro(e.target.valueAsNumber)} disabled={busy} className={INPUT} />
          </div>
        </div>
        {!seedValid && <p className="text-[10px] font-mono text-accent-warning">Seed must be a whole number from 0 to 9999.</p>}
        {!barsValid && <p className="text-[10px] font-mono text-accent-warning">Bars must be a whole number from 1 to 256.</p>}
        {!introValid && (
          <p className="text-[10px] font-mono text-accent-warning">Intro length must be a multiple of 8 bars from 0 to {INTRO_STEP * introMax}.</p>
        )}

        {busy && (
          <p role="status" className="flex items-center gap-2 text-xs font-mono text-text-secondary">
            <Loader2 size={14} className="animate-spin text-accent-primary" />
            Generating...
          </p>
        )}
        {loaded && !busy && <p role="status" className="text-xs font-mono text-accent-success">Song loaded into the tracker.</p>}
        {error && <p role="alert" className="text-xs font-mono text-accent-error whitespace-pre-wrap break-words">{error}</p>}
      </div>

      <ModalFooter theme="modern" align="right">
        <Button variant={loaded ? 'primary' : 'ghost'} onClick={onClose}>
          {loaded ? 'Close' : 'Cancel'} {shortcuts.cancel && <span className="text-xs opacity-70 ml-2">{shortcuts.cancel}</span>}
        </Button>
        <Button variant={loaded ? 'default' : 'primary'} onClick={handleGenerate} disabled={!canGenerate}>
          {busy ? 'Generating...' : 'Generate'}
        </Button>
      </ModalFooter>
    </Modal>
  );
};
