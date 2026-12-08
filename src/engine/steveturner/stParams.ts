import type { SteveTurnerConfig } from '@/types/instrument/exotic';

/** SteveTurnerConfig property names to the WASM ST_PARAM_* ids (player_set_instrument_param). */
export const ST_PARAM_IDS: Record<keyof SteveTurnerConfig, number> = {
  priority: 0, sampleIdx: 1, initDelay: 2,
  env1Duration: 3, env1Delta: 4, env2Duration: 5, env2Delta: 6,
  pitchShift: 7, oscCount: 8, oscDelta: 9, oscLoop: 10,
  decayDelta: 11, numVibrato: 12, vibratoDelay: 13,
  vibratoSpeed: 14, vibratoMaxDepth: 15, chain: 16,
};

/** Shipped module that holds the keyboard voice of a standalone Steve Turner instrument (its slot 0). */
export const ST_TEMPLATE_URL = '/data/songs/steve-turner/paradroid90.jpo';
