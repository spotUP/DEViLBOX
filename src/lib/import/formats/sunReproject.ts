/**
 * sunReproject.ts — SunTronic V1.3 pool writeback + cross-position re-projection.
 *
 * SunTronic shares command-stream blocks across order positions. When the user
 * edits a note in the grid we must:
 *   1. Write it to the shared pool block. The grid shows the note the block stores (the typed note); the position's
 *      transpose is applied at play time only (layout playTranspose, docs/FORMAT_TYPED_NOTE_GRID.md).
 *   2. Re-project every grid cell that references the same pool block so all
 *      positions that reuse the block see the updated note.
 *
 * Out-of-range guard strategy: no-op with early return.
 * Rationale: the editor may call these before the pool is fully built (race on
 * first load); a silent no-op is safer than throwing and killing the render loop.
 */
import type { SunTronicNativeData } from './sunNativeData';
import type { Pattern } from '../../../types/tracker';
import { decodeSunGroup, patchSunGroup } from './sunGroupCodec';
import { noteToSunPitch, sunPitchToNote, nearestSunPitch } from './SunTronicV13';
import { isPitchedNote } from '@/lib/tracker/noteValue';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Write an edited note into the shared pool, changing only the note's own byte of
 * the group (patchSunGroup). A group that has no place for it drops its sunRaw and is
 * re-encoded from the cell on export.
 *
 * @param native      The SunTronicNativeData model to mutate.
 * @param blockIndex  Pool block index (same as `sunBlockIndex` on the cell).
 * @param rowInBlock  Row within the block (same as `sunRowInBlock` on the cell).
 * @param voice       Channel 0-3.
 * @param editedNote  The note the user typed.
 * @param position    The order position the edit was made at.
 */
export function applySunNoteEdit(
  native: SunTronicNativeData,
  blockIndex: number,
  rowInBlock: number,
  voice: number,
  editedNote: number,
  position: number,
): void {
  // Out-of-range guard — no-op on any bad index.
  if (
    blockIndex < 0 ||
    blockIndex >= native.blocks.length ||
    position < 0 ||
    position >= native.positions.length
  ) {
    return;
  }
  const block = native.blocks[blockIndex];
  if (rowInBlock < 0 || rowInBlock >= block.length) return;

  if (voice < 0 || voice > 3) return;

  // A note the table lacks goes to the nearest one below; only an empty or note-off cell writes a rest.
  const note = isPitchedNote(editedNote) || noteToSunPitch(editedNote) >= 0 ? sunPitchToNote(nearestSunPitch(editedNote)) : 0;

  const poolCell = block[rowInBlock];
  poolCell.note = note;
  poolCell.sunRaw = poolCell.sunRaw && patchSunGroup(poolCell.sunRaw, { note }, native.numSampled, native.widths);
}

/**
 * Rebuild every display cell in `patterns` from `native` (the pool's typed note). Keeps the flat grid in sync after any pool edit,
 * so editing a shared block shows in every position that reuses it.
 *
 * Cells without provenance (`sunBlockIndex` undefined or < 0) are skipped.
 * FX columns, instrument, volume, and provenance fields are left untouched.
 */
export function reprojectSunGrid(
  patterns: Pattern[],
  native: SunTronicNativeData,
): void {
  // Iterate PER VOICE across all patterns in grid-row order — this reconstructs
  // `voices[ch].cells` exactly (SunTronicParser slices that flat array into
  // pattern rows). walkV13Voice threads a running `curInstr` (the staged select)
  // across the whole voice; decodeSunGroup's note emission is GATED on it (a
  // pitch byte with no instrument ever staged fires no note-on in the player, so
  // the grid shows no note). To reproduce those gated notes, reproject must
  // thread the SAME curInstr — passing 0 per cell suppresses every bare
  // `[note,0x00]` melody group that reuses a previously-staged instrument.
  for (let ch = 0; ch < 4; ch++) {
    let curInstr = 0;
    for (const pattern of patterns) {
      const channel = pattern.channels[ch];
      if (!channel) continue;
      for (const cell of channel.rows) {
        const bi = cell.sunBlockIndex;
        const ri = cell.sunRowInBlock;
        const pos = cell.sunPosition;

        // Non-provenanced cells (padding / empty positions) still advance the
        // running select if they carry group bytes, so later provenanced cells
        // decode against the correct curInstr.
        const provenanced =
          bi !== undefined && bi >= 0 && ri !== undefined && pos !== undefined &&
          bi < native.blocks.length && pos < native.positions.length &&
          ri < native.blocks[bi].length;

        if (!provenanced) {
          curInstr = advanceCurInstr(cell.sunRaw, curInstr, native);
          continue;
        }

        const poolCell = native.blocks[bi!][ri!];

        // Faithful path: re-run the SAME decoder the display walk uses on the
        // pool cell's stored group bytes with the threaded curInstr: the pool is
        // decoded without a staged instrument, so its own note field reads 0 for a
        // bare note byte.
        const raw = poolCell.sunRaw;
        if (raw && raw.length > 0) {
          const decoded = decodeSunGroup(
            Uint8Array.from(raw),
            0,
            0,
            curInstr,
            native.numSampled,
            native.widths,
            raw.length,
          );
          cell.note = decoded.cell.note;
          curInstr = decoded.curInstr;
        } else {
          // Fallback for cells with no carrier bytes (an edit that cleared sunRaw).
          // Advance curInstr from the grid cell's original group bytes so later
          // cells stay in sync.
          cell.note = poolCell.note;
          curInstr = advanceCurInstr(cell.sunRaw, curInstr, native);
        }
      }
    }
  }
}

/** Advance the running select cursor by decoding a group's raw bytes. curInstr
 *  update is transpose-independent (selects map the same regardless of pitch), so
 *  transpose 0 is used. Returns curInstr unchanged when there are no bytes. */
function advanceCurInstr(
  raw: number[] | undefined,
  curInstr: number,
  native: SunTronicNativeData,
): number {
  if (!raw || raw.length === 0) return curInstr;
  return decodeSunGroup(
    Uint8Array.from(raw),
    0,
    0,
    curInstr,
    native.numSampled,
    native.widths,
    raw.length,
  ).curInstr;
}
