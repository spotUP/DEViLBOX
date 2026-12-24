/**
 * WasmInfoEditor.tsx — Minimal info display for playback-only WASM formats
 *
 * Shows format name, channel count, and any available metadata.
 * Used for Tier 3/4 formats where the WASM engine has no instrument param API.
 */

import React, { useMemo } from 'react';
import type { SynthType } from '@/types/instrument/base';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { useFormatStore } from '@stores/useFormatStore';
import { NUADE_FORMATS } from '@/engine/nuade/nuadeFormats';
import { nuadeSongCredit } from '@/engine/nuade/nuadeCredits';
import { FormatEngineSelect } from '@components/common/FormatEngineSelect';
import { ownEngineRowForFile } from '@/engine/nuade/enginePickerFormats';
import { getSynthInfo } from '@constants/synthCategories';
import { isLMEFormat, readLMEInstrument } from '@lib/import/formats/LMEParser';
import { isGlueMonFormat, readGlueMonInstrument } from '@lib/import/formats/GlueMonParser';
import type { InstrumentParameterGroup } from '@lib/import/formats/instrumentParameters';
import { SectionLabel } from '@components/instruments/shared/SectionLabel';

interface WasmInfoEditorProps {
  synthType: SynthType;
  instrumentName?: string;
  instrumentId?: number;
}

