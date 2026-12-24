/**
 * InstrumentFactory - Creates and manages synth instances
 * Factory class to create all synth types from InstrumentConfig.
 * Returns Tone.ToneAudioNode for Tone.js synths, or DevilboxSynth for native synths.
 *
 * Delegates to focused sub-factories in ./factories/
 */

import { applyInstrumentOutputLevel } from './instrumentOutputLevel';
import * as Tone from 'tone';
import type { InstrumentConfig, EffectConfig } from '@typedefs/instrument';
import type { DevilboxSynth } from '@typedefs/synth';
import {
  DEFAULT_SUPERCOLLIDER, DEFAULT_FUTUREPLAYER, DEFAULT_STEVE_TURNER,
  DEFAULT_DIGMUG, DEFAULT_FC, DEFAULT_TFMX, DEFAULT_HIPPEL_COSO, DEFAULT_DAVID_WHITTAKER, DEFAULT_SONIC_ARRANGER,
  DEFAULT_SUNVOX_SYNTH_PATCH,
} from '@/types/instrument';
import { DEFAULT_SUNVOX_PATCH_URL, isSunVoxSongPlayer } from './sunvox/sunvoxPatchConfig';
import { HivelySynth } from './hively/HivelySynth';
import { SawteethSynth } from './sawteeth/SawteethSynth';
import { GTUltraSynth } from './gtultra/GTUltraSynth';
import { PAD_INSTRUMENT_BASE } from '../types/drumpad';
import { KlysSynth } from './klystrack/KlysSynth';
import { JamCrackerSynth } from './jamcracker/JamCrackerSynth';
import { MaxTraxSynth } from './maxtrax/MaxTraxSynth';
import { PreTrackerSynth } from './pretracker/PreTrackerSynth';
import { SoundMonSynth } from './soundmon/SoundMonSynth';
import { ActionamicsSynth } from './actionamics/ActionamicsSynth';
import { SunTronicSynth } from './suntronic/SunTronicSynth';
import { SidMonSynth } from './sidmon/SidMonSynth';
import { MusicLineSynth } from './musicline/MusicLineSynth';
import { DigMugSynth } from './digmug/DigMugSynth';
import { JxsSynth } from './jxs/JxsSynth';
import { ProTrekkrSynth } from './protrekkr/ProTrekkrSynth';
import { FCSynth } from './fc/FCSynth';
import { TFMXSynth } from './tfmx/TFMXSynth';
import { FredSynth } from './fred/FredSynth';
import { HippelCoSoSynth } from './hippelcoso/HippelCoSoSynth';
import { RobHubbardSynth } from './robhubbard/RobHubbardSynth';
import { HippelStSynth, hippelStInstrumentIndex } from './hippelst/HippelStSynth';
import { MedleySynth } from './medley/MedleySynth';
import { AProSysSynth } from './aprosys/AProSysSynth';
import { SynTrackerSynth } from './syntracker/SynTrackerSynth';
import { LMESynth } from './lme/LMESynth';
import { GlueMonSynth } from './gluemon/GlueMonSynth';
import { MajorTomSynth } from './majortom/MajorTomSynth';
import { SteveTurnerSynth } from './steveturner/SteveTurnerSynth';
import { StartrekkerAMSynth } from './startrekker-am/StartrekkerAMSynth';
import { SidMon1Synth } from './sidmon1/SidMon1Synth';
import { OctaMEDSynth } from './octamed/OctaMEDSynth';
import { DavidWhittakerSynth } from './davidwhittaker/DavidWhittakerSynth';
import { SonicArrangerSynth } from './sonic-arranger/SonicArrangerSynth';
import { DeltaMusic1Synth } from './deltamusic1/DeltaMusic1Synth';
import { DeltaMusic2Synth } from './deltamusic2/DeltaMusic2Synth';
import { InStereo1Synth } from './instereo1/InStereo1Synth';
import { InStereo2Synth } from './instereo2/InStereo2Synth';
import { SymphonieSynth } from './symphonie/SymphonieSynth';
import { SunVoxSynth } from './sunvox/SunVoxSynth';
import { FuturePlayerSynth } from './futureplayer/FuturePlayerSynth';
import { UADESynth } from './uade/UADESynth';
import { SuperColliderSynth } from './sc/SuperColliderSynth';
import { ES5503Synth } from './es5503/ES5503Synth';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { FurnaceDispatchSynth, FurnaceDispatchPlatform } from './furnace-dispatch';
import { moduleIns2Of } from './furnace-dispatch/ins2Uploads';
import { furnaceSlotOf } from './furnace-dispatch/fmInstrument';
import { BuzzmachineType } from './buzzmachines/BuzzmachineEngine';
import { VSTBridgeSynth } from './vstbridge/VSTBridgeSynth';
import { SYNTH_REGISTRY } from './vstbridge/synth-registry';
import { SynthRegistry } from './registry/SynthRegistry';
import { WaveSabreSynth } from './wavesabre/WaveSabreSynth';
import type { WaveSabreSynthType } from '@typedefs/wavesabreInstrument';
import { OidosSynth } from './oidos/OidosSynth';
import { TunefishSynth } from './tunefish/TunefishSynth';
import { SunVoxModularSynth } from './sunvox-modular/SunVoxModularSynth';
import { createIO808Instrument } from './io808/createIO808Instrument';
import { createTR909Instrument } from './tr909/createTR909Instrument';

