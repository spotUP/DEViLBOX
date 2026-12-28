/**
 * Draft: the cover designer. Text, style, background and colours on the left; the cover as flat picture,
 * vinyl with sleeve, CD case and cassette with inlay on the right, all redrawn live.
 * Works: every control, picture upload, "Save picture" (PNG of the chosen mockup).
 * Drawn only: "Use as song cover", and the pattern and waveform backgrounds (demo song data, no song is loaded here).
 */
import React, { useRef, useState } from 'react';
import { Download, ImagePlus, Trash2 } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { DraftNotes, DraftSection, SELECT_CLASS } from './draftParts';
import { MOCKUP_VIEWS } from './coverDesignerMockups';
import {
  COVER_BACKGROUNDS, COVER_MOCKUPS, COVER_PALETTES, COVER_STYLES, DEFAULT_COVER_DESIGN, DEMO_PATTERN_ROWS,
  downloadBlob, pictureFileName, svgToPng,
  type CoverBackgroundId, type CoverDesign, type CoverMockupId, type CoverStyleId,
} from './coverDesignerDraftState';

const INPUT = 'h-6 w-full px-2 rounded bg-dark-bg border border-dark-borderLight text-text-primary text-[11px] focus:outline-none focus:border-accent-primary';
const LABEL = 'block text-[10px] text-text-secondary mb-0.5';
const SELECT = `${SELECT_CLASS} w-full`;

const TEXT_FIELDS: { key: 'title' | 'artist' | 'label' | 'year' | 'catalogue' | 'note'; label: string; wide?: boolean }[] = [
  { key: 'title', label: 'Title', wide: true },
  { key: 'artist', label: 'Artist', wide: true },
  { key: 'label', label: 'Label or group' },
  { key: 'year', label: 'Year' },
  { key: 'catalogue', label: 'Catalogue number', wide: true },
  { key: 'note', label: 'Note or greetings', wide: true },
];

const PALETTE_OPTIONS = COVER_PALETTES.map(({ value, label }) => ({ value, label }));

/** A picked image file as a data URL. */
const readPicture = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error ?? new Error('Could not read the picture'));
  reader.readAsDataURL(file);
});

