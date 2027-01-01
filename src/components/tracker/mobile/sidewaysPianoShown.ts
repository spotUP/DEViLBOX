/**
 * Whether the piano keys stand under the pattern of a phone held sideways.
 *
 * The keys are there while notes are entered or played by hand (`sidewaysKeys`). An open Dub Deck takes their
 * place: at 390 px of height the deck and the keys together left the deck one row of its moves. Closing the deck
 * brings the keys back, since nothing else about them changed.
 */
export function sidewaysPianoShown(at: { sidewaysKeys: boolean; dubOpen: boolean }): boolean {
  return at.sidewaysKeys && !at.dubOpen;
}