// Sub-factory imports
import { getNormalizedVolume, instrumentOffsetDb } from './factories/volumeNormalization';
import {
  createToneJSSynth,
  createSynth as createToneJSBasicSynth,
} from './factories/ToneJSSynthFactory';
import {
  SYNTH_TO_DISPATCH,
  createBuzzmachine,
} from './factories/FurnaceChipSynthFactory';
import {
  createTB303,
  createWAM,
  createNamedWAM,
  createFormantSynth,
  createWobbleBass,
  createDrumKit,
  createDubSiren,
  createSpaceLaser,
  createV2,
  createSam,
  createPinkTrombone,
  createDECtalk,
  createSynare,
  createMdaEPiano,
  createMdaJX10,
  createMdaDX10,
  createBraids,
  createPlaits,
  createElements,
  createRings,
  createLace,
  createVibeHost,
  createTulle,
  createBass303,
  createDfdAcid,
  createMiniTone303,
  createAtek303,
  createChordism,
  createMonk,
  createFm1Dub,
  createDubplate,
  createKWasub,
  createLoafBreaker,
  createFm1Amb,
  createAmsynth,
  createRaffoSynth,
  createCalfMono,
  createSetBfree,
  createSynthV1,
  createTalNoizeMaker,
  createAeolus,
  createMonique,
  createVL1,
  createFluidSynth,
  createSfizz,
  createZynAddSubFX,
  createCZ101,
  createCEM3394,
  createSCSP,
  createVFX,
  createD50,
  createRdPiano,
  createMU2000,
  createBuzzGenerator,
  createBuzz3o3,
  createBuzz3o3DF,
  createModularSynth,
  createMAMEASC,
  createMAMEAstrocade,
  createMAMEC352,
  createMAMEES5503,
  createMAMEICS2115,
  createMAMEK054539,
  createMAMEMEA8000,
  createMAMERF5C400,
  createMAMESN76477,
  createMAMESNKWave,
  createMAMESP0250,
  createMAMETMS36XX,
  createMAMETMS5220,
  createMAMETR707,
  createMAMEUPD931,
  createMAMEUPD933,
  createMAMEVotrax,
  createMAMEYMF271,
  createMAMEYMOPQ,
  createMAMEVASynth,
  createMAMECMI,
  createMAMEFZPCM,
  createMAMEPS1SPU,
  createMAMEZSG2,
  createMAMEKS0164,
  createMAMESWP00,
  createMAMESWP20,
  createMAMERolandGP,
  createMAMES14001A,
  createMAMEVLM5030,
  createMAMEHC55516,
} from './factories/CommunitySynthFactory';

// Re-export standalone functions (preserves existing import paths)
export { getDefaultEffectParameters, createEffect, createEffectChain } from './factories/EffectFactory';
export { getDefaultFurnaceConfig } from './factories/FurnaceChipSynthFactory';

