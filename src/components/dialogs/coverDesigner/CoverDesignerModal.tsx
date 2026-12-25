/**
 * CoverDesignerModal - draw a cover from the song's own details. Opens from the cover box in Song Metadata.
 * The text is Song Metadata's text: every input here edits that window's fields (only the catalogue number
 * has no field there). "Use as song cover" hands the drawn cover back as that window's cover, so saving and
 * cancelling stay with Song Metadata. The art, its styles and its fonts come from coverArt.tsx and coverMockups.tsx.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Download, FileUp, ImagePlus, Palette, Trash2, Type } from 'lucide-react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import type { SongCover, SongCoverFont } from '@typedefs/project';
import { COVER_STYLES, coverFontsFor } from './coverArt';
import { COVER_FONT_OPTIONS, STYLE_DEFAULT_FONT, coverFontRow } from './coverFonts';
import { GoogleFontPicker } from './GoogleFontPicker';
import { loadGoogleFont, parseGoogleFontValue } from './googleFonts';
import { loadOwnFont, ownFontName, ownFontValue, readOwnFont } from './ownFonts';
import { INPUT, SELECT } from './designerClasses';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { MOCKUP_VIEWS } from './coverMockups';
import {
  COVER_BACKGROUNDS, COVER_MOCKUPS, COVER_PALETTES, COVER_TEXT_FIELDS, DEFAULT_COVER_LOOK, coverTitle, pictureFileName,
  type CoverBackgroundId, type CoverDesign, type CoverMockupId, type CoverSongData, type CoverText, type CoverTextKey,
} from './coverDesign';
import { coverFromSvg, downloadBlob, svgToPng } from './coverExport';
import { liveCoverSongData, liveCoverWave } from './coverSongData';

const LABEL = 'block text-[10px] text-text-muted mb-0.5';
const SECTION = 'rounded border border-dark-border bg-dark-bgSecondary p-3';
const SECTION_TITLE = 'text-[11px] font-medium text-text-primary mb-2';

const PALETTE_OPTIONS = COVER_PALETTES.map(({ value, label }) => ({ value, label }));
type Look = Omit<CoverDesign, CoverTextKey>;

/** The look of the last designed cover, so the next opening starts with it. The picture is too large to keep. */
const LOOK_KEY = 'devilbox-cover-look-v1';

function storedLook(): Look {
  const look: Look = { ...DEFAULT_COVER_LOOK, style: COVER_STYLES[0].value };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}');
    // Values of another type are left out; a name that no longer exists is drawn as the first of its list.
    const known = Object.entries(stored ?? {}).filter(([key, v]) => key !== 'picture' && key in look && typeof v === typeof look[key as keyof Look]);
    Object.assign(look, Object.fromEntries(known));
  } catch { /* damaged or blocked storage: the default look */ }
  if (look.background === 'picture') look.background = 'plain';
  return look;
}

/** The look an opening starts with. The song's own font wins over the font of the last designed cover. */
const openingLook = (songFont?: SongCoverFont): Look => ({ ...storedLook(), ...(songFont && { font: ownFontValue(songFont) }) });

/** A picked image file as a data URL. */
const readPicture = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error ?? new Error('Could not read the picture'));
  reader.readAsDataURL(file);
});

/** Line breaks of a metadata field as single spaces: the cover sets each text on one line. */
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

export interface CoverDesignerModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The Song Metadata fields a cover shows, as that window holds them now (`catalogue` is ignored). */
  text: Omit<CoverText, 'catalogue'>;
  /** Writes one field back into Song Metadata. */
  onTextChange: (key: Exclude<CoverTextKey, 'catalogue'>, value: string) => void;
  /** Takes the drawn cover as the song cover. */
  onUseCover: (cover: SongCover) => void;
  /** The own font saved in the song. */
  songFont?: SongCoverFont;
  /** Puts the own font into the song, or takes it out when the cover is no longer set in it. */
  onSongFontChange: (font: SongCoverFont | undefined) => void;
}

