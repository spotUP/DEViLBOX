/**
 * The SoundTracker sample disks ST-01 to ST-B6, from the archive.org item AmigaSTXX.
 * Only the file list ships (public/data/samples/packs/st-disks.json); lib/audio/stDiskSamples fetches a sound when it is used.
 */
import type { SamplePack } from '@typedefs/samplePack';

export const ST_DISK_INDEX_URL = '/data/samples/packs/st-disks.json';
export const ST_DISK_BASE_URL = 'https://archive.org/download/AmigaSTXX/ST-XX.zip/';

/** Disk name to its files, each [name, size in bytes]. */
export type StDiskIndex = Record<string, [string, number][]>;

/** One pack per disk. An empty file and a Workbench icon hold no sound and are left out. */
export function buildStDiskPacks(index: StDiskIndex): SamplePack[] {
  return Object.entries(index).map(([disk, files]) => {
    const other = files
      .filter(([name, size]) => size > 0 && !name.toLowerCase().endsWith('.info'))
      .map(([name]) => ({
        filename: name,
        name,
        category: 'other' as const,
        url: ST_DISK_BASE_URL + encodeURIComponent(`${disk}/${name}`),
      }));
    return {
      id: disk.toLowerCase(),
      name: disk,
      author: 'Unknown',
      description: `Amiga sample disk ${disk} for SoundTracker and ProTracker. A sample is downloaded when you play or load it. Source: archive.org/details/AmigaSTXX`,
      basePath: ST_DISK_BASE_URL,
      categories: ['other'],
      samples: {
        kicks: [], snares: [], hihats: [], claps: [], percussion: [], fx: [],
        bass: [], leads: [], pads: [], loops: [], vocals: [], other,
      },
      sampleCount: other.length,
      onDemand: true,
    };
  });
}
