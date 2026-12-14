---
date: 2026-12-14
topic: Amiga editor reference-shot round (owner-driven)
status: open
---

# Amiga editors missing reference shots (2026-12-14)

Source of the list: DEViLBOX Amiga instrument editors in
src/components/instruments/controls/ crossed against
thoughts/shared/design/editor-palettes/shots and amiga-hardcore/shots,
and against the 45 programs on Amiga_Roots_Music_Tools_Beta_2.hdf (rig/kebab.txt).

## On the HDF, thin coverage (one screen or no main/pattern screen)

| Program on HDF | DEViLBOX editor | Have | Need |
|---|---|---|---|
| DigitalMugician | DigMug | DONE 2026-12-14: 5 owner shots DigitalMugician-{songmenu,pattern,wave,sample,playing}.png | done |
| InStereo | InStereo2 | DONE 2026-12-14: 3 owner shots InStereo-{sequencer,pattern,sample}.png | done |
| AegisSonix | Sonix | instrument-1 + owner | score/main screen, synth instrument | PARTLY DONE: score + synth filed; sample instrument view still missing (owner could not find how to switch instruments).
| SidMon (1) | SidMon1 | DONE 2026-12-14: 4 owner shots SidMon1-{song,pattern,instrument,sample}.png | done |
| MED | OctaMED | DONE 2026-12-14: MED-main.png (owner shot 02.33.42, main editor); MED-playing.png (02.39.52); med.png, octamed.jpg | none: MED 2.13 has no sample editor (owner) | DONE |
| MedleySoundEditor | Medley | 2 shots | none: text UI, skipped by owner 2026-12-14 | ROUND ENDED |

## Not on the HDF (no rig source yet)

AHX (ahx.jpg only; agent a72d772f uses web ahx_02.gif), HivelyTracker (1 jpg),
PreTracker (owner shots exist), Sawteeth (1), Symphonie Pro (1 jpg),
JayTrax (none), Cinter 4 (none), MaxTrax / Music-X (none).

## Procedure

Rig boots the HDF to Workbench only, window titled
"DEViLBOX session: Amiga editor screenshot round". Owner starts each program and
says when the screen is right; only then capture. Never navigate menus by agent.
Failed shots stay (faulty/).