export class InstrumentFactory {
  /**
   * Create a synth instance based on InstrumentConfig.
   * Returns a Tone.ToneAudioNode for Tone.js synths, or a DevilboxSynth for native synths (e.g. WAM).
   */
  public static createInstrument(config: InstrumentConfig): Tone.ToneAudioNode | DevilboxSynth | null {
    // Try SynthRegistry first (new registry architecture)
    const registryDesc = SynthRegistry.get(config.synthType);
    if (registryDesc) {
      const instrument = registryDesc.create(config);
      // Furnace WASM synths take their offset through setVolumeOffset
      if (config.synthType.startsWith('Furnace')) {
        if (registryDesc.volumeOffsetDb && 'setVolumeOffset' in instrument) {
          (instrument as unknown as { setVolumeOffset: (offset: number) => void }).setVolumeOffset(registryDesc.volumeOffsetDb);
        }
      }
      // Every other registry synth starts at the level a live volume update sets (one source)
      else {
        applyInstrumentOutputLevel(instrument, config.synthType, config.volume);
      }
      return instrument;
    }

    let instrument: Tone.ToneAudioNode | DevilboxSynth;

    switch (config.synthType) {
      case 'Synth':
        instrument = createToneJSBasicSynth(config);
        break;

      case 'MonoSynth':
        instrument = createToneJSSynth({ ...config, synthType: "MonoSynth" })!;
        break;

      case 'DuoSynth':
        instrument = createToneJSSynth({ ...config, synthType: "DuoSynth" })!;
        break;

      case 'FMSynth':
        instrument = createToneJSSynth({ ...config, synthType: "FMSynth" })!;
        break;

      case 'ToneAM':
        instrument = createToneJSSynth({ ...config, synthType: "ToneAM" })!;
        break;

      case 'PluckSynth':
        instrument = createToneJSSynth({ ...config, synthType: "PluckSynth" })!;
        break;

      case 'MetalSynth':
        instrument = createToneJSSynth({ ...config, synthType: "MetalSynth" })!;
        break;

      case 'MembraneSynth':
        instrument = createToneJSSynth({ ...config, synthType: "MembraneSynth" })!;
        break;

      case 'NoiseSynth':
        instrument = createToneJSSynth({ ...config, synthType: "NoiseSynth" })!;
        break;

      case 'TB303':
        instrument = createTB303(config);
        break;

      // C64 SID: the song plays on C64SIDEngine. A SID import's decoded sound is a Furnace C64
      // config, so a key plays it standalone on the Furnace SID; a voice label without one stays silent.
      case 'C64SID': {
        if (!config.furnace) return null;
        const sidModel = (config.metadata as { sidModel?: string } | undefined)?.sidModel;
        return InstrumentFactory.createInstrument({ ...config, synthType: sidModel === '8580' ? 'FurnaceSID8580' : 'FurnaceSID6581' });
      }

      case 'Buzzmachine':
        instrument = createBuzzmachine(config);
        break;

      case 'Furnace':
      // All Furnace chips — unified under FurnaceDispatchSynth (native WASM dispatch)
      // FM chips
      case 'FurnaceOPN': case 'FurnaceOPM': case 'FurnaceOPL': case 'FurnaceOPLL':
      case 'FurnaceESFM': case 'FurnaceOPZ': case 'FurnaceOPNA': case 'FurnaceOPNB':
      case 'FurnaceOPL4': case 'FurnaceY8950': case 'FurnaceVRC7':
      case 'FurnaceOPN2203': case 'FurnaceOPNBB':
      // Non-FM chips
      case 'FurnaceNES': case 'FurnaceGB': case 'FurnaceSNES': case 'FurnacePCE':
      case 'FurnacePSG': case 'FurnaceVB': case 'FurnaceLynx': case 'FurnaceSWAN':
      case 'FurnaceVRC6': case 'FurnaceN163': case 'FurnaceFDS': case 'FurnaceMMC5':
      case 'FurnaceGBA': case 'FurnaceNDS': case 'FurnacePOKEMINI':
      case 'FurnaceC64': case 'FurnaceSID6581': case 'FurnaceSID8580':
      case 'FurnaceAY': case 'FurnaceAY8930': case 'FurnaceVIC': case 'FurnaceSAA':
      case 'FurnaceTED': case 'FurnaceVERA': case 'FurnaceSCC': case 'FurnaceTIA':
      case 'FurnaceAMIGA': case 'FurnacePET': case 'FurnacePCSPKR':
      case 'FurnaceZXBEEPER': case 'FurnacePOKEY': case 'FurnacePONG':
      case 'FurnacePV1000': case 'FurnaceDAVE': case 'FurnaceSU':
      case 'FurnacePOWERNOISE':
      case 'FurnaceSEGAPCM': case 'FurnaceQSOUND': case 'FurnaceES5506':
      case 'FurnaceRF5C68': case 'FurnaceC140': case 'FurnaceK007232':
      case 'FurnaceK053260': case 'FurnaceGA20': case 'FurnaceOKI':
      case 'FurnaceYMZ280B': case 'FurnaceX1_010': case 'FurnaceMSM6258':
      case 'FurnaceMSM5232': case 'FurnaceMULTIPCM': case 'FurnaceNAMCO':
      case 'FurnacePCMDAC': case 'FurnaceBUBBLE': case 'FurnaceSM8521':
      case 'FurnaceT6W28': case 'FurnaceSUPERVISION': case 'FurnaceUPD1771': case 'FurnaceSCVTONE': {
        const dispatchPlatform = SYNTH_TO_DISPATCH[config.synthType];
        if (dispatchPlatform !== undefined) {
          instrument = new FurnaceDispatchSynth(dispatchPlatform, { fromModule: moduleIns2Of(config) !== null });
          // Set the Furnace instrument index and upload encoded instrument
          const furnaceIndex = furnaceSlotOf(config);
          (instrument as FurnaceDispatchSynth).setFurnaceInstrumentIndex(furnaceIndex);
          if (config.furnace) {
            // Encode and upload instrument from config (converts to FINS format)
            // Track the promise so ensureInitialized() waits for the upload to complete
            console.log(`[InstrumentFactory] Queuing upload for instrument ${config.name}, furnaceIndex=${furnaceIndex}`);
            const uploadPromise = (instrument as FurnaceDispatchSynth).uploadInstrumentFromConfig(config.furnace as unknown as Record<string, unknown>, config.name).catch(err => {
              console.error(`[InstrumentFactory] Failed to upload instrument data for ${config.name}:`, err);
            });
            (instrument as FurnaceDispatchSynth).setInstrumentUploadPromise(uploadPromise as Promise<void>);
          }
        } else {
          console.warn(`[InstrumentFactory] No dispatch mapping for ${config.synthType}, falling back to dummy`);
          instrument = new FurnaceDispatchSynth(FurnaceDispatchPlatform.GENESIS);
        }
        break;
      }

      case 'Sampler': {
        // Check if this is a MOD/XM sample that needs period-based playback
        const hasMODMetadata = config.metadata?.modPlayback?.usePeriodPlayback;
        console.log(`[InstrumentFactory] Creating ${config.synthType} for instrument ${config.id}:`, {
          hasMODMetadata,
          metadataExists: !!config.metadata,
          modPlaybackExists: !!config.metadata?.modPlayback,
          usePeriodPlayback: config.metadata?.modPlayback?.usePeriodPlayback,
        });
        if (hasMODMetadata) {
          console.log('[InstrumentFactory] Using Player for MOD/XM period-based playback');
          instrument = createToneJSSynth({ ...config, synthType: "Player" })!; // Use Player for period-based playback
        } else {
          console.log('[InstrumentFactory] Using Sampler for regular sample playback');
          instrument = createToneJSSynth({ ...config, synthType: "Sampler" })!; // Use Sampler for regular samples
        }
        break;
      }

      case 'Player':
        instrument = createToneJSSynth({ ...config, synthType: "Player" })!;
        break;

      case 'Cinter4Synth': {
        // A Cinter instrument is a synth-generated sample voice (PCM rendered from
        // its 12 params by cinter4Instrument). When it carries generated PCM, play
        // it as a sample — period-based (Amiga Player) when it came from / targets a
        // MOD so it tracks the periodtable like any Cinter/ProTracker sample, else a
        // key-mapped Sampler. The playback-only .cinter4 case (no sample, WASM
        // replayer drives the song) falls back to a basic synth and is never
        // triggered directly (NativeEngineRouting suppresses notes).
        if (config.sample?.url) {
          const usePeriod = config.metadata?.modPlayback?.usePeriodPlayback;
          instrument = createToneJSSynth({ ...config, synthType: usePeriod ? 'Player' : 'Sampler' })!;
        } else {
          instrument = createToneJSBasicSynth(config);
        }
        break;
      }

      case 'GranularSynth':
        instrument = createToneJSSynth({ ...config, synthType: "GranularSynth" })!;
        break;

      // New synths
      case 'SuperSaw':
        instrument = createToneJSSynth({ ...config, synthType: "SuperSaw" })!;
        break;

      case 'PolySynth':
        instrument = createToneJSSynth({ ...config, synthType: "PolySynth" })!;
        break;

      case 'Organ':
        instrument = createToneJSSynth({ ...config, synthType: "Organ" })!;
        break;

      case 'DrumMachine':
        instrument = createToneJSSynth({ ...config, synthType: "DrumMachine" })!;
        break;

      case 'TR808':
        instrument = createIO808Instrument(config);
        break;

      case 'TR909':
        instrument = createTR909Instrument(config);
        break;

      case 'ChipSynth':
        instrument = createToneJSSynth({ ...config, synthType: "ChipSynth" })!;
        break;

      case 'PWMSynth':
        instrument = createToneJSSynth({ ...config, synthType: "PWMSynth" })!;
        break;

      case 'StringMachine':
        instrument = createToneJSSynth({ ...config, synthType: "StringMachine" })!;
        break;

      case 'FormantSynth':
        instrument = createFormantSynth(config);
        break;

      case 'WobbleBass':
        instrument = createWobbleBass(config);
        break;

      case 'DrumKit':
        instrument = createDrumKit(config);
        break;

      case 'DubSiren':
        instrument = createDubSiren(config);
        break;

      case 'SpaceLaser':
        instrument = createSpaceLaser(config);
        break;

      case 'V2':
      case 'V2Speech':
        instrument = createV2(config);
        break;

      case 'Sam':
        instrument = createSam(config);
        break;

      case 'PinkTrombone':
        instrument = createPinkTrombone(config);
        break;

      case 'DECtalk':
        instrument = createDECtalk(config);
        break;

      case 'Synare':
        instrument = createSynare(config);
        break;

      case 'WAMOBXd':
      case 'WAMSynth101':
      case 'WAMTinySynth':
      case 'WAMFaustFlute':
        instrument = createNamedWAM(config);
        break;

      case 'WAM':
        instrument = createWAM(config);
        break;

      // MDA Instrument Plugins
      case 'MdaEPiano':
        instrument = createMdaEPiano(config);
        break;
      case 'MdaJX10':
        instrument = createMdaJX10(config);
        break;
      case 'MdaDX10':
        instrument = createMdaDX10(config);
        break;
      case 'Chordism':
        instrument = createChordism(config);
        break;

      case 'Monk':
        instrument = createMonk(config);
        break;
      case 'Fm1Dub':
        instrument = createFm1Dub(config);
        break;
      case 'Dubplate':
        instrument = createDubplate(config);
        break;
      case 'KWasub':
        instrument = createKWasub(config);
        break;
      case 'LoafBreaker':
        instrument = createLoafBreaker(config);
        break;
      case 'Fm1Amb':
        instrument = createFm1Amb(config);
        break;
      case 'Braids':
        instrument = createBraids(config);
        break;

      case 'Plaits':
        instrument = createPlaits(config);
        break;


      case 'Elements':
        instrument = createElements(config);
        break;


      case 'Rings':
        instrument = createRings(config);
        break;
      case 'Lace':
        instrument = createLace(config);
        break;
      case 'VibeHost':
        instrument = createVibeHost(config);
        break;
      case 'Tulle':
        instrument = createTulle(config);
        break;
      case 'Bass303':
        instrument = createBass303(config);
        break;
      case 'DfdAcid':
        instrument = createDfdAcid(config);
        break;
      case 'MiniTone303':
        instrument = createMiniTone303(config);
        break;
      case 'Atek303':
        instrument = createAtek303(config);
        break;
      case 'Amsynth':
        instrument = createAmsynth(config);
        break;
      case 'RaffoSynth':
        instrument = createRaffoSynth(config);
        break;
      case 'CalfMono':
        instrument = createCalfMono(config);
        break;
      case 'SetBfree':
        instrument = createSetBfree(config);
        break;
      case 'SynthV1':
        instrument = createSynthV1(config);
        break;
      case 'TalNoizeMaker':
        instrument = createTalNoizeMaker(config);
        break;
      case 'Aeolus':
        instrument = createAeolus(config);
        break;
      case 'Monique':
        instrument = createMonique(config);
        break;
      case 'VL1':
        instrument = createVL1(config);
        break;
      case 'FluidSynth':
        instrument = createFluidSynth(config);
        break;
      case 'Sfizz':
        instrument = createSfizz(config);
        break;
      case 'ZynAddSubFX':
        instrument = createZynAddSubFX(config);
        break;

      case 'MAMEVFX':
      case 'VFX':
        instrument = createVFX(config);
        break;

      case 'D50':
        instrument = createD50(config);
        break;

      case 'MAMEDOC': {
        const docSynth = new ES5503Synth();
        docSynth.output.gain.value = Math.pow(10, ((config.volume ?? -12) + 11.93) / 20);
        instrument = docSynth;
        break;
      }

      case 'MAMERSA':
        instrument = createRdPiano(config);
        break;

      case 'MAMESWP30':
        instrument = createMU2000(config);
        break;

      case 'CZ101':
        instrument = createCZ101(config);
        break;

      case 'CEM3394':
        instrument = createCEM3394(config);
        break;

      case 'SCSP':
        instrument = createSCSP(config);
        break;

      // Buzzmachine Generators (WASM-emulated Buzz synths)
      // Non-303 Buzz synths: apply volume via output gain (setVolume is no-op for non-303)
      case 'BuzzDTMF':
        instrument = createBuzzGenerator(BuzzmachineType.CYANPHASE_DTMF, 'BuzzDTMF', config);
        break;
      case 'BuzzFreqBomb':
        instrument = createBuzzGenerator(BuzzmachineType.ELENZIL_FREQUENCYBOMB, 'BuzzFreqBomb', config);
        break;
      case 'BuzzKick':
        instrument = createBuzzGenerator(BuzzmachineType.FSM_KICK, 'BuzzKick', config);
        break;
      case 'BuzzKickXP':
        instrument = createBuzzGenerator(BuzzmachineType.FSM_KICKXP, 'BuzzKickXP', config);
        break;
      case 'BuzzNoise':
        instrument = createBuzzGenerator(BuzzmachineType.JESKOLA_NOISE, 'BuzzNoise', config);
        break;
      case 'BuzzTrilok':
        instrument = createBuzzGenerator(BuzzmachineType.JESKOLA_TRILOK, 'BuzzTrilok', config);
        break;
      case 'Buzz4FM2F':
        instrument = createBuzzGenerator(BuzzmachineType.MADBRAIN_4FM2F, 'Buzz4FM2F', config);
        break;
      case 'BuzzDynamite6':
        instrument = createBuzzGenerator(BuzzmachineType.MADBRAIN_DYNAMITE6, 'BuzzDynamite6', config);
        break;
      case 'BuzzM3':
        instrument = createBuzzGenerator(BuzzmachineType.MAKK_M3, 'BuzzM3', config);
        break;
      case 'Buzz3o3':
        instrument = createBuzz3o3(config);
        break;
      case 'Buzz3o3DF':
        instrument = createBuzz3o3DF(config);
        break;
      case 'BuzzM4':
        instrument = createBuzzGenerator(BuzzmachineType.MAKK_M4, 'BuzzM4', config);
        break;

      // MAME Hardware-Accurate Synths
      case 'MAMEASC':
        instrument = createMAMEASC(config);
        break;
      case 'MAMEAstrocade':
        instrument = createMAMEAstrocade(config);
        break;
      case 'MAMEC352':
        instrument = createMAMEC352(config);
        break;
      case 'MAMEES5503':
        instrument = createMAMEES5503(config);
        break;
      case 'MAMEICS2115':
        instrument = createMAMEICS2115(config);
        break;
      case 'MAMEK054539':
        instrument = createMAMEK054539(config);
        break;
      case 'MAMEMEA8000':
        instrument = createMAMEMEA8000(config);
        break;
      case 'MAMERF5C400':
        instrument = createMAMERF5C400(config);
        break;
      case 'MAMESN76477':
        instrument = createMAMESN76477(config);
        break;
      case 'MAMESNKWave':
        instrument = createMAMESNKWave(config);
        break;
      case 'MAMESP0250':
        instrument = createMAMESP0250(config);
        break;
      case 'MAMETMS36XX':
        instrument = createMAMETMS36XX(config);
        break;
      case 'MAMETMS5220':
        instrument = createMAMETMS5220(config);
        break;
      case 'MAMETR707':
        instrument = createMAMETR707(config);
        break;
      case 'MAMEUPD931':
        instrument = createMAMEUPD931(config);
        break;
      case 'MAMEUPD933':
        instrument = createMAMEUPD933(config);
        break;
      case 'MAMEVotrax':
        instrument = createMAMEVotrax(config);
        break;
      case 'MAMEYMF271':
        instrument = createMAMEYMF271(config);
        break;
      case 'MAMEYMOPQ':
        instrument = createMAMEYMOPQ(config);
        break;
      case 'MAMEVASynth':
        instrument = createMAMEVASynth(config);
        break;
      case 'MAMECMI':
        instrument = createMAMECMI(config);
        break;
      case 'MAMEFZPCM':
        instrument = createMAMEFZPCM(config);
        break;
      case 'MAMEPS1SPU':
        instrument = createMAMEPS1SPU(config);
        break;
      case 'MAMEZSG2':
        instrument = createMAMEZSG2(config);
        break;
      case 'MAMEKS0164':
        instrument = createMAMEKS0164(config);
        break;
      case 'MAMESWP00':
        instrument = createMAMESWP00(config);
        break;
      case 'MAMESWP20':
        instrument = createMAMESWP20(config);
        break;
      case 'MAMERolandGP':
        instrument = createMAMERolandGP(config);
        break;
      case 'MAMES14001A':
        instrument = createMAMES14001A(config);
        break;
      case 'MAMEVLM5030':
        instrument = createMAMEVLM5030(config);
        break;
      case 'MAMEHC55516':
        instrument = createMAMEHC55516(config);
        break;

      case 'ModularSynth':
        instrument = createModularSynth(config);
        break;

      case 'SunVoxModular': {
        const svmPatch = config.sunvoxModular || {
          modules: [], connections: [], polyphony: 1, viewMode: 'canvas' as const, backend: 'sunvox' as const,
        };
        const songData = config.sunvox?.isSong ? config.sunvox.patchData : null;
        const noteTarget = config.sunvox?.noteTargetModuleId;
        instrument = new SunVoxModularSynth(svmPatch, songData, noteTarget);
        break;
      }

      case 'ChiptuneModule':
        // ChiptuneModule requires module data - without it, fall back to basic synth
        // In a full implementation, this would use libopenmpt WASM
        console.log('[InstrumentFactory] ChiptuneModule - using fallback synth (requires module data)');
        instrument = createToneJSBasicSynth(config);
        break;

      case 'HivelySynth': {
        console.warn('[InstrumentFactory] Creating HivelySynth, hasHivelyConfig:', !!config.hively);
        const hvlSynth = new HivelySynth();
        if (config.hively && !hvlSynth.getEngine().hasLoadedTune()) {
          hvlSynth.setInstrument(config.hively).catch(err =>
            console.warn('[InstrumentFactory] HivelySynth.setInstrument failed:', err));
        } else if (config.hively) {
          // A tune is loaded: set the player up on the first note, not now.
          hvlSynth.setPendingInstrument(config.hively);
        }
        instrument = hvlSynth;
        break;
      }

      case 'SawteethSynth':
        // Keyboard preview voice for instrument config.id; the song plays on the whole-song engine.
        instrument = new SawteethSynth(config.id);
        break;

      case 'GTUltraSynth': {
        // GT Ultra shares a single WASM SID engine — the synth is a thin proxy
        const gtSynth = new GTUltraSynth();
        // No push here: the engine holds the instrument (the store pushes edits); a push per new voice wrote stale store copies over it.
        if (config.id > PAD_INSTRUMENT_BASE) gtSynth.setPad(config.id - PAD_INSTRUMENT_BASE);
        else gtSynth.setInstrumentIndex(config.id);
        // A standalone SID 303 compiles its four GT slots from gtUltra.sid303 (on demand: the engine module reads the stores).
        if (config.gtUltra?.sid303) void import('./gtultra/startGTUltraEngine').then((m) => m.ensureStandaloneSid303s());
        instrument = gtSynth;
        break;
      }

      case 'SF2Synth':
        // SF2 audio handled by SF2Engine (C64 memory-mapped SID) — no per-instrument synth
        return null;

      case 'KlysSynth':
        instrument = new KlysSynth(config.id);
        break;

      case 'JamCrackerSynth': {
        const jcSynth = new JamCrackerSynth();
        // Set 0-based instrument index from config id (which is 1-based)
        const jcInstrIdx = typeof config.id === 'number' ? config.id - 1 : 0;
        jcSynth.set('instrumentIndex', jcInstrIdx);
        instrument = jcSynth;
        break;
      }

      case 'MaxTraxSynth':
        instrument = new MaxTraxSynth();
        break;

      case 'PreTrackerSynth':
        instrument = new PreTrackerSynth();
        break;

      case 'FuturePlayerSynth': {
        const fpSynth = new FuturePlayerSynth();
        // Set raw binary instrument pointer from parser metadata
        const fpPtr = config.metadata?.fpInstrPtr;
        if (typeof fpPtr === 'number' && fpPtr > 0) {
          fpSynth.set('instrumentPtr', fpPtr);
        } else {
          fpSynth.setStandaloneConfig(config.futurePlayer ?? DEFAULT_FUTUREPLAYER);
        }
        instrument = fpSynth;
        break;
      }

      case 'SoundMonSynth': {
        const smSynth = new SoundMonSynth();
        smSynth.setSlot(config.id);
        if (config.soundMon) {
          smSynth.setInstrument(config.soundMon).catch(err =>
            console.error('[InstrumentFactory] SoundMon load failed:', err)
          );
        }
        instrument = smSynth;
        break;
      }

      case 'SunTronicSynth': {
        // Native SunTronic V1.3 wavetable voice (SunTronicVoiceRenderer). The
        // config carries the decoded synth record on config.sunTronic; the song
        // itself still plays through UADE (uadeEditableFileData / suppressNotes).
        instrument = new SunTronicSynth(config);
        break;
      }

      // SidMon2Synth (picker entry) is the same SidMon II voice; the whole-song Sd2Engine only
      // plays loaded .sd2 songs, so a standalone SidMon 2 instrument keys this per-note synth.
      case 'SidMon2Synth':
      case 'SidMonSynth': {
        const sidSynth = new SidMonSynth();
        sidSynth.setSongSlot(config.sidMon?.songSlot ?? 0);
        if (config.sidMon && !config.sidMon.songSlot) {
          sidSynth.setInstrument(config.sidMon).catch(err =>
            console.error('[InstrumentFactory] SidMon load failed:', err)
          );
        }
        instrument = sidSynth;
        break;
      }

      case 'MusicLineSynth': {
        const mlSynth = new MusicLineSynth();
        mlSynth.loadInstrument(config);
        instrument = mlSynth;
        break;
      }

      case 'DigMugSynth': {
        const dmSynth = new DigMugSynth();
        dmSynth.instrumentId = config.id ?? 0;
        // No song config (instrument created in an empty song): play the type's default voice
        dmSynth.setInstrument(config.digMug ?? DEFAULT_DIGMUG).catch(err =>
            console.error('[InstrumentFactory] DigMug load failed:', err)
          );
        instrument = dmSynth;
        break;
      }

      case 'JxsSynth':
      case 'JxsWasmSynth': // picker replayer type: the format's keyboard voice
        instrument = new JxsSynth(config.id);
        break;

      case 'ProTrekkrSynth':
        instrument = new ProTrekkrSynth(config.id, config.metadata?.protrekkr303Unit);
        break;

      case 'FutureComposerWasmSynth': // picker replayer type: the FC keyboard voice (the replayer has no note routine)
      case 'FCSynth': {
        const fcSynth = new FCSynth();
        // No song config (instrument created in an empty song): play the type's default voice
        fcSynth.setInstrument(config.fc ?? DEFAULT_FC).catch(err =>
            console.error('[InstrumentFactory] FC load failed:', err)
          );
        instrument = fcSynth;
        break;
      }

      case 'TFMXSynth': {
        const tfmxSynth = new TFMXSynth();
        // A TFMX Professional instrument is a macro of the module: its keys go to the module's own replayer
        const macroIdx = (config.metadata as { tfmxMacroIndex?: number } | undefined)?.tfmxMacroIndex;
        if (typeof macroIdx === 'number') tfmxSynth.setMacroIndex(macroIdx);
        const keySeq = config.metadata?.hippelKeySeq;
        if (typeof keySeq === 'number') tfmxSynth.setKeySeq(keySeq);
        // No song config (instrument created in an empty song): play the type's default voice
        tfmxSynth.setInstrument(config.tfmx ?? DEFAULT_TFMX).catch(err =>
            console.error('[InstrumentFactory] TFMX load failed:', err)
          );
        instrument = tfmxSynth;
        break;
      }

      case 'SymphonieSynth': {
        // A loaded song plays through SymphonieEngine (NativeEngineRouting); with no song loaded a key
        // plays this instrument from a one-note template song in the same engine.
        const symphSynth = new SymphonieSynth(config);
        instrument = symphSynth;
        break;
      }

      case 'SunVoxSynth': {
        if (isSunVoxSongPlayer(config.sunvox)) {
          // A whole .sunvox song played by its own sequencer (no graph to edit).
          const svSynth = new SunVoxSynth();
          svSynth.setSong(config.sunvox!.patchData!).catch((err: unknown) =>
            console.error('[InstrumentFactory] SunVox song load failed:', err)
          );
          instrument = svSynth;
          break;
        }
        // Editable instrument graph: saved bytes, a .sunsynth, a migrated
        // SunVoxModular patch, or (new instrument) the bundled default patch.
        instrument = new SunVoxModularSynth(
          config.sunvoxModular ?? DEFAULT_SUNVOX_SYNTH_PATCH,
          null,
          config.sunvox?.noteTargetModuleId,
          {
            instrumentId: config.id,
            patchData: config.sunvox?.patchData ?? null,
            isSong: config.sunvox?.isSong === true,
            defaultPatchUrl: config.sunvoxModular ? undefined : DEFAULT_SUNVOX_PATCH_URL,
          },
        );
        break;
      }

      case 'FredSynth': {
        const fredSynth = new FredSynth();
        if (config.fred) {
          fredSynth.setInstrument(config.fred).catch(err =>
            console.error('[InstrumentFactory] Fred load failed:', err)
          );
        }
        instrument = fredSynth;
        break;
      }

      case 'HippelCoSoSynth': {
        const hcSynth = new HippelCoSoSynth();
        // No song config (instrument created in an empty song): play the type's default voice
        hcSynth.setInstrument(config.hippelCoso ?? DEFAULT_HIPPEL_COSO).catch(err =>
            console.error('[InstrumentFactory] HippelCoSo load failed:', err)
          );
        instrument = hcSynth;
        break;
      }

      case 'SteveTurnerSynth': {
        const stSynth = new SteveTurnerSynth();
        // Set 0-based instrument index for note preview
        stSynth.setInstrumentIndex((config.id ?? 1) - 1);
        stSynth.setConfig(config.steveTurner ?? DEFAULT_STEVE_TURNER);
        instrument = stSynth;
        break;
      }

      case 'StartrekkerAMSynth': {
        const amSynth = new StartrekkerAMSynth();
        amSynth.setInstrumentNumber(config.id ?? 0);
        instrument = amSynth;
        break;
      }

      case 'RobHubbardSynth': {
        const rhSynth = new RobHubbardSynth();
        if (config.robHubbard) {
          rhSynth.setInstrument(config.robHubbard).catch(err =>
            console.error('[InstrumentFactory] RobHubbard load failed:', err)
          );
        }
        instrument = rhSynth;
        break;
      }

      case 'MedleySynth': {
        const mdlSynth = new MedleySynth();
        const num = (config.metadata as unknown as { medleyInstrument?: number } | undefined)?.medleyInstrument;
        mdlSynth.setInstrumentNumber(typeof num === 'number' ? num : config.id);
        mdlSynth.setInstrument().catch(err =>
          console.error('[InstrumentFactory] Medley keyboard voice load failed:', err)
        );
        instrument = mdlSynth;
        break;
      }
      case 'AProSysSynth':
      case 'SynTrackerSynth':
      case 'LMESynth':
      case 'GlueMonSynth':
      case 'MajorTomSynth': {
        const KeySynth = { AProSysSynth, SynTrackerSynth, LMESynth, GlueMonSynth, MajorTomSynth }[config.synthType];
        const keySynth = new KeySynth();
        keySynth.setInstrumentNumber(config.id);
        keySynth.setInstrument().catch(err =>
          console.error(`[InstrumentFactory] ${config.synthType} keyboard voice load failed:`, err)
        );
        instrument = keySynth;
        break;
      }
      case 'HippelStSynth': {
        const hstSynth = new HippelStSynth();
        hstSynth.setInstrumentIndex(hippelStInstrumentIndex(config));
        hstSynth.setInstrument(config.hippelSt).catch(err =>
          console.error('[InstrumentFactory] Hippel ST key player load failed:', err)
        );
        instrument = hstSynth;
        break;
      }

      case 'SidMon1Synth': {
        const sm1Synth = new SidMon1Synth();
        if (config.sidmon1) {
          sm1Synth.setInstrument(config.sidmon1).catch(err =>
            console.error('[InstrumentFactory] SidMon1 load failed:', err)
          );
        }
        instrument = sm1Synth;
        break;
      }

      case 'OctaMEDSynth': {
        const octaSynth = new OctaMEDSynth();
        if (config.octamed) {
          octaSynth.setInstrument(config.octamed).catch(err =>
            console.error('[InstrumentFactory] OctaMED load failed:', err)
          );
        }
        instrument = octaSynth;
        break;
      }

      case 'DavidWhittakerSynth':
      case 'DavidWhittakerWasmSynth': { // picker replayer type: the format's keyboard voice
        const dwSynth = new DavidWhittakerSynth();
        // No song config (instrument created in an empty song): play the type's default voice
        dwSynth.setInstrument(config.davidWhittaker ?? DEFAULT_DAVID_WHITTAKER).catch(err =>
            console.error('[InstrumentFactory] DavidWhittaker load failed:', err)
          );
        instrument = dwSynth;
        break;
      }

      case 'SonicArrangerSynth': {
        const saSynth = new SonicArrangerSynth();
        saSynth.instrumentId = config.id ?? 0;
        saSynth.setInstrumentNumber(config.id ?? 0);
        // No song config (instrument created in an empty song): play the type's default voice
        saSynth.setInstrument(config.sonicArranger ?? DEFAULT_SONIC_ARRANGER).catch(err =>
            console.error('[InstrumentFactory] SonicArranger load failed:', err)
          );
        instrument = saSynth;
        break;
      }

      case 'InStereo1Synth':
      case 'InStereo1WasmSynth': { // picker replayer type: the format's keyboard voice
        const is1Synth = new InStereo1Synth();
        is1Synth.instrumentId = config.id ?? 0;
        is1Synth.setInstrumentNumber(config.id ?? 0);
        instrument = is1Synth;
        break;
      }

      case 'InStereo2Synth': {
        const is2Synth = new InStereo2Synth();
        is2Synth.instrumentId = config.id ?? 0;
        is2Synth.setInstrumentNumber(config.inStereo2?.instrumentNumber ?? 0);
        instrument = is2Synth;
        break;
      }

      case 'DeltaMusic1Synth': {
        const dm1Synth = new DeltaMusic1Synth();
        dm1Synth.instrumentId = config.id ?? 0;
        dm1Synth.setInstrumentNumber(config.id ?? 0);
        instrument = dm1Synth;
        break;
      }

      case 'DeltaMusic2Synth': {
        const dm2Synth = new DeltaMusic2Synth();
        dm2Synth.instrumentId = config.id ?? 0;
        dm2Synth.setInstrumentNumber(config.id ?? 0);
        instrument = dm2Synth;
        break;
      }

      // Preset-bank instruments (nostalgicPlayerPresets): the format's keyboard voice, with the bank's
      // set_instrument_param() keys applied to the engine's keyboard copy of the song.
      case 'DeltaMusic1WasmSynth':
      case 'DeltaMusic2WasmSynth':
      case 'DigMugWasmSynth':
      case 'InStereo2WasmSynth':
      case 'SonicArrangerWasmSynth': {
        const Voice = {
          DeltaMusic1WasmSynth: DeltaMusic1Synth,
          DeltaMusic2WasmSynth: DeltaMusic2Synth,
          DigMugWasmSynth: DigMugSynth,
          InStereo2WasmSynth: InStereo2Synth,
          SonicArrangerWasmSynth: SonicArrangerSynth,
        }[config.synthType];
        const voice = new Voice();
        voice.setInstrumentNumber(config.id ?? 0);
        voice.instrumentId = config.id ?? 0;
        voice.setPresetParams(config.parameters);
        instrument = voice;
        break;
      }

      // Bank presets of formats whose keyboard voice reads the preset keys from the store itself.
      case 'ActionamicsWasmSynth':
        instrument = new ActionamicsSynth(config);
        break;
      case 'SoundMonWasmSynth': {
        const smVoice = new SoundMonSynth();
        smVoice.setSlot(config.id);
        instrument = smVoice;
        break;
      }

      case 'UADESynth':
      case 'UADEEditableSynth': {
        const uadeSynth = new UADESynth();
        if (config.uade) {
          // Fire-and-forget: load the file data into the UADE engine
          uadeSynth.setInstrument(config.uade).catch(err =>
            console.error('[InstrumentFactory] UADE load failed:', err)
          );
        }
        instrument = uadeSynth;
        break;
      }

      case 'SuperCollider': {
        const sc = config.superCollider ?? DEFAULT_SUPERCOLLIDER;
        const audioCtx = getDevilboxAudioContext();
        const scSynth = new SuperColliderSynth(sc, audioCtx);
        // Apply volume normalization via output GainNode
        (scSynth.output as GainNode).gain.value = Tone.dbToGain(getNormalizedVolume('SuperCollider', config.volume));
        instrument = scSynth;
        break;
      }

      // WaveSabre demoscene synths (Falcon, Slaughter)
      case 'WaveSabreSynth': {
        let wsType: WaveSabreSynthType;
        if (config.xrns?.synthType?.includes('adultery')) {
          wsType = 'adultery';
        } else if (config.xrns?.synthType?.includes('slaughter')) {
          wsType = 'slaughter';
        } else {
          wsType = 'falcon';
        }
        console.log(`[InstrumentFactory] Creating WaveSabreSynth: type=${wsType} id=${config.id} name=${config.name} hasChunk=${!!config.xrns?.parameterChunk}`);
        const wsSynth = new WaveSabreSynth(wsType);
        const wsVolDb = config.volume ?? -12;
        // Apply XRNS chunk (full preset state) if available - preferred over individual params
        let chunkApplied = false;
        if (config.xrns?.parameterChunk) {
          console.log(`[InstrumentFactory] Applying XRNS chunk to WaveSabre (${config.xrns.parameterChunk.length} chars)`);
          chunkApplied = wsSynth.setChunk(config.xrns.parameterChunk);
        }
        if (!chunkApplied && config.xrns?.parameters) {
          // Fall back to individual parameters if no chunk or chunk failed
          console.log(`[InstrumentFactory] Applying ${config.xrns.parameters.length} XRNS params to WaveSabre`);
          for (let i = 0; i < config.xrns.parameters.length; i++) {
            wsSynth.setParameter?.(i, config.xrns.parameters[i]);
          }
        }
        wsSynth.ensureInitialized().then(() => {
          console.log(`[InstrumentFactory] WaveSabre initialized, output=${!!wsSynth.output}`);
          if (wsSynth.output) {
            wsSynth.output.gain.value = Math.pow(10, wsVolDb / 20);
          }
        }).catch((err: unknown) => {
          console.error('[InstrumentFactory] WaveSabre init failed:', err);
        });
        instrument = wsSynth;
        break;
      }

      // Oidos demoscene synth
      case 'OidosSynth': {
        const oidosSynth = new OidosSynth();
        const oidosVolDb = config.volume ?? -12;
        // Apply XRNS parameters if available
        if (config.xrns?.parameters) {
          for (let i = 0; i < config.xrns.parameters.length; i++) {
            oidosSynth.setParameter?.(i, config.xrns.parameters[i]);
          }
        }
        oidosSynth.ensureInitialized().then(() => {
          if (oidosSynth.output) {
            oidosSynth.output.gain.value = Math.pow(10, oidosVolDb / 20);
          }
        }).catch((err: unknown) => {
          console.error('[InstrumentFactory] Oidos init failed:', err);
        });
        instrument = oidosSynth;
        break;
      }

      // Tunefish 4 demoscene synth
      case 'TunefishSynth': {
        const tunefishSynth = new TunefishSynth(config.tunefish);
        const tfVolDb = config.volume ?? -12;
        // Apply XRNS parameters if available
        if (config.xrns?.parameters) {
          tunefishSynth.setParameters(config.xrns.parameters);
        }
        tunefishSynth.ensureInitialized().then(() => {
          if (tunefishSynth.output) {
            tunefishSynth.output.gain.value = Math.pow(10, tfVolDb / 20);
          }
        }).catch((err: unknown) => {
          console.error('[InstrumentFactory] Tunefish init failed:', err);
        });
        instrument = tunefishSynth;
        break;
      }

      default: {
        // Check VSTBridge registry for dynamically registered synths
        const desc = SYNTH_REGISTRY.get(config.synthType);
        if (desc) {
          instrument = new VSTBridgeSynth(desc, config);
        } else {
          console.warn(`Unknown synth type: ${config.synthType}, defaulting to Synth`);
          instrument = createToneJSBasicSynth(config);
        }
      }
    }

    // Apply volume normalization for Furnace WASM synths
    // These route audio through native GainNodes (bypassing Tone.js gain),
    // so we use setVolumeOffset() to control the native gain
    if (config.synthType.startsWith('Furnace') && instrument) {
      const offset = instrumentOffsetDb(config.synthType);
      if (offset !== 0 && 'setVolumeOffset' in instrument) {
        (instrument as unknown as { setVolumeOffset: (offset: number) => void }).setVolumeOffset(offset);
      }
    }

    return instrument;
  }

