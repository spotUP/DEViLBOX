/**
 * Mixer mute / solo -> the SID editors' own mute state.
 *
 * GoatTracker Ultra, SID Factory 2 and CheeseCutter keep their channel mutes
 * in their own stores, and only those stores drive the WASM (GT: chn[].mute
 * through gt_set_mute_mask; SF2 / CheeseCutter: their engine hooks subscribe
 * to channelMutes). The mixer - the tracker headers and the MCP mute / solo
 * tools - never wrote them, so mute and solo did nothing on a SID song
 * (2026-12-14: sid303-acid-test.sng RMS 0.080 with all three channels muted).
 * SID voices share one chip output, so a per-channel gain cannot mute them;
 * the editor store is the one place that can.
 */
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { useSF2Store } from '@/stores/useSF2Store';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';

/** Hand the mixer's audible mask (bit N set = channel N audible) to the SID editor that is open. */
export function forwardSidEditorMutes(editorMode: string, audibleMask: number): void {
  const muted = (i: number) => ((audibleMask >>> i) & 1) === 0;
  if (editorMode === 'goattracker') {
    useGTUltraStore.getState().setMutedMask(~audibleMask & 0xfff);
  } else if (editorMode === 'sidfactory2') {
    const cur = useSF2Store.getState().channelMutes;
    useSF2Store.setState({ channelMutes: cur.map((_, i) => muted(i)) });
  } else if (editorMode === 'cheesecutter') {
    const cur = useCheeseCutterStore.getState().channelMutes;
    useCheeseCutterStore.setState({ channelMutes: cur.map((_, i) => muted(i)) });
  }
}
