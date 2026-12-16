import { describe, it, expect } from 'vitest';
import { songCapabilities, instrumentLockFormatId } from '../songCapabilities';

// A song saved as a .dbx is a DEViLBOX project: it keeps songFormat 'XM' for
// replay semantics, but the XM Sampler/Player instrument lock no longer applies.
describe('project document instrument lock', () => {
  it('an imported XM refuses synths', () => {
    expect(instrumentLockFormatId({ songFormat: 'XM' })).toBe('xm');
    expect(songCapabilities({ songFormat: 'XM' }).instrumentFits('TB303')).toBe(false);
    expect(songCapabilities({ songFormat: 'XM' }).instrumentFits('Sampler')).toBe(true);
  });

  it('the same song as a project document accepts synths', () => {
    expect(instrumentLockFormatId({ songFormat: 'XM', projectDocument: true })).toBeNull();
    expect(songCapabilities({ songFormat: 'XM', projectDocument: true }).instrumentFits('TB303')).toBe(true);
  });
});