const CoverDesignerDraft: React.FC = () => {
  const [design, setDesign] = useState<CoverDesign>(DEFAULT_COVER_DESIGN);
  const [target, setTarget] = useState<CoverMockupId>('flat');
  const [status, setStatus] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const svgRefs = useRef<Partial<Record<CoverMockupId, SVGSVGElement | null>>>({});

  // Functional updates only: a knob mid-drag never writes back an old copy of the design.
  const change = <K extends keyof CoverDesign>(key: K, value: CoverDesign[K]) => setDesign((prev) => ({ ...prev, [key]: value }));

  const pickPicture = async (file: File | undefined) => {
    if (!file) return;
    try {
      // shortcut: the picture is kept at full size, scale it like coverFromFile when this becomes product code.
      const picture = await readPicture(file);
      setDesign((prev) => ({ ...prev, picture, background: 'picture' }));
      setStatus('');
    } catch (e) {
      setStatus(`Could not read the picture: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const savePicture = async () => {
    const svg = svgRefs.current[target];
    if (!svg) return;
    const name = pictureFileName(design.title, target);
    try {
      downloadBlob(await svgToPng(svg), name);
      setStatus(`Saved ${name}`);
    } catch (e) {
      setStatus(`Could not save the picture: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <>
      <div className="flex gap-3 items-start">
        <aside className="w-72 shrink-0 flex flex-col gap-3">
          <DraftSection title="Text">
            <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
              {TEXT_FIELDS.map(({ key, label, wide }) => (
                <label key={key} className={wide ? 'col-span-2' : ''}>
                  <span className={LABEL}>{label}</span>
                  <input className={INPUT} value={design[key]} onChange={(e) => change(key, e.target.value)} />
                </label>
              ))}
            </div>
          </DraftSection>

          <DraftSection title="Look">
            <div className="flex flex-col gap-2">
              <CustomSelect prefix="Style" value={design.style} onChange={(v) => change('style', v as CoverStyleId)} options={[...COVER_STYLES]} title="How the cover is laid out" className={SELECT} />
              <CustomSelect prefix="Colours" value={design.palette} onChange={(v) => change('palette', v)} options={PALETTE_OPTIONS} title="Colours of the cover art" className={SELECT} />
              <CustomSelect prefix="Background" value={design.background} onChange={(v) => change('background', v as CoverBackgroundId)} options={[...COVER_BACKGROUNDS]} title="What lies behind the text" className={SELECT} />
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                aria-label="Picture file"
                onChange={(e) => { void pickPicture(e.target.files?.[0]); e.target.value = ''; }}
              />
              <div className="flex gap-2">
                <Button size="sm" className="font-normal" icon={<ImagePlus size={12} />} onClick={() => fileRef.current?.click()}>
                  {design.picture ? 'Replace Picture' : 'Choose Picture'}
                </Button>
                <Button variant="ghost" size="sm" className="font-normal" icon={<Trash2 size={12} />} disabled={!design.picture}
                  onClick={() => setDesign((prev) => ({ ...prev, picture: null, background: prev.background === 'picture' ? 'plain' : prev.background }))}>
                  Remove Picture
                </Button>
              </div>
              {design.background === 'picture' && !design.picture && (
                <p className="rounded bg-dark-bgTertiary px-2.5 py-2 text-[11px] text-text-secondary">No picture chosen yet. The cover shows its plain ground until you choose one.</p>
              )}
              <div className="flex items-end justify-between gap-2 pt-1">
                <Knob size="sm" label="Title Size" unit="%" step={1} min={60} max={140} defaultValue={100} value={design.titleSize} onChange={(v) => change('titleSize', v)} />
                <Knob size="sm" label="Background" unit="%" step={1} min={0} max={100} defaultValue={60} value={design.strength} onChange={(v) => change('strength', v)} title="How strongly the background shows" />
                <Knob size="sm" label="Position" step={1} min={0} max={DEMO_PATTERN_ROWS - 1} defaultValue={0} value={design.position} onChange={(v) => change('position', v)} title="Which pattern row, or which part of the waveform, the background starts at" />
                <Toggle label="Frame" size="sm" value={design.frame} onChange={(v) => change('frame', v)} title="A line around the cover" />
              </div>
            </div>
          </DraftSection>

          <DraftSection title="Use">
            <div className="flex flex-col gap-2">
              <Button variant="primary" size="sm" fullWidth className="font-normal" title="Puts the flat cover into the song"
                onClick={() => setStatus('Not wired in this draft. In the app this puts the flat cover into the song.')}>
                Use as song cover
              </Button>
              <div className="flex gap-2">
                <CustomSelect prefix="Picture" value={target} onChange={(v) => setTarget(v as CoverMockupId)} options={[...COVER_MOCKUPS]} title="Which of the four pictures to save" className={`${SELECT_CLASS} flex-1 min-w-0`} />
                <Button size="sm" className="font-normal" icon={<Download size={12} />} onClick={() => { void savePicture(); }}>Save picture</Button>
              </div>
              <p role="status" data-testid="cover-status" className="min-h-[16px] text-[11px] text-text-secondary">{status}</p>
            </div>
          </DraftSection>
        </aside>

        <div className="flex-1 min-w-0 grid grid-cols-2 gap-3">
          {COVER_MOCKUPS.map(({ value, label }) => {
            const View = MOCKUP_VIEWS[value];
            return (
              <DraftSection key={value} title={label}>
                <div className="mx-auto max-w-[560px]">
                  <View design={design} ref={(el) => { svgRefs.current[value] = el; }} />
                </div>
              </DraftSection>
            );
          })}
        </div>
      </div>

      <DraftNotes
        exists={[
          'One cover picture per song, uploaded in Song Metadata and scaled to 600 pixels.',
          'The cover and the song details are written into exported MP3, WAV, FLAC and OGG files.',
          'Song Metadata already holds title, artist, label, release date and greetings.',
        ]}
        questions={[
          'Where does the designer open: from the cover box in Song Metadata, or as its own entry in the main menu?',
          'Text: taken from Song Metadata and written back there, or kept apart for the cover only?',
          'Lettering: fonts of the computer as drawn here, or a few fonts shipped with the app so a cover looks the same everywhere?',
          'Which of the six styles stay, and is a style missing?',
        ]}
      />
    </>
  );
};

export default CoverDesignerDraft;
