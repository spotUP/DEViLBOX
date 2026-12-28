/**
 * MCP Server — tool definitions for DEViLBOX tracker control.
 *
 * All tools delegate to the browser via the WS relay.
 * Organized into categories: Song, Pattern, Cell, Transport, Mixer, Editor, UI, Instrument, History, Transforms.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { config as loadEnv } from 'dotenv';
import { readFile, readdir, stat as fsStat } from 'fs/promises';
import { basename, dirname, join, resolve } from 'path';
import { callBrowser as relayCallBrowser } from './wsRelay';
import { PRIVATE_EFFECTS_DOC, PRIVATE_EFFECTS_TOPIC } from '../ai/privateEffectBlocks';
import { COMMAND_STREAM_DOC, COMMAND_STREAM_TOPIC } from '../ai/commandStreamEffects';
import { AMIGA_STANDARD_DOC, AMIGA_STANDARD_TOPIC } from '../ai/amigaStandardEffects';
import { AMIGA_HYBRID_DOC, AMIGA_HYBRID_TOPIC } from '../ai/amigaHybridEffects';
import { NEO_GEO_COMPOSING_DOC, NEO_GEO_COMPOSING_TOPIC } from '../ai/neoGeoComposing';
import { NES_COMPOSING_DOC, NES_COMPOSING_TOPIC } from '../ai/nesComposing';
import { GENESIS_COMPOSING_DOC, GENESIS_COMPOSING_TOPIC } from '../ai/genesisComposing';
import { GAME_BOY_COMPOSING_DOC, GAME_BOY_COMPOSING_TOPIC } from '../ai/gameBoyComposing';
import { PC_TRACKER_COMPOSING_DOC, PC_TRACKER_COMPOSING_TOPIC } from '../ai/pcTrackerComposing';
import { resolveCompanions, modlandListing, type CompanionListing } from '../../../src/lib/import/companionResolver';

/** Sample subdirectories a module may own. Listed when present, by their name as on disk. */
const COMPANION_SUBDIRS = ['instr', 'instruments', 'samples'];

/** A modland directory as the companion resolver reads it (one builder, shared with the app's modlandApi). */
async function listModlandForCompanions(dirPath: string): Promise<CompanionListing> {
  const list = async (dir: string): Promise<string[]> => {
    const resp = await fetch(`${API_BASE}/api/modland/list?dir=${encodeURIComponent(dir)}`);
    if (!resp.ok) return [];
    const listed = await resp.json() as { files?: Array<{ full_path: string }> };
    return (listed.files ?? []).map(f => f.full_path.split('/').pop() ?? '').filter(Boolean);
  };
  return (await modlandListing(dirPath, list, { withInstruments: true })) ?? { siblings: [] };
}

/** The module's directory as the companion resolver reads it. */
async function listDirectoryForCompanions(dir: string, filename: string): Promise<CompanionListing> {
  const entries = await readdir(dir, { withFileTypes: true });
  const siblings: string[] = [];
  const subdirs: Record<string, string[]> = {};
  for (const e of entries) {
    if (e.isFile()) siblings.push(e.name);
    else if (e.isDirectory() && COMPANION_SUBDIRS.includes(e.name.toLowerCase())) {
      try {
        const files = await readdir(join(dir, e.name), { withFileTypes: true });
        subdirs[e.name] = files.filter(f => f.isFile()).map(f => f.name);
      } catch { /* unreadable subdirectory: not a companion source */ }
    }
  }
  // ZoundMonitor keeps Samples/ beside the song's DIRECTORY.
  let parentSamples: string[] | undefined;
  let parentSamplesDir: string | undefined;
  if (filename.toLowerCase().endsWith('.sng') && !Object.keys(subdirs).some(d => d.toLowerCase() === 'samples')) {
    try {
      const parent = await readdir(dirname(dir), { withFileTypes: true });
      const samples = parent.find(e => e.isDirectory() && e.name.toLowerCase() === 'samples');
      if (samples) {
        const files = await readdir(join(dirname(dir), samples.name), { withFileTypes: true });
        parentSamples = files.filter(f => f.isFile()).map(f => f.name);
        if (samples.name !== 'Samples') parentSamplesDir = samples.name;
      }
    } catch { /* no parent Samples */ }
  }
  return { siblings, subdirs, parentSamples, parentSamplesDir };
}

/**
 * Load the REPO ROOT `.env`, not whatever `.env` the cwd happens to have.
 *
 * The MCP server is a separate process from the Express API, started by the
 * harness with `cwd: server/`. `dotenv/config` resolves against the cwd, so it
 * looked for `server/.env` — which does not exist — while the API process is
 * started from the repo root and does find `.env` there.
 *
 * The consequence was not a crash but something worse: `.env` sets PORT=3011,
 * the API listened on 3011, and this process fell back to 3001 where an
 * unrelated service happens to be listening. So every modland tool got a
 * perfectly valid 404 from the wrong server, and read as "the modland index is
 * broken" rather than "we asked the wrong door". Reported 2026-09-18 as
 * search_modland and load_modland both returning 404 while the same query
 * answered fine over curl.
 *
 * Resolved from this file's own location so it holds whatever the cwd is.
 * `__dirname` rather than `import.meta` because this package compiles as
 * CommonJS — the same idiom `server/src/index.ts` and `routes/ai.ts` use.
 */
loadEnv({ path: resolve(__dirname, '..', '..', '..', '.env') });

/**
 * Where the Express API lives. One port truth, read after the env is loaded.
 */
// The agent helper (helper.ts) runs on a computer without the API and names the hosted one.
const API_BASE = process.env.DEVILBOX_API_BASE || `http://localhost:${process.env.PORT || 3001}`;

