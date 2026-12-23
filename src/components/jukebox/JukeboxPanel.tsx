/**
 * Jukebox — audit every format DEViLBOX can play, fast.
 *
 * 466 rows: one per format directory, split by machine where a format has
 * several (Furnace's chips get a row each). The list is the instrument; the
 * pattern editor beside it is what you are judging, and it never leaves the
 * screen. Formats with no song, here or on Modland, come last and have no Play.
 *
 * Keyboard, because reaching for a mouse 466 times is the thing that makes an
 * audit not happen:
 *
 *   type        filter the list
 *   up / down   move
 *   left/right  page
 *   Enter       play the selected row
 *   Alt+N       play the next song of the same format
 *   Alt+0       mark good        Alt+1..7  switch a fault on/off (several can be on)
 *   Alt+8       Visualizer mark (song shows the scope view, not the pattern editor)
 *   Escape      clear the filter
 *
 * Reports are digits with ALT held on purpose: plain digits belong to the
 * filter, because format names are full of them (669, a2600, opl3, sn76489).
 *
 * Verdicts go to the format-status server on :4444, which already holds the
 * project's format state and already has `status`, `patternQuality` and
 * `notes` meaning what these mean.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Toggle } from '@components/controls/Toggle';
import { openSong, type SongSourceRef } from '@/lib/song/openSong';
import {
  JUKEBOX_FAULTS, LOAD_FAILED, reportFaults, reportGood, loadVerdicts,
  verdictLabels, isGoodVerdict, faultsOf, setFault, verdictFromFaults, verdictOf, JUKEBOX_OK,
  JUKEBOX_VISUALIZER, isVisualizer, keepView, reportVisualizer,
  type JukeboxVerdict, type JukeboxFault,
} from '@/lib/jukebox/faultReports';
import { searchModland } from '@/lib/modlandApi';
import { detectFormat } from '@/lib/import/FormatRegistry';
import { canonicalFormatKey } from '@/lib/import/formatIdentity';
import { reportLoadFailure } from '@/lib/song/reportLoadFailure';
import { useIsCoarsePointer } from '@hooks/useBreakpoint';

interface IndexEntry {
  id: string;
  label: string;
  formatKey: string | null;
  subformat?: string;
  files: string[];
  total: number;
  dir: string;
  /** No local song: the corpus cannot demonstrate this format, so the row
   *  fetches one from Modland on demand. A list that simply omitted them
   *  would hide the gap. */
  fromModland?: boolean;
  modlandFormat?: string;
  modlandSong?: string;
  /** A single corpus file found by name. `id` stays the format row's id, so a
   *  report lands on that row; `uid` tells this row from the format row. */
  uid?: string;
}

interface SongIndex {
  generated: string;
  /** Formats with a local song. */
  covered: number;
  entries: IndexEntry[];
  /** `modlandFormat` is Modland's own name for the format; absent when no song is known.
   *  `modlandSong` is the song to open when that folder also holds other variants. */
  gaps: Array<{ formatKey: string; label: string; modlandFormat?: string; modlandSong?: string }>;
  /** Ids of rows merged into another -> that row, so their verdicts still show. */
  aliases?: Record<string, string>;
}

/** No song on disk and none on Modland: listed last, nothing to play. */
const hasNoSong = (row: IndexEntry | undefined): boolean => !!row?.fromModland && !row.modlandFormat;

const ROW_HEIGHT = 20;
const PAGE = 12;
/** Songs found by file name shown at most; a one-letter filter would match thousands. */
const MAX_FILE_ROWS = 200;

/** How long to wait before asking a report server that did not answer again. */
const REPORTS_RETRY_MS = 5000;

