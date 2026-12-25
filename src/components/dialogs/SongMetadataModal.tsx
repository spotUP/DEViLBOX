/**
 * SongMetadataModal - edit the song's optional details and cover image.
 * Everything here is saved in the .dbx and written into exported audio tags
 * (MP3/WAV ID3v2.4, FLAC/OGG Vorbis comments) and the OS media controls.
 */
import React, { useRef, useState } from 'react';
import { ImagePlus, Palette, Tags, Trash2 } from 'lucide-react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { notify } from '@stores/useNotificationStore';
import { useProjectStore } from '@stores/useProjectStore';
import { SONG_INFO_FIELDS, coverFromFile } from '@/lib/song/songInfo';
import { liveMetadataWithAutoDetails } from '@/lib/song/songAutoInfo';
import type { SongInfo } from '@typedefs/project';
import { CoverDesignerModal } from './coverDesigner/CoverDesignerModal';

const INPUT = 'w-full bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1.5 py-1 focus:outline-none focus:ring-1 focus:ring-accent-primary';
const LABEL = 'block text-[10px] font-mono text-text-muted mb-0.5';

export interface SongMetadataModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SongMetadataModal: React.FC<SongMetadataModalProps> = ({ isOpen, onClose }) => {
  // Empty fields open filled from the song (BPM, duration, format, SongDB, header author, sample-name message);
  // whatever the owner saved stays as saved.
  const [initial] = useState(liveMetadataWithAutoDetails);
  const [name, setName] = useState(initial.name);
  const [author, setAuthor] = useState(initial.author);
  const [description, setDescription] = useState(initial.description);
  const [info, setInfo] = useState<SongInfo>(() => ({ ...initial.info }));
  const [designing, setDesigning] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const setField = (key: keyof SongInfo, value: string) =>
    setInfo((prev) => ({ ...prev, [key]: value }));

  const pickCover = async (file: File | undefined) => {
    if (!file) return;
    try {
      const cover = await coverFromFile(file);
      setInfo((prev) => ({ ...prev, cover }));
    } catch (e) {
      notify.error(`Could not read the image: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const save = () => {
    // Empty fields are dropped so the .dbx and the tags carry only what the author filled in.
    const cleaned: SongInfo = {};
    for (const { key } of SONG_INFO_FIELDS) {
      const v = info[key]?.trim();
      if (v) cleaned[key] = v;
    }
    if (info.cover) cleaned.cover = info.cover;
    if (info.coverFont) cleaned.coverFont = info.coverFont;
    useProjectStore.getState().setMetadata({
      name: name.trim() || 'Untitled',
      author: author.trim() || 'Unknown',
      description,
      info: Object.keys(cleaned).length ? cleaned : undefined,
    });
    onClose();
  };

  const coverSrc = info.cover ? `data:${info.cover.mime};base64,${info.cover.base64}` : null;

  // The designer takes this window's place and edits its fields; Save and Cancel stay here.
  if (designing) {
    return (
      <CoverDesignerModal
        isOpen={isOpen}
        onClose={() => setDesigning(false)}
        text={{ title: name, artist: author, label: info.label ?? '', year: info.releaseDate ?? '', note: info.greetings ?? '' }}
        onTextChange={(key, value) => {
          if (key === 'title') setName(value);
          else if (key === 'artist') setAuthor(value);
          else setField(key === 'year' ? 'releaseDate' : key === 'note' ? 'greetings' : 'label', value);
        }}
        onUseCover={(cover) => setInfo((prev) => ({ ...prev, cover }))}
        songFont={info.coverFont}
        onSongFontChange={(coverFont) => setInfo((prev) => ({ ...prev, coverFont }))}
      />
    );
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" closeOnEnter={false}>
      <ModalHeader
        title="Song Metadata"
        subtitle="All fields are optional. Saved in the .dbx and written into exported audio files."
        icon={<Tags size={18} />}
        onClose={onClose}
      />
      <div className="flex flex-col sm:flex-row gap-4 p-4 overflow-y-auto max-h-[70vh]">
        <div className="flex flex-col items-center gap-2 w-full sm:w-40 shrink-0">
          <div className="w-40 h-40 border border-dark-borderLight rounded bg-dark-bgTertiary flex items-center justify-center overflow-hidden">
            {coverSrc
              ? <img src={coverSrc} alt="Cover" className="w-full h-full object-cover" />
              : <span className="text-[10px] font-mono text-text-muted">No cover image</span>}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => { void pickCover(e.target.files?.[0]); e.target.value = ''; }}
          />
          <Button variant="default" size="sm" icon={<ImagePlus size={12} />} onClick={() => fileRef.current?.click()}>
            {coverSrc ? 'Replace Cover' : 'Add Cover'}
          </Button>
          <Button variant="default" size="sm" icon={<Palette size={12} />} onClick={() => setDesigning(true)}>
            Design Cover
          </Button>
          {coverSrc && (
            <Button variant="ghost" size="sm" icon={<Trash2 size={12} />}
              onClick={() => setInfo((prev) => { const next = { ...prev }; delete next.cover; return next; })}>
              Remove Cover
            </Button>
          )}
          <span className="text-[9px] font-mono text-text-muted text-center">Scaled to 600 pixels at most</span>
        </div>

        <div className="sm:flex-1 grid grid-cols-2 gap-x-3 gap-y-2 content-start">
          <label className="col-span-2">
            <span className={LABEL}>Title</span>
            <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="col-span-2">
            <span className={LABEL}>Artist</span>
            <input className={INPUT} value={author} onChange={(e) => setAuthor(e.target.value)} />
          </label>
          {SONG_INFO_FIELDS.filter((f) => !f.multiline).map((f) => (
            <label key={f.key}>
              <span className={LABEL}>{f.label}</span>
              <input className={INPUT} value={info[f.key] ?? ''} placeholder={f.placeholder}
                onChange={(e) => setField(f.key, e.target.value)} />
            </label>
          ))}
          <label className="col-span-2">
            <span className={LABEL}>Description</span>
            <textarea className={INPUT} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          {SONG_INFO_FIELDS.filter((f) => f.multiline).map((f) => (
            <label key={f.key} className="col-span-2">
              <span className={LABEL}>{f.label}</span>
              <textarea className={INPUT} rows={3} value={info[f.key] ?? ''}
                onChange={(e) => setField(f.key, e.target.value)} />
            </label>
          ))}
        </div>
      </div>
      <ModalFooter align="right">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save}>Save</Button>
      </ModalFooter>
    </Modal>
  );
};