const FORMAT_INFO: Record<string, { name: string; description: string; color: string }> = {
  SonixSynth: {
    name: 'Sonix',
    description: 'Hybrid PCM/Synth/IFF/SMUS replayer (Amiga). Supports SNX, SMUS, and Tiny Sound formats.',
    color: 'var(--color-success)',
  },
  PxtoneSynth: {
    name: 'PxTone Collage',
    description: 'PxTone by Pixel (Cave Story engine). Wavetable, PCM, noise, and OGGV voice types with multi-point volume envelopes.',
    color: 'var(--color-error)',
  },
  AmigaHybridSynth: {
    name: 'Amiga Hybrid',
    description: 'Our own player for the 68020: samples, subtractive voices and acid voices, mixed in software with delay, reverb and chorus. An instrument of a loaded song opens its own editor; this one has no patch.',
    color: 'var(--color-accent)',
  },
  OrganyaSynth: {
    name: 'Organya',
    description: 'Cave Story music format by Pixel. 8 melody + 8 drum channels using 100 built-in wavetable instruments.',
    color: 'var(--color-accent)',
  },
  Sc68Synth: {
    name: 'SC68',
    description: 'Atari ST music replayer for SC68 containers. YM2149 PSG + 68000 CPU emulation.',
    color: 'var(--color-warning)',
  },
  PsgplaySynth: {
    name: 'SNDH (PSG play)',
    description: 'Atari ST SNDH replayer (PSG play by Fredrik Noring). Runs the tune\'s own 68000 code with YM2149 PSG, MFP 68901 timers and STE DMA sound.',
    color: 'var(--color-warning)',
  },
  GmeSynth: {
    name: 'Game Music (game-music-emu)',
    description: 'Console game music replayer (game-music-emu). Runs the game\'s own sound program on the emulated CPU and sound chips: NES (NSF), Game Boy (GBS), PC Engine (HES), MSX (KSS), Super Nintendo (SPC), Master System / Mega Drive (VGM, GYM).',
    color: 'var(--color-error)',
  },
  S98Synth: {
    name: 'S98 (ymfm)',
    description: 'S98 register log replayer for Japanese computer FM music (PC-88, PC-98, X1, FM Towns, MSX). Each logged chip is a ymfm core: YM2149, YM2203, YM2608, YM2612, YM2151, YM2413, YM3526, YM3812, YMF262.',
    color: 'var(--color-accent-highlight)',
  },
  ZxtuneSynth: {
    name: 'ZXTune',
    description: 'ZX Spectrum music replayer. AY-3-8910/YM2149 PSG emulation for PT3, STC, VTX, PSG, and 30+ formats.',
    color: 'var(--color-success)',
  },
  IxalanceSynth: {
    name: 'Ixalance',
    description: 'Ixalance music system (IXS). Transpiled x86 replayer with internal Impulse Tracker engine.',
    color: 'var(--color-accent-secondary)',
  },
  ProTrekkrSynth: {
    name: 'ProTrekkr',
    description: 'ProTrekkr and NoiseTrekker songs (PTK, NTK). Plays samples, synthesizer instruments and two TB-303 lines.',
    color: 'var(--color-accent-secondary)',
  },
  CpsycleSynth: {
    name: 'Cpsycle',
    description: 'Psycle tracker format. Plugin-based synthesis — instruments are defined by plugin chains.',
    color: 'var(--color-error)',
  },
  PumaTrackerSynth: {
    name: 'PumaTracker',
    description: 'PumaTracker (Amiga). Transpiled 68k replayer with Paula DMA emulation.',
    color: 'var(--color-accent)',
  },
  HippelSynth: {
    name: 'Hippel (Simple)',
    description: 'Jochen Hippel simple format (Amiga). Transpiled 68k replayer with Paula emulation.',
    color: 'var(--color-success)',
  },
  Cinter4Synth: {
    name: 'Cinter4',
    description: 'Cinter4 Amiga synthesizer format. All instruments synthesized from PCM at init time — transpiled 68k WASM replayer.',
    color: 'var(--color-warning)',
  },
  MusicAssemblerSynth: {
    name: 'Music-Assembler',
    description: 'Music-Assembler (Amiga). Transpiled 68k replayer — ADSR, vibrato, and arpeggio synthesis.',
    color: 'var(--color-warning)',
  },
  BenDaglishSynth: {
    name: 'Ben Daglish',
    description: 'Ben Daglish music format (Amiga). Transpiled 68k replayer with portamento and sample playback.',
    color: 'var(--color-accent-highlight)',
  },
  ArtOfNoiseSynth: {
    name: 'Art of Noise',
    description: 'Art of Noise AON4/AON8 (Amiga). RetrovertApp C port — finetune table synthesis.',
    color: 'var(--color-accent-secondary)',
  },
  MdxminiSynth: {
    name: 'MDX',
    description: 'Sharp X68000 FM music format. YM2151 (OPM) + ADPCM emulation via mdxmini library.',
    color: 'var(--color-error)',
  },
  PmdminiSynth: {
    name: 'PMD',
    description: 'PC-98 FM music format (Professional Music Driver). YM2203/YM2608 (OPN/OPNA) emulation via pmdmini library.',
    color: 'var(--color-accent)',
  },
  AsapSynth: {
    name: 'ASAP',
    description: 'Another Slight Atari Player. Atari 8-bit POKEY chip music — SAP, CMC, CM3, TMC, TM2, and more.',
    color: 'var(--color-success)',
  },
  KlysSynth: {
    name: 'Klystrack',
    description: 'Klystrack chiptune tracker. Multi-oscillator wavetable synthesis with effects chains.',
    color: 'var(--color-accent-highlight)',
  },
  QsfSynth: {
    name: 'QSF',
    description: 'Capcom QSound format. Z80 CPU + QSound DSP emulation for CPS1/CPS2 arcade music.',
    color: 'var(--color-error)',
  },
  GsfSynth: {
    name: 'GSF',
    description: 'Game Boy Advance sound rip. The mGBA core runs the game\'s own music program; there are no notes to edit.',
    color: 'var(--color-accent-highlight)',
  },
  NuadeSynth: {
    name: 'nuade',
    description: 'nuade (emoon/nuade): native C ports of the UADE players, one engine for the whole song. The player that runs is named by the loaded format.',
    color: 'var(--color-success)',
  },
  AProSysSynth: {
    name: 'AProSys',
    description: 'AProSys by Petter A. Urkedal (Amiga). The player generates the sound every tick from four envelopes, or moves a window over a sample.',
    color: 'var(--color-success)',
  },
  LMESynth: {
    name: 'Leggless Music Editor',
    description: 'Leggless Music Editor (Amiga). The player generates a pulse wave every tick and changes its width. A key plays it on the same player.',
    color: 'var(--color-success)',
  },
  GlueMonSynth: {
    name: 'GlueMon',
    description: 'GlueMon by GlueMaster / Northstar (Amiga). Every voice loops its own short wave; the fourth voice can play eight built-in drum sounds. A key plays it on the same player.',
    color: 'var(--color-success)',
  },
  MajorTomSynth: {
    name: 'Major Tom',
    description: 'Major Tom (Amiga). Every instrument runs a volume, a waveform, a note and a period sequence over 32-byte waves. A key plays it on the same player.',
    color: 'var(--color-success)',
  },
  RobHubbardSTSynth: {
    name: 'Rob Hubbard ST',
    description: 'Rob Hubbard ST (Atari ST music on the Amiga). An instrument is a list of semitones; the song gives it a volume envelope, vibrato and noise. A key plays it on the same player with the first settings the song uses.',
    color: 'var(--color-success)',
  },
  UADESynth: {
    name: 'UADE',
    description: 'Unix Amiga Delitracker Emulator. Playback-only engine for 130+ exotic Amiga tracker formats — load a file to play, instruments are managed by the underlying replayer.',
    color: 'var(--color-accent)',
  },
};

