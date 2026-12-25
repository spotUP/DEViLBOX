/**
 * SamplePackBrowser - Modal for browsing and loading samples from sample packs
 */

import React, { useState, useRef, useEffect } from 'react';
import * as Tone from 'tone';
import { useInstrumentStore, useSamplePackStore, useAllSamplePacks, notify } from '@stores';
import { SAMPLE_CATEGORY_LABELS } from '@typedefs/samplePack';
import type { SamplePack, SampleInfo, SampleCategory } from '@typedefs/samplePack';
import { Package, Search, Play, Check, Music, Disc3, Sparkles, X, Square, Upload, Folder, Trash2, Zap, FileAudio } from 'lucide-react';
import { normalizeUrl } from '@utils/urlUtils';
import { CACHE_NAME as SAMPLE_PACK_CACHE_NAME, STORAGE_KEY as SAMPLE_PACK_STORAGE_KEY } from '@/lib/SamplePackPrefetcher';
import { fetchPackSample, packSampleInstrumentUrl } from '@/lib/audio/stDiskSamples';
import { getToneEngine } from '@engine/ToneEngine';
import { getAudioContext } from '../../audio/AudioContextSingleton';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { SampleData } from '@typedefs/drumpad';
import { Modal } from '@components/ui/Modal';
import { PanelBarButtons } from '@components/layout/dock/PanelHeader';
import { useIsCoarsePointer } from '@hooks/useBreakpoint';

import { Button } from '../ui/Button';

const SAMPLE_LOAD_FAILED = 'Could not load the sample. Check the internet connection and try again.';

/** Samples of a category that fit the search; a search that names the pack fits all of them. */
function matchingSamples(pack: SamplePack, category: SampleCategory, search: string): SampleInfo[] {
  const samples = pack.samples[category] || [];
  const query = search.trim().toLowerCase();
  if (!query || pack.name.toLowerCase().includes(query)) return samples;
  return samples.filter(
    (sample) => sample.name.toLowerCase().includes(query) || sample.filename.toLowerCase().includes(query)
  );
}

/** Returns true if the sample URL is cached in sample-packs-v1, or if the
 *  Cache API is unavailable (assume cached to avoid false positives). */
async function isSampleCached(url: string): Promise<boolean> {
  if (!('caches' in window)) return true;
  try {
    const cache = await caches.open(SAMPLE_PACK_CACHE_NAME);
    const match = await cache.match(url);
    return !!match;
  } catch {
    return true; // fail open
  }
}

/** Guard: if downloads are still in progress and this URL isn't cached yet,
 *  show a warning toast and return true (caller should bail out). */
async function warnIfNotCached(url: string): Promise<boolean> {
  // Fast path: flag is set means everything is cached
  if (localStorage.getItem(SAMPLE_PACK_STORAGE_KEY) === 'v1') return false;
  // Only check factory pack URLs (blob: URLs are always local)
  if (!url.startsWith('/data/samples/packs/')) return false;
  const cached = await isSampleCached(url);
  if (!cached) {
    notify.warning('Sample packs are still downloading — try again in a moment');
    return true;
  }
  return false;
}

interface SamplePackBrowserProps {
  onClose: () => void;
  mode?: 'instrument' | 'drumpad';
  onSelectSample?: (sample: SampleData) => void;
  /** When true, renders inline without fixed overlay chrome */
  embedded?: boolean;
}

