import { useFormatStore } from '@stores/useFormatStore';
import { allowedSynthTypes, isSynthAllowed, formatDisplayName } from '@/lib/formats/EditableFormatRegistry';
import type { SynthType } from '@typedefs/instrument';
import { useSongCapabilities } from './useSongCapabilities';

export interface AllowedSynthTypes {
  /** Loaded format name, or null for a generic (unlocked) project. */
  lockedBy: string | null;
  /** Allowed set; null = every synth type. */
  allowed: readonly SynthType[] | null;
  isAllowed: (synthType: SynthType) => boolean;
  /** Tooltip text for a disabled picker entry; empty when the type is allowed. */
  disabledReason: (synthType: SynthType) => string;
}

/** The instrument kinds the loaded format can hold (N14); pickers disable the rest. */
export function useAllowedSynthTypes(): AllowedSynthTypes {
  const activeFormatId = useFormatStore((s) => s.activeFormatId);
  const projectDocument = useFormatStore((s) => s.projectDocument);
  const caps = useSongCapabilities();
  // Songs loaded without a registry lock (libopenmpt XM/IT/S3M) still get their family's set; a .dbx project gets none.
  const formatId = projectDocument ? null : allowedSynthTypes(activeFormatId) ? activeFormatId : caps.formatId;
  const allowed = allowedSynthTypes(formatId);
  const lockedBy = allowed && formatId ? formatDisplayName(formatId) : null;
  return {
    lockedBy,
    allowed,
    isAllowed: (synthType) => isSynthAllowed(formatId, synthType),
    disabledReason: (synthType) =>
      isSynthAllowed(formatId, synthType) ? '' : `${lockedBy} cannot hold ${synthType} instruments`,
  };
}
