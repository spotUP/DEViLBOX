# Interface (adapted for DEViLBOX)

The original Furnace manual describes the interface of the Furnace program: a docking workspace of windows (orders, pattern view, instrument editor and so on) with a menu bar. DEViLBOX does not copy that workspace. It plays and edits Furnace songs (.fur) inside its own tracker, using the DEViLBOX toolbar, pattern grid and instrument panels. The Furnace view (src/components/furnace/FurnaceView.tsx) adds a toolbar line (Subsong, Spd, Hz, Len, Pos, CH) and an "Order Matrix" panel.

## Pages in this section

- UI components: not available as described (Furnace dock windows and color pickers); see that page for what carries over.
- Keyboard shortcuts: Furnace shortcuts are not all available; see that page.
- Menu bar: not available; DEViLBOX has its own toolbar and menus.
- Orders: available as the Order Matrix.
- Play/edit controls: partly available in the DEViLBOX toolbar.
- Song information: partly available (Module Info dialog).
- Subsongs: available as a Subsong drop-down.
- Speed: values shown in the Furnace toolbar line.
- Effect list window: not available.

## Windows listed in the original index that DEViLBOX does not have

The original index also links to instrument/wavetable/sample list, song comments, channels, chip manager, pattern manager, mixer, compatibility flags, oscilloscopes, tuner, spectrum, clock, grooves, log viewer, register view, statistics, piano/input pad, reference music player, multi-ins setup, backup management and settings. These are Furnace windows. They were not confirmed in DEViLBOX under the same names, so treat them as not available unless a DEViLBOX page says otherwise. The one exception found in code is "Memory Composition", shown as a button for SNES songs in the Furnace view.