export const CoverDesignerModal: React.FC<CoverDesignerModalProps> = ({ isOpen, onClose, text, onTextChange, onUseCover, songFont, onSongFontChange }) => {
  const [look, setLook] = useState<Look>(() => openingLook(songFont));
  const [googleOpen, setGoogleOpen] = useState(false);
  /** How the last load of a Google font ended; a value is tried again when `googlePick` counts up. */
  const [googleFont, setGoogleFont] = useState({ value: '', error: '' });
  const [googlePick, setGooglePick] = useState(0);
  /** The last own font of this opening: it stays in the list when another font is chosen. */
  const [ownFont, setOwnFont] = useState(songFont);
  /** How the last read or load of an own font ended; every end is a new object, so the cover is drawn again. */
  const [ownFontLoad, setOwnFontLoad] = useState({ error: '' });
  const online = useOnlineStatus();
  // No home in Song Metadata: kept only while the designer is open.
  const [catalogue, setCatalogue] = useState('');
  const [song, setSong] = useState<CoverSongData>(liveCoverSongData);
  const [target, setTarget] = useState<CoverMockupId>('flat');
  const [status, setStatus] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const fontFileRef = useRef<HTMLInputElement>(null);
  const svgRefs = useRef<Partial<Record<CoverMockupId, SVGSVGElement | null>>>({});

  useEffect(() => {
    let live = true;
    void liveCoverWave().then((wave) => { if (live && wave.length) setSong((prev) => ({ ...prev, wave })); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    try { localStorage.setItem(LOOK_KEY, JSON.stringify({ ...look, picture: null })); } catch { /* full or blocked: the look lasts until the window closes */ }
  }, [look]);

  // The font a design names is loaded on opening too, again when the text needs more characters, and again when the
  // connection comes back. Every end is a new object: the cover is drawn again with the loaded font.
  const googleFamily = parseGoogleFontValue(look.font)?.family;
  const title = coverTitle(text.title);
  const fontText = `${text.artist} ${title}`;
  useEffect(() => {
    if (!parseGoogleFontValue(look.font)) return;
    let live = true;
    loadGoogleFont(look.font, fontText).then(
      () => { if (live) setGoogleFont({ value: look.font, error: '' }); },
      (e: unknown) => { if (live) setGoogleFont({ value: look.font, error: e instanceof Error ? e.message : String(e) }); },
    );
    return () => { live = false; };
  }, [look.font, fontText, googlePick, online]);
  const googleFontNote = !googleFamily || coverFontRow(look.font) ? ''
    : googleFont.value === look.font && googleFont.error
      ? `${googleFamily} did not load from Google Fonts (${googleFont.error}). The cover uses the style's own font.`
      : `Loading ${googleFamily} from Google Fonts. The cover uses the style's own font until then.`;

  useEffect(() => {
    if (!ownFont) return;
    let live = true;
    let remove: (() => void) | undefined;
    loadOwnFont(ownFont).then(
      (undo) => { if (live) { remove = undo; setOwnFontLoad({ error: '' }); } else undo(); },
      (e: unknown) => { if (live) setOwnFontLoad({ error: `${ownFont.name} did not load (${e instanceof Error ? e.message : String(e)}). The cover uses the style's own font.` }); },
    );
    return () => { live = false; remove?.(); };
  }, [ownFont]);
  const missingFont = ownFont ? null : ownFontName(look.font);
  const ownFontNote = ownFontLoad.error
    || (missingFont && `${missingFont} is not saved in this song. The cover uses the style's own font until you load the font file again.`);

  const fontOptions = [
    ...COVER_FONT_OPTIONS,
    ...(googleFamily ? [{ value: look.font, label: `${googleFamily} (Google Fonts)` }] : []),
    ...(ownFont ? [{ value: ownFontValue(ownFont), label: `${ownFont.name} (own font)` }] : []),
    ...(missingFont ? [{ value: look.font, label: `${missingFont} (not in this song)` }] : []),
  ];

  // Functional updates only: a knob mid-drag never writes back an old copy of the look.
  const change = <K extends keyof Look>(key: K, value: Look[K]) => setLook((prev) => ({ ...prev, [key]: value }));

  // The song keeps the own font only while the cover is set in it, so an unused file never makes a song larger.
  const pickFont = (value: string, own?: SongCoverFont) => {
    change('font', value);
    setOwnFontLoad({ error: '' });
    onSongFontChange(own && value === ownFontValue(own) ? own : undefined);
  };
  const pickFontFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const font = await readOwnFont(file);
      setOwnFont(font);
      pickFont(ownFontValue(font), font);
    } catch (e) { setOwnFontLoad({ error: `${e instanceof Error ? e.message : String(e)}.` }); }
  };
  const removeOwnFont = () => {
    setOwnFont(undefined);
    pickFont(ownFontName(look.font) === null ? look.font : STYLE_DEFAULT_FONT);
  };

  const design: CoverDesign = {
    ...look, catalogue,
    title, artist: text.artist, label: text.label, year: text.year, note: oneLine(text.note),
  };
  const fail = (what: string, e: unknown) => setStatus(`${what}: ${e instanceof Error ? e.message : String(e)}`);

  const pickPicture = async (file: File | undefined) => {
    if (!file) return;
    try {
      // shortcut: the picture is kept at full size while designing; only the finished cover is scaled (coverFromFile).
      const picture = await readPicture(file);
      setLook((prev) => ({ ...prev, picture, background: 'picture' }));
      setStatus('');
    } catch (e) { fail('Could not read the picture', e); }
  };

  const savePicture = async () => {
    const svg = svgRefs.current[target];
    if (!svg) return;
    const name = pictureFileName(design.title, target);
    try {
      downloadBlob(await svgToPng(svg, coverFontsFor(design)), name);
      setStatus(`Saved ${name}`);
    } catch (e) { fail('Could not save the picture', e); }
  };

  const applyCover = async () => {
    // The song cover is the art alone, without the shadow and the margin of the flat mockup.
    const art = svgRefs.current.flat?.querySelector<SVGSVGElement>('[data-testid="cover-art"]');
    if (!art) return;
    try {
      onUseCover(await coverFromSvg(art, coverFontsFor(design)));
      onClose();
    } catch (e) { fail('Could not make the cover', e); }
  };

  const hasPatternRows = song.patternRows.length > 0;

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="2xl" closeOnEnter={false}>
      <ModalHeader
        title="Cover Designer"
        subtitle="The text is the song's metadata. Changes here change Song Metadata."
        icon={<Palette size={18} />}
        onClose={onClose}
      />
      {/* Grid, not a full-width column that may not shrink: a tab with an older stylesheet misses the two-column rule and then
          stacks the parts, where the flex row gave the controls the whole dialog and pushed the covers out of it. */}
      <div className="grid grid-cols-1 lg:grid-cols-[22rem_minmax(0,1fr)] gap-3 p-4 overflow-y-auto max-h-[70vh]">
        <div className="min-w-0 flex flex-col gap-3">
          <section className={SECTION}>
            <h3 className={SECTION_TITLE}>Text</h3>
            <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
              {COVER_TEXT_FIELDS.map(({ key, label, wide }) => (
                <label key={key} className={wide ? 'col-span-2' : ''}>
                  <span className={LABEL}>{label}</span>
                  {key === 'note'
                    ? <textarea className={INPUT} rows={2} value={text.note} onChange={(e) => onTextChange('note', e.target.value)} />
                    : key === 'catalogue'
                      ? <input className={INPUT} value={catalogue} title="Shown on the cover only; Song Metadata has no field for it" onChange={(e) => setCatalogue(e.target.value)} />
                      : <input className={INPUT} value={text[key]} onChange={(e) => onTextChange(key, e.target.value)} />}
                </label>
              ))}
            </div>
          </section>

          <section className={SECTION}>
            <h3 className={SECTION_TITLE}>Look</h3>
            <div className="flex flex-col gap-2">
              <CustomSelect prefix="Style" value={look.style} onChange={(v) => change('style', v)} options={[...COVER_STYLES]} title="How the cover is laid out" className={`${SELECT} w-full`} />
              <CustomSelect prefix="Colours" value={look.palette} onChange={(v) => change('palette', v)} options={PALETTE_OPTIONS} title="Paper and the two inks of the cover art" className={`${SELECT} w-full`} />
              <CustomSelect prefix="Font" value={look.font} onChange={(v) => pickFont(v, ownFont)} options={fontOptions} title="The font of title and artist; it is saved inside the picture" className={`${SELECT} w-full`} />
              {googleFontNote && <p role="status" data-testid="cover-google-font" className="rounded bg-dark-bgTertiary px-2.5 py-2 text-[11px] text-text-secondary">{googleFontNote}</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" className="font-normal" icon={<Type size={12} />} aria-expanded={googleOpen} onClick={() => setGoogleOpen((open) => !open)}>
                  {googleOpen ? 'Close Google Fonts' : 'Browse Google Fonts'}
                </Button>
                <Button size="sm" className="font-normal" icon={<FileUp size={12} />} onClick={() => fontFileRef.current?.click()}>Load Own Font</Button>
                <Button variant="ghost" size="sm" className="font-normal" icon={<Trash2 size={12} />} disabled={!ownFont && !missingFont} onClick={removeOwnFont}>Remove Own Font</Button>
              </div>
              <p className="text-[10px] text-text-muted">These fonts come from Google: it sees your IP address when you open this part or use one of them.</p>
              {googleOpen && (
                <GoogleFontPicker value={look.font} onPick={(v) => { setGoogleFont({ value: '', error: '' }); setGooglePick((n) => n + 1); pickFont(v); }} />
              )}
              <input
                ref={fontFileRef}
                type="file"
                accept=".ttf,.otf,.woff,.woff2"
                className="hidden"
                aria-label="Font file"
                onChange={(e) => { void pickFontFile(e.target.files?.[0]); e.target.value = ''; }}
              />
              {ownFontNote && <p role="status" data-testid="cover-own-font" className="rounded bg-dark-bgTertiary px-2.5 py-2 text-[11px] text-text-secondary">{ownFontNote}</p>}
              <p className="text-[10px] text-text-muted">Your own font is saved inside the song, 2 MB at most. It leaves this computer only when you share the song.</p>
              <CustomSelect prefix="Background" value={look.background} onChange={(v) => change('background', v as CoverBackgroundId)} options={[...COVER_BACKGROUNDS]} title="What lies behind the text" className={`${SELECT} w-full`} />
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                aria-label="Picture file"
                onChange={(e) => { void pickPicture(e.target.files?.[0]); e.target.value = ''; }}
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" className="font-normal" icon={<ImagePlus size={12} />} onClick={() => fileRef.current?.click()}>
                  {look.picture ? 'Replace Picture' : 'Choose Picture'}
                </Button>
                <Button variant="ghost" size="sm" className="font-normal" icon={<Trash2 size={12} />} disabled={!look.picture}
                  onClick={() => setLook((prev) => ({ ...prev, picture: null, background: prev.background === 'picture' ? 'plain' : prev.background }))}>
                  Remove Picture
                </Button>
              </div>
              {look.background === 'picture' && !look.picture && (
                <p className="rounded bg-dark-bgTertiary px-2.5 py-2 text-[11px] text-text-secondary">No picture chosen yet. The cover shows its plain ground until you choose one.</p>
              )}
              {look.background === 'pattern' && !hasPatternRows && (
                <p data-testid="cover-no-pattern" className="rounded bg-dark-bgTertiary px-2.5 py-2 text-[11px] text-text-secondary">This song has no pattern data to show. The cover keeps its plain ground.</p>
              )}
              {look.background === 'waveform' && song.wave.length === 0 && (
                <p data-testid="cover-no-wave" className="rounded bg-dark-bgTertiary px-2.5 py-2 text-[11px] text-text-secondary">This song has no sample to draw a waveform from. The cover keeps its plain ground.</p>
              )}
              {/* flex-wrap: a wide face (bitmap looks, Workbench 1.3) made the row wider than the column and pushed Frame over its edge */}
              <div className="flex flex-wrap items-end justify-between gap-2 pt-1">
                <Knob size="sm" label="Title Size" unit="%" step={1} min={60} max={140} defaultValue={100} value={look.titleSize} onChange={(v) => change('titleSize', v)} />
                <Knob size="sm" label="Background" unit="%" step={1} min={0} max={100} defaultValue={DEFAULT_COVER_LOOK.strength} value={look.strength} onChange={(v) => change('strength', v)} title="How strongly the background shows" />
                <Knob size="sm" label="Position" step={1} min={0} max={Math.max(song.patternRows.length - 1, 63)} defaultValue={0} value={look.position} onChange={(v) => change('position', v)} title="Which pattern row, or which part of the waveform, the background starts at" />
                <Toggle label="Frame" size="sm" value={look.frame} onChange={(v) => change('frame', v)} title="A line around the cover" />
              </div>
            </div>
          </section>

          <section className={SECTION}>
            <h3 className={SECTION_TITLE}>Save Picture</h3>
            <div className="flex flex-wrap gap-2">
              <CustomSelect prefix="Picture" value={target} onChange={(v) => setTarget(v as CoverMockupId)} options={[...COVER_MOCKUPS]} title="Which of the four pictures to save" className={`${SELECT} flex-1 min-w-[200px]`} />
              <Button size="sm" className="font-normal" icon={<Download size={12} />} onClick={() => { void savePicture(); }}>Save picture</Button>
            </div>
            <p role="status" data-testid="cover-status" className="mt-2 min-h-[16px] text-[11px] text-text-secondary">{status}</p>
          </section>
        </div>

        <div className="min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
          {COVER_MOCKUPS.map(({ value, label }) => {
            const View = MOCKUP_VIEWS[value];
            return (
              <section key={value} className={SECTION}>
                <h3 className={SECTION_TITLE}>{label}</h3>
                <View design={design} song={song} ref={(el) => { svgRefs.current[value] = el; }} />
              </section>
            );
          })}
        </div>
      </div>
      <ModalFooter align="right">
        <Button variant="ghost" className="font-normal" onClick={onClose}>Back to Song Metadata</Button>
        <Button variant="primary" className="font-normal" title="Puts the flat cover into Song Metadata; saved with the song when you save there" onClick={() => { void applyCover(); }}>Use as song cover</Button>
      </ModalFooter>
    </Modal>
  );
};
