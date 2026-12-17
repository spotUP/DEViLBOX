/**
 * Save writes the song's own format when a native exporter exists, .dbx otherwise, .dbx (with one warning)
 * when the native file would lose data, and repeats a Save As pick.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  exportSong: vi.fn(),
  downloadBytes: vi.fn(),
  exportNativeFile: vi.fn(),
  exportModuleFile: vi.fn(),
  nativeAvailable: vi.fn(),
  violation: vi.fn(),
  warning: vi.fn(),
}));

vi.mock('@hooks/useProjectPersistence', () => ({ saveProjectToStorage: vi.fn(async () => true) }));
vi.mock('../exporters', () => ({ exportSong: m.exportSong }));
vi.mock('../Cinter4ModSave', () => ({ downloadBytes: m.downloadBytes }));
vi.mock('../moduleExportService', () => ({
  exportNativeFile: m.exportNativeFile,
  exportModuleFile: m.exportModuleFile,
  nativeExportAvailableForLiveSong: m.nativeAvailable,
  nativeFileHoldsLiveSong: async () => true,
}));
vi.mock('@/lib/formatCompatibility', () => ({
  hasAnyConfirmedFormatViolation: m.violation,
  loadedFormatLimits: () => ({ name: 'XM' }),
}));
vi.mock('@stores/useNotificationStore', () => ({
  notify: { warning: m.warning, success: vi.fn(), error: vi.fn() },
}));
vi.mock('@stores/useTrackerStore', () => ({
  useTrackerStore: { getState: () => ({ patterns: [{ importMetadata: { sourceFormat: 'XM' } }] }) },
}));
vi.mock('@stores/useInstrumentStore', () => ({ useInstrumentStore: { getState: () => ({ instruments: [] }) } }));
vi.mock('@stores/useProjectStore', () => ({ useProjectStore: { getState: () => ({ metadata: { name: 'tune' } }) } }));

import { writeSongFile } from '../songSave';
import { setSaveAsFormat, clearExplicitlySaved } from '@/lib/persistence/explicitSave';

const native = (warnings: string[] = []) => ({ data: new Uint8Array([1]), filename: 'tune.xm', warnings });

describe('Save', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearExplicitlySaved();
    m.nativeAvailable.mockResolvedValue(true);
    m.violation.mockReturnValue(false);
  });

  it('writes the native file when the format has an exporter', async () => {
    m.exportNativeFile.mockResolvedValue(native());
    expect(await writeSongFile()).toBe('tune.xm');
    expect(m.downloadBytes).toHaveBeenCalledWith(expect.any(Uint8Array), 'tune.xm');
    expect(m.exportSong).not.toHaveBeenCalled();
  });

  it('writes .dbx when the format has no exporter', async () => {
    m.nativeAvailable.mockResolvedValue(false);
    expect(await writeSongFile()).toBe('.dbx');
    expect(m.exportSong).toHaveBeenCalled();
    expect(m.exportNativeFile).not.toHaveBeenCalled();
    expect(m.warning).not.toHaveBeenCalled();
  });

  it('falls back to .dbx with one warning when the exporter would leave content out', async () => {
    m.exportNativeFile.mockResolvedValue(native(['2 synth instruments left out']));
    expect(await writeSongFile()).toBe('.dbx');
    expect(m.downloadBytes).not.toHaveBeenCalled();
    expect(m.warning).toHaveBeenCalledTimes(1);
    expect(m.warning.mock.calls[0][0]).toContain('left out');
  });

  it('falls back to .dbx when the song no longer fits its format', async () => {
    m.violation.mockReturnValue(true);
    expect(await writeSongFile()).toBe('.dbx');
    expect(m.exportNativeFile).not.toHaveBeenCalled();
    expect(m.warning).toHaveBeenCalledTimes(1);
  });

  it('repeats a Save As pick of .dbx, and a song load resets it', async () => {
    m.exportNativeFile.mockResolvedValue(native());
    setSaveAsFormat('song');
    expect(await writeSongFile()).toBe('.dbx');
    clearExplicitlySaved();
    expect(await writeSongFile()).toBe('tune.xm');
  });
});