export const SamplePackBrowser: React.FC<SamplePackBrowserProps> = ({ onClose, mode = 'instrument', onSelectSample, embedded = false }) => {
  const currentInstrumentId = useInstrumentStore((s) => s.currentInstrumentId);
  const updateInstrument = useInstrumentStore((s) => s.updateInstrument);
  const setPreviewInstrument = useInstrumentStore((s) => s.setPreviewInstrument);
  const { uploadZip, uploadDirectory, removeUserPack, loadStDisks } = useSamplePackStore();
  const allPacks = useAllSamplePacks();

  const isDrumpadMode = mode === 'drumpad';

  const [selectedPack, setSelectedPack] = useState<SamplePack | null>(allPacks[0] || null);
  const [activeCategory, setActiveCategory] = useState<SampleCategory>('kicks');
  const [searchQuery, setSearchQuery] = useState('');
  // A finger has no double-click (iOS turns double-tap into zoom).
  const coarsePointer = useIsCoarsePointer();
  const [selectedSamples, setSelectedSamples] = useState<Set<string>>(new Set());
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDecoding, setIsDecoding] = useState(false);
  const [, setIsPlaying] = useState(false);
  const [playingSample, setPlayingSample] = useState<string | null>(null);
  const playerRef = useRef<Tone.Player | null>(null);
  const previewVersionRef = useRef(0); // Track preview version to prevent stale callbacks
  const isMountedRef = useRef(true); // Track mount state to prevent state updates after unmount
  const zipInputRef = useRef<HTMLInputElement>(null);
  const dirInputRef = useRef<HTMLInputElement>(null);
  const audioFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadStDisks().catch((error) => {
      console.error('[SamplePackBrowser] Failed to load the sample disk list:', error);
      notify.error('Could not load the list of SoundTracker sample disks. The other packs still work.');
    });
  }, [loadStDisks]);

  // Get primary selected sample for preview instrument
  const primarySample = React.useMemo(() => {
    if (selectedSamples.size === 0 || !selectedPack) return null;
    const firstUrl = Array.from(selectedSamples)[selectedSamples.size - 1]; // Use last selected
    // Find sample info in any category
    for (const cat of selectedPack.categories) {
      const found = selectedPack.samples[cat].find(s => s.url === firstUrl);
      if (found) return found;
    }
    return null;
  }, [selectedSamples, selectedPack]);

  // The sound the keys play: a disk sample has to be downloaded first.
  const [keySound, setKeySound] = useState<{ sample: SampleInfo; url: string } | null>(null);
  useEffect(() => {
    if (!primarySample || isDrumpadMode) return;
    let stale = false;
    packSampleInstrumentUrl(primarySample.url).then(
      (url) => { if (!stale) setKeySound({ sample: primarySample, url }); },
      (error) => console.warn('[SamplePackBrowser] No sound for the keys:', error), // the click preview tells the user
    );
    return () => { stale = true; };
  }, [primarySample, isDrumpadMode]);

  // Sync preview instrument with primary selected sample
  const previewConfig = React.useMemo(() => {
    if (!primarySample || keySound?.sample !== primarySample) return null;
    return {
      id: 999,
      name: `Preview: ${primarySample.name}`,
      type: 'sample',
      synthType: 'Sampler',
      sample: {
        url: keySound.url,
        baseNote: 'C4',
        detune: 0,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        reverse: false,
        playbackRate: 1,
      },
      effects: [],
      volume: -6,
      pan: 0,
    } as InstrumentConfig;
  }, [primarySample, keySound]);

  useEffect(() => {
    if (isDrumpadMode) return;

    if (previewConfig) {
      setPreviewInstrument(previewConfig);
      // Force engine to reload the new sample for the preview ID
      try {
        getToneEngine().invalidateInstrument(999);
      } catch {
        // Ignored
      }
    } else {
      setPreviewInstrument(null);
    }

    return () => {
      setPreviewInstrument(null);
      // Also dispose the preview instrument instance in the engine
      // to prevent stale Sampler from lingering and potentially playing
      try {
        getToneEngine().invalidateInstrument(999);
      } catch {
        // Engine may not be available during teardown
      }
    };
  }, [previewConfig, setPreviewInstrument, isDrumpadMode]);

  // Keyboard support for previewing (2 Octaves, Standard Tracker Layout) — instrument mode only
  useEffect(() => {
    if (isDrumpadMode) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if typing in search
      if (document.activeElement?.tagName === 'INPUT') return;
      
      // Standard Tracker Layout:
      // Bottom Row: Z=C-4, S=C#4, X=D-4, D=D#4, C=E-4, V=F-4, G=F#4, B=G-4, H=G#4, N=A-4, J=A#4, M=B-4, ,=C-5
      // Top Row: Q=C-5, 2=C#5, W=D-5, 3=D#5, E=E-5, R=F-5, 5=F#5, T=G-5, 6=G#5, Y=A-5, 7=A#5, U=B-5, I=C-6
      const keyMap: Record<string, string> = {
        // Lower Octave
        'z': 'C4', 's': 'C#4', 'x': 'D4', 'd': 'D#4', 'c': 'E4', 'v': 'F4', 
        'g': 'F#4', 'b': 'G4', 'h': 'G#4', 'n': 'A4', 'j': 'A#4', 'm': 'B4',
        ',': 'C5',
        // Upper Octave
        'q': 'C5', '2': 'C#5', 'w': 'D5', '3': 'D#5', 'e': 'E5', 'r': 'F5',
        '5': 'F#5', 't': 'G5', '6': 'G#5', 'y': 'A5', '7': 'A#5', 'u': 'B5',
        'i': 'C6'
      };

      const note = keyMap[e.key.toLowerCase()];
      if (note && primarySample && previewConfig) {
        const engine = getToneEngine();
        engine.triggerPolyNoteAttack(999, note, 1, previewConfig);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      
      const keyMap: Record<string, string> = {
        // Lower Octave
        'z': 'C4', 's': 'C#4', 'x': 'D4', 'd': 'D#4', 'c': 'E4', 'v': 'F4', 
        'g': 'F#4', 'b': 'G4', 'h': 'G#4', 'n': 'A4', 'j': 'A#4', 'm': 'B4',
        ',': 'C5',
        // Upper Octave
        'q': 'C5', '2': 'C#5', 'w': 'D5', '3': 'D#5', 'e': 'E5', 'r': 'F5',
        '5': 'F#5', 't': 'G5', '6': 'G#5', 'y': 'A5', '7': 'A#5', 'u': 'B5',
        'i': 'C6'
      };

      const note = keyMap[e.key.toLowerCase()];
      if (note && primarySample && previewConfig) {
        const engine = getToneEngine();
        engine.triggerPolyNoteRelease(999, note, previewConfig);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [primarySample, previewConfig, isDrumpadMode]);

  // Cleanup player on unmount and track mount state
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (playerRef.current) {
        playerRef.current.stop();
        playerRef.current.dispose();
      }
    };
  }, []);

  // Update selected pack if it was deleted or if first pack changes
  useEffect(() => {
    // If current selected pack is gone, fall back
    if (selectedPack && !allPacks.find((p: SamplePack) => p.id === selectedPack.id)) {
      setSelectedPack(allPacks[0] || null);
      setSelectedSamples(new Set());
    } 
    // If no pack is selected but we have packs, select the first one
    else if (!selectedPack && allPacks.length > 0) {
      setSelectedPack(allPacks[0]);
    }
  }, [allPacks, selectedPack]);

  // Get filtered samples
  const getFilteredSamples = (): SampleInfo[] => {
    if (!selectedPack) return [];
    return matchingSamples(selectedPack, activeCategory, searchQuery);
  };

  const filteredSamples = getFilteredSamples();
  const listedPacks = allPacks.filter((pack) =>
    !searchQuery.trim() || pack.categories.some((category) => matchingSamples(pack, category, searchQuery).length > 0));

  // Selection handler
  const handleSampleClick = (sample: SampleInfo, index: number, event: React.MouseEvent) => {
    const newSelection = new Set(selectedSamples);

    if (isDrumpadMode) {
      // Drumpad mode: always single-select
      newSelection.clear();
      newSelection.add(sample.url);
      previewSample(sample);
    } else if (event.shiftKey && lastSelectedIndex !== null) {
      // Range selection
      const start = Math.min(lastSelectedIndex, index);
      const end = Math.max(lastSelectedIndex, index);
      for (let i = start; i <= end; i++) {
        newSelection.add(filteredSamples[i].url);
      }
    } else if (event.ctrlKey || event.metaKey) {
      // Toggle individual
      if (newSelection.has(sample.url)) {
        newSelection.delete(sample.url);
      } else {
        newSelection.add(sample.url);
      }
    } else {
      // Single selection
      newSelection.clear();
      newSelection.add(sample.url);
      // Auto-preview on click
      previewSample(sample);
    }

    setSelectedSamples(newSelection);
    setLastSelectedIndex(index);
  };

  // Preview a sample
  const previewSample = async (sample: SampleInfo) => {
    if (await warnIfNotCached(sample.url)) return;

    // Increment version to invalidate any pending callbacks
    const currentVersion = ++previewVersionRef.current;

    try {
      // Stop any currently playing sample
      if (playerRef.current) {
        playerRef.current.stop();
        playerRef.current.dispose();
        playerRef.current = null;
      }

      // Start audio context if needed
      await Tone.start();

      setPlayingSample(sample.url);
      setIsPlaying(true);

      const playUrl = await packSampleInstrumentUrl(sample.url);
      if (previewVersionRef.current !== currentVersion || !isMountedRef.current) return;

      // Create and play the sample
      const player = new Tone.Player({
        url: normalizeUrl(playUrl),
        onload: () => {
          // Only start if this is still the current preview
          if (previewVersionRef.current === currentVersion) {
            player.start();
          }
        },
        onstop: () => {
          // Only update state if this is still the current preview
          if (previewVersionRef.current === currentVersion) {
            setIsPlaying(false);
            setPlayingSample(null);
          }
        },
      }).toDestination();

      playerRef.current = player;
    } catch (error) {
      console.error('Error previewing sample:', error);
      // Only update state if this is still the current preview
      if (previewVersionRef.current === currentVersion && isMountedRef.current) {
        notify.error(SAMPLE_LOAD_FAILED);
        setIsPlaying(false);
        setPlayingSample(null);
      }
    }
  };

  // Stop preview
  const stopPreview = () => {
    previewVersionRef.current++; // a sample still downloading must not start
    if (playerRef.current) {
      playerRef.current.stop();
      playerRef.current.dispose();
      playerRef.current = null;
    }
    setIsPlaying(false);
    setPlayingSample(null);
  };

  // Load selected samples into current instrument(s)
  const handleLoadSamples = async () => {
    if (selectedSamples.size === 0 || !selectedPack) return;

    const firstUrl = Array.from(selectedSamples)[0];
    if (await warnIfNotCached(firstUrl)) return;

    const urls = Array.from(selectedSamples);

    // Find all sample objects for selected URLs
    const samplesToLoad: SampleInfo[] = [];
    for (const url of urls) {
      for (const cat of selectedPack.categories) {
        const found = selectedPack.samples[cat].find(s => s.url === url);
        if (found) {
          samplesToLoad.push(found);
          break;
        }
      }
    }

    // Every sound first, so a failed download changes no instrument. Four downloads at a time.
    const sampleUrls: string[] = [];
    setIsDecoding(true);
    try {
      for (let i = 0; i < samplesToLoad.length; i += 4) {
        sampleUrls.push(...await Promise.all(samplesToLoad.slice(i, i + 4).map((s) => packSampleInstrumentUrl(s.url))));
      }
    } catch (error) {
      console.error('[SamplePackBrowser] Failed to load samples:', error);
      notify.error(SAMPLE_LOAD_FAILED);
      return;
    } finally {
      if (isMountedRef.current) setIsDecoding(false);
    }
    if (!isMountedRef.current) return; // closed during the download

    const { createInstrument, getInstrument } = useInstrumentStore.getState();
    const first = samplesToLoad[0];

    // Check if current instrument exists
    const currentExists = currentInstrumentId !== null && getInstrument(currentInstrumentId);

    let firstInstrumentId: number;

    if (currentExists) {
      // Load first sample into CURRENT instrument
      updateInstrument(currentInstrumentId!, {
        type: 'sample',
        name: first.name,
        synthType: 'Sampler',
        sample: {
          url: sampleUrls[0],
          baseNote: 'C4',
          detune: 0,
          loop: false,
          loopStart: 0,
          loopEnd: 0,
          reverse: false,
          playbackRate: 1,
        },
        effects: [],
        volume: -6,
        pan: 0,
      });
      firstInstrumentId = currentInstrumentId!;
    } else {
      // No current instrument or doesn't exist - create new one
      firstInstrumentId = createInstrument({
        type: 'sample',
        name: first.name,
        synthType: 'Sampler',
        sample: {
          url: sampleUrls[0],
          baseNote: 'C4',
          detune: 0,
          loop: false,
          loopStart: 0,
          loopEnd: 0,
          reverse: false,
          playbackRate: 1,
        },
        effects: [],
        volume: -6,
        pan: 0,
      });
    }

    // Force engine to reload the new sample for the first instrument
    try {
      getToneEngine().invalidateInstrument(firstInstrumentId);
    } catch {
      // Engine may not be available
    }

    // If multiple samples, create NEW instruments for the rest
    if (samplesToLoad.length > 1) {
      for (let i = 1; i < samplesToLoad.length; i++) {
        const s = samplesToLoad[i];
        createInstrument({
          type: 'sample',
          name: s.name,
          synthType: 'Sampler',
          sample: {
            url: sampleUrls[i],
            baseNote: 'C4',
            detune: 0,
            loop: false,
            loopStart: 0,
            loopEnd: 0,
            reverse: false,
            playbackRate: 1,
          },
          effects: [],
          volume: -6,
          pan: 0,
        });
      }
    }

    // Clear preview instrument BEFORE closing to prevent stale MIDI routing
    setPreviewInstrument(null);
    try {
      getToneEngine().invalidateInstrument(999);
    } catch {
      // Engine may not be available
    }

    // Preload all instruments so decoded audio buffers are ready before playback
    try {
      const allInstruments = useInstrumentStore.getState().instruments;
      getToneEngine().preloadInstruments(allInstruments).catch((err) => console.warn('Instrument preload failed:', err));
    } catch {
      // Engine may not be available
    }

    onClose();
  };

  // Load single sample for drumpad mode — fetch + decode + return SampleData
  const handleLoadSampleDrumpad = async () => {
    if (selectedSamples.size === 0 || !selectedPack || !onSelectSample) return;

    const url = Array.from(selectedSamples)[0];
    if (await warnIfNotCached(url)) return;

    // Find sample info
    let sampleInfo: SampleInfo | undefined;
    for (const cat of selectedPack.categories) {
      sampleInfo = selectedPack.samples[cat].find(s => s.url === url);
      if (sampleInfo) break;
    }
    if (!sampleInfo) return;

    setIsDecoding(true);
    try {
      const audioContext = getAudioContext();
      const arrayBuffer = await fetchPackSample(sampleInfo.url);
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

      const sampleData: SampleData = {
        id: `pack_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        name: sampleInfo.name,
        audioBuffer,
        duration: audioBuffer.duration,
        sampleRate: audioBuffer.sampleRate,
        sourceUrl: sampleInfo.url,
      };

      onSelectSample(sampleData);
      onClose();
    } catch (error) {
      console.error('[SamplePackBrowser] Failed to decode sample:', error);
      notify.error(SAMPLE_LOAD_FAILED);
    } finally {
      if (isMountedRef.current) setIsDecoding(false);
    }
  };

  // Handle single audio file upload (AUDIO button)
  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsDecoding(true);
    try {
      const audioContext = getAudioContext();
      const arrayBuffer = await file.arrayBuffer();
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      const name = file.name.replace(/\.[^/.]+$/, '');

      if (isDrumpadMode && onSelectSample) {
        const sampleData: SampleData = {
          id: `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          name,
          audioBuffer,
          duration: audioBuffer.duration,
          sampleRate: audioBuffer.sampleRate,
        };
        onSelectSample(sampleData);
        onClose();
      } else {
        // Instrument mode: create blob URL + instrument
        const blob = new Blob([arrayBuffer], { type: file.type || 'audio/wav' });
        const blobUrl = URL.createObjectURL(blob);
        const { createInstrument } = useInstrumentStore.getState();
        createInstrument({
          type: 'sample',
          name,
          synthType: 'Sampler',
          sample: {
            url: blobUrl,
            baseNote: 'C4',
            detune: 0,
            loop: false,
            loopStart: 0,
            loopEnd: 0,
            reverse: false,
            playbackRate: 1,
          },
          effects: [],
          volume: -6,
          pan: 0,
        });
        onClose();
      }
    } catch (error) {
      console.error('[SamplePackBrowser] Failed to load audio file:', error);
      alert('Failed to load audio file. Ensure it\'s a valid audio format.');
    } finally {
      if (isMountedRef.current) setIsDecoding(false);
      if (audioFileInputRef.current) audioFileInputRef.current.value = '';
    }
  };

  const handleZipUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const pack = await uploadZip(file);
      // Only update state if still mounted
      if (isMountedRef.current) {
        setSelectedPack(pack);
        if (pack.categories.length > 0) {
          setActiveCategory(pack.categories[0]);
        }
      }
    } catch {
      if (isMountedRef.current) {
        alert('Failed to load ZIP pack. Ensure it contains audio files.');
      }
    } finally {
      if (isMountedRef.current) {
        setIsUploading(false);
      }
    }

    // Reset input
    if (zipInputRef.current) zipInputRef.current.value = '';
  };

  const handleDirUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    try {
      const pack = await uploadDirectory(files);
      // Only update state if still mounted
      if (isMountedRef.current) {
        setSelectedPack(pack);
        if (pack.categories.length > 0) {
          setActiveCategory(pack.categories[0]);
        }
      }
    } catch {
      if (isMountedRef.current) {
        alert('Failed to load directory. Ensure it contains audio files.');
      }
    } finally {
      if (isMountedRef.current) {
        setIsUploading(false);
      }
    }

    // Reset input
    if (dirInputRef.current) dirInputRef.current.value = '';
  };

  const handleDeletePack = (e: React.MouseEvent, packId: string) => {
    e.stopPropagation();
    if (confirm('Are you sure you want to remove this sample pack?')) {
      removeUserPack(packId);
    }
  };

  // Get category icon
  const getCategoryIcon = (category: SampleCategory) => {
    switch (category) {
      case 'kicks':
        return <Disc3 size={14} />;
      case 'snares':
        return <Disc3 size={14} />;
      case 'hihats':
        return <Music size={14} />;
      case 'percussion':
        return <Music size={14} />;
      case 'fx':
        return <Sparkles size={14} />;
      default:
        return <Music size={14} />;
    }
  };

  // Get category color
  const getCategoryColor = (category: SampleCategory) => {
    const colors: Partial<Record<SampleCategory, string>> = {
      kicks: 'text-accent-error',
      snares: 'text-accent-warning',
      hihats: 'text-accent-warning',
      claps: 'text-accent-secondary',
      percussion: 'text-accent-secondary',
      fx: 'text-accent-success',
    };
    return colors[category] || 'text-ft2-highlight';
  };

  const browser = (
      <div className={`${embedded ? 'h-full' : 'w-full h-full'} bg-ft2-bg flex flex-col overflow-hidden ${embedded ? '' : 'border-t-2 border-ft2-border'} relative`}>
        {/* Loading Overlay */}
        {(isUploading || isDecoding) && (
          <div className="absolute inset-0 z-[99990] flex flex-col items-center justify-center bg-dark-bg/60 backdrop-blur-sm">
            <div className="p-6 bg-ft2-header border-2 border-ft2-highlight rounded-xl shadow-2xl flex flex-col items-center gap-4">
              <Package size={48} className="text-ft2-highlight animate-bounce" />
              <div className="text-center">
                <h3 className="text-ft2-highlight font-black text-xl tracking-tighter">
                  {isDecoding ? 'DECODING...' : 'PACKING...'}
                </h3>
                <p className="text-ft2-textDim text-xs font-bold uppercase">Processing audio files</p>
              </div>
            </div>
          </div>
        )}

        {/* Header */}
        <div className={`flex items-center justify-between px-4 py-3 ${embedded ? 'bg-dark-bgSecondary border-b border-dark-border' : 'bg-ft2-header border-b-2 border-ft2-border'}`}>
          {!embedded && (
            <div className="flex items-center gap-3">
              <Package size={20} className="text-ft2-highlight" />
              <div>
                <h2 className="text-ft2-highlight font-bold text-sm">
                  {isDrumpadMode ? 'SELECT SAMPLE' : 'SAMPLE PACKS'}
                </h2>
                <p className="text-ft2-textDim text-xs">Browse and load samples</p>
              </div>
            </div>
          )}
          <div className="flex items-center gap-2">
            <Button variant="default" size="sm" data-ui="button" aria-pressed={embedded}
              onClick={() => audioFileInputRef.current?.click()}
              className={`flex items-center gap-2 px-3 py-1.5 border rounded transition-colors text-xs ${embedded ? 'bg-dark-bgTertiary border-dark-borderLight hover:border-accent-primary text-text-primary' : 'bg-ft2-bg border-ft2-border hover:border-ft2-highlight text-ft2-text'}`}
              title="Upload single audio file"
            >
              <FileAudio size={14} />
              Audio file
            </Button>
            <Button variant="default" size="sm" data-ui="button" aria-pressed={embedded}
              onClick={() => zipInputRef.current?.click()}
              className={`flex items-center gap-2 px-3 py-1.5 border rounded transition-colors text-xs ${embedded ? 'bg-dark-bgTertiary border-dark-borderLight hover:border-accent-primary text-text-primary' : 'bg-ft2-bg border-ft2-border hover:border-ft2-highlight text-ft2-text'}`}
              title="Upload ZIP pack"
            >
              <Upload size={14} />
              ZIP pack
            </Button>
            <Button variant="default" size="sm" data-ui="button" aria-pressed={embedded}
              onClick={() => dirInputRef.current?.click()}
              className={`flex items-center gap-2 px-3 py-1.5 border rounded transition-colors text-xs ${embedded ? 'bg-dark-bgTertiary border-dark-borderLight hover:border-accent-primary text-text-primary' : 'bg-ft2-bg border-ft2-border hover:border-ft2-highlight text-ft2-text'}`}
              title="Upload Folder (supports Max for Live device folders)"
            >
              <Folder size={14} />
              Folder or Max for Live
            </Button>
            <PanelBarButtons />
            {!embedded && (
              <Button variant="ghost" size="sm"
                onClick={onClose}
                className="p-2 text-ft2-textDim hover:text-ft2-text hover:bg-ft2-border rounded transition-colors"
              >
                <X size={20} />
              </Button>
            )}
          </div>

          {/* Hidden inputs */}
          <input
            ref={audioFileInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.ogg,.flac"
            className="hidden"
            onChange={handleAudioFileUpload}
          />
          <input
            ref={zipInputRef}
            type="file"
            accept=".zip"
            className="hidden"
            onChange={handleZipUpload}
          />
          <input
            ref={dirInputRef}
            type="file"
            {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
            className="hidden"
            onChange={handleDirUpload}
          />
        </div>

        <div className="flex-1 flex overflow-hidden">
          {/* Left Sidebar - Pack List */}
          <div data-synth-browser-ground className="w-40 sm:w-64 shrink-0 bg-ft2-header border-r border-ft2-border flex flex-col">
            <div className="px-3 py-2 border-b border-ft2-border">
              <h3 className="text-ft2-text font-medium text-[11px]">Available packs</h3>
            </div>
            <div className="flex-1 overflow-y-auto scroll-list p-2 scrollbar-ft2">
              {listedPacks.map((pack: SamplePack) => {
                const isSelected = selectedPack?.id === pack.id;
                return (
                  // The delete button is a sibling of the row button, never inside it.
                  <div key={pack.id} data-pack-row className="relative mb-1 group">
                    <Button variant="ghost" size="sm"
                      data-synth-card={isSelected ? undefined : ''}
                      aria-pressed={isSelected}
                      title={`${pack.name}, by ${pack.author}`}
                      onClick={() => {
                        setSelectedPack(pack);
                        setSelectedSamples(new Set());
                        setLastSelectedIndex(null);
                        // Reset to the first category with something to show
                        if (pack.categories.length > 0) {
                          setActiveCategory(pack.categories.find((c) => matchingSamples(pack, c, searchQuery).length > 0) ?? pack.categories[0]);
                        }
                      }}
                      className={`w-full gap-2 p-2 rounded border text-left ${pack.isUserUploaded ? 'pr-8' : ''} ${
                        isSelected
                          ? 'bg-ft2-cursor text-ft2-bg border-ft2-cursor hover:bg-ft2-cursor hover:text-ft2-bg'
                          : 'bg-ft2-bg text-ft2-text border-ft2-border hover:border-ft2-highlight'
                      }`}
                    >
                      {pack.coverImage ? (
                        <img src={normalizeUrl(pack.coverImage)} alt="" className="w-9 h-9 rounded object-cover shrink-0" />
                      ) : (
                        <span className="w-9 h-9 rounded shrink-0 flex items-center justify-center border border-current opacity-70">
                          <Package size={16} />
                        </span>
                      )}
                      <span className="flex-1 min-w-0 flex flex-col">
                        <span className="text-[11px] leading-4 truncate">{pack.name}</span>
                        <span className="text-[10px] leading-4 truncate opacity-70">{pack.author}</span>
                        <span className="text-[10px] leading-4 truncate opacity-70">{pack.sampleCount} samples</span>
                      </span>
                    </Button>
                    {pack.isUserUploaded && (
                      <Button variant="icon" size="icon"
                        onClick={(e) => handleDeletePack(e, pack.id)}
                        title={`Delete ${pack.name}`}
                        aria-label={`Delete ${pack.name}`}
                        className={`absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity ${
                          isSelected ? 'text-ft2-bg' : 'text-accent-error'
                        }`}
                      >
                        <Trash2 size={12} />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Main Content */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {selectedPack ? (
              <>
                {/* Pack Header */}
                <div className="px-4 py-3 bg-ft2-header border-b border-ft2-border shrink-0">
                  <div className="flex items-center gap-4">
                    {selectedPack.coverImage ? (
                      <img
                        src={normalizeUrl(selectedPack.coverImage)}
                        alt={selectedPack.name}
                        className="w-16 h-16 rounded object-cover border border-ft2-border"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded bg-ft2-bg border border-ft2-border flex items-center justify-center text-ft2-highlight">
                        <Package size={32} />
                      </div>
                    )}
                    <div>
                      <h3 className="text-ft2-text font-bold text-lg">{selectedPack.name}</h3>
                      <p className="text-ft2-textDim text-xs mt-1 max-w-2xl">{selectedPack.description}</p>
                      <div className="flex items-center gap-3 mt-2">
                        <span data-ui="badge" className="text-[10px] px-1.5 py-0.5 bg-ft2-bg border border-ft2-border text-ft2-textDim rounded">
                          {selectedPack.author}
                        </span>
                        <span data-ui="badge" className="text-[10px] px-1.5 py-0.5 bg-ft2-bg border border-ft2-border text-ft2-textDim rounded">
                          {selectedPack.sampleCount} SAMPLES
                        </span>
                        {selectedPack.isUserUploaded && (
                          <span data-ui="badge" className="text-[10px] px-1.5 py-0.5 bg-accent-primary/20 text-accent-primary rounded font-bold">
                            USER UPLOAD
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Search Bar */}
                <div className="px-4 py-3 bg-ft2-header border-b border-ft2-border shrink-0">
                  <div className="relative">
                    <Search
                      size={16}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-ft2-textDim"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setSelectedSamples(new Set());
                        setLastSelectedIndex(null);
                      }}
                      placeholder="Search packs and samples..."
                      className="w-full pl-10 pr-4 py-2 bg-ft2-bg border border-ft2-border text-ft2-text rounded focus:border-ft2-highlight focus:outline-none"
                    />
                  </div>
                </div>

                {/* Category Tabs */}
                <div className="flex gap-1 px-4 py-2 bg-ft2-header border-b border-ft2-border overflow-x-auto shrink-0">
                  {selectedPack.categories.map((category) => {
                    const isActive = activeCategory === category;
                    const sampleCount = selectedPack.samples[category]?.length || 0;
                    if (sampleCount === 0) return null;

                    return (
                      <Button variant="ghost" size="sm" data-ui="button"
                        key={category}
                        onClick={() => {
                          setActiveCategory(category);
                          setSelectedSamples(new Set());
                          setLastSelectedIndex(null);
                        }}
                        className={`
                          flex items-center gap-1.5 px-3 py-1.5 text-xs rounded transition-colors whitespace-nowrap
                          ${
                            isActive
                              ? 'bg-ft2-cursor text-ft2-bg'
                              : `bg-ft2-bg border border-ft2-border hover:border-ft2-highlight ${getCategoryColor(category)}`
                          }
                        `}
                      >
                        {getCategoryIcon(category)}
                        {SAMPLE_CATEGORY_LABELS[category].toUpperCase()}
                        <span
                          className={`text-[10px] ${isActive ? 'text-ft2-bg/70' : 'text-ft2-textDim'}`}
                        >
                          ({sampleCount})
                        </span>
                      </Button>
                    );
                  })}
                </div>

                {/* Sample Grid */}
                <div className="flex-1 overflow-y-auto scroll-list p-4 scrollbar-ft2">
                  {filteredSamples.length === 0 ? (
                    <div className="flex items-center justify-center h-full text-ft2-textDim">
                      {searchQuery ? `No samples found matching "${searchQuery}"` : 'No samples in this category'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
                      {filteredSamples.map((sample, index) => {
                        const isSelected = selectedSamples.has(sample.url);
                        const isCurrentlyPlaying = playingSample === sample.url;

                        return (
                          <div
                            key={sample.url}
                            role="button"
                            tabIndex={0}
                            // Finger: the first tap selects and previews, a tap on a selected sample loads (load reads the selection, so it cannot load in the selecting tap).
                            onClick={(e) => (coarsePointer && isSelected) ? (isDrumpadMode ? handleLoadSampleDrumpad() : handleLoadSamples()) : handleSampleClick(sample, index, e)}
                            onDoubleClick={() => isDrumpadMode ? handleLoadSampleDrumpad() : handleLoadSamples()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                if (isDrumpadMode) { handleLoadSampleDrumpad(); } else { handleLoadSamples(); }
                              }
                            }}
                            className={`
                              p-2 rounded border text-left transition-all group cursor-pointer
                              ${
                                isSelected
                                  ? 'bg-ft2-cursor text-ft2-bg border-ft2-cursor'
                                  : 'bg-ft2-header border-ft2-border hover:border-ft2-highlight'
                              }
                            `}
                          >
                            <div className="flex items-center gap-2">
                              <Button variant="ghost" size="sm" data-ui="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isCurrentlyPlaying) {
                                    stopPreview();
                                  } else {
                                    previewSample(sample);
                                  }
                                }}
                                className={`
                                  w-7 h-7 rounded flex items-center justify-center transition-colors shrink-0
                                  ${
                                    isSelected
                                      ? 'bg-ft2-bg/20 hover:bg-ft2-bg/30'
                                      : 'bg-ft2-border hover:bg-ft2-highlight/20'
                                  }
                                `}
                              >
                                {isCurrentlyPlaying ? (
                                  <Square
                                    size={12}
                                    className={isSelected ? 'text-ft2-bg' : 'text-ft2-highlight'}
                                  />
                                ) : (
                                  <Play
                                    size={12}
                                    className={isSelected ? 'text-ft2-bg' : 'text-ft2-text'}
                                  />
                                )}
                              </Button>
                              <span
                                className={`font-medium text-xs truncate ${
                                  isSelected ? 'text-ft2-bg' : 'text-ft2-text'
                                }`}
                              >
                                {sample.name}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-ft2-textDim">
                Select a sample pack to browse
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-3 bg-ft2-header border-t-2 border-ft2-border">
          <div className="flex items-center gap-4">
            <div className="text-ft2-textDim text-xs">
              {selectedPack && (
                <>
                  {filteredSamples.length} sample{filteredSamples.length !== 1 ? 's' : ''} in{' '}
                  {SAMPLE_CATEGORY_LABELS[activeCategory]}
                  {selectedSamples.size > 0 && (
                    <span className="ml-2 text-ft2-text">
                      • {selectedSamples.size} selected. Double-click or click Load to use.
                    </span>
                  )}
                </>
              )}
            </div>

            {/* Jam Indicator — instrument mode only */}
            {!isDrumpadMode && primarySample && (
              <div className="flex items-center gap-2 px-2 py-1 bg-accent-warning/10 border border-accent-warning/30 rounded animate-pulse-glow">
                <Zap size={12} className="text-accent-warning fill-accent-warning" />
                <span className="text-[10px] font-black text-accent-warning uppercase tracking-widest">JAM ACTIVE</span>
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" data-ui="button"
              onClick={onClose}
              className="px-4 py-2 bg-ft2-bg border border-ft2-border text-ft2-text hover:border-ft2-highlight rounded transition-colors"
            >
              Cancel
            </Button>
            <Button variant="ghost" size="sm" data-ui="button"
              onClick={isDrumpadMode ? handleLoadSampleDrumpad : handleLoadSamples}
              disabled={selectedSamples.size === 0}
              className="flex items-center gap-2 px-4 py-2 bg-ft2-cursor text-ft2-bg hover:bg-ft2-highlight rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Check size={16} />
              {isDrumpadMode ? 'Load Sample' : `Load ${selectedSamples.size > 1 ? `${selectedSamples.size} Samples` : 'Sample'}`}
            </Button>
          </div>
        </div>
      </div>
  );

  if (embedded) return <div className="h-full flex flex-col">{browser}</div>;
  return (
    <Modal
      isOpen
      onClose={onClose}
      closeOnEnter={false}
      closeOnBackdropClick={false}
      theme="retro"
      size="fullscreen"
      rounded={false}
      backdropOpacity="dark"
      className="!border-0"
    >
      {browser}
    </Modal>
  );
};
