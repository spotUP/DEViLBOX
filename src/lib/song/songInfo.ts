/**
 * The song-details fields (SongInfo) in one list: the editor dialog, the MCP
 * set_project_metadata handler and the docs read labels and keys from here.
 */
import type { SongCover, SongInfo } from '@typedefs/project';

export type SongInfoTextField = Exclude<keyof SongInfo, 'cover' | 'coverFont'>;

export interface SongInfoFieldSpec {
  key: SongInfoTextField;
  label: string;
  placeholder?: string;
  multiline?: boolean;
}

export const SONG_INFO_FIELDS: SongInfoFieldSpec[] = [
  { key: 'album', label: 'Album' },
  { key: 'albumArtist', label: 'Album Artist' },
  { key: 'trackNumber', label: 'Track Number', placeholder: '3 or 3/12' },
  { key: 'releaseDate', label: 'Release Date', placeholder: '2026 or 2026-12-09' },
  { key: 'genre', label: 'Genre' },
  { key: 'tags', label: 'Tags', placeholder: 'chiptune, demoscene' },
  { key: 'composer', label: 'Composer' },
  { key: 'arranger', label: 'Arranger' },
  { key: 'group', label: 'Group' },
  { key: 'label', label: 'Label' },
  { key: 'copyright', label: 'Copyright' },
  { key: 'license', label: 'License', placeholder: 'CC BY-NC-SA 4.0' },
  { key: 'website', label: 'Website', placeholder: 'https://' },
  { key: 'contact', label: 'Contact' },
  { key: 'platform', label: 'Original Platform', placeholder: 'Amiga 500' },
  { key: 'bpm', label: 'BPM' },
  { key: 'duration', label: 'Duration', placeholder: '3:45' },
  { key: 'sourceFormat', label: 'Original Format', placeholder: 'ProTracker MOD' },
  { key: 'musicalKey', label: 'Key', placeholder: 'Am' },
  { key: 'language', label: 'Language', placeholder: 'eng' },
  { key: 'lyrics', label: 'Lyrics', multiline: true },
  { key: 'greetings', label: 'Greetings', multiline: true },
];

export const SONG_INFO_TEXT_FIELDS: SongInfoTextField[] = SONG_INFO_FIELDS.map((f) => f.key);

/** Largest cover edge kept in the .dbx; bigger pictures are scaled down. */
export const COVER_MAX_EDGE = 600;

/**
 * A picked image file as a cover: scaled to at most COVER_MAX_EDGE and
 * re-encoded as JPEG (keeps a .dbx small). A small PNG stays PNG.
 */
export async function coverFromFile(file: File): Promise<SongCover> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, COVER_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && (file.type === 'image/jpeg' || file.type === 'image/png') && file.size <= 300_000) {
    bitmap.close();
    return { mime: file.type, base64: bytesToBase64(new Uint8Array(await file.arrayBuffer())) };
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.88));
  if (!blob) throw new Error('Could not encode the cover image');
  return { mime: 'image/jpeg', base64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())) };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