// Helper: wrap callBrowser result as MCP text content
function textResult(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

/** How a tool reaches the browser: the WS relay for the CLI path, a per-chat channel for the Free provider. */
/**
 * Effect type of a cell. effTyp is one global id space shared by every format: the standard
 * effects sit below 0x40 and the private format blocks start at 0x500 (the highest registered id
 * today is 0x554). The cell stores a plain number with no cap, so the schema only bounds it to 16 bits.
 */
export const EFF_TYP_MAX = 0xFFFF;
// XM volume column byte (src/types/tracker.ts): 0 is the empty column, not volume 0.
const VOLUME_COLUMN_DESC = 'Volume column byte, XM style: 0 = empty (reads back as 0), 0x10-0x50 = set volume 0-64. Omit to leave the column unchanged.';
const effTypSchema = z.number().int().min(0).max(EFF_TYP_MAX).optional().describe('Effect type (standard below 0x40; format-private ids from 0x500)');

export type BrowserCaller = (method: string, params: Record<string, unknown>) => Promise<unknown>;

/** `allowTool`: register only the tools it accepts (the agent helper); all tools without it. */
export function createMcpServer({ callBrowser = relayCallBrowser, allowTool }: { callBrowser?: BrowserCaller; allowTool?: (name: string) => boolean } = {}): McpServer {
  const call = async (method: string, params: Record<string, unknown> = {}) =>
    textResult(await callBrowser(method, params));

  const server = new McpServer({
    name: 'devilbox-tracker',
    version: '2.0.0',
  });
  if (allowTool) {
    const register = server.tool.bind(server) as (...args: unknown[]) => unknown;
    server.tool = ((name: string, ...rest: unknown[]) =>
      allowTool(name) ? register(name, ...rest) : undefined) as typeof server.tool;
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // SONG & PROJECT INFO
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_song_info',
    'Get comprehensive song state: BPM, speed, pattern count, channel count, pattern order, editor mode, playback, project name',
    {},
    () => call('get_song_info'),
  );

  server.tool(
    'get_full_state',
    'Get a comprehensive dump of ALL tracker state: song, playback, cursor, selection, editor settings, mixer, UI, history, instruments, patterns. Useful for debugging.',
    {},
    () => call('get_full_state'),
  );

  server.tool(
    'get_project_metadata',
    'Get project metadata: name, author, description, song details (album, genre, composer, license, lyrics...), cover (mime + bytes), timestamps, dirty state',
    {},
    () => call('get_project_metadata'),
  );

  server.tool(
    'set_project_metadata',
    'Update project metadata (saved in the .dbx, written to MP3/WAV/FLAC/OGG tags). Song detail strings: empty string clears the field.',
    {
      name: z.string().optional().describe('Song title'),
      author: z.string().optional().describe('Artist'),
      description: z.string().optional().describe('Description / comment'),
      album: z.string().optional().describe('Song detail "album"; empty string clears it'),
      albumArtist: z.string().optional().describe('Song detail "albumArtist"; empty string clears it'),
      releaseDate: z.string().optional().describe('Song detail "releaseDate"; empty string clears it'),
      genre: z.string().optional().describe('Song detail "genre"; empty string clears it'),
      tags: z.string().optional().describe('Song detail "tags"; empty string clears it'),
      composer: z.string().optional().describe('Song detail "composer"; empty string clears it'),
      arranger: z.string().optional().describe('Song detail "arranger"; empty string clears it'),
      group: z.string().optional().describe('Song detail "group"; empty string clears it'),
      label: z.string().optional().describe('Song detail "label"; empty string clears it'),
      copyright: z.string().optional().describe('Song detail "copyright"; empty string clears it'),
      license: z.string().optional().describe('Song detail "license"; empty string clears it'),
      website: z.string().optional().describe('Song detail "website"; empty string clears it'),
      contact: z.string().optional().describe('Song detail "contact"; empty string clears it'),
      lyrics: z.string().optional().describe('Song detail "lyrics"; empty string clears it'),
      greetings: z.string().optional().describe('Song detail "greetings"; empty string clears it'),
      platform: z.string().optional().describe('Song detail "platform"; empty string clears it'),
      trackNumber: z.string().optional().describe('Song detail "trackNumber"; empty string clears it'),
      bpm: z.string().optional().describe('Song detail "bpm"; empty string clears it'),
      duration: z.string().optional().describe('Song detail "duration" (m:ss); empty string clears it'),
      sourceFormat: z.string().optional().describe('Song detail "sourceFormat" (original tracker/format); empty string clears it'),
      musicalKey: z.string().optional().describe('Song detail "musicalKey"; empty string clears it'),
      language: z.string().optional().describe('Song detail "language"; empty string clears it'),
      removeCover: z.boolean().optional().describe('true removes the cover image'),
    },
    (p) => call('set_project_metadata', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // PATTERN DATA — Reading
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_pattern',
    'Get pattern data with rows and cells. Use compact=true to skip empty rows. Filter by channel indices.',
    {
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
      startRow: z.number().int().min(0).optional().describe('First row (default: 0)'),
      endRow: z.number().int().min(0).optional().describe('Last row (default: pattern length - 1)'),
      channels: z.array(z.number().int().min(0)).optional().describe('Channel indices to include (default: all)'),
      compact: z.boolean().optional().describe('Skip empty rows (default: false)'),
    },
    (p) => call('get_pattern', p),
  );

  server.tool(
    'get_pattern_list',
    'Get list of all patterns with index, name, length, and channel count',
    {},
    () => call('get_pattern_list'),
  );

  server.tool(
    'get_pattern_order',
    'Get the song arrangement (pattern order), current position, and length',
    {},
    () => call('get_pattern_order'),
  );

  server.tool(
    'get_cell',
    'Get a single cell with all fields including flags, probability, period',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      row: z.number().int().min(0).describe('Row index'),
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
    },
    (p) => call('get_cell', p),
  );

  server.tool(
    'get_channel_column',
    'Get a column of data from a single channel (note, instrument, volume, effect) across all rows',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      column: z.enum(['note', 'instrument', 'volume', 'effect']).optional().describe('Column to read (default: note)'),
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
    },
    (p) => call('get_channel_column', p),
  );

  server.tool(
    'search_pattern',
    'Search for cells matching criteria (note, instrument, effect type) across a pattern',
    {
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
      note: z.number().int().optional().describe('Note value to search for'),
      instrument: z.number().int().optional().describe('Instrument number to search for'),
      effTyp: z.number().int().optional().describe('Effect type to search for'),
      channel: z.number().int().min(0).optional().describe('Restrict search to this channel'),
    },
    (p) => call('search_pattern', p),
  );

  server.tool(
    'get_pattern_stats',
    'Get pattern statistics: note density, instrument usage, effect usage, note distribution',
    {
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
      wholeSong: z.boolean().optional().describe('Count note cells across every pattern instead (returns patternCount, noteCells, firstPatternWithNotes)'),
    },
    (p) => call('get_pattern_stats', p),
  );

  server.tool(
    'diff_patterns',
    'Compare two patterns and show all differences cell-by-cell',
    {
      patternA: z.number().int().min(0).describe('First pattern index'),
      patternB: z.number().int().min(0).describe('Second pattern index'),
    },
    (p) => call('diff_patterns', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // PATTERN DATA — Writing
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'set_cell',
    'Set a cell. Note: number 1-96 (97=off) or string "C-4"/"F#5"/"OFF". Supports all fields including effects, flags, probability.',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      row: z.number().int().min(0).describe('Row index'),
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
      note: z.union([z.number(), z.string()]).optional().describe('Note: 1-96 (1 = C-0), -12..-1 = the octave below C-0 (c_1..b_1), 97=off, or "C-4"/"c_1"/"OFF"'),
      instrument: z.number().int().min(0).max(128).optional().describe('Instrument (1-128, 0=none)'),
      volume: z.number().int().min(0).max(255).optional().describe(VOLUME_COLUMN_DESC),
      effTyp: effTypSchema.describe('Effect type'),
      eff: z.number().int().min(0).max(255).optional().describe('Effect param'),
      effTyp2: effTypSchema.describe('2nd effect type'),
      eff2: z.number().int().min(0).max(255).optional().describe('2nd effect param'),
      flag1: z.number().optional().describe('Flag 1 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
      flag2: z.number().optional().describe('Flag 2 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
      flag3: z.number().optional().describe('Flag 3 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
      flag4: z.number().optional().describe('Flag 4 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
      probability: z.number().int().min(0).max(100).optional().describe('Play probability 0-100%'),
    },
    (p) => call('set_cell', p),
  );

  server.tool(
    'set_cells',
    'Batch-set multiple cells. Each cell specifies channel, row, and data fields.',
    {
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
      cells: z.array(z.object({
        channel: z.number().int().min(0),
        row: z.number().int().min(0),
        note: z.union([z.number(), z.string()]).optional(),
        instrument: z.number().int().min(0).max(128).optional(),
        volume: z.number().int().min(0).max(255).optional().describe(VOLUME_COLUMN_DESC),
        effTyp: effTypSchema,
        eff: z.number().int().min(0).max(255).optional(),
        effTyp2: effTypSchema,
        eff2: z.number().int().min(0).max(255).optional(),
        flag1: z.number().optional().describe('Flag 1 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
        flag2: z.number().optional().describe('Flag 2 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
        flag3: z.number().optional().describe('Flag 3 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
        flag4: z.number().optional().describe('Flag 4 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
        probability: z.number().int().min(0).max(100).optional().describe('Play probability 0-100%'),
      })).describe('Array of cells to set'),
    },
    (p) => call('set_cells', p),
  );

  server.tool(
    'clear_cell',
    'Clear a single cell (reset to empty)',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      row: z.number().int().min(0).describe('Row index'),
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
    },
    (p) => call('clear_cell', p),
  );

  server.tool(
    'clear_pattern',
    'Clear all cells in a pattern',
    { patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)') },
    (p) => call('clear_pattern', p),
  );

  server.tool(
    'clear_channel',
    'Clear all cells in a single channel of the current pattern',
    { channel: z.number().int().min(0).describe('Channel index') },
    (p) => call('clear_channel', p),
  );

  server.tool(
    'auto_name_channels',
    'Run the channel-name classifier on the currently-loaded song. Inspects ' +
    'instruments (drumType, DRUM_SYNTHS, sample filename, envelope shape) + ' +
    'note statistics and relabels generically-named channels (Channel 1/2/3, ' +
    'CHN, blank) with inferred labels: Drums / Kick / Snare / Hi-Hat / Bass / ' +
    'Sub Bass / Lead / Chords / Arp / Pad. Skips channels the user has ' +
    'renamed. Returns { renamed: number } — zero means no channels needed ' +
    're-labeling (either they already had good names or there were no generic ' +
    'ones). Fires automatically on every song load, but call directly after ' +
    'edits (new instruments, pattern changes) to refresh.',
    {},
    (p) => call('auto_name_channels', p),
  );

  server.tool(
    'fill_range',
    'Fill a range of rows in a channel with a repeating cell pattern (every N rows)',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      startRow: z.number().int().min(0).describe('First row'),
      endRow: z.number().int().min(0).describe('Last row'),
      step: z.number().int().min(1).optional().describe('Place every N rows (default: 1)'),
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
      note: z.union([z.number(), z.string()]).optional().describe('Note value'),
      instrument: z.number().int().min(0).max(128).optional(),
      volume: z.number().int().min(0).max(255).optional().describe(VOLUME_COLUMN_DESC),
      effTyp: effTypSchema,
      eff: z.number().int().min(0).max(255).optional(),
      effTyp2: effTypSchema.describe('2nd effect type'),
      eff2: z.number().int().min(0).max(255).optional().describe('2nd effect param'),
      flag1: z.number().optional().describe('Flag 1 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
      flag2: z.number().optional().describe('Flag 2 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
      flag3: z.number().optional().describe('Flag 3 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
      flag4: z.number().optional().describe('Flag 4 (TB-303: 1=accent 2=slide 3=mute 4=hammer 5=tie)'),
      probability: z.number().int().min(0).max(100).optional().describe('Play probability 0-100%'),
    },
    (p) => call('fill_range', p),
  );

  server.tool(
    'write_note_sequence',
    'Write a sequence of notes to consecutive rows. Great for melodies, scales, arpeggios.',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      startRow: z.number().int().min(0).describe('Starting row'),
      notes: z.array(z.union([z.number(), z.string()])).describe('Note values: ["C-4","D-4","E-4"] or [49,51,53]'),
      instrument: z.number().int().min(0).max(128).optional().describe('Instrument for all notes'),
      step: z.number().int().min(1).optional().describe('Row spacing between notes (default: 1)'),
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
    },
    (p) => call('write_note_sequence', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // PATTERN MANAGEMENT
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'add_pattern',
    'Create a new empty pattern',
    { length: z.number().int().min(1).max(256).optional().describe('Pattern length in rows (default: 64)') },
    (p) => call('add_pattern', p),
  );

  server.tool(
    'duplicate_pattern',
    'Duplicate a pattern (creates a copy)',
    { patternIndex: z.number().int().min(0).optional().describe('Pattern to duplicate (default: current)') },
    (p) => call('duplicate_pattern', p),
  );

  server.tool(
    'resize_pattern',
    'Change pattern length (rows)',
    {
      patternIndex: z.number().int().min(0).optional().describe('Pattern to resize (default: current)'),
      length: z.number().int().min(1).max(256).describe('New length in rows'),
    },
    (p) => call('resize_pattern', p),
  );

  server.tool(
    'set_channel_count',
    'Grow the song to this many channels (all patterns). Only adds channels, never removes one. Returns the resulting channelCount.',
    { count: z.number().int().min(1).max(16).describe('Channel count wanted (1-16, not below the current count)') },
    (p) => call('set_channel_count', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // PATTERN ORDER (SONG ARRANGEMENT)
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'set_pattern_order',
    'Set the entire song arrangement (array of pattern indices)',
    { order: z.array(z.number().int().min(0)).describe('Pattern indices in play order') },
    (p) => call('set_pattern_order', p),
  );

  server.tool(
    'add_to_order',
    'Add a pattern to the song arrangement',
    {
      patternIndex: z.number().int().min(0).describe('Pattern index to add'),
      position: z.number().int().min(0).optional().describe('Insert position (default: end)'),
    },
    (p) => call('add_to_order', p),
  );

  server.tool(
    'remove_from_order',
    'Remove a position from the song arrangement',
    { positionIndex: z.number().int().min(0).describe('Position index to remove') },
    (p) => call('remove_from_order', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // ROW & CHANNEL OPERATIONS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'insert_row',
    'Insert an empty row at a position in a channel (shifts rows down)',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      row: z.number().int().min(0).describe('Row position for insertion'),
    },
    (p) => call('insert_row', p),
  );

  server.tool(
    'delete_row',
    'Delete a row from a channel (shifts rows up)',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      row: z.number().int().min(0).describe('Row to delete'),
    },
    (p) => call('delete_row', p),
  );

  server.tool(
    'swap_channels',
    'Swap the data of two channels in the current pattern',
    {
      channel1: z.number().int().min(0).describe('First channel'),
      channel2: z.number().int().min(0).describe('Second channel'),
    },
    (p) => call('swap_channels', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // TRANSPORT — Playback Control
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'play',
    'Start playback (requires prior AudioContext unlock by user gesture). Default mode is "song" which plays through all patterns in order. Use "pattern" to loop the current pattern.',
    {
      mode: z.enum(['song', 'pattern']).optional().describe('Playback mode: "song" plays through all patterns (default), "pattern" loops current pattern'),
    },
    (p) => call('play', p),
  );
  server.tool('stop', 'Stop playback. Like the toolbar Stop, the order position and current pattern stay where playback stopped: the next play starts at row 0 of that position, and cell tools without patternIndex edit that pattern. Use seek_to { position: 0 } to start from the top.', {}, () => call('stop'));
  server.tool('pause', 'Pause playback (resume with play)', {}, () => call('pause'));

  server.tool(
    'get_playback_state',
    'Get full playback state: playing, position, BPM, speed, swing, groove, metronome, pitch. enginePosition is the row/song position a native WASM replayer reports (what the pattern editor follows for Hippel, TFMX, JamCracker and similar songs); active=false means no engine is reporting.',
    {},
    () => call('get_playback_state'),
  );

  server.tool(
    'get_playhead_offset',
    'Measure how far the grid playhead is from the audio: for `seconds` (default 8) every change of the row the pattern editor follows is compared with the time that row reaches the ear (engine tick stamped with its render time, mapped through the audio output timestamp). Returns offset ms stats (negative = grid early, positive = late). David Whittaker engine only; play a .dw song first.',
    { seconds: z.number().optional().describe('Measurement window in seconds (1-60, default 8)') },
    (p) => call('get_playhead_offset', p),
  );

  server.tool(
    'measure_av_sync',
    'Measure grid vs heard audio for the playing song, any engine that feeds the channel meters: for `durationMs` (default 10000) every note start (heard time) is compared with the nearest row change of the display ring the pattern editor shows. Returns overall and per-channel median/min/max ms (positive = display ahead of audio, negative = behind), drift ms per minute, and the latencies in use. Play a song first; stop it after.',
    { durationMs: z.number().optional().describe('Measurement window in ms (1000-60000, default 10000)') },
    (p) => call('measure_av_sync', p),
  );

  server.tool(
    'clear_dub_automation',
    'Remove every recorded DUB automation lane (parameters prefixed "dub.") from the '
      + 'project, leaving musical automation untouched. A song carrying recorded dub '
      + 'moves replays that whole performance on every pass — muting channels and firing '
      + 'effects from row 0 — which looks exactly like the live performer misbehaving. '
      + 'Returns how many lanes were removed, by parameter.',
    {},
    () => call('clear_dub_automation'),
  );

  server.tool(
    'get_playback_silence',
    'Diagnose "it says it is playing and there is no sound": reports whether the '
      + 'engine is rendering silence while the transport runs, with the worklet\'s own '
      + 'silentReason. Verdicts: ok | watching (silent but within the musical grace '
      + 'window, a dub drop takes the mix away for bars) | expected (muted or transport '
      + 'not advancing) | stalled. Reports only; it never repairs.',
    {},
    () => call('get_playback_silence'),
  );

  server.tool(
    'clear_silence_snapshot',
    'Throw away the captured firstSilenceSnapshot so the next silence is caught. '
      + 'The snapshot is kept until cleared, because the act of looking at the UI '
      + 'repairs the fault it records.',
    {},
    () => call('clear_silence_snapshot'),
  );

  server.tool(
    'set_bpm',
    'Set tempo in BPM',
    { bpm: z.number().min(20).max(999).describe('Beats per minute') },
    (p) => call('set_bpm', p),
  );

  server.tool(
    'set_speed',
    'Set speed (ticks per row). Lower = faster.',
    { speed: z.number().int().min(1).max(31).describe('Ticks per row') },
    (p) => call('set_speed', p),
  );

  server.tool(
    'set_swing',
    'Set swing amount',
    { swing: z.number().min(0).max(200).describe('Swing amount (100 = straight, 0-200 range)') },
    (p) => call('set_swing', p),
  );

  server.tool(
    'set_global_pitch',
    'Transpose all playback up/down in semitones',
    { pitch: z.number().int().min(-16).max(16).describe('Semitones (-16 to +16)') },
    (p) => call('set_global_pitch', p),
  );

  server.tool(
    'set_tracker_key_lock',
    'Tracker Key Lock: on, the pitch slider changes tempo only (pitch stays); off, pitch and tempo move together',
    { enabled: z.boolean().describe('true = key lock on') },
    (p) => call('set_tracker_key_lock', p),
  );

  server.tool(
    'toggle_metronome',
    'Toggle the metronome on/off',
    {},
    () => call('toggle_metronome'),
  );

  server.tool(
    'seek_to',
    'Seek to a position in the song',
    {
      position: z.number().int().min(0).optional().describe('Position in pattern order'),
      row: z.number().int().min(0).optional().describe('Row number'),
    },
    (p) => call('seek_to', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // CURSOR & SELECTION
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_cursor',
    'Get cursor position: row, channel, column type, digit index',
    {},
    () => call('get_cursor'),
  );

  server.tool(
    'move_cursor',
    'Move the cursor to a position',
    {
      row: z.number().int().min(0).optional().describe('Row'),
      channel: z.number().int().min(0).optional().describe('Channel'),
      pattern: z.number().int().min(0).optional().describe('Switch to pattern'),
      columnType: z.enum(['note', 'instrument', 'volume', 'effTyp', 'effParam', 'effTyp2', 'effParam2']).optional().describe('Column type'),
    },
    (p) => call('move_cursor', p),
  );

  server.tool(
    'get_selection',
    'Get current block selection (if any)',
    {},
    () => call('get_selection'),
  );

  server.tool(
    'select_range',
    'Select a rectangular block of cells',
    {
      startChannel: z.number().int().min(0).describe('Start channel'),
      startRow: z.number().int().min(0).describe('Start row'),
      endChannel: z.number().int().min(0).describe('End channel'),
      endRow: z.number().int().min(0).describe('End row'),
    },
    (p) => call('select_range', p),
  );

  server.tool(
    'select_all',
    'Select all cells in the current pattern',
    {},
    () => call('select_all'),
  );

  server.tool(
    'clear_selection',
    'Clear the current block selection',
    {},
    () => call('clear_selection'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // PATTERN TRANSFORMS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'transpose_selection',
    'Transpose selected notes by N semitones (select a range first)',
    { semitones: z.number().int().describe('Semitones to transpose (+/-)') },
    (p) => call('transpose_selection', p),
  );

  server.tool(
    'interpolate_selection',
    'Interpolate values between start and end in the selected range',
    {
      column: z.enum(['volume', 'cutoff', 'resonance', 'envMod', 'pan', 'effParam', 'effParam2']).optional().describe('Column to interpolate (default: volume)'),
      startValue: z.number().int().min(0).max(255).describe('Start value'),
      endValue: z.number().int().min(0).max(255).describe('End value'),
      curve: z.enum(['linear', 'log', 'exp', 'scurve']).optional().describe('Curve shape (default: linear)'),
    },
    (p) => call('interpolate_selection', p),
  );

  server.tool(
    'humanize_selection',
    'Add random volume variation to the selected cells',
    { volumeVariation: z.number().int().min(0).max(64).optional().describe('Max random variation (default: 10)') },
    (p) => call('humanize_selection', p),
  );

  server.tool(
    'scale_volume',
    'Scale volume of selected cells / track / pattern by a factor',
    {
      scope: z.enum(['block', 'track', 'pattern']).optional().describe('Scope (default: block)'),
      factor: z.number().min(0).max(4).describe('Volume multiplier (1.0 = unchanged)'),
    },
    (p) => call('scale_volume', p),
  );

  server.tool(
    'fade_volume',
    'Create a volume fade across selected cells / track / pattern',
    {
      scope: z.enum(['block', 'track', 'pattern']).optional().describe('Scope (default: block)'),
      startVolume: z.number().int().min(0).max(64).describe('Start volume'),
      endVolume: z.number().int().min(0).max(64).describe('End volume'),
    },
    (p) => call('fade_volume', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // MIXER — Volume, Pan, Mute/Solo
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_mixer_state',
    'Get full mixer state: master volume, all channel volumes/pans/mute/solo, bus gains',
    {},
    () => call('get_mixer_state'),
  );

  server.tool(
    'get_channel_state',
    'Get a single mixer channel state',
    { channel: z.number().int().min(0).describe('Channel index') },
    (p) => call('get_channel_state', p),
  );

  server.tool(
    'set_master_volume',
    'Set master output volume in dB',
    { volume: z.number().min(-60).max(0).describe('Volume in dB (-60 to 0)') },
    (p) => call('set_master_volume', p),
  );

  server.tool(
    'set_master_mute',
    'Mute/unmute master output',
    { muted: z.boolean().describe('Mute state') },
    (p) => call('set_master_mute', p),
  );

  server.tool(
    'set_channel_volume',
    'Set channel volume (0-1, 1=unity)',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      volume: z.number().min(0).max(1).describe('Volume (0-1)'),
    },
    (p) => call('set_channel_volume', p),
  );

  server.tool(
    'set_channel_pan',
    'Set channel panning',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      pan: z.number().min(-1).max(1).describe('Pan (-1=left, 0=center, 1=right)'),
    },
    (p) => call('set_channel_pan', p),
  );

  server.tool(
    'set_channel_mute',
    'Mute/unmute a channel',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      muted: z.boolean().describe('Mute state'),
    },
    (p) => call('set_channel_mute', p),
  );

  server.tool(
    'set_channel_solo',
    'Solo/unsolo a channel',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      soloed: z.boolean().describe('Solo state'),
    },
    (p) => call('set_channel_solo', p),
  );

  server.tool(
    'solo_channel',
    'Solo a single channel (unsolos all others)',
    { channel: z.number().int().min(0).describe('Channel to solo') },
    (p) => call('solo_channel', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // DUB BUS — live dub performance (tracker + drumpad + DJ share the same bus)
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'set_channel_dub_send',
    'Set a tracker channel\'s dub send (0-1) and/or its sound-shaping slot - the one effect on the channel\'s send before it joins the bus. First non-zero send lazily activates the WASM worklet dub output for that channel. Shape kinds and their main parameter (shapeValue): off; hpf / lpf = cutoff Hz 40-8000; ringMod = carrier Hz 20-2000; lofi = bits 1-16; wobble = depth ms 0.2-8; saturation = drive 0-1. shapeValue omitted = keep the value if the kind is unchanged, else the kind\'s default. get_dub_bus_state reports each channel\'s slot as channelDubSends[i].shape / shapeValue (plus heldByMove when a channelShape move is holding it).',
    {
      channel: z.number().int().min(0).describe('Channel index'),
      amount: z.number().min(0).max(1).optional().describe('Dub send level (0=off, 1=full)'),
      shape: z.enum(['off', 'hpf', 'lpf', 'ringMod', 'lofi', 'wobble', 'saturation']).optional().describe('Sound-shaping slot kind'),
      shapeValue: z.number().optional().describe('The slot kind\'s main parameter (see description for units and ranges)'),
    },
    (p) => call('set_channel_dub_send', p),
  );

  server.tool(
    'set_dub_bus_enabled',
    'Turn the shared DubBus on/off. When disabled, dub-send audio does not reach master even if channel sends are non-zero.',
    { enabled: z.boolean().describe('Bus enabled') },
    (p) => call('set_dub_bus_enabled', p),
  );

  server.tool(
    'set_dub_bleed',
    'BLEED ("Ghost Bus") on/off - the dub deck\'s BLEED button. Closed channel sends feed the bus at -36 dB, so channels muted in the main mix still whisper through the dub return. Applied by the engine; faders are not moved. get_dub_bus_state reports it as `bleed`.',
    { enabled: z.boolean().describe('BLEED on') },
    (p) => call('set_dub_bleed', p),
  );

  server.tool(
    'measure_dub_bus_stages',
    'Measure the dub bus stage by stage: pink noise into the bus input, level at each named stage in dB relative to the input (energy of both channels), with optional temporary `settings` (any DubBusSettings fields) restored afterwards. Refuses while playing. Default stages: inputClip, tapeSat, tapeSatBypass, postEchoSatBypass (echo out), _forwardScrubber (spring out), sidechainTrim, glueTrim, lpf, stereoMerge, plateSend, return_.',
    {
      settings: z.record(z.string(), z.unknown()).optional().describe('Temporary dub bus settings, e.g. { echoEngine: "re201", echoWet: 1, echoIntensity: 0.62 }'),
      stages: z.array(z.string()).optional().describe('DubBus node field names to read'),
      seconds: z.number().optional().describe('Noise run before reading (1-10, default 3)'),
      settleMs: z.number().optional().describe('Wait after applying settings (default 2500)'),
    },
    (p) => call('measure_dub_bus_stages', p),
  );

  server.tool(
    'measure_dub_knob',
    'A/B one dub bus knob against FIXED seeded pink noise with the song stopped: measures the return energy at value `a` and `b`, interleaved ABAB so drift is shared, and reports the delta in dB. Separates "moves the store only" from "does nothing" via the live node value. Refuses while playing. Probe values go to the engine only, never the store. |deltaDb| < 0.5 is the rig noise floor, not proof the control is dead; steady-noise return energy cannot see reverb/delay tails, so use probe: tail for those.',
    {
      knob: z.string().describe('DubBusSettings key to A/B, e.g. echoWet, springWet, plateStageMix'),
      a: z.number().describe('First value to test'),
      b: z.number().describe('Second value to test (must differ from a)'),
      rounds: z.number().optional().describe('Interleaved ABAB rounds (2-8, default 3)'),
      probe: z.enum(['return', 'input', 'tail']).optional().describe('return (default): return energy under steady noise; input: the bus input; tail: return energy after the noise stops - use for reverb and delay controls (springWet, echoWet)'),
      tailMs: z.number().optional().describe('tail mode: how long the decay is read after the noise stops (300-4000 ms, default 1500)'),
    },
    (p) => call('measure_dub_knob', p),
  );

  server.tool(
    'measure_master_effect',
    "Measure one master effect's level: stereo pink noise into the master effects input with the chain set to just this effect, level in dB relative to the input (energy of both channels). effectDb = the effect's own output, chainDb = after its compensation gain, compensationDb = the difference. With effects, measures a whole chain (a preset) instead: effectDb is its last effect's output. Refuses while playing or while the audio clock is stopped; the user's master chain is restored afterwards.",
    {
      type: z.string().optional().describe('Effect type, e.g. "SpaceEcho" (or pass effects)'),
      effects: z.array(z.record(z.string(), z.unknown())).optional().describe('A whole chain (a preset\'s effects); chainDb is then the chain\'s output after gainCompensationDb'),
      gainCompensationDb: z.number().optional().describe('Preset make-up gain applied with effects (default 0)'),
      levelDb: z.number().optional().describe('Noise level, dBFS RMS per channel (default -18, a mix)'),
      source: z.enum(['noise', 'song']).optional().describe('noise (default, transport stopped) or song: the playing song through the chain, input vs output'),
      category: z.string().optional().describe('tonejs | wasm | buzzmachine | neural | wam (default tonejs)'),
      parameters: z.record(z.string(), z.unknown()).optional().describe('Effect parameters (default: the effect\'s defaults)'),
      wet: z.number().optional().describe('Wet percent (default 100)'),
      neuralModelIndex: z.number().optional(),
      seconds: z.number().optional().describe('Noise run before reading (1-10, default 3)'),
      settleMs: z.number().optional().describe('Wait after building the effect (default 3000)'),
    },
    (p) => call('measure_master_effect', p),
  );

  server.tool(
    'get_channel_effect_slots',
    'The per-channel effect slots: effects aimed at channels (master effect selectedChannels / channelRole, mixer inserts) leave the master chain and run in isolation slots of the playing engine. Reports the engine, slot support, which master effects target which channels (0-based) and what each slot holds. rebuild: true rebuilds the slots first.',
    { rebuild: z.boolean().optional(), waitMs: z.number().optional() },
    (p) => call('get_channel_effect_slots', p),
  );

  server.tool(
    'measure_dub_echo_response',
    'The dub echo impulse response: a 5 ms burst into the bus, each stage recorded; reports the repeats (time ms, level dB) and clarity (share of energy within 20 ms of a repeat: near 1 = distinct echoes, low = a wash). Uses the current bus settings unless settings overrides (restored after). Refuses while playing. Default stages: postEchoSatBypass (echo out), return_ (the whole wet return).',
    { settings: z.record(z.string(), z.unknown()).optional(), stages: z.array(z.string()).optional(), seconds: z.number().optional(), gapMs: z.number().optional(),
      move: z.string().optional().describe("Fire this dub move (e.g. snareCrack) instead of the test burst; 'none' records a baseline"), moveParams: z.record(z.string(), z.number()).optional(),
      channel: z.number().optional().describe('Channel (0-based) for a channel move') },
    (p) => call('measure_dub_echo_response', p),
  );

  server.tool(
    'get_dub_move_audit',
    'The recent dub move fires (Auto Dub and user) and what each measurably did: bus input, dub return and master level before the fire vs the loudest 100 ms during it, and a verdict (OK / SILENT). silent lists the silent move ids.',
    { last: z.number().optional().describe('How many recent fires (default 30, max 100)') },
    (p) => call('get_dub_move_audit', p),
  );

  server.tool(
    'set_dub_bus_audition',
    "Hold the dub bus's PARALLEL colour stages down so you can hear the send itself - plate, ring modulator, lo-fi, the phaser/comb sweep and the external feedback loop all duck, leaving the core wet chain (echo, spring, sidechain, glue, EQ) audible. { on: true } starts it, { on: false } hands the colour back at whatever values it had, including any changed while held. Never writes characterPreset, so a voicing survives being auditioned. Use it to check what a gesture is actually doing without dismantling the user's sound.",
    { on: z.boolean().optional() },
    (args: { on?: boolean }) => call('set_dub_bus_audition', args),
  );

  server.tool(
    'set_dub_bus_settings',
    'Adjust dub bus parameters (echoIntensity, echoRateMs, echoWet, springWet, returnGain, hpfCutoff, sidechainAmount).',
    { settings: z.record(z.string(), z.any()).describe('Partial DubBusSettings object') },
    (p) => call('set_dub_bus_settings', p),
  );

  server.tool(
    'fire_dub_move',
    'Fire a dub move by id through DubRouter. Returns heldHandle for hold-kind moves (pass to release_dub_move to stop). Trigger-kind moves return heldHandle:null. A move that did not start answers fired:false with a reason. Requires bus enabled (see set_dub_bus_enabled). Processors need channel sends > 0 to be audible. Channel-scoped moves do nothing without channelId. channelShape holds the sound-shaping slot of a channel: params effect 1 High Pass, 2 Low Pass, 3 Ring Mod, 4 Lo-fi, 5 Wobble, 6 Saturation; amount 0-1 across the range of that effect; needs channelId; release hands back the slot the user chose. Valid moveIds (all 46, kept in step with DubRouter.MOVES by moveRegistryContract.test.ts): backwardReverb, bassEmphasis, channelMute, channelShape, channelThrow, combSweep, crushBass, delayPreset16th, delayPreset380, delayPreset8th, delayPresetDotted, delayPresetDoubler, delayPresetQuarter, delayPresetTriplet, delayTimeThrow, dubSiren, dubStab, echoBuildUp, echoThrow, eqSweep, filterDrop, ghostReverb, hpfRise, madProfPingPong, masterDrop, oscBass, radioRiser, reverseEcho, riddimSection, ringMod, skankEchoThrow, skankFloatThrow, snareCrack, sonarPing, springKick, springSlam, stereoDoubler, subHarmonic, subSwell, tapeStop, tapeWobble, toast, transportTapeStop, tubbyScream, versionDrop, voltageStarve.',
    {
      moveId: z.string().describe('Move id (e.g. "echoThrow", "tubbyScream")'),
      channelId: z.number().int().optional().describe('Tracker channel index when the move is channel-scoped'),
      params: z.record(z.string(), z.number()).optional().describe('Override move defaults (e.g. throwBeats)'),
      source: z.enum(['live', 'lane']).optional().describe('Source for telemetry (default "live")'),
    },
    (p) => call('fire_dub_move', p),
  );

  server.tool(
    'get_dub_bus_state',
    'Return DubBus diagnostics: hasBus, storeSettings (what the UI store holds), liveSettings (what the bus itself holds — moves write the bus directly, so read THIS to see whether ringMod / voltageStarve / eqSweep engaged), per-channel dubSend values, which channels have registered taps, masterInsertLevels (rms along the insert), upstreamLevels.',
    {},
    () => call('get_dub_bus_state'),
  );

  server.tool(
    'set_auto_dub_config',
    'Drive the Auto Dub autonomous performer (toggle, persona, intensity). Does NOT auto-apply the persona bus voicing — call set_dub_bus_settings { characterPreset: "<persona>" } separately if full persona voice is wanted.',
    {
      enabled: z.boolean().optional().describe('Turn Auto Dub on/off'),
      persona: z.enum(['custom', 'tubby', 'scientist', 'perry', 'madProfessor', 'jammy']).optional().describe('Persona id (weight bias + intensityDefault)'),
      intensity: z.number().min(0).max(1).optional().describe('0..1 move-budget / roll-probability scalar'),
    },
    (p) => call('set_auto_dub_config', p),
  );

  server.tool(
    'get_auto_dub_state',
    'Return Auto Dub state: enabled, persona, intensity, moveBlacklist, isRunning (true when the 250 ms tick loop is live).',
    {},
    () => call('get_auto_dub_state'),
  );

  server.tool(
    'get_channel_roles',
    "Return the channel role table Auto Dub's rules target - what it believes each channel IS (kick, snare, bass, skank, lead, pad...) and how it decided. Merges the offline classifier, runtime audio votes and any CED timeline roles. Use it when the performer seems idle or keeps ignoring a channel: a rule that targets the snare cannot fire if nothing is classified as a snare, and a tune whose channels all come back as one role leaves most role-targeted rules with nothing to match.",
    {},
    () => call('get_channel_roles'),
  );

  server.tool(
    'get_instrument_labels',
    "The owner's instrument labels for the loaded song (drums / bass / lead / harmony / fx, with a drum part) next to the song analyzer's verdict for every instrument. The corpus answer key is pulled from here after a labelling session.",
    {},
    () => call('get_instrument_labels'),
  );

  server.tool(
    'set_instrument_label',
    "Label an instrument of the loaded song: what it IS - drums (kick / snare / hat / perc), bass, lead, harmony or fx. The analyzer takes it as settled, so the song's channel roles follow at once. role null clears the label.",
    {
      id: z.number().int().describe('Instrument id'),
      role: z.enum(['drums', 'bass', 'lead', 'harmony', 'fx']).nullable().describe('The role, or null to clear'),
      drumPart: z.enum(['kick', 'snare', 'hat', 'perc', 'mixed']).optional().describe('For drums: which part'),
    },
    (p) => call('set_instrument_label', p),
  );

  server.tool(
    'get_channel_evidence',
    "Per-pattern measurements of what each channel is actually doing: pitch range and median, stepwise vs leaping motion, note density, on/off-beat split and skank confidence, onset regularity, polyphony, instruments used and effect types. Walks the song ORDER, so a pattern played twice appears twice. This is evidence, not a label - use get_channel_roles for the classifier's verdict, and this when that verdict looks wrong or when you need to see a channel change character across the song.",
    { channel: z.number().optional() },
    ({ channel }: { channel?: number }) => call('get_channel_evidence', { channel }),
  );

  server.tool(
    'get_channel_segments',
    "Runs of order positions where a channel is doing the same thing, with the reason each run began (entry, exit, instrument-change, behaviour-change) and a summary of the playing across it. A tracker channel is a lane, not an instrument: it can carry a bassline, then a vocal chop, then a stab. Use this when a permanent per-channel role looks wrong, or to see what a channel is about to become.",
    { channel: z.number().optional() },
    ({ channel }: { channel?: number }) => call('get_channel_segments', { channel }),
  );

  server.tool(
    'route_parameter',
    'Route a normalized 0-1 value to any mappable parameter, exactly as a MIDI CC would (synth params, dub bus, DJ, master FX). Use it to drive a control that has no dedicated tool.',
    { param: z.string(), value: z.number(), instrumentId: z.number().optional() },
    (p) => call('route_parameter', p),
  );

  server.tool(
    'set_master_effects',
    'Replace the master effect chain with the given configs. gainCompensationDb is a preset\'s make-up gain (fxPresets gainCompensationDb); without it the chain plays with none. bypassed is the Master FX quick switch: true builds the chain empty, false restores it; each effect keeps its own enabled flag. Pass bypassed alone to flip the switch without replacing the chain.',
    { effects: z.array(z.record(z.string(), z.unknown())).optional(), gainCompensationDb: z.number().optional(), bypassed: z.boolean().optional() },
    (p) => call('set_master_effects', p),
  );

  server.tool(
    'test_tone',
    'Play a test tone through the audio graph - for checking routing and levels without loading a song. Stops by itself after durationMs (default 3000); { action: "stop" } stops it now. level is dBFS (default -12); gain is a linear alternative. mode "rich" plays a full-spectrum stack.',
    {
      action: z.enum(['start', 'stop']).optional(),
      frequency: z.number().optional(),
      durationMs: z.number().optional(),
      gain: z.number().optional(),
      level: z.number().optional(),
      mode: z.enum(['sine', 'rich', 'pink']).optional(),
    },
    (p) => call('test_tone', p),
  );

  server.tool(
    'get_auto_dub_fire_log',
    'Return { moves: string[] } — the ring buffer (last 200 entries) of move IDs chosen by the Auto Dub tick loop since the last clear_auto_dub_fire_log call. Use to verify specific moves fired during a test window.',
    {},
    () => call('get_auto_dub_fire_log'),
  );

  server.tool(
    'get_note_trigger_log',
    'Read-only. Return the last N note triggers (ring buffer, cap 512) recorded at ToneEngine.triggerNote, triggerNoteAttack and triggerPolyNoteAttack: { t, audioTime, source, instrumentId, note, channel, caller }. Use to count how many times a row starts a voice (double-trigger hunts). { clear: true } empties the buffer and switches on call-stack capture (caller = first 4 app frames); { limit } takes the newest N.',
    { clear: z.boolean().optional(), limit: z.number().optional() },
    (args: { clear?: boolean; limit?: number }) => call('get_note_trigger_log', args),
  );

  server.tool(
    'get_performance_journal',
    'Return the performance journal: what was played and WHY. Each entry carries the move, channel, row and bar, plus - for the AI\'s own fires - the intention, the target and the reason the planner recorded. The user\'s moves appear in the same document, in the order they happened, with no invented reasoning. Optional { limit } (default 60, max 500) takes the most recent entries.',
    { limit: z.number().optional() },
    (args: { limit?: number }) => call('get_performance_journal', args),
  );

  server.tool(
    'verify_performance_journal',
    'Check that the saved lane plays back the performance the journal describes. The lanes are what actually fires and the journal only explains them, so the two can drift apart when a lane is edited by hand. Reports missing (described but not played), unexplained (played but not described) and misplaced (right move, wrong row) rather than a bare pass/fail. Reads the lane; makes no sound. Optional { patternIndex } defaults to the current pattern.',
    { patternIndex: z.number().optional() },
    (args: { patternIndex?: number }) => call('verify_performance_journal', args),
  );

  server.tool(
    'clear_performance_journal',
    'Start a clean take: empties the performance journal, leaving lanes and pattern cells alone.',
    {},
    () => call('clear_performance_journal'),
  );

  server.tool(
    'clear_auto_dub_fire_log',
    'Clear the Auto Dub fire log ring buffer. Call before a test window to get a clean read from get_auto_dub_fire_log.',
    {},
    () => call('clear_auto_dub_fire_log'),
  );

  server.tool(
    'mute_all_channels',
    'Mute all channels',
    {},
    () => call('mute_all_channels'),
  );

  server.tool(
    'unmute_all_channels',
    'Unmute all channels and clear solos',
    {},
    () => call('unmute_all_channels'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // EDITOR SETTINGS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_editor_state',
    'Get editor settings: octave, record mode, edit step, follow playback, etc.',
    {},
    () => call('get_editor_state'),
  );

  server.tool(
    'set_octave',
    'Set the current editing octave (0-7)',
    { octave: z.number().int().min(0).max(7).describe('Octave number') },
    (p) => call('set_octave', p),
  );

  server.tool(
    'set_edit_step',
    'Set edit step (cursor advance after entering a note)',
    { step: z.number().int().min(0).max(16).describe('Edit step (0=no advance, 1=next row, etc.)') },
    (p) => call('set_edit_step', p),
  );

  server.tool(
    'toggle_record_mode',
    'Toggle record mode on/off',
    {},
    () => call('toggle_record_mode'),
  );

  server.tool(
    'set_follow_playback',
    'Set whether the cursor follows playback position',
    { follow: z.boolean().describe('Follow playback') },
    (p) => call('set_follow_playback', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // UI CONTROL
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_ui_state',
    'Get UI state: active view, zoom, hex mode, panels, oscilloscope, modals, dialogs, status',
    {},
    () => call('get_ui_state'),
  );

  server.tool(
    'get_dj_layout_fit',
    'DJ view fit probe (real browser): layout tier and give-way steps, per-column clipped flags (scroll size over client size) and per-band budgeted vs actual height. Requires the DJ view to be open.',
    {},
    () => call('get_dj_layout_fit'),
  );

  server.tool(
    'set_dj_layout_frame',
    'Render the DJ view at an exact CSS size to test a screen resolution without resizing the window. Omit width and height to clear. zoom scales the frame so a large one fits the window.',
    {
      width: z.number().min(320).optional().describe('Frame width in CSS px (DJ view root)'),
      height: z.number().min(240).optional().describe('Frame height in CSS px (DJ view root)'),
      zoom: z.number().min(0.1).max(2).optional().describe('CSS zoom applied to the frame (default 1)'),
    },
    (p) => call('set_dj_layout_frame', p),
  );

  server.tool(
    'set_active_view',
    'Switch the main view',
    { view: z.enum(['tracker', 'dj', 'launcher', 'drumpad', 'vj', 'grid', 'pianoroll', 'matrix']).describe('Main view, or a tracker sub-view (grid, pianoroll, matrix) which opens the tracker in that mode') },
    (p) => call('set_active_view', p),
  );

  server.tool(
    'set_status_message',
    'Display a message in the bottom status bar',
    { message: z.string().describe('Status message text') },
    (p) => call('set_status_message', p),
  );

  server.tool(
    'set_tracker_zoom',
    'Set tracker zoom level',
    { zoom: z.number().min(80).max(200).describe('Zoom percentage (80-200)') },
    (p) => call('set_tracker_zoom', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // INSTRUMENTS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_instruments_list',
    'Get list of all instruments with id, name, type, and synth type',
    {},
    () => call('get_instruments_list'),
  );

  server.tool(
    'get_instrument',
    'Get full instrument configuration (minus sample binary)',
    { id: z.number().int().min(0).describe('Instrument ID') },
    (p) => call('get_instrument', p),
  );

  server.tool(
    'get_current_instrument',
    'Get the currently selected instrument configuration',
    {},
    () => call('get_current_instrument'),
  );

  server.tool(
    'select_instrument',
    'Select an instrument as current',
    { id: z.number().int().min(0).describe('Instrument ID') },
    (p) => call('select_instrument', p),
  );

  server.tool(
    'create_instrument',
    'Create a new instrument. Pass config as a JSON object with optional fields like name, synthType, oscillator, etc.',
    {
      name: z.string().optional().describe('Instrument name'),
      synthType: z.string().optional().describe('Synth type (e.g., "sample", "tb303", "wavetable")'),
      volume: z.number().optional().describe('Instrument volume in dB (default -12)'),
      pan: z.number().min(-1).max(1).optional().describe('Pan -1..1'),
      config: z.record(z.string(), z.any()).optional().describe('Any other InstrumentConfig fields, merged over the named ones'),
    },
    (p) => {
      const { config, ...named } = p;
      return call('create_instrument', { config: { ...named, ...(config ?? {}) } });
    },
  );

  server.tool(
    'set_instrument_sample',
    'Neo Geo drums: make a YM2610 Furnace instrument an ADPCM-A (or ADPCM-B) voice playing a real WAV from the app files, e.g. /data/samples/tr707/tr707-kick.wav. Channel 0 is taken as 16-bit PCM; the chip codec runs in the WASM. Write its notes on the ADPCM-A channels.',
    {
      id: z.number().int().min(0).describe('Instrument ID (a Neo Geo Furnace instrument)'),
      url: z.string().describe('App path of a WAV file, starting with /'),
      kind: z.enum(['adpcmA', 'adpcmB']).optional().describe('Voice kind, default adpcmA (fixed-pitch drums)'),
    },
    (p) => call('set_instrument_sample', p),
  );

  server.tool(
    'update_instrument',
    'Update an instrument config. Pass any instrument config fields as key-value pairs.',
    {
      id: z.number().int().min(0).describe('Instrument ID'),
      name: z.string().optional().describe('Instrument name'),
      synthType: z.string().optional().describe('Synth type'),
      volume: z.number().optional().describe('Instrument volume in dB'),
      pan: z.number().min(-1).max(1).optional().describe('Pan -1..1'),
      updates: z.record(z.string(), z.any()).optional().describe('Any other InstrumentConfig fields (deep-partial), merged over the named ones'),
    },
    (p) => {
      const { id, updates, ...named } = p;
      return call('update_instrument', { id, updates: { ...named, ...(updates ?? {}) } });
    },
  );

  server.tool(
    'delete_instrument',
    'Delete an instrument',
    { id: z.number().int().min(0).describe('Instrument ID') },
    (p) => call('delete_instrument', p),
  );

  server.tool(
    'clone_instrument',
    'Clone an instrument (creates a copy)',
    { id: z.number().int().min(0).describe('Instrument ID to clone') },
    (p) => call('clone_instrument', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // HISTORY
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_history_state',
    'Get undo/redo stack sizes and availability',
    {},
    () => call('get_history_state'),
  );

  server.tool('undo', 'Undo the last pattern edit', {}, () => call('undo'));
  server.tool('redo', 'Redo the last undone edit', {}, () => call('redo'));

  // ═══════════════════════════════════════════════════════════════════════════════
  // OSCILLOSCOPE
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_oscilloscope_info',
    'Get oscilloscope state: active, channel count, channel names, data availability, and per channel analysisAudio: how many unbroken samples the runtime role classifiers can read (null = the engine sends display snapshots only)',
    {},
    () => call('get_oscilloscope_info'),
  );

  server.tool(
    'profile_main_thread',
    'Sample the page main thread for ms milliseconds (JS Self-Profiling API, dev server) and rank functions by self and total time, plus idle %. Catches floods of small tasks (message handlers, timers) that long-animation-frame attribution misses. Needs a page reload after the dev server first sends Document-Policy: js-profiling.',
    { ms: z.number().optional().describe('Sampling window in ms (500-20000, default 3000)') },
    ({ ms }) => call('profile_main_thread', { ms }),
  );

  server.tool(
    'get_audio_worklet_profile',
    'Audio-thread cost per AudioWorklet processor (dev builds), plus a census of every native audio node created and still alive by type (Chrome runs its own nodes on the same thread): milliseconds of audio-thread time per second, and process() calls per second (375/s per instance at 48 kHz), measured over windowMs. Use when the page is sluggish during or even without playback: every processor in the context runs whether a song plays or not. Needs a reload after the profiler is first installed.',
    { windowMs: z.number().optional().describe('Measurement window in ms (250-10000, default 2000)') },
    ({ windowMs }) => call('get_audio_worklet_profile', { windowMs }),
  );

  server.tool(
    'get_final_output_level',
    'Level at the TRUE final output: rebuilds the sum of every node connected to each AudioContext destination (left/right dB) and measures each feeder alone, plus Tone destination mute/volume and each context state and sinkId. get_audio_level reads one tap (Tone destination); a second feeder, an inverted copy or another context is invisible to it. Use when the app is silent to the ear but get_audio_level reads a level.',
    { durationMs: z.number().optional().describe('Measurement window in ms (100-10000, default 2000)') },
    ({ durationMs }) => call('get_final_output_level', { durationMs }),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // COMMAND REGISTRY (Escape Hatch)
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'execute_command',
    'Execute any named command from the keyboard command registry (e.g., "selectAll", "transposeUp", "toggleRecordMode")',
    { command: z.string().describe('Command name') },
    (p) => call('execute_command', p),
  );

  server.tool(
    'release_dub_move',
    'Release a held dub move by its heldHandle (returned from fire_dub_move for hold-kind moves). Trigger-kind moves return null heldHandle and don\'t need releasing.',
    {
      heldHandle: z.string().describe('Handle returned from fire_dub_move'),
    },
    (p) => call('release_dub_move', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // AUDIO DIAGNOSTICS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_audio_state',
    'Get audio engine diagnostics: context state, initialized, master volume, bus gains, master effects chain with parameters',
    {},
    () => call('get_audio_state'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // ERROR DIAGNOSTICS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_synth_errors',
    'Get all synth errors (init failures, WASM crashes, runtime errors) with debug data and timestamps',
    {},
    () => call('get_synth_errors'),
  );

  server.tool(
    'dismiss_errors',
    'Dismiss all synth error notifications',
    {},
    () => call('dismiss_errors'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // FORMAT-SPECIFIC STATE
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_format_engines',
    'List the formats whose playback engine can be chosen (Our Engine, UADE, nuade): the engine each resolves to, its default, the choices it offers and the measured scores. format filters by preference key or nuade player id.',
    { format: z.string().optional().describe('Preference key (soundmon) or nuade player id (mmdc)') },
    (p) => call('get_format_engines', p),
  );

  server.tool(
    'set_format_engine',
    'Choose the engine one format plays on: native (Our Engine, dual formats only), uade or nuade, or default to clear the stored choice. When the loaded song is of that format it is opened again on the new engine at the same position.',
    { format: z.string().describe('Preference key (soundmon) or nuade player id (mmdc)'), engine: z.enum(['native', 'uade', 'nuade', 'default']).describe('default = forget the stored choice; the format plays on its measured default again') },
    (p) => call('set_format_engine', p),
  );

  server.tool(
    'get_format_state',
    'Get format-specific state: editor mode, loaded WASM engines, Furnace/Hively/SID metadata, SongDB info',
    {},
    () => call('get_format_state'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // MIDI STATE
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_midi_state',
    'Get MIDI device state: supported, initialized, input/output devices, CC mappings, knob banks',
    {},
    () => call('get_midi_state'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // ARRANGEMENT (DAW TIMELINE)
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_arrangement_state',
    'Get full arrangement timeline: tracks, clips, markers, selection, tool, playback position',
    {},
    () => call('get_arrangement_state'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // CLIPBOARD
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_clipboard_state',
    'Get clipboard state: whether data exists, dimensions (width x height)',
    {},
    () => call('get_clipboard_state'),
  );

  server.tool(
    'copy_selection',
    'Copy the current selection to clipboard (select a range first with select_range)',
    {},
    () => call('copy_selection'),
  );

  server.tool(
    'cut_selection',
    'Cut the current selection to clipboard (copies and clears)',
    {},
    () => call('cut_selection'),
  );

  server.tool(
    'paste',
    'Paste clipboard at cursor position. Modes: "paste" (overwrite), "mix" (only fill empty cells), "flood" (repeat to end).',
    {
      mode: z.enum(['paste', 'mix', 'flood']).optional().describe('Paste mode (default: paste)'),
    },
    (p) => call('paste', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // COMMAND LIST
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_command_list',
    'Get all available keyboard commands with names, labels, shortcuts, and valid contexts. Use with execute_command.',
    {},
    () => call('get_command_list'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // PATTERN TEXT RENDERING
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'render_pattern_text',
    'Render a pattern as ASCII tracker-style text (Row | Ch00 | Ch01 | ...). Great for visual inspection.',
    {
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
      startRow: z.number().int().min(0).optional().describe('First row (default: 0)'),
      endRow: z.number().int().min(0).optional().describe('Last row (default: pattern end)'),
      channels: z.array(z.number().int().min(0)).optional().describe('Channel indices (default: all)'),
    },
    (p) => call('render_pattern_text', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // PATTERN VALIDATION
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'validate_pattern',
    'Check a pattern for issues: notes without instruments, missing instruments, orphan note-offs, unusual volumes',
    {
      patternIndex: z.number().int().min(0).optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
    },
    (p) => call('validate_pattern', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // EDITOR COLUMN VISIBILITY
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'set_column_visibility',
    'Show/hide tracker columns (note, instrument, volume, effectType, effectValue, effectType2, effectValue2)',
    {
      note: z.boolean().optional(),
      instrument: z.boolean().optional(),
      volume: z.boolean().optional(),
      effectType: z.boolean().optional(),
      effectValue: z.boolean().optional(),
      effectType2: z.boolean().optional(),
      effectValue2: z.boolean().optional(),
    },
    (p) => call('set_column_visibility', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // BOOKMARKS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'toggle_bookmark',
    'Toggle a bookmark on a row (for quick navigation)',
    { row: z.number().int().min(0).describe('Row number to bookmark/unbookmark') },
    (p) => call('toggle_bookmark', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // SAMPLE INSTRUMENTS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_sample_info',
    'Get sample instrument metadata: loop points, sampleRate, base note, slices, decoded buffer info, multi-map',
    { id: z.number().int().min(0).describe('Instrument ID') },
    (p) => call('get_sample_info', p),
  );

  server.tool(
    'get_sample_waveform',
    'Get downsampled waveform overview of a decoded sample (min/max pairs for display)',
    {
      id: z.number().int().min(0).describe('Instrument ID'),
      resolution: z.number().int().min(16).max(2048).optional().describe('Number of points (default: 256)'),
    },
    (p) => call('get_sample_waveform', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // SYNTH CONFIGURATION
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_synth_config',
    'Get synth-specific configuration for an instrument. Returns all sub-configs: TB303, Furnace, wavetable, envelope, filter, effects, LFO, etc.',
    { id: z.number().int().min(0).describe('Instrument ID') },
    (p) => call('get_synth_config', p),
  );

  server.tool(
    'update_synth_config',
    'Update a synth sub-config (e.g., tb303, envelope, filter, furnace). A partial update: fields you do not name keep their value, at every depth. A list of objects (for example furnace.operators) is patched by position: entry N of your list changes entry N of the stored list, and a null entry leaves that one alone, so [null, null, null, {"tl": 12}] changes only the fourth. A list of numbers and an empty list replace the stored list.',
    {
      id: z.number().int().min(0).describe('Instrument ID'),
      configKey: z.string().describe('Sub-config key (e.g., "tb303", "envelope", "filter", "oscillator", "furnace")'),
      updates: z.record(z.string(), z.any()).describe('Only the fields to change; merged deeply into the sub-config'),
    },
    (p) => call('update_synth_config', p),
  );

  server.tool(
    'set_synth_param',
    'Set a real-time parameter on a running synth instance (DevilboxSynth .set() or Tone.js .set())',
    {
      id: z.number().int().min(0).describe('Instrument ID'),
      param: z.string().describe('Parameter name (e.g., "cutoff", "resonance", "frequency")'),
      value: z.number().describe('Parameter value'),
    },
    (p) => call('set_synth_param', p),
  );

  server.tool(
    'get_loaded_synths',
    'List all synth instances currently loaded in the audio engine. Per synth, when exposed: volumeDb, contextIsEngineNative / contextIsToneGlobal (is the synth bound to the engine native context / the current global Tone context), activeVoices, and arpeggio {isPlaying, heldNotes, clockState, clockContextIsBound} for ChipSynth. Use to tell a muted volume, a wrong audio context and a stuck arpeggio apart.',
    {},
    () => call('get_loaded_synths'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // NOTE TRIGGERING (for testing & preview)
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'trigger_note',
    'Trigger a note on an instrument for testing/preview. If duration is set, auto-releases after that time.',
    {
      id: z.number().int().min(0).describe('Instrument ID'),
      note: z.string().describe('Note name (e.g., "C4", "F#3")'),
      velocity: z.number().int().min(0).max(127).optional().describe('MIDI velocity 0-127 (default: 100)'),
      duration: z.number().min(0).optional().describe('Auto-release after N seconds (omit to hold)'),
    },
    (p) => call('trigger_note', p),
  );

  server.tool(
    'release_note',
    'Release a held note on an instrument',
    {
      id: z.number().int().min(0).describe('Instrument ID'),
      note: z.string().describe('Note name to release (e.g., "C4")'),
    },
    (p) => call('release_note', p),
  );

  server.tool(
    'release_all_notes',
    'Release all currently held notes across all instruments',
    {},
    () => call('release_all_notes'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // AUDIO ANALYSIS & DEBUGGING
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_audio_analysis',
    'Get real-time audio analysis: RMS level, peak, FFT spectrum (64 bins), waveform snapshot, band energy (sub/bass/mid/high), beat detection',
    {},
    () => call('get_audio_analysis'),
  );

  server.tool(
    'get_audio_context_info',
    'Get Web Audio context info: sampleRate, state (running/suspended/closed), currentTime, base/output latency, and playback underruns (dropout count and seconds since the context started; diff two reads to count dropouts over a window)',
    {},
    () => call('get_audio_context_info'),
  );

  server.tool(
    'get_voice_state',
    'Get voice allocation state: active/free/max voices, utilization %, per-voice details (note, instrument, velocity, age)',
    {},
    () => call('get_voice_state'),
  );

  server.tool(
    'get_instrument_level',
    'Get the audio level (RMS & peak) of a specific instrument from its analyser node',
    { id: z.number().int().min(0).describe('Instrument ID') },
    (p) => call('get_instrument_level', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // MASTER EFFECTS CHAIN
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'add_master_effect',
    'Add an effect to the master effects chain (Reverb, Delay, Distortion, Chorus, Phaser, EQ3, Compressor, etc.)',
    { effectType: z.string().describe('Effect type name') },
    (p) => call('add_master_effect', p),
  );

  server.tool(
    'update_master_effect',
    'Update parameters of a master effect',
    {
      effectId: z.string().describe('Effect ID (from get_audio_state)'),
      updates: z.record(z.string(), z.any()).describe('Parameter updates (e.g., { "wet": 50, "parameters": { "decay": 2.5 } })'),
    },
    (p) => call('update_master_effect', p),
  );

  server.tool(
    'remove_master_effect',
    'Remove a master effect from the chain',
    { effectId: z.string().describe('Effect ID') },
    (p) => call('remove_master_effect', p),
  );

  server.tool(
    'toggle_master_effect',
    'Toggle a master effect on/off',
    { effectId: z.string().describe('Effect ID') },
    (p) => call('toggle_master_effect', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // BUS GAINS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'set_sample_bus_gain',
    'Set the sample/tracker bus gain offset in dB',
    { gain: z.number().min(-60).max(12).describe('Gain in dB') },
    (p) => call('set_sample_bus_gain', p),
  );

  server.tool(
    'set_synth_bus_gain',
    'Set the synth/chip bus gain offset in dB',
    { gain: z.number().min(-60).max(12).describe('Gain in dB') },
    (p) => call('set_synth_bus_gain', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // FILE LOADING & AUDIO MEASUREMENT
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'load_file',
    'Load a music file into DEViLBOX from disk. Supports all 188+ formats (MOD, XM, IT, S3M, FUR, HVL, SID, VGM, TFMX, etc.). The file is read server-side and sent to the browser for parsing and import.',
    {
      path: z.string().describe('Absolute path to the music file on disk'),
      subsong: z.number().optional().describe('Subsong index for multi-song formats (default 0)'),
      useLibopenmpt: z.boolean().optional().describe('Force libopenmpt playback for PC tracker formats'),
    },
    async (p) => {
      try {
        const fileData = await readFile(p.path);
        const base64 = fileData.toString('base64');
        const filename = basename(p.path);
        const dir = dirname(p.path);

        // Auto-discover companion files in the same directory.
        // Many Amiga formats use multi-file layouts:
        //   TFMX: mdat.songname + smpl.songname
        //   MIDI-Loriciel: MIDI.songname + SMPL.songname
        //   StartrekkerAM: song.mod + song.mod.nt
        //   MusicMaker: song.ip + song.ip.l + song.ip.n + song.sdata
        //   SUNTronic: song.src + instr/ directory with .x files
        //   AudioSculpture: song.adsc + song.adsc.as
        // All companion files in the same directory with matching base name are included.
        // One resolver for every load path — see src/lib/import/companionResolver.ts.
        // The rule table that lived here is what the file browser and a folder
        // drop never had; now all three ask the same question.
        const companionFiles: Record<string, string> = {};
        try {
          const listing = await listDirectoryForCompanions(dir, filename);
          const resolved = resolveCompanions(filename, listing);
          for (const key of resolved.companions) {
            const source = resolved.sources[key] ?? key;
            try {
              const data = await readFile(join(dir, source));
              companionFiles[key] = data.toString('base64');
            } catch { /* one missing companion does not stop the others */ }
          }
        } catch { /* companion discovery is best-effort */ }

        return textResult(await callBrowser('load_file', {
          filename,
          data: base64,
          subsong: p.subsong,
          useLibopenmpt: p.useLibopenmpt,
          ...(Object.keys(companionFiles).length > 0 ? { companionFiles } : {}),
        }));
      } catch (e) {
        return textResult({ error: `Failed to read file: ${(e as Error).message}` });
      }
    },
  );

  server.tool(
    'voice_to_notes',
    'Headless Voice to Notes: run a recorded melody (audio file path or URL) through the same pipeline as the Voice to Notes panel (SwiftF0 pitch track, note segmenter, quantise, write) into the current pattern at the cursor channel and row, as one undo step.',
    {
      path: z.string().optional().describe('Absolute path to an audio file on disk (read server-side)'),
      url: z.string().optional().describe('URL the browser fetches the audio from (instead of path)'),
      channel: z.number().optional().describe('Target channel (default: cursor channel)'),
      row: z.number().optional().describe('First row (default: cursor row)'),
      instrumentId: z.number().optional().describe('Instrument number (default: current instrument)'),
      transpose: z.number().optional().describe('Semitones to shift'),
      keyTonic: z.number().optional().describe('Snap to a key: tonic pitch class 0-11 (0 = C); omit for no snap'),
      keyScale: z.string().optional().describe('Scale for the key snap: major, minor, dorian, mixolydian, pentatonicMajor, pentatonicMinor'),
      mode: z.enum(['melody', 'drums']).optional().describe('"melody" (default) tracks pitch; "drums" detects beatbox hits (kick, snare, hat, clap) and writes them as mapped notes'),
      drumMap: z.record(z.string(), z.object({ instrumentId: z.number().optional(), midi: z.number().optional() })).optional().describe('Drums mode: per class (kick, snare, hat, clap) override of target instrument and MIDI note; defaults pick instruments by name and notes 36/38/42/39'),
    },
    async (p) => {
      try {
        const { path, ...rest } = p;
        const data = path ? (await readFile(path)).toString('base64') : undefined;
        return textResult(await callBrowser('voice_to_notes', { ...rest, ...(data ? { data } : {}) }));
      } catch (e) {
        return textResult({ error: `Failed to read file: ${(e as Error).message}` });
      }
    },
  );

  server.tool(
    'get_voice_take',
    'Read the take the Voice to Notes panel holds (read-only): length in seconds and samples, the voiced span (RMS per 0.1 s over the take\'s own gate, as dB), the notes the current fine settings shape from the stored pitch track (start, duration, midi, amplitude), the last note end, drum hits, and a track summary (voiced frames, median confidence, per note mean Hz and confidence). Measures "recording stopped early" and "extra wrong notes" from the real recording.',
    {
      frames: z.boolean().optional().describe('Also return the per-frame hz, confidence and loudnessDb arrays of the pitch track'),
    },
    (p) => call('get_voice_take', p),
  );

  server.tool(
    'get_audio_level',
    'Measure audio output level over a time window. Returns RMS average/max, peak max, and whether audio is silent. Useful for verifying a loaded file produces sound. With bands: true it also returns bandsDb - the mean power per octave band (63 Hz ... 16 kHz, dB) over the window, for measuring an effect\'s frequency response with a broadband signal.',
    {
      durationMs: z.number().optional().describe('Measurement duration in milliseconds (default 2000)'),
      bands: z.boolean().optional().describe('Also return bandsDb: mean power per octave band over the window'),
    },
    (p) => call('get_audio_level', p),
  );

  server.tool(
    'furnace_cmd_log',
    'Collect the Furnace dispatch command log in the browser: every command that reaches a Furnace chip, from the song sequencer and from instruments alike. action "start" clears and starts collecting; "read" returns the entries in tools/furnace-audit tab-separated format (tick, cmd, chan, val1, val2, ret), ready for compare-cmds.ts to lock-step against Furnace.',
    {
      action: z.enum(['start', 'read']).describe('"start" clears and starts collecting; "read" returns what was collected'),
    },
    (p) => call('furnace_cmd_log', p),
  );

  server.tool(
    'wait_for_audio',
    'Wait until audio output is detected (non-silent) or timeout. Polls the audio bus until RMS exceeds threshold. Useful after play() to confirm audio is actually playing.',
    {
      timeoutMs: z.number().optional().describe('Maximum wait time in milliseconds (default 5000)'),
      thresholdRms: z.number().optional().describe('RMS threshold to consider as "audio detected" (default 0.001)'),
    },
    (p) => call('wait_for_audio', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // SONG ANALYSIS & AI COMPOSITION
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'analyze_song',
    'Analyze the loaded song musically: detect key/scale (Krumhansl-Schmuckler algorithm), identify chord progressions, classify channel roles (bass/lead/chord/percussion), compute note distribution and density per channel. Returns comprehensive musical analysis.',
    {},
    () => call('analyze_song'),
  );

  server.tool(
    'generate_pattern',
    'Generate musical content in a pattern channel. Supports: bass (root-heavy, low octave), drums (kick/snare/hihat), arpeggio (chord tone cycling), chord (stacked chord tones on beats), melody (scale-aware random walk), euclidean (Bjorklund rhythm). Auto-detects key/scale from existing song if not specified.',
    {
      type: z.enum(['bass', 'drums', 'arpeggio', 'chord', 'melody', 'fill', 'euclidean']).describe('Generator type'),
      channel: z.number().optional().describe('Target channel index (default 0)'),
      patternIndex: z.number().optional().describe('Target pattern index (default 0)'),
      instrument: z.number().optional().describe('Instrument number to use (default 1)'),
      key: z.string().optional().describe('Root note (e.g., "C", "F#"). Auto-detected if omitted.'),
      scale: z.string().optional().describe('Scale type: major, minor, dorian, phrygian, lydian, mixolydian, pentatonic, pentatonicMinor, blues, chromatic (default: minor)'),
      octave: z.number().optional().describe('Base octave (default 3)'),
      density: z.number().optional().describe('Note density 0-1 (default 0.5, higher = more notes)'),
      params: z.record(z.string(), z.number()).optional().describe('Algorithm-specific params: drums={kick,snare,hihat,rowsPerBeat}, arpeggio={rate}, euclidean={steps,pulses}'),
    },
    (p) => call('generate_pattern', p),
  );

  // ─── Beat Slicer & Chord Builder ───────────────────────────────────────────
  server.tool(
    'slice_instrument',
    'Beat slicer Detect on a sample instrument (same path as the Beat Slicer panel). Stores the slice settings given (unset ones keep the instrument value) and the detected slices as one undo step. maxSlices is capped by free instrument slots. Returns sliceCount and every slice start/end frame. Verify with get_slices.',
    {
      instrumentId: z.number().int().describe('Sample instrument id'),
      mode: z.enum(['transient', 'grid', 'manual']).optional().describe('Detection mode; manual stores settings only'),
      sensitivity: z.number().min(0).max(1).optional().describe('Transient sensitivity 0-1'),
      minSliceMs: z.number().min(1).optional().describe('Shortest slice in ms'),
      gridDivision: z.union([z.literal(4), z.literal(8), z.literal(16), z.literal(32)]).optional().describe('Grid slices per bar (grid mode)'),
      snapToZeroCrossing: z.boolean().optional(),
      loopBars: z.number().positive().nullable().optional().describe('Bars in the loop; null = detect'),
      maxSlices: z.number().int().min(1).nullable().optional().describe('Slice cap; null = automatic'),
    },
    (p) => call('slice_instrument', p),
  );

  server.tool(
    'get_slices',
    'Read the slices and slice settings stored on a sample instrument. analyze=true adds the break analysis (bars, bpm, per-slice drum class, bar, step, amplitude) the chop generator uses.',
    {
      instrumentId: z.number().int(),
      analyze: z.boolean().optional(),
    },
    (p) => call('get_slices', p),
  );

  server.tool(
    'generate_break_pattern',
    'Beat slicer Generate (chop a sliced break into tracker patterns). Adds new patterns at the end of the song, or replaces the last generated ones when untouched. Unset options use the panel defaults; character applies a preset first. Refuses with the panel toast text when slots run out. Returns patterns and order entries before/after. Verify with get_pattern_order and get_pattern.',
    {
      instrumentId: z.number().int().describe('Sliced sample instrument id'),
      channel: z.number().int().min(0).optional().describe('Target channel (default cursor channel)'),
      character: z.string().optional().describe('Chop character preset name'),
      style: z.string().optional().describe('jungle, boom_bap, drum_and_bass, half_time, breakcore, footwork, garage_two_step, hardcore'),
      bars: z.union([z.literal(8), z.literal(16)]).optional(),
      seed: z.number().int().optional(),
      sliceMethod: z.enum(['instruments', 'offset']).optional().describe('One instrument per slice, or one instrument + 9xx offsets'),
      density: z.number().min(0).max(1).optional(),
      variation: z.number().min(0).max(1).optional(),
      rolls: z.number().min(0).max(1).optional(),
      reverses: z.number().min(0).max(1).optional(),
      stutter: z.number().min(0).max(1).optional(),
      pitchDown: z.number().min(0).max(1).optional(),
      pitchDrop: z.number().min(0).max(1).optional(),
      stretch: z.number().min(0).max(1).optional(),
      gate: z.number().min(0).max(1).optional(),
      fade: z.number().min(0).max(1).optional(),
      sweep: z.number().min(0).max(1).optional(),
      pan: z.number().min(0).max(1).optional(),
      drift: z.number().min(0).max(1).optional(),
      fillFrequency: z.number().min(0).max(1).optional(),
      halfTimeSwitch: z.boolean().optional(),
      splitChannels: z.boolean().optional(),
    },
    (p) => call('generate_break_pattern', p),
  );

  server.tool(
    'export_slices',
    'Beat slicer Export Slices: one new sample instrument per slice, reusing empty slots; refuses (panel toast text) when there are not enough. Returns the new instrument ids.',
    { instrumentId: z.number().int() },
    (p) => call('export_slices', p),
  );

  server.tool(
    'list_chord_progressions',
    'Chord builder catalogue: progression presets (id, name, style, numerals), saved progressions, keys, scales, chord types, write modes.',
    { style: z.string().optional().describe('Filter presets by style') },
    (p) => call('list_chord_progressions', p),
  );

  server.tool(
    'build_chord_progression',
    'Chord Progression dialog Write. Give exactly one of preset, numerals, savedId or slots. Plans for the write mode with the same format checks the dialog uses (refuses with its reason) and writes one undo step. dryRun=true returns the plan only. Returns channels, startRow, endRow (exclusive), cellsWritten. Verify with get_pattern.',
    {
      preset: z.string().optional().describe('Preset id from list_chord_progressions'),
      numerals: z.string().optional().describe('Roman numerals, space separated, e.g. "I V vi IV"'),
      savedId: z.string().optional().describe('Saved progression id'),
      slots: z.array(z.object({
        chordType: z.string(),
        degree: z.number().int().min(1).max(7).optional().describe('Scale degree 1-7'),
        accidental: z.number().int().optional().describe('-1 flat, +1 sharp'),
        root: z.number().int().min(0).max(11).optional().describe('Absolute root pitch class; wins over degree'),
        octave: z.number().int().optional(),
        rows: z.number().int().min(1).optional(),
        inversion: z.number().int().optional(),
      }).passthrough()).optional().describe('Explicit chord slots'),
      key: z.union([z.number().int().min(0).max(11), z.string()]).optional().describe('Key root 0-11 or note name (C, F#)'),
      scale: z.string().optional(),
      octave: z.number().int().optional(),
      rowsPerChord: z.number().int().min(1).optional().describe('Default: rows left / chord count'),
      rhythm: z.object({
        kind: z.enum(['sustained', 'retrigger', 'arpeggio']),
        everyRows: z.number().int().min(1).optional(),
        direction: z.enum(['up', 'down']).optional(),
        stepRows: z.number().int().min(1).optional(),
        presetId: z.string().optional(),
      }).optional(),
      mode: z.enum(['channels', 'bakedSample', 'arpeggioEffect', 'noteColumns']).optional().describe('Write mode (default channels)'),
      instrumentId: z.number().int().optional().describe('Default current instrument'),
      channel: z.number().int().min(0).optional().describe('Default cursor channel'),
      row: z.number().int().min(0).optional().describe('Default cursor row'),
      patternIndex: z.number().int().min(0).optional().describe('Default current pattern'),
      dryRun: z.boolean().optional(),
    },
    (p) => call('build_chord_progression', p),
  );

  server.tool(
    'transform_pattern',
    'Apply musical transformations to a channel: transpose (shift semitones), reverse (flip note order), rotate (circular shift), invert (mirror around pivot), retrograde (reverse pitch keep rhythm), augment (double durations), diminish (halve durations), humanize (random velocity variation).',
    {
      patternIndex: z.number().optional().describe('Pattern index (default 0)'),
      channel: z.number().optional().describe('Channel index (default 0)'),
      operation: z.enum(['transpose', 'reverse', 'rotate', 'invert', 'retrograde', 'augment', 'diminish', 'humanize']).describe('Transformation type'),
      params: z.record(z.string(), z.number()).optional().describe('Transform params: transpose={semitones}, rotate={amount}, invert={pivot}, humanize={amount 0-1}'),
    },
    (p) => call('transform_pattern', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // SYNTH PROGRAMMING ASSISTANT
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'analyze_instrument_spectrum',
    'Trigger a note on an instrument, capture FFT data, and compute spectral metrics: fundamental frequency, harmonics, spectral centroid, brightness, RMS level, and envelope shape. Essential for iterative sound design — adjust parameters, re-analyze, compare.',
    {
      instrumentId: z.number().describe('Instrument index to analyze'),
      note: z.string().optional().describe('Note to play (default "C-3"). Format: "C-3", "F#4", "A-2"'),
      durationMs: z.number().optional().describe('Note duration in ms (default 1000)'),
      captureDelayMs: z.number().optional().describe('Delay before starting FFT capture to skip initial transient (default 100ms)'),
    },
    (p) => call('analyze_instrument_spectrum', p),
  );

  server.tool(
    'sweep_parameter',
    'Sweep a synth parameter across a range of values, triggering a note at each step and measuring spectral response (centroid, brightness, RMS). Returns an array of measurements. Use this to find sweet spots for cutoff, resonance, envMod, etc.',
    {
      instrumentId: z.number().describe('Instrument index'),
      parameter: z.string().describe('Parameter name to sweep (e.g., "cutoff", "resonance", "envMod", "decay", "filterInputDrive")'),
      from: z.number().optional().describe('Start value (default 0)'),
      to: z.number().optional().describe('End value (default 1)'),
      steps: z.number().optional().describe('Number of steps (default 10)'),
      note: z.string().optional().describe('Note to play at each step (default "C-3")'),
      noteDurationMs: z.number().optional().describe('Duration of each test note in ms (default 500)'),
      settleMs: z.number().optional().describe('Settle time after parameter change before playing note (default 100ms)'),
    },
    (p) => call('sweep_parameter', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // LIVE PERFORMANCE AGENT
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'start_monitoring',
    'Start the audio monitoring ring buffer. Captures audio snapshots (RMS, peak, band energy, beat detection) at regular intervals. Use get_monitoring_data to read the buffer. Stop with stop_monitoring.',
    {
      bufferSize: z.number().optional().describe('Number of snapshots to keep (default 120 = ~30s at 250ms interval)'),
      intervalMs: z.number().optional().describe('Capture interval in milliseconds (default 250)'),
    },
    (p) => call('start_monitoring', p),
  );

  server.tool(
    'get_monitoring_data',
    'Get current audio monitoring data: energy profile (band breakdown), estimated BPM from beat detection, and a time-series of audio snapshots. Monitor must be running (start_monitoring first).',
    {},
    () => call('get_monitoring_data'),
  );

  server.tool(
    'stop_monitoring',
    'Stop the audio monitoring ring buffer',
    {},
    () => call('stop_monitoring'),
  );

  server.tool(
    'auto_mix',
    'Apply reactive mixer adjustments based on current audio analysis. Modes: "balance" (equalize channel loudness), "duck_bass" (duck non-bass channels when bass is heavy), "emphasize_melody" (boost mid-range channels), "reset" (restore default volumes/pans).',
    {
      mode: z.enum(['balance', 'duck_bass', 'emphasize_melody', 'reset']).describe('Mixing strategy'),
      intensity: z.number().optional().describe('Effect intensity 0-1 (default 0.5)'),
      channels: z.array(z.number()).optional().describe('Channel indices to affect (default: all)'),
    },
    (p) => call('auto_mix', p),
  );

  server.tool(
    'set_auto_effect',
    'Set up an audio-reactive modulation on a master effect parameter. The parameter will be continuously modulated by an audio source (RMS, peak, bass, mid, high, sub, beat) mapped to a value range. Use cancel_auto_effect to stop.',
    {
      effectId: z.string().describe('Master effect ID (from get_audio_state)'),
      parameter: z.string().describe('Effect parameter to modulate (e.g., "wet", "decay", "frequency")'),
      source: z.enum(['rms', 'peak', 'bass', 'mid', 'high', 'sub', 'beat']).optional().describe('Audio source for modulation (default "rms")'),
      min: z.number().optional().describe('Output minimum value (default 0)'),
      max: z.number().optional().describe('Output maximum value (default 100)'),
      smoothing: z.number().optional().describe('Smoothing factor 0-1, higher = smoother (default 0.5)'),
    },
    (p) => call('set_auto_effect', p),
  );

  server.tool(
    'cancel_auto_effect',
    'Cancel an active audio-reactive effect modulation',
    {
      key: z.string().describe('The cancelKey from the set_auto_effect response'),
    },
    (p) => call('cancel_auto_effect', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // MODAL CONTROL
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'dismiss_modal',
    'Dismiss any open modal/dialog in the DEViLBOX UI. Call this on startup to close the Tip of the day / What is new dialog; closing it starts the startup jingle and unlocks audio.',
    {},
    () => call('dismiss_modal'),
  );

  server.tool(
    'get_modal_state',
    'Check whether any dialog is covering the DEViLBOX UI. Reports the blocking surfaces: a useUIStore modal (modalOpen, cleared with dismiss_modal; the Tip of the day / What is new dialog every start opens is one, and closing it starts the startup jingle) and the synth-error dialog (synthErrorDialogOpen + synthError.message, cleared with dismiss_errors). Every other tool also reports an open dialog on its own response under `blockingDialog` / `blockingDialogHint`, so this call is for checking deliberately rather than for noticing. A dialog means the app may be half-started: engines stall and every audio level reads zero.',
    {},
    () => call('get_modal_state'),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // MODLAND SEARCH & BROWSE
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'search_modland',
    'Search the Modland archive (190K+ tracker modules from ftp.modland.com). Returns matching files with format, author, filename, and download path. Use load_modland to play a result.',
    {
      query: z.string().optional().describe('Search text (matches filename, author, format). Prefix-matching supported.'),
      format: z.string().optional().describe('Filter by format name (e.g., "Protracker", "Future Composer 1.4", "TFMX"). Use get_modland_formats to see available formats.'),
      author: z.string().optional().describe('Filter by author/composer name'),
      limit: z.number().optional().describe('Max results (default 20, max 100)'),
      offset: z.number().optional().describe('Pagination offset (default 0)'),
    },
    async (p) => {
      try {
        const params = new URLSearchParams();
        if (p.query) params.set('q', p.query);
        if (p.format) params.set('format', p.format);
        if (p.author) params.set('author', p.author);
        params.set('limit', String(p.limit ?? 20));
        params.set('offset', String(p.offset ?? 0));

        const resp = await fetch(`${API_BASE}/api/modland/search?${params}`);
        if (!resp.ok) return textResult({ error: `Search API returned ${resp.status}` });
        return textResult(await resp.json());
      } catch (e) {
        return textResult({ error: `search_modland failed: ${(e as Error).message}` });
      }
    },
  );

  server.tool(
    'get_modland_formats',
    'List all available Modland formats with file counts. Use format names to filter search_modland results.',
    {},
    async () => {
      try {
        const resp = await fetch(`${API_BASE}/api/modland/formats`);
        if (!resp.ok) return textResult({ error: `Formats API returned ${resp.status}` });
        return textResult(await resp.json());
      } catch (e) {
        return textResult({ error: `get_modland_formats failed: ${(e as Error).message}` });
      }
    },
  );

  server.tool(
    'load_modland',
    'Download a module from Modland and load it into DEViLBOX for playback. Use search_modland first to find the full_path. The file is downloaded (with server-side caching), then sent to the browser for parsing and import.',
    {
      full_path: z.string().describe('The full_path from a search_modland result (e.g., "pub/modules/Future Composer 1.4/Blaizer/horizon v2.fc")'),
      subsong: z.number().optional().describe('Subsong index for multi-song formats (default 0)'),
      autoplay: z.boolean().optional().describe('Automatically start playback after loading (default true)'),
    },
    async (p) => {
      try {
        const remotePath = p.full_path.trim();
        if (!remotePath.startsWith('pub/modules/')) {
          return textResult({ error: 'Invalid path — must start with pub/modules/' });
        }

        // Download via the server's download proxy (handles caching + rate limiting)
        const downloadResp = await fetch(`${API_BASE}/api/modland/download?path=${encodeURIComponent(remotePath)}`);
        if (!downloadResp.ok) {
          const errBody = await downloadResp.text();
          return textResult({ error: `Download failed (${downloadResp.status}): ${errBody}` });
        }

        const buffer = Buffer.from(await downloadResp.arrayBuffer());
        const filename = remotePath.split('/').pop() || 'download';
        const base64 = buffer.toString('base64');

        // Companions through the one resolver, over modland's directory
        // listing. The rule table that lived here was a second copy of the
        // disk one; both are gone.
        const companionFiles: Record<string, string> = {};
        const dirPath = remotePath.slice(0, remotePath.lastIndexOf('/'));
        try {
          const listing = await listModlandForCompanions(dirPath);
          const resolved = resolveCompanions(filename, listing);
          for (const key of resolved.companions) {
            const source = resolved.sources[key] ?? key;
            try {
              const resp = await fetch(`${API_BASE}/api/modland/download?path=${encodeURIComponent(`${dirPath}/${source}`)}`);
              if (resp.ok) companionFiles[key] = Buffer.from(await resp.arrayBuffer()).toString('base64');
            } catch { /* one missing companion does not stop the others */ }
          }
        } catch { /* companion discovery is best-effort */ }
        // Send to browser for loading
        const loadResult = await callBrowser('load_file', {
          filename,
          data: base64,
          subsong: p.subsong,
          ...(Object.keys(companionFiles).length > 0 ? { companionFiles } : {}),
        });

        // Auto-play in song mode unless explicitly disabled
        if (p.autoplay !== false) {
          try {
            await callBrowser('play', { mode: 'song' });
          } catch { /* ignore play errors */ }
        }

        return textResult({
          ...((typeof loadResult === 'object' && loadResult !== null) ? loadResult : { result: loadResult }),
          source: 'modland',
          path: remotePath,
          filename,
          autoplay: p.autoplay !== false,
        });
      } catch (e) {
        return textResult({ error: `load_modland failed: ${(e as Error).message}` });
      }
    },
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // THE MOD ARCHIVE SEARCH & LOAD (key stays server-side, in /api/modarchive)
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'search_modarchive',
    'Search The Mod Archive (modarchive.org) by module name/title or by artist. Returns id, filename, title, author, format and genre. Use load_modarchive with the id to play a result.',
    {
      query: z.string().optional().describe('Module filename or song title'),
      author: z.string().optional().describe('Artist name (used instead of query when given)'),
      page: z.number().optional().describe('Result page, starting at 1 (default 1)'),
    },
    async (p) => {
      try {
        const params = new URLSearchParams();
        if (p.query) params.set('q', p.query);
        if (p.author) params.set('author', p.author);
        params.set('page', String(p.page ?? 1));
        const resp = await fetch(`${API_BASE}/api/modarchive/search?${params}`);
        if (!resp.ok) return textResult({ error: `Search API returned ${resp.status}: ${await resp.text()}` });
        return textResult(await resp.json());
      } catch (e) {
        return textResult({ error: `search_modarchive failed: ${(e as Error).message}` });
      }
    },
  );

  server.tool(
    'load_modarchive',
    'Download a module from The Mod Archive and load it into DEViLBOX for playback. Use search_modarchive first to find the id and filename.',
    {
      id: z.number().describe('The id from a search_modarchive result'),
      filename: z.string().optional().describe('The filename from the search result (its extension picks the format)'),
      subsong: z.number().optional().describe('Subsong index for multi-song formats (default 0)'),
      autoplay: z.boolean().optional().describe('Automatically start playback after loading (default true)'),
    },
    async (p) => {
      try {
        const params = new URLSearchParams({ id: String(p.id) });
        if (p.filename) params.set('filename', p.filename);
        const downloadResp = await fetch(`${API_BASE}/api/modarchive/download?${params}`);
        if (!downloadResp.ok) {
          return textResult({ error: `Download failed (${downloadResp.status}): ${await downloadResp.text()}` });
        }
        const buffer = Buffer.from(await downloadResp.arrayBuffer());
        const filename = p.filename?.split(/[/\\]/).pop() || `${p.id}.mod`;
        const loadResult = await callBrowser('load_file', { filename, data: buffer.toString('base64'), subsong: p.subsong });
        if (p.autoplay !== false) {
          try { await callBrowser('play', { mode: 'song' }); } catch { /* ignore play errors */ }
        }
        return textResult({
          ...((typeof loadResult === 'object' && loadResult !== null) ? loadResult : { result: loadResult }),
          source: 'modarchive',
          id: p.id,
          filename,
          autoplay: p.autoplay !== false,
        });
      } catch (e) {
        return textResult({ error: `load_modarchive failed: ${(e as Error).message}` });
      }
    },
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // HVSC (HIGH VOLTAGE SID COLLECTION) — C64 SID TUNES
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'search_hvsc',
    'Search the High Voltage SID Collection (80K+ C64 SID tunes) via the DeepSID database. Matches filename, author, path, and copyright. Returns SID metadata including author, SID model (6581/8580), subtune count, and download path. Use load_hvsc to play a result.',
    {
      query: z.string().describe('Search text (matches filename, author, HVSC path, copyright)'),
      limit: z.number().optional().describe('Max results (default 20, max 100)'),
      offset: z.number().optional().describe('Pagination offset (default 0)'),
    },
    async (p) => {
      try {
        const params = new URLSearchParams();
        params.set('q', p.query);
        params.set('limit', String(p.limit ?? 20));
        params.set('offset', String(p.offset ?? 0));

        const resp = await fetch(`${API_BASE}/api/hvsc/search?${params}`);
        if (!resp.ok) return textResult({ error: `HVSC search API returned ${resp.status}` });
        return textResult(await resp.json());
      } catch (e) {
        return textResult({ error: `search_hvsc failed: ${(e as Error).message}` });
      }
    },
  );

  server.tool(
    'get_hvsc_featured',
    'Get a curated list of classic C64 SID tunes (Rob Hubbard, Martin Galway, Jeroen Tel). Good starting point for exploring the HVSC.',
    {},
    async () => {
      try {
        const resp = await fetch(`${API_BASE}/api/hvsc/featured`);
        if (!resp.ok) return textResult({ error: `HVSC featured API returned ${resp.status}` });
        return textResult(await resp.json());
      } catch (e) {
        return textResult({ error: `get_hvsc_featured failed: ${(e as Error).message}` });
      }
    },
  );

  server.tool(
    'browse_hvsc',
    'Browse the HVSC directory tree. Start with no path for root (DEMOS, GAMES, MUSICIANS), then drill into subdirectories. For finding specific tunes, use search_hvsc instead.',
    {
      path: z.string().optional().describe('HVSC directory path (e.g., "MUSICIANS/H/Hubbard_Rob"). Empty for root.'),
    },
    async (p) => {
      try {
        const params = new URLSearchParams();
        if (p.path) params.set('path', p.path);

        const resp = await fetch(`${API_BASE}/api/hvsc/browse?${params}`);
        if (!resp.ok) return textResult({ error: `HVSC browse API returned ${resp.status}` });
        return textResult(await resp.json());
      } catch (e) {
        return textResult({ error: `browse_hvsc failed: ${(e as Error).message}` });
      }
    },
  );

  server.tool(
    'load_hvsc',
    'Download a SID tune from HVSC mirrors and load it into DEViLBOX for playback. Use search_hvsc first to find the path. The server proxies the download (HVSC mirrors block CORS), caches for 24h, then sends to the browser.',
    {
      path: z.string().describe('HVSC path from a search_hvsc result (e.g., "MUSICIANS/H/Hubbard_Rob/Commando.sid")'),
      subsong: z.number().optional().describe('Subtune index (default 0). Many SID files contain multiple tunes.'),
      autoplay: z.boolean().optional().describe('Automatically start playback after loading (default true)'),
    },
    async (p) => {
      try {
        const sidPath = p.path.trim();

        // Download via the server's HVSC proxy (handles mirrors + caching + rate limiting)
        const downloadResp = await fetch(`${API_BASE}/api/hvsc/download?path=${encodeURIComponent(sidPath)}`);
        if (!downloadResp.ok) {
          const errBody = await downloadResp.text();
          return textResult({ error: `HVSC download failed (${downloadResp.status}): ${errBody}` });
        }

        const buffer = Buffer.from(await downloadResp.arrayBuffer());
        const filename = sidPath.split('/').pop() || 'tune.sid';
        const base64 = buffer.toString('base64');

        // Send to browser for loading
        const loadResult = await callBrowser('load_file', {
          filename,
          data: base64,
          subsong: p.subsong,
        });

        // Auto-play in song mode unless explicitly disabled
        if (p.autoplay !== false) {
          try {
            await callBrowser('play', { mode: 'song' });
          } catch { /* ignore play errors */ }
        }

        return textResult({
          ...((typeof loadResult === 'object' && loadResult !== null) ? loadResult : { result: loadResult }),
          source: 'hvsc',
          path: sidPath,
          filename,
          autoplay: p.autoplay !== false,
        });
      } catch (e) {
        return textResult({ error: `load_hvsc failed: ${(e as Error).message}` });
      }
    },
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // HELP & BATCH OPERATIONS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_mcp_help',
    'List all available MCP tools grouped by category with brief descriptions. Use this to discover what DEViLBOX can do. Optionally filter by category.',
    {
      category: z.string().optional().describe('Filter by category name (e.g., "transport", "mixer", "pattern", "synth", "modland", "hvsc", "performance")'),
      topic: z.string().optional().describe('Return a help topic instead of the tool list. Topics: "neo-geo-composing" (effect commands that reach the YM2610 chip), "nes-composing" (effect commands of the 2A03 and the NES expansion chips), "genesis-composing" (effect commands that reach the YM2612 and SN76489 in a tracker-made song), "game-boy-composing" (effect commands that reach the Game Boy APU in a tracker-made song), "pc-tracker-composing" (cell effects of MOD, XM, S3M, IT style songs), "format-private-effects" (effect ids of formats with their own effect set), "command-stream-effects" (effect ids of command-stream formats such as Riff Raff and Ron Klaren), "amiga-standard-effects" (standard effect ids that Amiga native importers write), "amiga-hybrid-effects" (pattern commands of Amiga Hybrid .hyb songs)'),
    },
    async (p) => {
      if (p.topic === NEO_GEO_COMPOSING_TOPIC) return textResult(NEO_GEO_COMPOSING_DOC);
      if (p.topic === NES_COMPOSING_TOPIC) return textResult(NES_COMPOSING_DOC);
      if (p.topic === GENESIS_COMPOSING_TOPIC) return textResult(GENESIS_COMPOSING_DOC);
      if (p.topic === GAME_BOY_COMPOSING_TOPIC) return textResult(GAME_BOY_COMPOSING_DOC);
      if (p.topic === PC_TRACKER_COMPOSING_TOPIC) return textResult(PC_TRACKER_COMPOSING_DOC);
      if (p.topic === PRIVATE_EFFECTS_TOPIC) return textResult(PRIVATE_EFFECTS_DOC);
      if (p.topic === COMMAND_STREAM_TOPIC) return textResult(COMMAND_STREAM_DOC);
      if (p.topic === AMIGA_STANDARD_TOPIC) return textResult(AMIGA_STANDARD_DOC);
      if (p.topic === AMIGA_HYBRID_TOPIC) return textResult(AMIGA_HYBRID_DOC);
      const categories: Record<string, Array<{ tool: string; description: string }>> = {
        'Song & Project': [
          { tool: 'get_song_info', description: 'Song state: BPM, speed, channels, patterns, order' },
          { tool: 'get_full_state', description: 'Comprehensive dump of ALL tracker state' },
          { tool: 'get_project_metadata', description: 'Project name, author, comments' },
          { tool: 'set_project_metadata', description: 'Update project name, author, comments' },
        ],
        'Pattern Editing': [
          { tool: 'get_pattern', description: 'Get pattern data (notes, instruments, effects)' },
          { tool: 'get_pattern_list', description: 'List all patterns with metadata' },
          { tool: 'get_cell', description: 'Get a single cell value' },
          { tool: 'get_channel_column', description: 'Get all cells in a channel column' },
          { tool: 'set_cell', description: 'Set a cell (note, instrument, volume, effects)' },
          { tool: 'set_cells', description: 'Set multiple cells atomically' },
          { tool: 'clear_cell', description: 'Clear a cell' },
          { tool: 'clear_pattern', description: 'Clear an entire pattern' },
          { tool: 'clear_channel', description: 'Clear a channel in a pattern' },
          { tool: 'auto_name_channels', description: 'Infer channel labels (Drums/Bass/Lead/...) from instruments + notes; skips user renames' },
          { tool: 'fill_range', description: 'Fill a range with values' },
          { tool: 'write_note_sequence', description: 'Write a note sequence string' },
          { tool: 'add_pattern', description: 'Add a new empty pattern' },
          { tool: 'duplicate_pattern', description: 'Duplicate an existing pattern' },
          { tool: 'resize_pattern', description: 'Change pattern row count' },
          { tool: 'set_channel_count', description: 'Grow the song to N channels (adds only)' },
          { tool: 'insert_row', description: 'Insert a row, shifting others down' },
          { tool: 'delete_row', description: 'Delete a row, shifting others up' },
          { tool: 'swap_channels', description: 'Swap two channels' },
          { tool: 'render_pattern_text', description: 'Render pattern as ASCII text' },
          { tool: 'validate_pattern', description: 'Check pattern for issues' },
          { tool: 'search_pattern', description: 'Search for notes/values in a pattern' },
          { tool: 'get_pattern_stats', description: 'Pattern statistics (note density, etc.)' },
          { tool: 'diff_patterns', description: 'Diff two patterns' },
        ],
        'Pattern Order': [
          { tool: 'get_pattern_order', description: 'Get the song arrangement order' },
          { tool: 'set_pattern_order', description: 'Set the full pattern order' },
          { tool: 'add_to_order', description: 'Add a pattern to the order' },
          { tool: 'remove_from_order', description: 'Remove a position from the order' },
        ],
        'Transport': [
          { tool: 'play', description: 'Start playback' },
          { tool: 'stop', description: 'Stop playback' },
          { tool: 'pause', description: 'Pause playback' },
          { tool: 'set_bpm', description: 'Set tempo (BPM)' },
          { tool: 'set_speed', description: 'Set tracker speed' },
          { tool: 'set_swing', description: 'Set swing amount' },
          { tool: 'set_global_pitch', description: 'Set global pitch offset' },
          { tool: 'set_tracker_key_lock', description: 'Tracker Key Lock on/off (tempo-only pitch slider)' },
          { tool: 'toggle_metronome', description: 'Toggle metronome click' },
          { tool: 'set_looping', description: 'Enable/disable pattern looping' },
          { tool: 'new_song', description: 'Start a blank song in a new tab, optionally in a format or system preset (the open song stays in its tab)' },
          { tool: 'seek_to', description: 'Seek to a position' },
          { tool: 'get_playback_state', description: 'Get playback state (playing, position, BPM)' },
          { tool: 'get_playback_silence', description: 'Diagnose playing-but-silent (engine rendering silence)' },
          { tool: 'clear_dub_automation', description: 'Strip recorded dub lanes, keep musical automation' },
        ],
        'Mixer': [
          { tool: 'get_mixer_state', description: 'Get all channel volumes, pans, mutes, solos' },
          { tool: 'set_master_volume', description: 'Set master volume' },
          { tool: 'set_master_mute', description: 'Mute/unmute master' },
          { tool: 'set_channel_volume', description: 'Set a channel volume' },
          { tool: 'set_channel_pan', description: 'Set a channel pan' },
          { tool: 'set_channel_mute', description: 'Mute/unmute a channel' },
          { tool: 'set_channel_solo', description: 'Solo/unsolo a channel' },
          { tool: 'solo_channel', description: 'Solo one channel, muting others' },
          { tool: 'mute_all_channels', description: 'Mute all channels' },
          { tool: 'unmute_all_channels', description: 'Unmute all channels' },
          { tool: 'set_sample_bus_gain', description: 'Set sample bus gain (dB)' },
          { tool: 'set_synth_bus_gain', description: 'Set synth bus gain (dB)' },
        ],
        'Master Effects': [
          { tool: 'add_master_effect', description: 'Add effect to master chain' },
          { tool: 'update_master_effect', description: 'Update effect parameters' },
          { tool: 'remove_master_effect', description: 'Remove effect from chain' },
          { tool: 'toggle_master_effect', description: 'Toggle effect on/off' },
        ],
        'Instruments': [
          { tool: 'get_instruments_list', description: 'List all instruments' },
          { tool: 'get_instrument', description: 'Get instrument details' },
          { tool: 'get_current_instrument', description: 'Get currently selected instrument' },
          { tool: 'select_instrument', description: 'Select an instrument' },
          { tool: 'create_instrument', description: 'Create a new instrument' },
          { tool: 'update_instrument', description: 'Update instrument properties' },
          { tool: 'delete_instrument', description: 'Delete an instrument' },
          { tool: 'clone_instrument', description: 'Clone an instrument' },
        ],
        'Synth & Sound Design': [
          { tool: 'get_synth_config', description: 'Get synth sub-configs (TB303, envelope, etc.)' },
          { tool: 'update_synth_config', description: 'Update synth sub-config' },
          { tool: 'set_synth_param', description: 'Set real-time synth parameter' },
          { tool: 'get_loaded_synths', description: 'List active synth instances' },
          { tool: 'trigger_note', description: 'Trigger a note for preview' },
          { tool: 'release_note', description: 'Release a held note' },
          { tool: 'release_all_notes', description: 'Release all notes' },
          { tool: 'analyze_instrument_spectrum', description: 'Capture FFT spectrum of a note' },
          { tool: 'sweep_parameter', description: 'Sweep param range, measuring spectral response' },
        ],
        'Samples': [
          { tool: 'get_sample_info', description: 'Sample metadata: loops, rate, slices' },
          { tool: 'get_sample_waveform', description: 'Downsampled waveform for display' },
        ],
        'AI Composition': [
          { tool: 'analyze_song', description: 'Detect key, scale, chords, channel roles' },
          { tool: 'generate_pattern', description: 'Generate bass/drums/arpeggio/melody/chords' },
          { tool: 'transform_pattern', description: 'Transform: transpose, reverse, invert, rotate, etc.' },
        ],
        'Beat Slicer & Chords': [
          { tool: 'slice_instrument', description: 'Detect slices on a sample instrument' },
          { tool: 'get_slices', description: 'Read slices (+ break analysis)' },
          { tool: 'generate_break_pattern', description: 'Chop a sliced break into new patterns' },
          { tool: 'export_slices', description: 'One instrument per slice' },
          { tool: 'list_chord_progressions', description: 'Presets, saved, keys, scales, write modes' },
          { tool: 'build_chord_progression', description: 'Write a chord progression (or dryRun plan)' },
        ],
        'Live Performance': [
          { tool: 'start_monitoring', description: 'Start audio monitoring ring buffer' },
          { tool: 'get_monitoring_data', description: 'Get energy profile, BPM, snapshots' },
          { tool: 'stop_monitoring', description: 'Stop audio monitoring' },
          { tool: 'auto_mix', description: 'Reactive mixer: balance, duck, emphasize, reset' },
          { tool: 'set_auto_effect', description: 'Audio-reactive effect parameter modulation' },
          { tool: 'cancel_auto_effect', description: 'Cancel an auto-effect modulation' },
        ],
        'Audio Analysis': [
          { tool: 'get_audio_analysis', description: 'RMS, peak, FFT, band energy, beat detection' },
          { tool: 'get_audio_context_info', description: 'Web Audio context state' },
          { tool: 'get_playhead_offset', description: 'Grid playhead vs heard audio offset in ms (David Whittaker)' },
          { tool: 'measure_av_sync', description: 'Note starts vs shown grid row: offset ms per channel and drift, any metered engine' },
          { tool: 'get_voice_state', description: 'Voice allocation state' },
          { tool: 'get_voice_take', description: 'The stored Voice to Notes take: length, voiced span, shaped notes, hits, pitch track summary' },
          { tool: 'get_instrument_level', description: 'Per-instrument audio level' },
          { tool: 'get_audio_state', description: 'Audio engine diagnostics' },
          { tool: 'get_audio_level', description: 'Measure audio output level over time' },
          { tool: 'furnace_cmd_log', description: 'Collect every command sent to Furnace chips, for lock-step against Furnace' },
          { tool: 'wait_for_audio', description: 'Wait until audio output is detected' },
        ],
        'File Loading': [
          { tool: 'load_file', description: 'Load a music file from disk (188+ formats)' },
          { tool: 'dj_load_file', description: 'Load a music file from disk onto DJ deck A, B or C (the file browser\'s load); dj_get_state reports channelScopeCount per deck' },
        ],
        'Modland Archive': [
          { tool: 'search_modland', description: 'Search 190K+ tracker modules' },
          { tool: 'get_modland_formats', description: 'List available formats' },
          { tool: 'load_modland', description: 'Download & play a Modland module' },
        ],
        'HVSC (C64 SID)': [
          { tool: 'search_hvsc', description: 'Search 80K+ SID tunes' },
          { tool: 'get_hvsc_featured', description: 'Curated classic SID tunes' },
          { tool: 'browse_hvsc', description: 'Browse HVSC directory tree' },
          { tool: 'load_hvsc', description: 'Download & play a SID tune' },
        ],
        'Editor & UI': [
          { tool: 'get_cursor', description: 'Current cursor position' },
          { tool: 'get_selection', description: 'Current selection range' },
          { tool: 'get_editor_state', description: 'Editor settings (octave, step, record mode)' },
          { tool: 'get_ui_state', description: 'UI state (active view, zoom, status)' },
          { tool: 'get_dj_layout_fit', description: 'DJ view fit probe: tier, steps, clipped columns, band budgets' },
          { tool: 'set_dj_layout_frame', description: 'Render the DJ view at an exact CSS size (screen-resolution test)' },
          { tool: 'get_channel_state', description: 'Channel visibility and naming' },
          { tool: 'move_cursor', description: 'Move cursor position' },
          { tool: 'select_range', description: 'Select a range of cells' },
          { tool: 'select_all', description: 'Select all cells in pattern' },
          { tool: 'clear_selection', description: 'Clear the selection' },
          { tool: 'set_octave', description: 'Set editor octave' },
          { tool: 'set_edit_step', description: 'Set edit step (row advance)' },
          { tool: 'toggle_record_mode', description: 'Toggle record/edit mode' },
          { tool: 'set_follow_playback', description: 'Follow playback cursor' },
          { tool: 'set_active_view', description: 'Switch UI view' },
          { tool: 'set_status_message', description: 'Show status bar message' },
          { tool: 'set_tracker_zoom', description: 'Set tracker zoom level' },
          { tool: 'set_column_visibility', description: 'Show/hide tracker columns' },
          { tool: 'toggle_bookmark', description: 'Toggle row bookmark' },
        ],
        'Transforms': [
          { tool: 'transpose_selection', description: 'Transpose selection by semitones' },
          { tool: 'interpolate_selection', description: 'Interpolate values in selection' },
          { tool: 'humanize_selection', description: 'Add random velocity variation' },
          { tool: 'scale_volume', description: 'Scale volume in selection' },
          { tool: 'fade_volume', description: 'Fade volume across selection' },
        ],
        'Clipboard': [
          { tool: 'copy_selection', description: 'Copy selection to clipboard' },
          { tool: 'cut_selection', description: 'Cut selection to clipboard' },
          { tool: 'paste', description: 'Paste clipboard at cursor' },
          { tool: 'get_clipboard_state', description: 'Clipboard state' },
        ],
        'History': [
          { tool: 'undo', description: 'Undo last edit' },
          { tool: 'redo', description: 'Redo last undone edit' },
          { tool: 'get_history_state', description: 'Undo/redo stack info' },
        ],
        'Diagnostics': [
          { tool: 'get_synth_errors', description: 'Get synth error log' },
          { tool: 'dismiss_errors', description: 'Dismiss error notifications' },
          { tool: 'get_format_state', description: 'Format-specific state' },
          { tool: 'get_format_engines', description: 'Per-format engine choice (Our Engine, UADE, nuade)' },
          { tool: 'set_format_engine', description: 'Choose the engine a format plays on' },
          { tool: 'get_midi_state', description: 'MIDI device state' },
          { tool: 'get_oscilloscope_info', description: 'Oscilloscope state' },
          { tool: 'get_arrangement_state', description: 'Arrangement timeline state' },
          { tool: 'get_command_list', description: 'All keyboard commands' },
          { tool: 'execute_command', description: 'Execute a named command' },
        ],
        'Testing': [
          { tool: 'run_format_test', description: 'Load→play→measure single file, return pass/fail' },
          { tool: 'run_regression_suite', description: 'Batch test multiple files, return pass rate' },
        ],
        'Export': [
          { tool: 'export_wav', description: 'Render pattern/song to WAV (base64)' },
          { tool: 'export_pattern_text', description: 'Export pattern as tracker text or CSV' },
          { tool: 'export_midi', description: 'Export pattern/song to MIDI (base64)' },
          { tool: 'export_mod', description: 'Export loaded song to ProTracker MOD (base64); bakes OctaMED synths to PCM' },
          { tool: 'export_native', description: 'Export loaded song to its native format (55+ formats) with edits preserved' },
          { tool: 'export_adf', description: 'Export loaded song to a bootable Amiga disk (.adf, base64) that plays it' },
          { tool: 'share_song', description: 'Make a share link for the song as edited (uploads it)' },
          { tool: 'open_share', description: 'Open a share link like a visitor: no autoplay, Play prompt' },
        ],
        'Soak Test / Telemetry': [
          { tool: 'dj_vj_action', description: 'Execute DJ/VJ soak-test action (dev-only)' },
          { tool: 'get_frame_stats', description: 'Frame-time percentiles from rAF recorder (dev-only)' },
          { tool: 'get_gpu_stats', description: 'GPU info from WebGL context (dev-only)' },
          { tool: 'get_note_trigger_log', description: 'Ring buffer of note triggers at ToneEngine entry points; clear:true empties and enables caller stacks' },
        ],
        'Utility': [
          { tool: 'get_mcp_help', description: 'This help listing' },
          { tool: 'batch', description: 'Execute multiple tool calls atomically' },
        ],
      };

      const filter = p.category?.toLowerCase();
      let result: Record<string, Array<{ tool: string; description: string }>>;

      if (filter) {
        result = {};
        for (const [cat, tools] of Object.entries(categories)) {
          if (cat.toLowerCase().includes(filter)) {
            result[cat] = tools;
          }
        }
        if (Object.keys(result).length === 0) {
          return textResult({
            error: `No category matching "${p.category}". Available: ${Object.keys(categories).join(', ')}`,
          });
        }
      } else {
        result = categories;
      }

      // Add summary
      const totalTools = Object.values(result).reduce((sum, tools) => sum + tools.length, 0);
      return textResult({
        totalTools,
        categories: Object.keys(result).length,
        tools: result,
      });
    },
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // FORMAT REGRESSION TESTING
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'run_format_test',
    'Load a single music file, play it, measure audio output, and return pass/fail with metrics. The file must be base64-encoded. Returns: load time, audio detection time, RMS levels, and pass/fail.',
    {
      filename: z.string().describe('Filename with extension (e.g. "test.mod")'),
      data: z.string().describe('Base64-encoded file data'),
      subsong: z.number().optional().describe('Subsong index (default 0)'),
      playDurationMs: z.number().optional().describe('How long to play before measuring (default 3000ms)'),
      measureDurationMs: z.number().optional().describe('How long to measure audio levels (default 2000ms)'),
      audioTimeoutMs: z.number().optional().describe('Max wait for audio to start (default 5000ms)'),
    },
    (p) => call('run_format_test', p),
  );

  server.tool(
    'run_regression_suite',
    'Run a batch of format tests. Pass an array of files, each with filename + base64 data. Returns per-file pass/fail results and overall pass rate.',
    {
      files: z.array(z.object({
        filename: z.string().describe('Filename with extension'),
        data: z.string().describe('Base64-encoded file data'),
        subsong: z.number().optional().describe('Subsong index'),
      })).describe('Array of files to test'),
      playDurationMs: z.number().optional().describe('Play duration per file (default 2000ms)'),
      measureDurationMs: z.number().optional().describe('Measure duration per file (default 1000ms)'),
    },
    (p) => call('run_regression_suite', p as Record<string, unknown>),
  );

  server.tool(
    'run_synth_tests',
    'Run synth load+trigger tests in the browser. Suite: "tone" (Tone.js), "custom" (TB303/Buzz/etc), "furnace" (Furnace chips), "mame" (MAME chips), "all" (everything). Returns per-synth pass/fail with loaded/producedSound/noteOnWorked flags. For "mame", use startIndex+batchSize to test in small batches (e.g. batchSize:3) to avoid CPU overload.',
    {
      suite: z.enum(['tone', 'custom', 'furnace', 'mame', 'all']).optional().describe('Which synth suite to test (default: "all")'),
      timeout: z.number().optional().describe('Per-synth timeout in ms (default: 5000; use 30000 for MAME)'),
      startIndex: z.number().optional().describe('For mame suite: index of first synth to test (default: 0)'),
      batchSize: z.number().optional().describe('For mame suite: number of synths to test (default: 0 = all). Use 3 to avoid CPU overload.'),
    },
    (p) => call('run_synth_tests', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // EXPORT TOOLS
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'export_wav',
    'Render current pattern or full song to WAV audio. Returns base64-encoded WAV data in `wavBase64`. Identical to the Export panel: a full song is computed offline where it can be, everything else is a real-time capture of the engine output; `method` in the result names the one used. Two-phase: first call returns a captureId; poll with that captureId until status is "done". Pass `format: "mp3"` to receive MP3 data in `mp3Base64` instead.',
    {
      scope: z.enum(['pattern', 'song']).optional().describe('Export scope: "song" (default, all patterns in order) or "pattern"'),
      patternIndex: z.number().optional().describe('Pattern index to export (default: current pattern). Only used when scope="pattern".'),
      captureId: z.string().optional().describe('Poll a running live-capture by its ID (returned from a previous export_wav/export_mp3 call). When provided, returns status "capturing" or "done" with the encoded audio.'),
      maxDurationSec: z.number().optional().describe('Cap the capture duration in seconds (default: the whole song).'),
      format: z.enum(['wav', 'mp3']).optional().describe('Output format: "wav" (default, lossless 16-bit PCM) or "mp3" (lossy, smaller files — good for posting to chat / web).'),
      kbps: z.number().optional().describe('MP3 bitrate in kbps (default 192). Only used when format="mp3". Common values: 128 (small), 192 (good), 320 (archival).'),
    },
    (p) => call('export_wav', p),
  );

  server.tool(
    'export_mp3',
    'Render current pattern or full song to MP3 audio. Returns base64-encoded MP3 data in `mp3Base64`. Sibling of `export_wav` that defaults to MP3 output — smaller files, good for chat / web sharing. Same two-phase live-capture flow (first call returns captureId, poll until status="done"). Default bitrate is 192 kbps.',
    {
      scope: z.enum(['pattern', 'song']).optional().describe('Export scope: "song" (default, all patterns in order) or "pattern"'),
      patternIndex: z.number().optional().describe('Pattern index to export (default: current pattern). Only used when scope="pattern".'),
      captureId: z.string().optional().describe('Poll a running live-capture by its ID (returned from a previous export_wav/export_mp3 call).'),
      maxDurationSec: z.number().optional().describe('Cap live-capture duration in seconds (default 60).'),
      kbps: z.number().optional().describe('MP3 bitrate in kbps (default 192). Common values: 128, 192, 320.'),
    },
    (p) => call('export_mp3', p),
  );

  server.tool(
    'export_stems',
    'Render every channel as its own audio file via live-solo capture (one channel unmuted per pass). Returns an array of `{channelIndex, channelName, format, mimeType, sizeBytes, wavBase64|mp3Base64}` — one entry per channel. Correct for every format (WASM synths, master FX, dub bus all included) but real-time cost is N × song duration: a 16-channel 3-minute song takes ~48 minutes. Use sparingly; this does not return until every stem is captured.',
    {
      format: z.enum(['wav', 'mp3']).optional().describe('Output format (default "wav"). "mp3" uses 192 kbps by default.'),
      kbps: z.number().optional().describe('MP3 bitrate in kbps (default 192). Only used when format="mp3".'),
    },
    (p) => call('export_stems', p),
  );

  server.tool(
    'export_pattern_text',
    'Export a pattern as formatted text (tracker ASCII view or CSV). Useful for analysis, documentation, or piping to other tools.',
    {
      patternIndex: z.number().optional().describe('Pattern index (default: current pattern, the one at the playback position; stop keeps that position)'),
      format: z.enum(['tracker', 'csv']).optional().describe('"tracker" (ASCII tracker view, default) or "csv" (row,channel,note,instrument,volume,effectType,effectValue)'),
    },
    (p) => call('export_pattern_text', p),
  );

  server.tool(
    'export_midi',
    'Export current pattern or full song to Standard MIDI File. Returns base64-encoded MIDI data.',
    {
      scope: z.enum(['pattern', 'song']).optional().describe('Export scope: "pattern" (default) or "song"'),
      patternIndex: z.number().optional().describe('Pattern index (default: current). Only used when scope="pattern".'),
    },
    (p) => call('export_midi', p),
  );

  server.tool(
    'export_mod',
    'Export the loaded song to a tracker module format via OpenMPT WASM. Returns base64-encoded file data plus any warnings.',
    {
      format: z.enum(['mod', 'xm', 'it', 's3m']).optional().describe('Output format (default: mod)'),
    },
    (p) => call('export_mod', p),
  );

  server.tool(
    'export_adf',
    'Export the loaded song as a bootable Amiga disk image (.adf): its native module written onto a prebuilt disk with the matching player (Amiga 500 or 1200). Refuses formats without a disk player and modules that do not fit. Returns base64. Optionally saves to disk via outputPath.',
    {
      outputPath: z.string().optional().describe('Absolute path to save the .adf to (optional; if omitted only base64 is returned)'),
    },
    async (p) => {
      const result = await call('export_adf', {});
      if (p.outputPath && result?.content?.[0]?.type === 'text') {
        const parsed = JSON.parse(result.content[0].text);
        if (parsed.adfBase64) {
          const fs = await import('fs');
          fs.writeFileSync(p.outputPath, Buffer.from(parsed.adfBase64, 'base64'));
          parsed.savedTo = p.outputPath;
          delete parsed.adfBase64;
          return { content: [{ type: 'text' as const, text: JSON.stringify(parsed) }] };
        }
      }
      return result;
    },
  );

  server.tool(
    'export_native',
    'Export the loaded song to its native tracker format (e.g. HVL, FC, OKT, TFMX, etc.) with all edits preserved. Returns base64-encoded file data. Supports 55+ formats with dedicated serializers plus chip RAM readback fallback for UADE formats. Optionally saves to disk via outputPath.',
    {
      outputPath: z.string().optional().describe('Absolute path to save the exported file to disk (optional — if omitted, only returns base64)'),
    },
    async (p) => {
      const result = await call('export_native', {});
      // Save to disk server-side if outputPath provided
      if (p.outputPath && result?.content?.[0]?.type === 'text') {
        const parsed = JSON.parse(result.content[0].text);
        if (parsed.nativeBase64) {
          const fs = await import('fs');
          const buf = Buffer.from(parsed.nativeBase64, 'base64');
          fs.writeFileSync(p.outputPath, buf);
          parsed.savedTo = p.outputPath;
          delete parsed.nativeBase64; // Don't send huge base64 back when saving to disk
          return { content: [{ type: 'text' as const, text: JSON.stringify(parsed) }] };
        }
      }
      return result;
    },
  );

  server.tool(
    'share_song',
    'Make a share link for the loaded song as currently edited. Uploads it to the share server (5-day sliding lifetime); small songs also carry the data in the link. Returns { link, warnings }. A song opened from a share link is sent with that share as its parent.',
    {},
    () => call('share_song'),
  );

  server.tool(
    'open_share',
    'Open a share link the way a visitor tab does: the song loads without autoplay and the Play prompt shows. Accepts the full URL, its /s/<name>-<id> path or a #share= hash. Read the song back (get_song_info) to confirm it loaded.',
    {
      link: z.string().describe('Share URL, /s/... path or #share=... hash'),
    },
    (p) => call('open_share', p),
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // CONSOLE CAPTURE & DEBUGGING
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'get_console_errors',
    'Get browser console errors and warnings captured since the last clear_console_errors call. Returns an array of {level, message, timestamp} entries. Use this after loading a song to see WASM crashes, JS errors, and worklet failures.',
    {},
    () => call('get_console_errors'),
  );

  server.tool(
    'clear_console_errors',
    'Clear the browser console error buffer. Call before loading a song to get clean per-song error output.',
    {},
    () => call('clear_console_errors'),
  );

  server.tool(
    'hard_reload',
    'Force a hard browser reload (bypasses cache, like Cmd+Shift+R). Use when HMR has stale state, MCPBridge gave up retrying, or after Vite config changes. The browser will disconnect and reconnect — wait 3-5s then call get_song_info to confirm reconnection.',
    {},
    () => call('hard_reload'),
  );

  server.tool(
    'unlock_audio',
    'Resume the AudioContext to unlock audio output — equivalent to clicking in the browser. Also presses the startup "Click to Start" splash when it is showing. Call this after hard_reload or on a fresh page load before using play/audio tools.',
    {},
    () => call('unlock_audio'),
  );

  server.tool(
    'play_fur',
    'Load a .fur file from disk and immediately start playback. Combines load_file + play in one call.',
    {
      path: z.string().describe('Absolute path to the .fur file'),
      subsong: z.number().optional().describe('Subsong index (default 0)'),
    },
    async (p) => {
      try {
        const fileData = await readFile(p.path);
        const base64 = fileData.toString('base64');
        const filename = basename(p.path);
        await callBrowser('load_file', { filename, data: base64, subsong: p.subsong });
        return textResult(await callBrowser('play', {}));
      } catch (e) {
        return textResult({ error: `Failed to load/play file: ${(e as Error).message}` });
      }
    },
  );

  // ═══════════════════════════════════════════════════════════════════════════════
  // SOAK TEST / TELEMETRY (dev-only tools for DJ/VJ stress testing)
  // ═══════════════════════════════════════════════════════════════════════════════

  server.tool(
    'new_song',
    'Start a blank song in a new tab, as the New Song wizard does. The open song stays in its own tab: build tests here, never in the song that was open. Without params: an empty song. format: a blank song in that editable format (own editor, player, native export). preset: a system preset. An unknown id returns the list of valid ids.',
    {
      format: z.string().optional().describe('Editable format id, e.g. "mod", "monotone"'),
      preset: z.string().optional().describe('System preset id, e.g. "nes"'),
      loadInstruments: z.boolean().optional().describe('With preset: also load its starter instruments'),
    },
    (p) => call('new_song', p),
  );

  server.tool(
    'set_looping',
    'Set the transport loop start row.',
    { loopStartRow: z.number().int().min(0).optional() },
    (p) => call('set_looping', p),
  );

  server.tool(
    'evaluate_script',
    'Evaluate JavaScript in the DEViLBOX page and return its JSON-serialisable result (a returned promise is awaited). A probe for reading state no tool reports yet - when a probe is needed twice, add a proper tool instead.',
    { code: z.string().describe('Expression or IIFE to evaluate') },
    (p) => call('evaluate_script', p),
  );

  server.tool(
    'dj_get_state',
    'DJ mixer state: decks A, B and C (playing, BPM, channelScopeCount = per-channel scopes shown, pitch, loaded track, position, volume, EQ, filter; Deck C without a track of its own follows the master deck\'s tempo), masterDeck (the set\'s master clock), crossfader, master.',
    {},
    (p) => call('dj_get_state', p),
  );

  server.tool(
    'dj_get_channel_scopes',
    'Read-only: what a DJ deck\'s per-channel scopes draw. Per channel: scale (the scope track\'s whole-render peak, 0 = never sounds), storedSamples, and windowPeak (peak of the window the CH scope draws at the heard position now).',
    { deck: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)') },
    (p) => call('dj_get_channel_scopes', p),
  );

  server.tool(
    'dj_load_file',
    'Load a music file from disk onto a DJ deck, through the same load the DJ file browser uses (parse, render, analysis). Returns the deck, file name, the render engine, and channelScopeCount (the per-channel scopes the deck shows; also in dj_get_state). The file is read server-side and sent to the browser.',
    {
      deck: z.enum(['A', 'B', 'C']).describe('Deck to load onto'),
      path: z.string().describe('Absolute path to the music file on disk'),
    },
    async (p) => {
      try {
        const fileData = await readFile(p.path);
        const filename = basename(p.path);
        const dir = dirname(p.path);
        // Same companion resolver as load_file (TFMX smpl.*, etc.).
        const companionFiles: Record<string, string> = {};
        try {
          const resolved = resolveCompanions(filename, await listDirectoryForCompanions(dir, filename));
          for (const key of resolved.companions) {
            try {
              companionFiles[key] = (await readFile(join(dir, resolved.sources[key] ?? key))).toString('base64');
            } catch { /* one missing companion does not stop the others */ }
          }
        } catch { /* companion discovery is best-effort */ }
        return textResult(await callBrowser('dj_load_file', {
          deck: p.deck,
          filename,
          data: fileData.toString('base64'),
          ...(Object.keys(companionFiles).length > 0 ? { companionFiles } : {}),
        }));
      } catch (e) {
        return textResult({ error: `Failed to read file: ${(e as Error).message}` });
      }
    },
  );

  server.tool(
    'dj_get_playlist_state',
    'DJ playlist / Auto DJ state.',
    {},
    (p) => call('dj_get_playlist_state', p),
  );

  server.tool(
    'dj_toggle_play',
    'Play/pause a DJ deck.',
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)') },
    (p) => call('dj_toggle_play', p),
  );

  server.tool(
    'dj_stop',
    'Stop a DJ deck.',
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)') },
    (p) => call('dj_stop', p),
  );

  server.tool(
    'dj_cue',
    'Cue a DJ deck to a position (seconds, default 0).',
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)'), position: z.number().optional() },
    (p) => call('dj_cue', p),
  );

  server.tool(
    'dj_sync',
    "Sync a DJ deck's tempo to the other deck.",
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)') },
    (p) => call('dj_sync', p),
  );

  server.tool(
    'dj_crossfader',
    'Set the crossfader (0 = A, 1 = B).',
    { position: z.number().min(0).max(1) },
    (p) => call('dj_crossfader', p),
  );

  server.tool(
    'dj_crossfader_curve',
    'Set the crossfader curve.',
    { curve: z.enum(['linear', 'cut', 'smooth']) },
    (p) => call('dj_crossfader_curve', p),
  );

  server.tool(
    'dj_eq',
    'Set a deck EQ band in dB.',
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)'), band: z.enum(['low', 'mid', 'high']), dB: z.number() },
    (p) => call('dj_eq', p),
  );

  server.tool(
    'dj_eq_kill',
    'Kill or restore a deck EQ band.',
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)'), band: z.enum(['low', 'mid', 'high']), kill: z.boolean() },
    (p) => call('dj_eq_kill', p),
  );

  server.tool(
    'dj_filter',
    "Set a deck's filter knob (-1 high-pass .. 0 off .. 1 low-pass).",
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)'), position: z.number().min(-1).max(1) },
    (p) => call('dj_filter', p),
  );

  server.tool(
    'dj_volume',
    "Set a deck's channel volume (0-1).",
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)'), volume: z.number().min(0) },
    (p) => call('dj_volume', p),
  );

  server.tool(
    'dj_master_volume',
    'Set the DJ master volume (0-1).',
    { volume: z.number().min(0) },
    (p) => call('dj_master_volume', p),
  );

  server.tool(
    'dj_pitch',
    "Set a deck's pitch/tempo offset in semitones (changes its BPM; the dub echo re-syncs to the active deck's tempo).",
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)'), semitones: z.number() },
    (p) => call('dj_pitch', p),
  );

  server.tool(
    'dj_key_lock',
    'Key lock on/off for a deck.',
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)'), enabled: z.boolean() },
    (p) => call('dj_key_lock', p),
  );

  server.tool(
    'dj_nudge',
    'Nudge a deck forward/back (offset, default 1).',
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)'), offset: z.number().optional() },
    (p) => call('dj_nudge', p),
  );

  server.tool(
    'dj_loop',
    'Set a beat loop on a deck (size in beats, default 4).',
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)'), size: z.number().optional() },
    (p) => call('dj_loop', p),
  );

  server.tool(
    'dj_loop_clear',
    "Clear a deck's loop.",
    { deckId: z.enum(['A', 'B', 'C']).optional().describe('Deck (default A)') },
    (p) => call('dj_loop_clear', p),
  );

  server.tool(
    'dj_auto_dj_enable',
    'Start Auto DJ (optionally from a playlist index).',
    { startIndex: z.number().int().optional() },
    (p) => call('dj_auto_dj_enable', p),
  );

  server.tool(
    'dj_auto_dj_disable',
    'Stop Auto DJ.',
    {},
    (p) => call('dj_auto_dj_disable', p),
  );

  server.tool(
    'dj_auto_dj_skip',
    'Skip to the next Auto DJ track.',
    {},
    (p) => call('dj_auto_dj_skip', p),
  );

  server.tool(
    'dj_auto_dj_juggle_now',
    'Juggle Now: ask the Auto DJ juggle controller for a beat juggle at once (the Auto DJ debug panel button). Skips the timing gates (set phase, cooldown, juggle budget, the musical moment) and keeps every safety gate (beat/phrase/sync confidence, meters, keys, vocals, user control). With one deck playing it first sets up a double or tease on the idle deck. Returns the request state - pending, started, or refused with the reason - and the juggle telemetry.',
    {},
    (p) => call('dj_auto_dj_juggle_now', p),
  );

  server.tool(
    'dj_three_deck_showcase',
    "Three Deck Showcase (the DJ view's button): plays the Up Rough demo's whole three-deck render - Deck C's 32-bar scratch routine and its own A/B beat-juggle layer on two hip-hop records - while the set holds. The playing decks pause instantly (the Auto DJ with them) and resume where they stopped when the render ends; the DJ mixer is not touched and only one beat sounds. Waits for an Auto DJ transition to finish first. Call again to end it early. Returns the state: status (rendering, waiting, playing, idle), the held decks, the duration, or the reason it did not play.",
    {},
    (p) => call('dj_three_deck_showcase', p),
  );

  server.tool(
    'set_auto_dj_config',
    "Set the Auto DJ's performer settings (the Auto DJ panel's selects). scratchRender is the demo's Render mode: 'section' scratches the overlay over each section, 'three_deck' (default) plays the 32-bar three-deck routine back to back (the A/B juggle only while Deck C is out), 'dj_routine' plays the 32-bar scratch DJ routine back to back. Returns the settings now in force.",
    {
      scratchRender: z.enum(['section', 'three_deck', 'dj_routine']).optional().describe('Auto Scratch Render mode'),
      scratchMode: z.enum(['OFF', 'SAFE', 'MUSICAL', 'PERFORMER', 'BATTLE']).optional().describe('Auto Scratch mode'),
      scratchStyle: z.string().optional().describe("Auto Scratch style: 'auto' or a palette id (oldSchool, boomBap, electro, battle, loFi)"),
      scratchRecords: z.union([z.string(), z.array(z.string())]).optional().describe("Records: a record_set choice ('style', 'clean', 'bank', 'cat:fresh', 'off', ...) or record ids"),
      juggleMode: z.enum(['OFF', 'SAFE', 'MUSICAL', 'PERFORMER', 'AGGRESSIVE', 'CHAOS']).optional().describe('Auto Juggle mode'),
      minPlaySeconds: z.number().min(0).optional().describe('Minimum Play Time (s, default 90, 0 = off) for tracker decks: a short looping song loops until then, the transition snaps to the next loop end'),
    },
    (p) => call('set_auto_dj_config', p),
  );

  server.tool(
    'dj_auto_dj_explain',
    'Why did the Auto DJ do that: the debug telemetry (current track, next track, planned transition, confidence, risk, why this track, why this transition), the beat-juggling telemetry (mode, pattern, phase, intensity, per-deck material and roles, next actions, reason, safety, budget), the structured decision log (SELECT_NEXT_TRACK, PLAN_TRANSITION, FALLBACK, EXECUTE_TRANSITION, ADAPT ...) and the DJ FX actions it fired.',
    { limit: z.number().int().min(1).max(400).optional().describe('How many decisions / FX fires to return (default 30)') },
    (p) => call('dj_auto_dj_explain', p),
  );

  server.tool(
    'dj_duck',
    'Duck the DJ mix (talk-over).',
    {},
    (p) => call('dj_duck', p),
  );

  server.tool(
    'dj_unduck',
    'Release the DJ duck.',
    {},
    (p) => call('dj_unduck', p),
  );

  server.tool(
    'dj_vj_action',
    'Execute a DJ/VJ soak-test action in the browser (dev-only). Actions: switchView, loadDeck, playDeck, stopDeck, setCrossfader, setEQ, setFilter, setDeckVolume, startScratch, setScratchVelocity, stopScratch, nextVjPreset.',
    {
      action: z.string().describe('Action name (e.g. "switchView", "loadDeck", "playDeck")'),
      args: z.record(z.string(), z.any()).optional().describe('Action arguments'),
    },
    async (p) => {
      // For loadDeck, read the file server-side and pass base64 data
      if (p.action === 'loadDeck' && p.args?.path && !p.args?.data) {
        const filePath = p.args.path as string;
        const fileData = await readFile(filePath);
        const base64 = fileData.toString('base64');
        const filename = basename(filePath);
        return call('dj_vj_action', {
          action: p.action,
          args: { ...p.args, filename, data: base64 },
        });
      }
      return call('dj_vj_action', { action: p.action, args: p.args ?? {} });
    },
  );

  server.tool(
    'get_frame_stats',
    'Get frame-time statistics from the browser rAF recorder (dev-only soak telemetry). Returns p50/p95/p99/max/jankRatio, then resets the ring buffer.',
    {},
    () => call('get_frame_stats'),
  );

  server.tool(
    'get_gpu_stats',
    'Get GPU information from the browser WebGL context (dev-only soak telemetry). Returns renderer, vendor, maxTextureSize.',
    {},
    () => call('get_gpu_stats'),
  );

  server.tool(
    'batch',
    'Execute multiple tool calls in sequence, returning all results. Useful for atomic multi-step operations (e.g., set multiple cells then play). Stops on first error unless continueOnError is true.',
    {
      operations: z.array(z.object({
        tool: z.string().describe('Tool name to call'),
        args: z.record(z.string(), z.any()).optional().describe('Tool arguments'),
      })).describe('List of operations to execute in order'),
      continueOnError: z.boolean().optional().describe('Continue executing after an error (default false)'),
    },
    async (p) => {
      const results: Array<{ tool: string; success: boolean; result?: unknown; error?: string }> = [];

      for (const op of p.operations) {
        try {
          const result = await callBrowser(op.tool, op.args ?? {});
          results.push({ tool: op.tool, success: true, result });
        } catch (e) {
          const error = (e as Error).message;
          results.push({ tool: op.tool, success: false, error });
          if (!p.continueOnError) {
            return textResult({
              completed: results.length,
              total: p.operations.length,
              stoppedOnError: true,
              results,
            });
          }
        }
      }

      return textResult({
        completed: results.length,
        total: p.operations.length,
        allSucceeded: results.every(r => r.success),
        results,
      });
    },
  );

  return server;
}
