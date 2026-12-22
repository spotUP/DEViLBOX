/**
 * Safety net: every store module must evaluate without throwing, and every
 * exported store hook must return a non-nullish initial state.
 *
 * This catches module-load crashes introduced by broken imports, circular
 * dependencies, or side-effects that assume a browser-only API.
 */

import { beforeAll, describe, it, expect } from 'vitest';
import { assertNoCrashOnImport } from './_harness';

const STORE_MODULES: Array<[name: string, load: () => Promise<Record<string, unknown>>]> = [
  ['useAIStore', () => import('../useAIStore')],
  ['useAudioStore', () => import('../useAudioStore')],
  ['useAuthStore', () => import('../useAuthStore')],
  ['useAutomationStore', () => import('../useAutomationStore')],
  ['useCheeseCutterStore', () => import('../useCheeseCutterStore')],
  ['useCollaborationStore', () => import('../useCollaborationStore')],
  ['useConfirmStore', () => import('../useConfirmStore')],
  ['useCursorStore', () => import('../useCursorStore')],
  ['useDJPlaylistStore', () => import('../useDJPlaylistStore')],
  ['useDJSetStore', () => import('../useDJSetStore')],
  ['useDJStore', () => import('../useDJStore')],
  ['useDrumPadStore', () => import('../useDrumPadStore')],
  ['useDubStore', () => import('../useDubStore')],
  ['useEditorStore', () => import('../useEditorStore')],
  ['useFormatStore', () => import('../useFormatStore')],
  ['useGTUltraStore', () => import('../useGTUltraStore')],
  ['useHistoryStore', () => import('../useHistoryStore')],
  ['useInstrumentStore', () => import('../useInstrumentStore')],
  ['useKeyboardStore', () => import('../useKeyboardStore')],
  ['useClipLauncherStore', () => import('../useClipLauncherStore')],
  ['useMIDIStore', () => import('../useMIDIStore')],
  ['useMixerStore', () => import('../useMixerStore')],
  ['useModlandContributionModal', () => import('../useModlandContributionModal')],
  ['useModlandResultStore', () => import('../useModlandResultStore')],
  ['useNotificationStore', () => import('../useNotificationStore')],
  ['useOscilloscopeStore', () => import('../useOscilloscopeStore')],
  ['usePatternMatchModal', () => import('../usePatternMatchModal')],
  ['usePresetStore', () => import('../usePresetStore')],
  ['useProjectStore', () => import('../useProjectStore')],
  ['useRegisterLaneStore', () => import('../useRegisterLaneStore')],
  ['useRomDialogStore', () => import('../useRomDialogStore')],
  ['useSamplePackStore', () => import('../useSamplePackStore')],
  ['useSettingsStore', () => import('../useSettingsStore')],
  ['useSF2Store', () => import('../useSF2Store')],
  ['useSpeechActivityStore', () => import('../useSpeechActivityStore')],
  ['useSynthErrorStore', () => import('../useSynthErrorStore')],
  ['useTabsStore', () => import('../useTabsStore')],
  ['useThemeStore', () => import('../useThemeStore')],
  ['useTourStore', () => import('../useTourStore')],
  ['useTrackerAnalysisStore', () => import('../useTrackerAnalysisStore')],
  ['useTrackerStore', () => import('../useTrackerStore')],
  ['useTransportStore', () => import('../useTransportStore')],
  ['useUIStore', () => import('../useUIStore')],
  ['useVisualizationStore', () => import('../useVisualizationStore')],
  ['useVocoderStore', () => import('../useVocoderStore')],
  ['useWasmPositionStore', () => import('../useWasmPositionStore')],
  ['useWorkbenchStore', () => import('../useWorkbenchStore')],
  ['useYouTubeStore', () => import('../useYouTubeStore')],
];

// Give each store test a generous budget — a few stores pull in Tone.js and
// heavy factories on import, which can push cold-start past the default 5 s.
// useAudioStore pulls in InstrumentFactory (50+ imports → Tone.js, WASM) and
// can take 40+ seconds on cold start.
const IMPORT_TIMEOUT_MS = 60000;

// The first import of the store graph pays the whole cold transform (Tone.js,
// InstrumentFactory, the WASM glue). Measured 110 s with the machine busy and
// the runner at nice 19, which made whichever store came first with that graph
// (useCollaborationStore, useDJSetStore) time out although nothing was wrong
// with it. The transform is paid once here, on its own budget, so the per-store
// budget below measures the store. A store that throws on import is ignored
// here and still fails in its own test.
const COLD_TRANSFORM_TIMEOUT_MS = 600000;

describe('Store safety net — import + init', () => {
  beforeAll(async () => {
    for (const [, load] of STORE_MODULES) {
      await load().catch(() => undefined);
    }
  }, COLD_TRANSFORM_TIMEOUT_MS);

  for (const [name, load] of STORE_MODULES) {
    it(
      `${name} imports cleanly and exposes a valid initial state`,
      async () => {
        await expect(assertNoCrashOnImport(load)).resolves.not.toThrow();
      },
      IMPORT_TIMEOUT_MS,
    );
  }
});