interface SongParameterReader {
  name: string;
  isModule: (buf: Uint8Array) => boolean;
  read: (buf: Uint8Array, index: number) => InstrumentParameterGroup[] | null;
}

/** Types whose instrument records are read from the loaded song file. */
const SONG_PARAMETERS: Partial<Record<SynthType, SongParameterReader>> = {
  LMESynth: { name: 'Leggless Music Editor', isModule: isLMEFormat, read: readLMEInstrument },
  GlueMonSynth: { name: 'GlueMon', isModule: isGlueMonFormat, read: readGlueMonInstrument },
};

/** The instrument's record in the loaded song, as the format's player reads it. */
const SongParameters: React.FC<{ reader: SongParameterReader; instrumentId: number; color: string }> = ({ reader, instrumentId, color }) => {
  const uadeFile = useFormatStore((s) => s.uadeEditableFileData);
  const nuadeFile = useFormatStore((s) => s.nuadeFileData);
  const groups = useMemo(() => {
    const song = [uadeFile, nuadeFile].find((b) => b && reader.isModule(new Uint8Array(b)));
    return song ? reader.read(new Uint8Array(song), instrumentId - 1) : null;
  }, [reader, uadeFile, nuadeFile, instrumentId]);
  if (!groups) return <div className="text-text-muted text-xs">Load the {reader.name} song to see this instrument's parameters.</div>;
  return (
    <div className="grid grid-cols-2 gap-4">
      {groups.map((group) => (
        <div key={group.label}>
          <SectionLabel label={group.label} color={color} />
          {group.rows.map(([name, value]) => (
            <div key={name} className="flex justify-between gap-2 text-xs">
              <span className="text-text-secondary">{name}</span>
              <span className="text-text-primary font-mono">{value}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

export const WasmInfoEditor: React.FC<WasmInfoEditorProps> = ({ synthType, instrumentName, instrumentId }) => {
  // A type without its own text here is shown under its catalog name.
  const catalog = getSynthInfo(synthType);
  const info = FORMAT_INFO[synthType] ?? (catalog.shortName === '???' ? undefined : { name: catalog.name, description: catalog.description, color: 'var(--color-accent)' });
  const songParameters = SONG_PARAMETERS[synthType];
  // The loaded song's format, when nuade has a player for it: its engine choice is made here.
  const nuadePlayerId = useFormatStore((s) => s.nuadePlayerId);
  const sourceFileName = useFormatStore((s) => s.sourceFileName);
  const nuadeRow = (nuadePlayerId ? NUADE_FORMATS[nuadePlayerId] ?? null : null) ?? ownEngineRowForFile(sourceFileName);
  const { panelStyle } = useInstrumentColors(info?.color ?? '#888888');

  if (!info) {
    return (
      <div className="p-4 text-text-muted text-sm">
        Unknown format: {synthType}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 p-4" style={panelStyle}>
      <div className="text-text-primary font-medium text-sm">{info.name}</div>
      {instrumentName && (
        <div className="text-text-muted text-xs">Instrument: {instrumentName}</div>
      )}
      <div className="text-text-muted text-xs leading-relaxed">{info.description}</div>
      {songParameters && instrumentId !== undefined && <SongParameters reader={songParameters} instrumentId={instrumentId} color={info.color} />}
      {nuadeRow && (
        <div className="flex flex-col gap-1 mt-1">
          <div className="text-text-muted text-[10px] font-mono">{nuadeRow.label} plays on</div>
          {nuadeRow.role !== 'own' && <div className="text-text-muted text-[10px] leading-relaxed" data-testid="nuade-credit">{nuadeSongCredit(nuadeRow.label, nuadeRow.id)}</div>}
          <FormatEngineSelect row={nuadeRow} />
        </div>
      )}
      <div className="text-text-muted text-[10px] mt-2 border-t border-dark-border/30 pt-2">
        {songParameters
          ? 'Read from the song file. These parameters cannot be edited here.'
          : 'Playback-only format — instrument parameters are handled internally by the WASM replayer engine.'}
      </div>
    </div>
  );
};
