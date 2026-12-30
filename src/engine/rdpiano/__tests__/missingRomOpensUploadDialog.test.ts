/**
 * @vitest-environment happy-dom
 *
 * The MKS-20 / MK-80 without its ROM files was silent with only a console error, took the host's HTML page for a ROM,
 * and dropped the archive the user uploaded (it had no loadROM).
 */
import { afterEach, expect, it, vi } from 'vitest';
import { RDPIANO_ROM_CONFIG, usesCombinedRomUpload } from '@engine/mame/MAMEROMLoader';
import { RdPianoSynth } from '@engine/rdpiano/RdPianoSynth';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useRomDialogStore } from '@stores/useRomDialogStore';

afterEach(() => { vi.unstubAllGlobals(); });

it('asks for the ROM files when they are missing and plays from the uploaded archive', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } })));
  useInstrumentStore.setState({ currentInstrumentId: 7, instruments: [{ id: 7, name: 'Piano', type: 'synth', synthType: 'MAMERSA' }] } as never);
  useRomDialogStore.setState({ pendingRomRequest: null, missingRoms: {}, skippedThisSession: {}, openInstrumentId: null });
  const posted: string[] = [];
  const synth: RdPianoSynth = Object.create(RdPianoSynth.prototype);
  Object.assign(synth, {
    config: { patch: 0 }, loadedRomSets: new Set<number>(), pendingNotes: [], isInitialized: false, romLoadError: false,
    _worklet: { port: { postMessage: (m: { type: string }) => { posted.push(m.type); } } },
  });
  await (synth as unknown as { loadROMs: () => Promise<void> }).loadROMs();
  // Loading notes the missing ROM and opens nothing; a pressed key opens the dialog
  await vi.waitFor(() => expect(useRomDialogStore.getState().missingRoms[7]).toBe('MAMERSA'));
  expect(useRomDialogStore.getState().pendingRomRequest).toBeNull();
  expect(posted).toEqual([]);
  synth.triggerAttack('C4');
  await vi.waitFor(() => expect(useRomDialogStore.getState().pendingRomRequest).toMatchObject({ instrumentId: 7, synthType: 'MAMERSA' }));

  expect(usesCombinedRomUpload('MAMERSA')).toBe(true);
  const last = RDPIANO_ROM_CONFIG.files[RDPIANO_ROM_CONFIG.files.length - 1];
  synth.loadROM(0, new Uint8Array(last.offset + last.size!).fill(1));
  await vi.waitFor(() => expect(posted).toEqual(['loadProgramROM', 'loadROMSet', 'initMCU']), { timeout: 3000 });
});
