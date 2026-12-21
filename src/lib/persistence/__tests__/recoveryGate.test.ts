import { describe, it, expect } from 'vitest';
import {
  shouldWriteRecovery,
  hasProjectContent,
  shouldPromptRestore,
  postLoadFlags,
} from '../recoveryGate';

/**
 * Feature: crash-recovery autosave (closes "tab crash or reload -> work since the
 * last save lost"). Armed whenever there are unsaved changes, saved project or not:
 * the explicit-slot auto-save runs only every 5 minutes.
 */
describe('recoveryGate — shouldWriteRecovery', () => {
  it('writes when dirty and there is content', () => {
    expect(shouldWriteRecovery({ isDirty: true, hasContent: true })).toBe(true);
  });

  it('does NOT write when there are no unsaved changes', () => {
    expect(shouldWriteRecovery({ isDirty: false, hasContent: true })).toBe(false);
  });

  it('does NOT write for an empty/pristine project', () => {
    expect(shouldWriteRecovery({ isDirty: true, hasContent: false })).toBe(false);
  });
});

describe('recoveryGate — hasProjectContent', () => {
  it('is false for a single empty default pattern with no instruments', () => {
    expect(hasProjectContent({ instrumentCount: 0, patternCount: 1 })).toBe(false);
  });

  it('is true once any instrument exists', () => {
    expect(hasProjectContent({ instrumentCount: 1, patternCount: 1 })).toBe(true);
  });

  it('is true once more than one pattern exists', () => {
    expect(hasProjectContent({ instrumentCount: 0, patternCount: 2 })).toBe(true);
  });

  it('is false for a genuinely empty project', () => {
    expect(hasProjectContent({ instrumentCount: 0, patternCount: 0 })).toBe(false);
  });
});

describe('recoveryGate — shouldPromptRestore', () => {
  it('prompts when a recovery record exists and the project was never explicitly saved', () => {
    expect(shouldPromptRestore({ hasRecoveryRecord: true, everExplicitlySaved: false })).toBe(true);
  });

  it('does NOT prompt when an explicit-save record exists (it is authoritative)', () => {
    // Teeth: dropping the everExplicitlySaved guard makes this fail.
    expect(shouldPromptRestore({ hasRecoveryRecord: true, everExplicitlySaved: true })).toBe(false);
  });

  it('does NOT prompt when there is no recovery record', () => {
    expect(shouldPromptRestore({ hasRecoveryRecord: false, everExplicitlySaved: false })).toBe(false);
  });
});

describe('recoveryGate — postLoadFlags', () => {
  it('recovery restore stays never-saved AND dirty so the scheduler re-arms', () => {
    // The core of the restore-then-crash-again guarantee: after a Restore the
    // project must remain in the never-saved window and dirty, or the recovery
    // scheduler disarms and a second crash silently drops all post-restore work.
    // Teeth: make postLoadFlags ignore fromRecovery (always return the saved
    // tail {explicitlySaved:true, dirty:false}) and both assertions fail.
    expect(postLoadFlags({ fromRecovery: true })).toEqual({ explicitlySaved: false, dirty: true });
  });

  it('default (explicit-slot) load marks the project saved and clean', () => {
    expect(postLoadFlags({ fromRecovery: false })).toEqual({ explicitlySaved: true, dirty: false });
  });

  it('treats a missing fromRecovery flag as a normal saved load', () => {
    expect(postLoadFlags({})).toEqual({ explicitlySaved: true, dirty: false });
  });
});
