# Bxx in XM/IT/S3M songs with order markers: positions vs slots

Date: 2026-12-13. Ledger: OPENMPT-BXX-SLOT-VS-POSITION.

## Invariant

The editor's song positions are the module's order list with the "+++" skip (0xFFFE) and "---" end (0xFFFF)
markers dropped; its Bxx and its playback position count positions (importers remap Bxx slot->position,
`orderMarkers.ts`, OpenMPTConverter). The soundlib module and the libopenmpt worklet count order slots, markers
included. Every value crossing editor <-> module must go through one position<->slot map of the module's current
order list (identity once an order edit rewrote the list without markers).

## Measured (bookworm-skaven.it, 254 skips between orders)

- Before: Bxx typed as position 58 (the last position) was written into the module as slot 58; the saved file
  reloads as B54 (4 positions early). After: written as slot `positionToSlot(58)`, reloads as B58.
- Order edit after that cell edit (append a position, list compacts): before, the module kept the slot value and
  the save reloaded as B66; after, every pattern is rewritten from the store when the marker list is compacted,
  all 10 Bxx cells reload equal to the editor's.
- Playback: the worklet reports and seeks slots; the editor took them as positions (row highlight and seek/loop
  start off by the skips before them). Now mapped in LibopenmptEngine (pos messages, seekTo, loopStartOrder).

## Fix (one map, in OpenMPTEditBridge)

- `_positionSlots` (module slots holding a pattern + slot count) read in scanModule at load and in shapeModule
  (null after an order rewrite). Exported `positionToSlot` / `slotToPosition`.
- writeCell converts a folded Bxx (effTyp 0x0B) to a slot, clamped to 0xFF. Covers syncCellEdit, syncFullPattern,
  stale-pattern writes, buildModule (built XM: no markers, identity).
- shapeModule: rewriting a marker list marks every pattern stale, so module Bxx cells counting slots are replaced by
  the store's position-numbered cells.
- LibopenmptEngine: `_orders` set per startWithCoordinator when the bridge owns the tune (null for DJ decks):
  `pos` order -> position, seekTo position -> slot, loopStartOrder -> slot. Transport `seek` events keep slots
  (isolation worklets play the same module).

## Checked, unchanged

- Dxx counts rows, no order reference; no other XM-numbered effect references orders.
- Siblings: every OpenMPT-backed format writes cells through the same writeCell; ITParser/S3MParser use
  readOrderList (cut at first end): positions before the end map to the same slots. XM/MOD have no markers (map null).
- OpenMPTExporter (store rebuild path) writes the positions as the order list: slot = position.

Test: `src/lib/export/__tests__/orderMarkersBxx.test.ts` (2 tests; each fails before, passes after).