  /**
   * Create effect chain from config (delegates to EffectFactory)
   */
  public static async createEffectChain(
    effects: EffectConfig[]
  ): Promise<(Tone.ToneAudioNode | DevilboxSynth)[]> {
    const { createEffectChain } = await import('./factories/EffectFactory');
    return createEffectChain(effects);
  }

  /**
   * Create single effect instance (delegates to EffectFactory)
   */
  public static async createEffect(
    config: EffectConfig
  ): Promise<Tone.ToneAudioNode | DevilboxSynth> {
    const { createEffect } = await import('./factories/EffectFactory');
    return createEffect(config);
  }

  /**
   * Connect instrument through effect chain to destination
   */
  public static connectWithEffects(
    instrument: Tone.ToneAudioNode,
    effects: Tone.ToneAudioNode[],
    destination: Tone.ToneAudioNode
  ): void {
    if (effects.length === 0) {
      instrument.connect(destination);
      return;
    }

    // Connect instrument to first effect
    instrument.connect(effects[0]);

    // Chain effects together
    for (let i = 0; i < effects.length - 1; i++) {
      effects[i].connect(effects[i + 1]);
    }

    // Connect last effect to destination
    effects[effects.length - 1].connect(destination);
  }

  /**
   * Dispose of instrument and effects
   */
  public static disposeInstrument(
    instrument: Tone.ToneAudioNode,
    effects: Tone.ToneAudioNode[]
  ): void {
    // Dispose effects
    effects.forEach((fx) => fx.dispose());

    // Dispose instrument
    instrument.dispose();
  }
}
