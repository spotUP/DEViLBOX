/**
 * Song details read from the song itself, for the fields the owner left empty:
 * the metadata dialog shows them as editable values and audio exports tag them.
 * Only facts the song or its SongDB entry carry; nothing is guessed from names.
 */
import type { ProjectMetadata, SongInfo } from '@typedefs/project';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useProjectStore } from '@stores/useProjectStore';
import { liveTrackerSong } from '@/lib/song/liveSong';
import { detectBPM } from '@/engine/dj/DJBeatDetector';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { nativeGridHasNotes } from '@/lib/import/uadeScanQuality';

type Meta = Pick<ProjectMetadata, 'name' | 'author' | 'description' | 'info'>;

/** What the song carries, gathered from the stores (pure input for songAutoDetails). */
export interface SongFacts {
  sourceFormat?: string;
  /** Musical BPM and play time from the pattern walk; only when the grid holds notes. */
  bpm?: number;
  durationMs?: number;
  songMessage?: string;
  /** Instrument names in instrument order. */
  instrumentNames: string[];
  songDB?: { authors: string[]; publishers: string[]; album: string; year: string; duration_ms: number } | null;
  /** SID header author / copyright ("1987 Firebird"). */
  sid?: { author: string; copyright: string } | null;
  /** MusicLine INFO chunk author / date. */
  musicline?: { author: string; date: string } | null;
}

/** A description only the importer wrote ("Imported from x.mod") counts as empty. */
export function isMachineDescription(d: string | undefined): boolean {
  const t = d?.trim() ?? '';
  return t === '' || /^Imported from /.test(t);
}

/** Blank, punctuation-only ("-----", "....") and numbered default names ("Sample 3") say nothing. */
function isFillerName(n: string): boolean {
  return !/[a-z0-9]/i.test(n) || /^(sample|instrument|inst|smp|ins)\s*#?\d*$/i.test(n);
}

/** Tracker sample names are the composer's message: non-filler names, one per line, in instrument order. */
export function sampleNameMessage(names: string[]): string {
  return names.map((n) => n.replace(/\s+$/, '')).filter((n) => !isFillerName(n.trim())).join('\n');
}

export function formatDurationMs(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The auto values: artist, description and info fields. */
export function songAutoDetails(f: SongFacts): { author?: string; description?: string; info: SongInfo } {
  const info: SongInfo = {};
  const db = f.songDB;
  const year = db?.year?.trim() || f.sid?.copyright.match(/^\s*((?:19|20)\d\d)\b/)?.[1]
    || f.musicline?.date.match(/\b((?:19|20)\d\d)\b/)?.[1];
  if (year) info.releaseDate = year;
  if (db?.album?.trim()) info.album = db.album.trim();
  const publishers = db?.publishers?.filter(Boolean) ?? [];
  if (publishers.length) info.label = publishers.join(', ');
  if (f.sid?.copyright.trim()) info.copyright = f.sid.copyright.trim();
  if (f.bpm && f.bpm > 0) info.bpm = String(Math.round(f.bpm * 100) / 100);
  const ms = db?.duration_ms && db.duration_ms > 0 ? db.duration_ms : f.durationMs;
  if (ms && ms > 0) info.duration = formatDurationMs(ms);
  if (f.sourceFormat?.trim()) info.sourceFormat = f.sourceFormat.trim();

  const authors = db?.authors?.filter(Boolean) ?? [];
  const author = authors.length ? authors.join(', ') : f.sid?.author.trim() || f.musicline?.author.trim() || undefined;
  const message = [f.songMessage?.replace(/\s+$/gm, '').trim() ?? '', sampleNameMessage(f.instrumentNames)]
    .filter(Boolean).join('\n\n');
  return { author, description: message || undefined, info };
}

/** The current song's facts from the stores. */
export function liveSongFacts(): SongFacts {
  const fmt = useFormatStore.getState();
  const tracker = useTrackerStore.getState();
  const meta0 = tracker.patterns[0]?.importMetadata;
  const facts: SongFacts = {
    sourceFormat: (meta0?.sourceFormat as string | undefined) ?? fmt.songDBInfo?.format,
    songMessage: meta0?.modData?.songMessage,
    instrumentNames: useInstrumentStore.getState().instruments.map((i) => i.name ?? ''),
    songDB: fmt.songDBInfo,
    sid: fmt.sidMetadata,
    musicline: fmt.musiclineMetadata,
  };
  // A format whose grid is a placeholder (SID, VGM, UADE players) has no pattern tempo to read.
  if (nativeGridHasNotes(tracker)) {
    const song = liveTrackerSong();
    facts.bpm = detectBPM(song).bpm;
    const seconds = timeOrderPositions(song).tempoSeconds.reduce((n, t) => n + t.seconds, 0);
    if (seconds > 0) facts.durationMs = seconds * 1000;
  }
  return facts;
}

/** Owner values kept; every empty field filled from the song. */
export function withAutoDetails(meta: Meta, facts: SongFacts): Meta {
  const auto = songAutoDetails(facts);
  const info: SongInfo = { ...auto.info };
  for (const [k, v] of Object.entries(meta.info ?? {}) as [keyof SongInfo, SongInfo[keyof SongInfo]][]) {
    if (typeof v === 'string' ? v.trim() : v) (info as Record<string, unknown>)[k] = v;
  }
  const author = meta.author?.trim();
  return {
    ...meta,
    author: author && author !== 'Unknown' ? meta.author : auto.author ?? meta.author,
    description: isMachineDescription(meta.description) && auto.description ? auto.description : meta.description,
    info: Object.keys(info).length ? info : undefined,
  };
}

/** The project metadata with the live song's auto values filled in. */
export function liveMetadataWithAutoDetails(): Meta {
  return withAutoDetails(useProjectStore.getState().metadata, liveSongFacts());
}