export const JukeboxPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [index, setIndex] = useState<SongIndex | null>(null);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(0);
  /** Which song of the selected format, so Next Song can move through them. */
  const [take, setTake] = useState(0);
  /** Bumped by Next Song: plays the take once the new take's file is selected. */
  const [playRequest, setPlayRequest] = useState(0);
  // A finger has no double-click (iOS turns double-tap into zoom).
  const coarsePointer = useIsCoarsePointer();
  const [status, setStatus] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [judged, setJudged] = useState<Record<string, JukeboxVerdict>>({});
  /** The report server did not answer, so the list shows no stored reports. */
  const [reportsOffline, setReportsOffline] = useState(false);
  /** The same map, current at once — two quick clicks must both see the first. */
  const judgedRef = useRef<Record<string, JukeboxVerdict>>({});
  judgedRef.current = judged;
  const listRef = useRef<HTMLDivElement>(null);
  /** Bytes already fetched, so Enter does not wait on the network. */
  const cache = useRef<Map<string, Blob>>(new Map());

  // Verdicts already on the server. They were written there all along; not
  // reading them back is what made every reload throw the sweep away.
  useEffect(() => {
    if (!index) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const load = (): void => {
      loadVerdicts(index.aliases).then(
        (v) => {
          if (closed) return;
          setJudged((j) => ({ ...v, ...j }));
          setReportsOffline(false);
        },
        () => {
          // The report server is a local tool: a visitor of the hosted page has none, so nothing is missing there.
          if (closed || !['localhost', '127.0.0.1'].includes(window.location.hostname)) return;
          setReportsOffline(true);
          timer = setTimeout(load, REPORTS_RETRY_MS);
        },
      );
    };
    load();
    return () => { closed = true; clearTimeout(timer); };
  }, [index]);

  useEffect(() => {
    void fetch('/data/songs/index.json')
      .then((r) => r.json())
      .then(setIndex)
      .catch(() => setStatus('no index — run: npx tsx --tsconfig tsconfig.app.json scripts/build-song-index.ts'));
  }, []);

  /** Corpus rows, then the formats played through Modland, then those without a song. */
  const allEntries = useMemo<IndexEntry[]>(() => {
    if (!index) return [];
    const gapRows: IndexEntry[] = index.gaps.map((g) => ({
      id: `modland-${g.formatKey}`,
      label: g.modlandFormat ? `${g.label}  (Modland)` : g.label,
      formatKey: g.formatKey,
      files: [],
      total: 0,
      // Nothing local, so no directory to resolve companions against — the
      // Modland download brings whatever it brings.
      dir: '',
      fromModland: true,
      modlandFormat: g.modlandFormat,
      modlandSong: g.modlandSong,
    }));
    return [...index.entries, ...gapRows.filter((r) => !hasNoSong(r)), ...gapRows.filter(hasNoSong)];
  }, [index]);

  /** Every corpus file [path, format row id], fetched when a filter is first typed. */
  const [fileIndex, setFileIndex] = useState<Array<[string, string | null]> | null>(null);
  useEffect(() => {
    if (!filter.trim() || fileIndex) return;
    void fetch('/data/songs/files.json')
      .then((r) => r.json())
      .then((j: { files: Array<[string, string | null]> }) => setFileIndex(j.files))
      .catch(() => setStatus('no file index — run: npx tsx --tsconfig tsconfig.app.json scripts/build-song-index.ts'));
  }, [filter, fileIndex]);

  const rows = useMemo(() => {
    if (!index) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return allEntries;
    // Every term must appear somewhere in the row — "fur nes" finds the
    // Furnace NES row without caring about order.
    const terms = q.split(/\s+/);
    const formatRows = allEntries.filter((e) => {
      const hay = `${e.label} ${e.formatKey ?? ''}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
    // Songs found by file name follow the format rows. The list is one row per
    // format, so a song that is not its format's chosen one is reachable only
    // this way.
    const byId = new Map(allEntries.map((e) => [e.id, e]));
    const fileRows: IndexEntry[] = [];
    for (const [path, rowId] of fileIndex ?? []) {
      const name = path.slice('/data/songs/'.length).toLowerCase();
      if (!terms.every((t) => name.includes(t))) continue;
      const owner = rowId ? byId.get(rowId) : undefined;
      fileRows.push({
        id: owner?.id ?? `file-${path}`,
        uid: `file:${path}`,
        label: path.slice('/data/songs/'.length),
        formatKey: owner?.formatKey ?? null,
        files: [path],
        total: 1,
        dir: owner?.dir ?? '',
      });
      if (fileRows.length >= MAX_FILE_ROWS) break;
    }
    return [...formatRows.filter((r) => !hasNoSong(r)), ...fileRows, ...formatRows.filter(hasNoSong)];
  }, [index, allEntries, filter, fileIndex]);

  const row = rows[Math.min(selected, rows.length - 1)];
  /** The Modland song a gap row last fetched, by row id - what its report names. */
  const [modlandFiles, setModlandFiles] = useState<Record<string, string>>({});
  // A Modland row has no local file; its report names the song it fetched,
  // or the row itself before anything was fetched (e.g. Modland had nothing).
  const file = row?.fromModland
    ? (modlandFiles[row.id] ?? row.label.trim())
    : row?.files[take % Math.max(1, row.files.length)];

  /** Warm the next few rows so Enter is instant. */
  useEffect(() => {
    let cancelled = false;
    const warm = async (url?: string) => {
      if (!url || cache.current.has(url)) return;
      try {
        const res = await fetch(url);
        if (!res.ok || cancelled) return;
        cache.current.set(url, await res.blob());
        // The corpus is large; keep the cache from growing without bound.
        if (cache.current.size > 24) {
          const oldest = cache.current.keys().next().value;
          if (oldest) cache.current.delete(oldest);
        }
      } catch { /* offline or missing — Enter will report it */ }
    };
    void warm(file);
    void warm(rows[selected + 1]?.files[0]);
    return () => { cancelled = true; };
  }, [file, rows, selected]);

  /**
   * Take the keyboard back.
   *
   * Loading a song hands focus to the pattern editor, which then eats the
   * arrows and swallows typed letters as note entry — the list goes dead
   * after the first Enter. Focus returns here on mount and after every load.
   */
  const grabFocus = useCallback(() => listRef.current?.focus(), []);
  useEffect(() => { grabFocus(); }, [grabFocus]);

  /**
   * The row a report belongs to, mirrored so the load path can file a finding
   * without taking `row` as a dependency — `loadAndPlay` must stay stable, and
   * the docs/CONTROL_PATTERNS.md ref pattern is how this codebase does that.
   */
  const reportCtx = useRef<{ id?: string; label?: string; file?: string; rowCount: number }>({ rowCount: 0 });
  reportCtx.current = { id: row?.id, label: row?.label, file, rowCount: rows.length };

  /**
   * A refused load is a FINDING.
   *
   * It used to set a status line and stop there — "they fail silent"
   * (2026-09-24). For a sweep that is the worst outcome available: the row
   * looks untested, so it gets swept again, and the reason is gone by then.
   * File it with the message attached, so the tracker holds what actually went
   * wrong rather than "Load Failed" and a shrug.
   */
  const failLoad = useCallback(async (name: string, message: string) => {
    const short = name.split('/').pop() ?? name;
    setStatus(`LOAD FAILED — ${short}: ${message}`);
    // A toast that stays until closed and can be copied from: the status line
    // alone let every Sonix row fail with nothing to read (2026-10-06).
    reportLoadFailure(`${short}: ${message}`);
    const { id } = reportCtx.current;
    if (!id) return;
    const faults = setFault(faultsOf(judgedRef.current[id]), LOAD_FAILED.id, true);
    const next = keepView(verdictFromFaults(faults, message), judgedRef.current[id]);
    judgedRef.current = { ...judgedRef.current, [id]: next };
    setJudged(judgedRef.current);
    const ok = await reportFaults(faults, LOAD_FAILED, true, { format: id, file: short, note: message });
    if (!ok) setStatus(`LOAD FAILED — ${short}: ${message} · tracker offline (:4444)`);
  }, []);

  /**
   * Open a song and START it: openSong with the jukebox origin. The origin
   * is headless (no dialog can be raised: format-compatibility warnings,
   * the Modland contribution prompt) and starts playback in song mode, so
   * nothing here stops to ask, and a refused load is a FINDING (failLoad).
   */
  const loadAndPlay = useCallback(async (src: SongSourceRef): Promise<number | false> => {
    const result = await openSong(src, { origin: 'jukebox' });
    if (!result.ok) {
      // A refused load is a FINDING, not a dead end: file it with the reason
      // attached, so the tracker carries the actual message rather than
      // "Load Failed" and a shrug (2026-09-24).
      await failLoad(src.kind === 'modland' ? src.path : src.kind === 'url' ? src.url : src.kind === 'bytes' ? src.name : src.file.name, result.error);
      return false;
    }
    return result.companions;
  }, [failLoad]);

  const play = useCallback(async () => {
    if (!row) return;
    if (hasNoSong(row)) { setStatus(`No song available for ${row.label}`); return; }

    // No local song: ask Modland for one of this format. Only Modland's own
    // format filter is used; a search for the label found other formats' songs.
    if (row.fromModland) {
      setStatus(`searching Modland for ${row.label.replace('  (Modland)', '')}…`);
      setPlayingId(row.uid ?? row.id);
      try {
        const results = row.modlandSong
          ? [{ filename: row.modlandSong.split('/').pop() ?? 'song', full_path: row.modlandSong }]
          : (await searchModland({ format: row.modlandFormat, limit: 20 })).results ?? [];
        // A sample file can come first in a folder, so prefer a name the registry gives this format.
        const hit = results.find((r) => {
          const key = detectFormat(r.filename)?.key;
          return !!key && canonicalFormatKey(key) === row.formatKey;
        }) ?? results[0];
        if (!hit) {
          setPlayingId(null);
          setStatus(`Modland has no ${row.label.replace('  (Modland)', '').trim()} songs`);
          return;
        }
        setModlandFiles((m) => ({ ...m, [row.id]: hit.full_path }));
        const name = hit.filename ?? 'song';
        // The partner files Modland lists beside the hit are fetched by openSong.
        if (await loadAndPlay({ kind: 'modland', path: hit.full_path }) !== false) setStatus(`${name} (Modland)`);
        window.setTimeout(grabFocus, 0);
        window.setTimeout(grabFocus, 500);
      } catch (err) {
        setStatus(`Modland: ${(err as Error).message}`);
      }
      return;
    }

    if (!file) return;
    const name = file.split('/').pop() ?? 'song';
    setStatus(`playing ${name}`);
    setPlayingId(row.uid ?? row.id);
    try {
      const blob = cache.current.get(file) ?? await (await fetch(file)).blob();
      cache.current.set(file, blob);

      // Companions are resolved by openSong beside the song's own directory,
      // exactly as it loads from the app: same listing, same resolver.
      const loaded = await loadAndPlay({ kind: 'url', url: file, name, bytes: await blob.arrayBuffer() });
      if (loaded !== false) setStatus(loaded ? `${name} (+${loaded})` : name);
      // The editor took the keyboard during the load; take it back.
      window.setTimeout(grabFocus, 0);
      window.setTimeout(grabFocus, 500);
    } catch (err) {
      // A load that throws is itself a finding; leave the row selected so it
      // can be reported without hunting for it again.
      await failLoad(file ?? row?.label ?? 'song', (err as Error).message);
    }
  }, [row, file, loadAndPlay, grabFocus, index, failLoad]);

  /** Whether the selected row currently carries this fault. */
  const carries = useCallback((fault: JukeboxFault): boolean => {
    return !!row && faultsOf(judged[row.id]).includes(fault.id);
  }, [row, judged]);

  /**
   * A fault is a STATE of the row, not a fire-and-forget action, and faults
   * are independent: any combination can be on.
   *
   * The row does NOT advance. It used to move to the next song on every
   * switch-on, so the second click of a two-fault report landed on a
   * different song — the owner's "i am not sure i can set more than one
   * switch active". Moving on is Good, or the arrow keys.
   */
  const toggleFault = useCallback(async (fault: JukeboxFault, on: boolean) => {
    // Everything read through refs, and the deps left EMPTY on purpose.
    // `Toggle` is memoized and its comparator does not look at `onChange`
    // (`controls/Toggle.tsx`), so a switch keeps the very first handler it was
    // given. See docs/CONTROL_PATTERNS.md.
    const { id, label, file: current } = reportCtx.current;
    if (!id || !current) return;
    const faults = setFault(faultsOf(judgedRef.current[id]), fault.id, on);
    judgedRef.current = { ...judgedRef.current, [id]: keepView(verdictFromFaults(faults, judgedRef.current[id]?.notes), judgedRef.current[id]) };
    setJudged(judgedRef.current);
    const ok = await reportFaults(faults, fault, on, {
      format: id,
      file: current.split('/').pop() ?? current,
    });
    setStatus(ok
      ? `${label ?? id}: ${fault.label} ${on ? 'on' : 'off'}`
      : `${fault.label} — tracker offline (:4444)`);
  }, []);

  /** The Visualizer mark: an observation about the row, independent of every fault and of Good. */
  const toggleVisualizer = useCallback(async (on: boolean) => {
    // Refs only, empty deps: see toggleFault.
    const { id, label, file: current } = reportCtx.current;
    if (!id || !current) return;
    const prev = judgedRef.current[id] ?? {};
    judgedRef.current = { ...judgedRef.current, [id]: { ...prev, view: on ? JUKEBOX_VISUALIZER.value : undefined } };
    setJudged(judgedRef.current);
    const ok = await reportVisualizer(on, { format: id, file: current.split('/').pop() ?? current });
    setStatus(ok
      ? `${label ?? id}: ${JUKEBOX_VISUALIZER.label} ${on ? 'on' : 'off'}`
      : `${JUKEBOX_VISUALIZER.label} — tracker offline (:4444)`);
  }, []);

  /** Good is exclusive: it empties the fault set. Then on to the next row that has a song. */
  const markGood = useCallback(async () => {
    if (!row || !file) return;
    judgedRef.current = { ...judgedRef.current, [row.id]: keepView(verdictOf(JUKEBOX_OK), judgedRef.current[row.id]) };
    setJudged(judgedRef.current);
    const ok = await reportGood({ format: row.id, file: file.split('/').pop() ?? file });
    setStatus(ok ? `${row.label}: ${JUKEBOX_OK.label}` : `${JUKEBOX_OK.label} — tracker offline (:4444)`);
    setSelected((i) => (rows[i + 1] && !hasNoSong(rows[i + 1]) ? i + 1 : i));
    setTake(0);
  }, [row, file, rows]);

  const move = useCallback((delta: number) => {
    setSelected((i) => Math.max(0, Math.min(rows.length - 1, i + delta)));
    setTake(0);
  }, [rows.length]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [selected, rows.length]);



  /** The next song of the selected format, played straight away. */
  const nextSong = () => { setTake((t) => t + 1); setPlayRequest((n) => n + 1); };
  useEffect(() => {
    if (playRequest > 0) void play();
    // play() reads the take the request selected; it must not re-run on its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playRequest]);

  /**
   * Alt+digit reports. Handled on the window (below), not only on the list:
   * the list loses focus as soon as a switch, the pattern editor or a button
   * is clicked, and then every report key went nowhere.
   * e.code, not e.key: with Alt held macOS turns the digit into a symbol
   * (Alt+1 is "¡"), so matching e.key made every Alt+digit report dead on a Mac.
   */
  const handleReportKey = (e: { altKey: boolean; code: string; key: string; preventDefault(): void; stopPropagation(): void }): boolean => {
    if (!e.altKey) return false;
    if (e.code === 'KeyN') { e.preventDefault(); e.stopPropagation(); nextSong(); return true; }
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1] ?? e.key;
    if (digit === '0') { e.preventDefault(); e.stopPropagation(); void markGood(); return true; }
    if (digit === JUKEBOX_VISUALIZER.key) {
      e.preventDefault(); e.stopPropagation();
      void toggleVisualizer(!(row && isVisualizer(judged[row.id])));
      return true;
    }
    const fault = JUKEBOX_FAULTS.find((f) => f.key === digit);
    // The key TOGGLES, same as the switch it drives — press it twice to take
    // back a mis-keyed fault instead of reloading to clear it.
    if (fault) { e.preventDefault(); e.stopPropagation(); void toggleFault(fault, !carries(fault)); return true; }
    return false;
  };
  const reportKeyRef = useRef(handleReportKey);
  reportKeyRef.current = handleReportKey;
  useEffect(() => {
    const onWindowKey = (e: KeyboardEvent) => { reportKeyRef.current(e); };
    window.addEventListener('keydown', onWindowKey, true);
    return () => window.removeEventListener('keydown', onWindowKey, true);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey && /^(?:Digit|Numpad)\d$/.test(e.code)) return; // the window listener owns these
    switch (e.key) {
      case 'Backspace':  e.preventDefault(); setFilter((f) => f.slice(0, -1)); setSelected(0); return;
      case 'ArrowDown':  e.preventDefault(); move(1); return;
      case 'ArrowUp':    e.preventDefault(); move(-1); return;
      case 'ArrowRight': e.preventDefault(); move(PAGE); return;
      case 'ArrowLeft':  e.preventDefault(); move(-PAGE); return;
      case 'Enter':      e.preventDefault(); void play(); return;
      case 'Escape':     e.preventDefault(); setFilter(''); return;
      default: break;
    }
    // Anything printable types into the filter. There is no input element —
    // the list is the field.
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
      e.preventDefault();
      setFilter((f) => f + e.key);
      setSelected(0);
      setTake(0);
    }
  };

  if (!index) {
    return (
      <div className="w-[22rem] shrink-0 bg-dark-bgSecondary border-r border-dark-border p-2 text-[10px] font-mono text-text-muted">
        {status || 'loading index…'}
      </div>
    );
  }

  const withoutSong = index.gaps.filter((g) => !g.modlandFormat).length;
  const firstWithoutSong = rows.findIndex(hasNoSong);

  return (
    <div className="w-[22rem] shrink-0 bg-dark-bgSecondary border-r border-dark-border flex flex-col min-h-0">
      <div className="flex items-center gap-2 px-2 py-1 border-b border-dark-border">
        <span className="text-[10px] font-mono text-accent-primary">JUKEBOX</span>
        <span className="text-[9px] font-mono text-text-muted">
          {`${index.covered} local · ${index.gaps.length - withoutSong} through Modland · ${withoutSong} without a song`}
        </span>
        <Button variant="ghost" onClick={onClose} title="Close (Ctrl+Shift+J)">Close</Button>
      </div>
      <div className="px-2 py-1 text-[10px] font-mono border-b border-dark-border flex items-center gap-2">
        <span className="text-text-muted">filter</span>
        <span className="text-accent-primary flex-1 truncate">{filter || '—'}</span>
        <span className="text-text-muted">{rows.length}</span>
      </div>

      {/* The LIST has the focus and the keyboard, with no input box in the
          way: typing filters it directly, which is what a fast audit wants —
          one less thing to click into, and no field to clear before the
          arrows work again. `tabIndex` makes a div focusable; the outline is
          suppressed because the selected row already shows where focus is. */}
      <div
        ref={listRef}
        tabIndex={0}
        data-captures-typing
        onKeyDown={onKeyDown}
        className="flex-1 min-h-0 overflow-y-auto scroll-list font-mono text-[11px] outline-none"
      >
        {rows.map((e, i) => {
          const isSel = i === Math.min(selected, rows.length - 1);
          const verdict = judged[e.id];
          return (
            <React.Fragment key={e.uid ?? e.id}>
            {i === firstWithoutSong && (
              <div className="px-2 pt-2 pb-1 border-b border-dark-border text-[11px] font-sans text-text-muted">No song available</div>
            )}
            <div
              data-selected={isSel}
              // Finger: one tap plays, through playRequest so play() sees the row it selected.
              onClick={() => { setSelected(i); setTake(0); if (coarsePointer) setPlayRequest((n) => n + 1); }}
              onDoubleClick={() => void play()}
              style={{ height: ROW_HEIGHT }}
              className={`px-2 flex items-center gap-2 cursor-pointer border-l-2 ${
                playingId === (e.uid ?? e.id)
                  ? 'border-accent-primary bg-accent-primary/15 text-accent-primary'
                  : isSel ? 'border-transparent bg-dark-bgActive text-text-primary' : 'border-transparent text-text-secondary hover:bg-dark-bgHover'
              }`}
              title={`${e.label} — ${e.total} song${e.total === 1 ? '' : 's'}`}
            >
              <span className="truncate flex-1">{e.label}</span>
              {isVisualizer(verdict) && (
                <span
                  className="shrink-0 rounded px-1 text-[9px] font-mono bg-accent-secondary/15 text-accent-secondary"
                  title={JUKEBOX_VISUALIZER.title}
                >
                  Visualizer
                </span>
              )}
              {playingId === (e.uid ?? e.id) && <Play size={10} className="shrink-0 text-accent-primary" aria-label="Playing" />}
              {verdict && (
                <span
                  className={`shrink-0 ${isGoodVerdict(verdict) ? 'text-accent-success' : 'text-accent-error'}`}
                  title={verdict.notes ?? undefined}
                >
                  {verdictLabels(verdict).join(' · ')}
                </span>
              )}
            </div>
            </React.Fragment>
          );
        })}
        {rows.length === 0 && <div className="px-2 py-1 text-text-muted">nothing matches</div>}
      </div>

      <div className="border-t border-dark-border p-2 flex flex-col gap-1">
        <div className="text-[9px] font-mono text-text-muted truncate" title={status}>
          {!row ? '' : hasNoSong(row)
            ? `${row.label} · no song available`
            : row.fromModland
            ? `${row.label} · no local song`
            : `${row.label} · song ${(take % Math.max(1, row.files.length)) + 1}/${row.files.length} of ${row.total}`}
        </div>
        <div className="text-[9px] font-mono text-text-secondary truncate">{status}</div>
        {reportsOffline && (
          <div role="status" className="text-[9px] text-accent-warning">
            Saved reports not shown: report server (:4444) does not answer. Trying again.
          </div>
        )}
        <div className="flex gap-1">
          {!hasNoSong(row) && (
            <>
              <Button variant="primary" size="sm" onClick={() => void play()} title="Play (Enter)">Play</Button>
              <Button variant="default" size="sm" onClick={nextSong} title="Play the next song of this format (Alt+N)">Next Song</Button>
            </>
          )}
          <Button variant="primary" size="sm" onClick={() => void markGood()} title="Good (Alt+0) — clears every fault">Good</Button>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-4 gap-y-1">
          {JUKEBOX_FAULTS.map((f) => (
            <div key={f.id} className="flex items-center justify-between gap-2" title={f.key ? `${f.title} (Alt+${f.key})` : f.title}>
              <span className="text-[10px] font-mono text-text-secondary whitespace-nowrap">{f.label}</span>
              <Toggle
                label={f.label}
                hideLabel
                value={carries(f)}
                onChange={(v) => void toggleFault(f, v)}
                tone="error"
                size="sm"
                disabled={!row || !file}
                title={f.key ? `${f.title} (Alt+${f.key})` : f.title}
              />
            </div>
          ))}
          <div className="flex items-center justify-between gap-2" title={`${JUKEBOX_VISUALIZER.title} (Alt+${JUKEBOX_VISUALIZER.key})`}>
            <span className="text-[10px] font-mono text-text-secondary whitespace-nowrap">{JUKEBOX_VISUALIZER.label}</span>
            <Toggle
              label={JUKEBOX_VISUALIZER.label}
              hideLabel
              value={!!row && isVisualizer(judged[row.id])}
              onChange={(v) => void toggleVisualizer(v)}
              size="sm"
              disabled={!row || !file}
              title={`${JUKEBOX_VISUALIZER.title} (Alt+${JUKEBOX_VISUALIZER.key})`}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
