# Fred Editor in DEViLBOX

FrEd (Fred Editor) v0.90 was an Amiga music editor that saved songs as relocatable music modules containing both the play routine and the song data. DEViLBOX loads these modules into its Fred Editor tracker view and plays them. You do not need to call the module's routines yourself.

## The module's jump table (format knowledge)

A Fred Editor music module starts with a jump table of four entries, each a 4 byte JMP instruction:

- Offset 0: Init. Start a tune. Put the tune number in register D0 and call it once.
- Offset 4: Play. Call it every vertical blank (50 times per second).
- Offset 8: Stop. Stops the tune. The play routine can still be called afterwards; it is then on standby until Init is called again.
- Offset 12: FadeOut. Starts fading out the tune.

The play routine does not save registers, so a program calling it should save and restore the registers it uses. The module must be loaded into chip memory at any address (it is relocatable).

## What this means in DEViLBOX

DEViLBOX does this work for you. Opening a module starts the replayer, the transport controls start and stop the tune, and the song is shown in the pattern grid. Calling the jump table from your own assembler code (the original instructions for programmers who wanted to use a module in a demo or game) is not part of DEViLBOX.
