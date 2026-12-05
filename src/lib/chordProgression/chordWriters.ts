/**
 * Store-bound chord writers shared by the cell context menu (Insert Chord, Bake Chord) and the
 * chord progression apply step. Extracted from CellContextMenu.tsx.
 */
import { xmNoteShortName } from '@/lib/chordDefinitions';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useUIStore } from '@stores/useUIStore';
import { chordColumnsPatch } from './noteColumnChord';

/** Make sure a channel shows at least `count` note columns (all patterns; not an undo step). */
export function ensureNoteColumns(channelIndex: number, count: number): void {
  const s = useTrackerStore.getState();
  const current = s.patterns[s.currentPatternIndex]?.channels[channelIndex]?.channelMeta?.noteCols ?? 1;
  if (count > current) s.setChannelMeta(channelIndex, { noteCols: count });
}

/** Insert Chord: write `notes` (ascending) into one cell of the current pattern as note columns. */
export function insertChordNoteColumns(channelIndex: number, rowIndex: number, notes: readonly number[], instrument: number): void {
  ensureNoteColumns(channelIndex, notes.length);
  useTrackerStore.getState().setCell(channelIndex, rowIndex, chordColumnsPatch(notes, instrument));
}

/**
 * Bake Chord: render `notes` on instrument `sourceInstId` into one mixed sample and create a
 * Sampler instrument from it. Returns the new instrument, or null when the source is missing,
 * is already a sample, or the bake failed (the status line says which).
 */
export async function bakeChordInstrument(
  sourceInstId: number, notes: readonly number[], chordShort: string, rootNote: number,
): Promise<{ id: number; name: string } | null> {
  const instConfig = useInstrumentStore.getState().instruments.find((i) => i.id === sourceInstId);
  if (!instConfig) return null;
  // Only block Sampler (already a sample)
  if (instConfig.synthType === 'Sampler') return null;

  // xmNoteShortName gives "C4", the form Tone.js wants
  const noteStrings = notes.map((n) => xmNoteShortName(n));
  useUIStore.getState().setStatusMessage('Baking chord...');

  try {
    const { isDevilboxSynth } = await import('@typedefs/synth');
    const { getToneEngine } = await import('@engine/ToneEngine');
    const engine = getToneEngine();

    // WASM synths need a live bake
    const loadedInst = engine.getInstrument(sourceInstId, instConfig);
    let buffer: AudioBuffer;
    if (loadedInst && isDevilboxSynth(loadedInst)) {
      buffer = await engine.liveBakeChord(sourceInstId, instConfig, noteStrings);
    } else {
      const { SynthBaker } = await import('@/lib/audio/SynthBaker');
      buffer = await SynthBaker.bakeChord(instConfig, noteStrings);
    }

    // Encode AudioBuffer as WAV (browsers can't decode raw PCM)
    const { encodeWav } = await import('@/lib/import/WavEncoder');
    const wavDataUrl = encodeWav({
      pcmData: buffer.getChannelData(0),
      sampleRate: buffer.sampleRate,
      channels: 1,
      bitDepth: 16,
      name: 'baked-chord',
    });

    // Convert data URL to blob URL + ArrayBuffer for storage
    const wavArrayBuffer = await (await fetch(wavDataUrl)).arrayBuffer();
    const blobUrl = URL.createObjectURL(new Blob([wavArrayBuffer], { type: 'audio/wav' }));

    // "SourceName C5Maj" truncated to 22 chars
    const name = `${instConfig.name || 'Synth'} ${xmNoteShortName(rootNote)}${chordShort}`.slice(0, 22);
    const id = useInstrumentStore.getState().createInstrument({
      name,
      synthType: 'Sampler',
      sample: {
        audioBuffer: wavArrayBuffer,
        url: blobUrl,
        baseNote: 'C-4',
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        detune: 0,
        reverse: false,
        playbackRate: 1,
        sampleRate: buffer.sampleRate,
      },
      envelope: { attack: 0, decay: 0, sustain: 100, release: 50 },
    });
    useUIStore.getState().setStatusMessage(`Baked: ${name}`);
    return { id, name };
  } catch (err) {
    console.error('[BakeChord] Failed:', err);
    useUIStore.getState().setStatusMessage(`Bake chord failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
