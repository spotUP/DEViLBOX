# Furnace in DEViLBOX

Furnace is a tracker for sound chips ("chiptune"), most from the 8-bit and 16-bit era: NES, SNES, Genesis, ES5506, VIC-20, arcade chips and many more. Its sound comes from emulation cores of the real chips.

DEViLBOX does not contain the Furnace program. It hosts Furnace's sound engine, compiled to WASM (the FurnaceDispatchWrapper in furnace-wasm), and gives it DEViLBOX's own tracker views. This page, and the other pages in this folder, are the original Furnace manual. Where the manual describes Furnace's own windows, read the notes below first.

## What is in DEViLBOX

- Load: .fur (Furnace) and .dmf (DefleMask; X-Tracker DMF files are told apart by their magic bytes) open in the Furnace view. Furnace's multiple subsongs are handled by a special loading path.
- New song: a Furnace template exists (templates/furnace.fur).
- Save: the Export dialog offers "Export Furnace Module" (.fur) and "Export Furnace Text". Which chips and settings survive the export for every song is unconfirmed.
- The Furnace view has a toolbar showing subsong name, speed, Hz, pattern length, position and channel count, an order matrix (Orders), and the pattern grid. The toolbar has the buttons "Insert Order" and "Delete Order". On SNES songs there is also "Memory Composition".
- Instruments use DEViLBOX's Furnace instrument editor (algorithm, feedback, sensitivities, envelope and so on), a wavetable editor and a Furnace sample editor.

## What is not available

Furnace's own windowing system, menu bar, song info, speed and subsong windows, effect list window and keyboard map are not part of DEViLBOX. Where those manual pages are kept in this folder, they are marked as to how much of them DEViLBOX exposes. Whether a given Furnace window has an equivalent in DEViLBOX is stated only where it was checked in the code; everything else is unconfirmed.

Links in the original manual to pages that are not in this folder (hex.md, troubleshooting.md, the 9-guides section) lead nowhere in DEViLBOX.

## Reading order

1. Concepts and terms (1-intro_concepts), then the glossary (1-intro_glossary).
2. The quick start guide (1-intro_quickstart): its steps assume Furnace's own program; each step is annotated for DEViLBOX.
3. The frequently asked questions (1-intro_faq).

## Hexadecimal

Furnace shows many values in hexadecimal. The Furnace view shows position as two hex digits, for example Pos: 0A/10.

## Original video tutorials

Two video tutorials made with Furnace itself exist ("How to Learn Chiptune Trackers" by Button Masher, and the "Furnace Tutorials" playlist by Spinning Square Waves). They show the Furnace program, not DEViLBOX, and may not match the current version.
