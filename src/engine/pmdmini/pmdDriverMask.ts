import { PMD_CHIP_DRUMS, PMD_DRUMS, PMD_PARTS } from '@/lib/import/formats/PMDGrid';

/** What the driver can silence, 1 = audible: its parts, the drums of the rhythm part, the YM2608 rhythm voices. */
export interface PmdDriverMask { parts: number; drums: number; chipDrums: number }

/**
 * The grid shows only what a song uses, so channel N is not driver part N: the channel names the
 * grid gives (`PMD_PARTS`, `Drum ...`, `Rhythm Chip ...`) say what each one is. A song without a
 * grid shows as one channel, which then is the whole song.
 */
export function pmdDriverMask(channelNames: readonly string[], mask: number): PmdDriverMask {
  const out: PmdDriverMask = { parts: 0xffffff, drums: 0x7ff, chipDrums: 0x3f };
  if (!channelNames.length) return mask & 1 ? out : { parts: 0, drums: 0, chipDrums: 0 };
  channelNames.slice(0, 32).forEach((name, channel) => {
    if ((mask >>> channel) & 1) return;
    const part = PMD_PARTS.find((p) => p.name === name);
    if (part) out.parts &= ~(1 << part.index);
    PMD_DRUMS.forEach((drum, bit) => { if (name === `Drum ${drum}`) out.drums &= ~(1 << bit); });
    PMD_CHIP_DRUMS.forEach((drum, bit) => { if (name === `Rhythm Chip ${drum}`) out.chipDrums &= ~(1 << bit); });
  });
  return out;
}
