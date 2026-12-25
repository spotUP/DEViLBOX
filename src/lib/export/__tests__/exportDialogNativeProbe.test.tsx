/**
 * Plan G23: opening the Export dialog (and editing the song under it) asks whether a Native export exists
 * from the router's table; the full export runs only when the Export button asks (3fdf11774 ran it on open
 * and on every song change).
 */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';

const exportNativeFile = vi.fn(async () => null);
const nativeExportAvailableForLiveSong = vi.fn(async () => true);
const nativeExporterLabelForLiveSong = vi.fn(async (): Promise<string | null> => 'DEViLBOX project (.dbx)');
vi.mock('@lib/export/moduleExportService', () => ({ exportNativeFile, nativeExportAvailableForLiveSong, nativeExporterLabelForLiveSong }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));

describe('Export dialog Native probe', { timeout: 120_000 }, () => {
  it('asks availability on open and does not run the export', async () => {
    const { useExportDialog } = await import('@/hooks/dialogs/useExportDialog');
    const { result } = renderHook(() => useExportDialog({ isOpen: true }));
    await waitFor(() => expect(result.current.nativeAvailable).toBe(true));
    expect(nativeExportAvailableForLiveSong).toHaveBeenCalled();
    expect(exportNativeFile, 'opening must not serialize the song').not.toHaveBeenCalled();
  });

  it('offers the Amiga disk from the loaded module, without an export', async () => {
    nativeExporterLabelForLiveSong.mockResolvedValue(null);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(readFileSync('public/amiga-adf/manifest.json'))));
    const { useFormatStore } = await import('@stores/useFormatStore');
    const module = new Uint8Array(200);
    module.set(new TextEncoder().encode('FC14'));
    useFormatStore.setState({ uadeEditableFileData: module.buffer, uadeEditableFileName: 'song.fc' });
    try {
      const { useExportDialog } = await import('@/hooks/dialogs/useExportDialog');
      const { result } = renderHook(() => useExportDialog({ isOpen: true }));
      await waitFor(() => expect(result.current.adfAvailable).toBe(true), { timeout: 30_000 });
      const { useTrackerStore } = await import('@stores/useTrackerStore');
      act(() => useTrackerStore.setState((s) => { s.patterns = [...s.patterns]; }));
      expect(exportNativeFile, 'opening must not serialize the song').not.toHaveBeenCalled();
    } finally {
      useFormatStore.setState({ uadeEditableFileData: null, uadeEditableFileName: null });
      nativeExporterLabelForLiveSong.mockResolvedValue('DEViLBOX project (.dbx)');
      vi.unstubAllGlobals();
    }
  });

  it('selects Native as the default export when the song has a native exporter', async () => {
    const { useExportDialog } = await import('@/hooks/dialogs/useExportDialog');
    const { result } = renderHook(() => useExportDialog({ isOpen: true }));
    await waitFor(() => expect(result.current.exportMode).toBe('native'));
  });

  it('keeps .dbx as the default when opened as Save As', async () => {
    const { useUIStore } = await import('@stores/useUIStore');
    useUIStore.getState().openModal('export', { saveAs: true });
    nativeExportAvailableForLiveSong.mockClear();
    const { useExportDialog } = await import('@/hooks/dialogs/useExportDialog');
    const { result } = renderHook(() => useExportDialog({ isOpen: true }));
    await waitFor(() => expect(nativeExportAvailableForLiveSong).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current.exportMode).toBe('song');
  });
});
