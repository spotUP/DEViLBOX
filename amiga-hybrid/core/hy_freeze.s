; Freeze at load, best-ever plan step 8. Included by hy_core.s.
;
; An instrument of kind 3 is a subtractive voice that the core renders into
; memory before the song: 16 bits, at the mix rate, one rendering every
; FREEZE_STEP semitones from its lowest to its highest note. A note plays the
; nearest rendering, resampled. Oscillators, unison, filter, drive, low
; frequency oscillator and the filter and pitch envelopes are in the rendering;
; volume, volume envelope, pan, sends, glide and all pattern commands stay
; live. Without memory the instrument plays live as a subtractive voice.
;
; The instrument entry holds the settings in fields a synth does not use:
in_freezelength equ     in_rate         ; byte: tenths of a second, 1 to 100
in_freezelow    equ     in_sample       ; bytes: lowest and highest note
in_freezehigh   equ     in_sample+1

FREEZE_STEP     equ     5               ; at most 2 semitones off; measured
FREEZE_BLOCKS   equ     5               ; blocks in a tenth of a second

; the memory: an entry per instrument, the renderings, room for the builder.
; A rendering: length of its loop in frames, the frames, one frame more for the
; interpolation. It always loops: the volume envelope ends the note.
                rsreset
fz_data         rs.l    1               ; address of the first, 0 = not frozen
fz_bytes        rs.l    1               ; from one rendering to the next
fz_end          rs.l    1               ; frames
fz_low          rs.b    1
fz_high         rs.b    1
fz_count        rs.b    1               ; renderings
fz_stereo       rs.b    1               ; 1 = a frame is left and right
fz_sizeof       rs.b    0

; the builder's room: a song of one instrument, and work memory to play it
FS_TRACK        equ     $40
FS_INSTRUMENT   equ     $44
FS_PATCH        equ     $5c
                rsreset
fb_song         rs.b    FS_PATCH+PATCH_SIZE
fb_waves        rs.l    1
fb_at           rs.l    1               ; rendering that is being made
fb_entry        rs.l    1
fb_instrument   rs.w    1               ; the next one to look at, from 0
fb_left         rs.w    1               ; renderings of this one, with fb_at
fb_blocks       rs.w    1               ; blocks of this rendering, 0 = none yet
fb_root         rs.w    1               ; its note
fb_work         rs.b    hs_voices+hv_sizeof
FREEZE_ROOM     rs.b    0

; a frozen voice has no filter and no oscillators
hv_root         equ     hv_type         ; note of its rendering
hv_sides        equ     hv_level2       ; 1 = a frame is left and right

; a0 song, a3 instrument entry -> d1.l renderings, d2.l bytes of each,
; d3.l frames, d4.l 1 = two sides. Uses a1
freeze_shape:
        moveq   #0,d3
        move.b  in_freezelength(a3),d3
        mulu.w  #FREEZE_BLOCKS,d3
        mulu.w  sh_block(a0),d3
        moveq   #0,d4
        btst    #FL_FOUR,sh_flags+1(a0)
        bne.s   .mono
        movea.l a0,a1
        adda.l  in_patch(a3),a1
        cmp.b   #2,ps_voices(a1)        ; as .unison in hy_mix_block decides
        bcs.s   .mono
        tst.b   ps_spread(a1)
        beq.s   .mono
        cmp.b   #WAVE_NOISE,ps_wave1(a1)
        bcc.s   .mono
        tst.b   ps_phasemod(a1)
        beq.s   .two
        btst    #SW_OSC2,pb_switches(a1)
        bne.s   .mono
.two    moveq   #1,d4
.mono   move.l  d3,d2
        add.l   d2,d2
        lsl.l   d4,d2
        addq.l  #8,d2                   ; loop length and the frame more
        moveq   #0,d1
        move.b  in_freezehigh(a3),d1
        sub.b   in_freezelow(a3),d1
        addq.w  #FREEZE_STEP/2,d1
        divu.w  #FREEZE_STEP,d1
        ext.l   d1
        addq.l  #1,d1
        rts

; a0 song -> d0 bytes of memory for the frozen instruments, 0 = there are none
hy_freeze_size:
        movem.l d2-d6/a2-a3,-(sp)
        moveq   #0,d5
        moveq   #0,d6
        move.b  sh_instruments(a0),d6
        move.l  d6,d0
        lsl.l   #4,d0                   ; the entries
        movea.l a0,a3
        adda.l  sh_insttable(a0),a3
.instrument
        cmp.b   #KIND_FROZEN-1,in_kind(a3)
        bne.s   .live
        bsr.w   freeze_shape
        mulu.l  d1,d2
        add.l   d2,d5
.live   lea     INST_SIZE(a3),a3
        subq.w  #1,d6
        bne.s   .instrument
        tst.l   d5
        beq.s   .none
        add.l   d5,d0
        add.l   #FREEZE_ROOM,d0
        bra.s   .exit
.none   moveq   #0,d0
.exit   movem.l (sp)+,d2-d6/a2-a3
        rts

; Makes one block of one rendering. a0 song, a1 memory of hy_freeze_size bytes
; (longword aligned), a2 the built wavetables or 0, d0 step: 0 first, then what
; the last call returned -> d0 next step, or 0: all is made. Needs no work
; memory of the song.
hy_freeze_build:
        movem.l d2-d7/a2-a6,-(sp)
        movea.l a0,a4
        movea.l a1,a6
        move.l  d0,d7
        bsr.s   hy_freeze_size
        tst.l   d0
        beq.w   .done
        lea     -FREEZE_ROOM(a6),a5
        adda.l  d0,a5
        tst.l   d7
        bne.s   .headed

; the entries
        move.l  a2,fb_waves(a5)
        clr.l   fb_instrument(a5)       ; and fb_left
        clr.w   fb_blocks(a5)
        movea.l a4,a3
        adda.l  sh_insttable(a4),a3
        moveq   #0,d6
        move.b  sh_instruments(a4),d6
        move.l  d6,d0
        lsl.l   #4,d0
        lea     (a6,d0.l),a2            ; the first rendering
        movea.l a6,a1
.entry  clr.l   (a1)
        cmp.b   #KIND_FROZEN-1,in_kind(a3)
        bne.s   .live
        move.l  a1,-(sp)
        movea.l a4,a0
        bsr.w   freeze_shape
        movea.l (sp)+,a1
        move.l  a2,fz_data(a1)
        move.l  d2,fz_bytes(a1)
        move.l  d3,fz_end(a1)
        move.w  in_freezelow(a3),fz_low(a1) ; and the highest
        move.b  d1,fz_count(a1)
        move.b  d4,fz_stereo(a1)
        mulu.l  d1,d2
        adda.l  d2,a2
.live   lea     fz_sizeof(a1),a1
        lea     INST_SIZE(a3),a3
        subq.w  #1,d6
        bne.s   .entry
.headed
        tst.w   fb_blocks(a5)
        bne.w   .render
        tst.w   fb_left(a5)
        bne.w   .rendering

; the next frozen instrument
.find   moveq   #0,d0
        move.w  fb_instrument(a5),d0
        moveq   #0,d1
        move.b  sh_instruments(a4),d1
        cmp.w   d1,d0
        bcc.w   .done
        addq.w  #1,fb_instrument(a5)
        move.l  d0,d1
        lsl.l   #4,d1
        lea     (a6,d1.l),a2
        move.l  fz_data(a2),d1
        beq.s   .find
        move.l  d1,fb_at(a5)
        move.l  a2,fb_entry(a5)
        moveq   #0,d1
        move.b  fz_count(a2),d1
        move.w  d1,fb_left(a5)
        move.b  fz_low(a2),d1
        move.w  d1,fb_root(a5)

; a song with this instrument only, live and at full level
        mulu.w  #INST_SIZE,d0
        movea.l a4,a3
        adda.l  sh_insttable(a4),a3
        adda.l  d0,a3
        movea.l a4,a0
        movea.l a5,a1
        moveq   #FS_TRACK/4-1,d0
.header move.l  (a0)+,(a1)+
        dbf     d0,.header
        moveq   #(FS_PATCH-FS_TRACK)/4-1,d0
.blank  clr.l   (a1)+
        dbf     d0,.blank
        movea.l a4,a0
        adda.l  in_patch(a3),a0
        moveq   #PATCH_SIZE/4-1,d0
.patch  move.l  (a0)+,(a1)+
        dbf     d0,.patch
        move.b  #1,sh_tracks(a5)
        move.b  #1,sh_instruments(a5)
        clr.w   sh_orders(a5)
        clr.b   sh_switches(a5)
        clr.l   sh_effects(a5)
        clr.l   sh_wavetables(a5)
        move.l  #FS_TRACK,sh_tracktable(a5)
        move.l  #FS_INSTRUMENT,sh_insttable(a5)
        btst    #FL_FOUR,sh_flags+1(a5)
        bne.s   .channel                ; the first of the four
        move.b  #128,FS_TRACK(a5)
.channel
        move.b  #KIND_SYNTH-1,FS_INSTRUMENT+in_kind(a5)
        move.l  #FS_PATCH,FS_INSTRUMENT+in_patch(a5)
        lea     FS_PATCH(a5),a0
        move.w  #$ff80,pb_volume(a0)    ; and the pan
        clr.l   pb_sends(a0)
        move.l  #$0000ff00,pb_attack(a0)

.rendering
        movea.l fb_entry(a5),a2
        movea.l a5,a0
        lea     fb_work(a5),a1
        bsr.w   hy_init
        lea     fb_work(a5),a0
        move.l  fb_waves(a5),hs_waves(a0)
        move.l  fb_at(a5),d0
        addq.l  #4,d0
        move.l  d0,hs_capture(a0)
        moveq   #11,d0                  ; full level of the bus, see control
        moveq   #(1<<SW_FILTER)|(1<<SW_DRIVE),d1
        and.b   FS_PATCH+pb_switches(a5),d1
        cmp.b   #1<<SW_FILTER,d1
        bne.s   .unity
        moveq   #13,d0
.unity  move.w  d0,hs_captureshift(a0)
        moveq   #0,d0
        move.b  fz_stereo(a2),d0
        move.w  d0,hs_capturesides(a0)
        moveq   #0,d0
        moveq   #1,d1
        move.w  fb_root(a5),d2
        bsr.w   hy_note_on
        move.l  fz_end(a2),d0
        divu.w  sh_block(a4),d0
        move.w  d0,fb_blocks(a5)

.render lea     fb_work(a5),a0
        bsr.w   hy_mix_block
        subq.w  #1,fb_blocks(a5)
        bne.s   .more
        movem.l a4-a6,-(sp)
        bsr.s   freeze_loop
        movem.l (sp)+,a4-a6
        movea.l fb_entry(a5),a2
        move.l  fz_bytes(a2),d0
        add.l   d0,fb_at(a5)
        move.w  fb_root(a5),d0
        addq.w  #FREEZE_STEP,d0
        moveq   #0,d1
        move.b  fz_high(a2),d1
        cmp.w   d1,d0
        bls.s   .root
        move.w  d1,d0
.root   move.w  d0,fb_root(a5)
        subq.w  #1,fb_left(a5)
.more   move.l  d7,d0
        addq.l  #1,d0
        bra.s   .exit
.done   moveq   #0,d0
.exit   movem.l (sp)+,d2-d7/a2-a6
        rts

; The rendering fb_at of room a5 is complete: finds its loop, blends the end of
; the loop into what comes before its start. Uses everything.
;
; The loop is about the last half. Its length is the one of the 2048 (or a
; quarter of the rendering) up to there with the most whole cycles of
; oscillator 1. The last quarter of the loop fades over to the same place one
; loop earlier. A plain fade of two sounds that do not match loses up to 3 dB in
; its middle; r says how well they match, and the level is
; 1 / sqrt(1 - 2 a b (1 - r)) with a + b = 1.
freeze_loop:
        movea.l fb_entry(a5),a2
        move.l  fz_end(a2),d7
        move.l  d7,d6
        lsr.l   #1,d6                   ; longest loop
        move.l  d7,d2
        lsr.l   #2,d2
        cmp.l   #2048,d2
        bls.s   .tries
        move.l  #2048,d2
.tries  move.l  fb_work+hs_voices+hv_step1(a5),d3
        move.l  d6,d1
        move.l  d6,d4
        mulu.l  d3,d4                   ; phase after the loop
        moveq   #-1,d5
.try    move.l  d4,d0
        bpl.s   .distance
        neg.l   d0
.distance
        cmp.l   d5,d0
        bcc.s   .worse
        move.l  d0,d5
        move.l  d1,d6
.worse  sub.l   d3,d4
        subq.l  #1,d1
        subq.l  #1,d2
        bne.s   .try                    ; d6 = the loop

        movea.l fb_at(a5),a0
        move.l  d6,(a0)+
        moveq   #0,d4
        move.b  fz_stereo(a2),d4
        move.l  d6,d5
        lsr.l   #2,d5                   ; d5 = frames of the fade
        movea.l d4,a3
        addq.l  #1,a3                   ; a3 = sides
        addq.l  #1,d4                   ; shift: bytes of a frame
        move.l  d7,d0
        lsl.l   d4,d0
        lea     (a0,d0.l),a4            ; end
        move.l  d5,d0
        lsl.l   d4,d0
        movea.l a4,a0
        suba.l  d0,a0                   ; a0 = start of the fade
        move.l  d6,d1
        lsl.l   d4,d1
        movea.l a0,a1
        suba.l  d1,a1                   ; a1 = one loop earlier

; r from up to 4096 words: 2 x sum of x y / (sum of x x + y y)
        lsr.l   #1,d0
        moveq   #12,d1
        move.l  d0,d2
        lsr.l   d1,d2
        or.w    #1,d2                   ; odd: both sides count
        divu.l  d2,d0
        add.l   d2,d2                   ; bytes from word to word
        movem.l d5/a0-a1,-(sp)
        moveq   #0,d6                   ; x y
        moveq   #0,d7                   ; x x + y y
        moveq   #10,d1
.match  move.w  (a0),d3
        move.w  (a1),d4
        asr.w   #2,d3
        asr.w   #2,d4
        move.w  d3,d5
        muls.w  d4,d5
        asr.l   d1,d5
        add.l   d5,d6
        muls.w  d3,d3
        asr.l   d1,d3
        add.l   d3,d7
        muls.w  d4,d4
        asr.l   d1,d4
        add.l   d4,d7
        adda.l  d2,a0
        adda.l  d2,a1
        subq.l  #1,d0
        bne.s   .match
        movem.l (sp)+,d2/a0-a1          ; d2 = frames of the fade
        moveq   #0,d5
        move.w  #32768,d5               ; 1 - r
        add.l   d6,d6
        ble.s   .matched
        cmp.l   d7,d6
        bcc.s   .same
.scale  cmp.l   #$10000,d7
        bcs.s   .scaled
        lsr.l   #1,d6
        lsr.l   #1,d7
        bra.s   .scale
.scaled moveq   #15,d1
        lsl.l   d1,d6
        divu.l  d7,d6
        sub.l   d6,d5
        bcc.s   .matched
.same   moveq   #0,d5
.matched

        move.l  #$80000000,d0
        divu.l  d2,d0
        movea.l d0,a2                   ; b per frame, 2^31 = 1
        moveq   #0,d7
        moveq   #15,d3
.fade   move.l  d7,d1
        clr.w   d1
        swap    d1                      ; b, 32768 = 1
        moveq   #0,d0
        move.w  #32768,d0
        sub.w   d1,d0                   ; a
        move.l  d0,d2
        mulu.w  d1,d2
        lsr.l   #7,d2
        lsr.l   #7,d2                   ; 2 a b
        mulu.w  d5,d2
        lsr.l   d3,d2                   ; u = 2 a b (1 - r), up to a half
        move.l  d2,d4                   ; 1 + u/2 + 3 u^2 / 8 + 5 u^3 / 16
        mulu.w  d2,d4
        lsr.l   d3,d4
        move.l  d4,d6
        mulu.w  d2,d6
        lsr.l   d3,d6
        mulu.w  #3,d4
        lsr.l   #3,d4
        mulu.w  #5,d6
        lsr.l   #4,d6
        lsr.l   #1,d2
        add.l   d4,d2
        add.l   d6,d2
        add.l   #32768,d2
        mulu.w  d2,d0
        lsr.l   d3,d0
        mulu.w  d2,d1
        lsr.l   d3,d1
        move.w  a3,d6
.side   move.w  (a0),d2
        ext.l   d2
        muls.l  d0,d2
        move.w  (a1)+,d4
        ext.l   d4
        muls.l  d1,d4
        add.l   d4,d2
        asr.l   d3,d2
        cmp.l   #32767,d2
        ble.s   .nothigh
        move.l  #32767,d2
.nothigh
        cmp.l   #-32768,d2
        bge.s   .notlow
        move.l  #-32768,d2
.notlow move.w  d2,(a0)+
        subq.w  #1,d6
        bne.s   .side
        add.l   a2,d7
        cmpa.l  a4,a0
        bne.w   .fade
        move.w  a3,d6
.guard  move.w  (a1)+,(a0)+             ; the first frame of the loop
        subq.w  #1,d6
        bne.s   .guard
        rts

; One slice of the voice from the mix bus into the rendering. The bus holds
; sample x 2^hs_captureshift. a6 work memory; uses d0-d3/a0-a1
freeze_capture:
        movea.l hs_mix(a6),a0
        movea.l hs_capture(a6),a1
        move.w  hs_captureshift(a6),d3
        move.w  hs_count(a6),d2
        moveq   #4,d1                   ; to the next frame of the bus
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   .frame
        tst.w   hs_capturesides(a6)
        bne.s   .two
        moveq   #8,d1
.frame  move.l  (a0),d0
        asr.l   d3,d0
        move.w  d0,(a1)+
        adda.l  d1,a0
        subq.w  #1,d2
        bne.s   .frame
        bra.s   .done
.two    add.w   d2,d2
        bra.s   .frame
.done   move.l  a1,hs_capture(a6)
        rts

; a0 work memory of the song, a1 the built memory or 0 -> d0 = 0. Comes after
; hy_init and before the first note.
hy_freeze_attach:
        move.l  a1,hs_frozen(a0)
        moveq   #0,d0
        rts

; hy_note_on: voice a1 plays the rendering nearest to its note. a0 work memory
frozen_note:
        movem.l d0-d3/a2,-(sp)
        moveq   #0,d0
        move.w  hv_instrument(a1),d0
        subq.w  #1,d0
        lsl.l   #4,d0
        movea.l hs_frozen(a0),a2
        adda.l  d0,a2
        moveq   #0,d0
        move.w  hv_note(a1),d0
        moveq   #0,d1
        move.b  fz_low(a2),d1
        moveq   #0,d2
        move.b  fz_high(a2),d2
        cmp.w   d2,d0
        bls.s   .nothigh
        move.w  d2,d0
.nothigh
        sub.w   d1,d0
        bcc.s   .notlow
        clr.w   d0
.notlow addq.w  #FREEZE_STEP/2,d0
        divu.w  #FREEZE_STEP,d0
        ext.l   d0
        move.w  d0,d3
        mulu.w  #FREEZE_STEP,d3
        add.w   d3,d1
        cmp.w   d2,d1
        bls.s   .root
        move.w  d2,d1
.root   move.w  d1,hv_root(a1)
        moveq   #0,d1
        move.b  fz_stereo(a2),d1
        move.w  d1,hv_sides(a1)
        move.l  fz_end(a2),hv_end(a1)
        mulu.l  fz_bytes(a2),d0
        add.l   fz_data(a2),d0
        movea.l d0,a2
        move.l  (a2)+,hv_loop(a1)
        move.l  a2,hv_sample(a1)
        movem.l (sp)+,d0-d3/a2
        rts

; Second half of control for a frozen voice: the pitch against its rendering.
; a2 voice, a4 tab_env, a5 its patch -> d0 = 1
frozen_control:
        move.w  hv_note(a2),d0
        sub.w   hv_root(a2),d0
        ext.l   d0
        lsl.l   #6,d0
        move.w  hv_slide(a2),d1
        add.w   hv_bend(a2),d1
        ext.l   d1
        add.l   d1,d0
        move.w  hv_glidefrom(a2),d2
        beq.s   .noglide
        moveq   #0,d1
        move.b  ps_glide(a5),d1
        lea     hv_glide(a2),a0
        bsr.w   fade
        move.w  d2,hv_glidenow(a2)
.noglide
        cmp.l   hv_pitch(a2),d0
        beq.s   .pitched
        move.l  d0,hv_pitch(a2)
        moveq   #6,d2
        bsr.w   pitch_step
        move.l  d0,hv_step(a2)
.pitched
        bra.w   settle                  ; hy_core.s: d0 = 1, and the steady key

; One slice of a frozen voice: into the bus when it has no send, else into
; hs_scratch (its right side into the second half of hs_sides).
; a2 voice, a6 work memory; keeps a2, a3 -> d0 0 = in the bus, 1 = hs_scratch,
; 2 = both sides
FROZEN_RIGHT    equ     hs_sides+SLICE*2-hs_scratch

; The order of the instructions lets the 68060 run them in pairs.
; The loops: sample + (next - sample) x fraction >> 16. The product may pass 32
; bits, but only its bits 16 to 31 count, and those are right.
frozen_voice:
        move.w  hs_count(a6),hs_todo(a6)
        lea     hv_gainl(a2),a5
        movea.l hs_mix(a6),a1
        tst.l   hs_sends(a6)
        beq.s   .run
        lea     hs_scratch(a6),a1

; one run, to the end of the slice or of the rendering, as for a sample voice
.run    move.l  hv_end(a2),d2
        sub.l   hv_pos(a2),d2
        bgt.s   .inside
        move.l  hv_loop(a2),d3
        sub.l   d3,hv_pos(a2)
        bra.s   .run
.inside moveq   #0,d3
        move.w  hs_todo(a6),d3
        move.l  hv_step(a2),d5
        move.l  d5,d4
        clr.w   d4
        swap    d4
        addq.l  #1,d4
        mulu.w  d3,d4
        cmp.l   d4,d2
        bge.s   .fits
        swap    d2
        clr.w   d2
        moveq   #0,d4
        move.w  hv_frac(a2),d4
        sub.l   d4,d2
        add.l   d5,d2
        subq.l  #1,d2
        divu.l  d5,d2
        cmp.l   d3,d2
        bcc.s   .fits
        move.l  d2,d3
.fits   sub.w   d3,hs_todo(a6)
        movea.l hv_sample(a2),a0
        move.l  hv_pos(a2),d0
        move.l  hv_frac(a2),d1
        move.l  d5,d6
        clr.w   d6
        swap    d6
        swap    d1                      ; fraction in the low words: the loops need no swap
        tst.l   hs_sends(a6)
        bne.w   .scratch
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   .mono
        lea     (a1,d3.l*8),a4
        tst.w   hv_sides(a2)
        bne.w   .stereo
        add.l   d3,ran_frozenDirect(a6)

; cost table: frozenDirect
.frozenDirect
        move.w  (a0,d0.l*2),d2
        move.l  d1,d7
        move.w  2(a0,d0.l*2),d3
        add.w   d5,d1
        addx.l  d6,d0
        ext.l   d2
        ext.l   d3
        sub.l   d2,d3
        muls.l  d7,d3
        swap    d3
        add.w   d2,d3
        move.w  d3,d2
        muls.w  (a5),d2
        muls.w  2(a5),d3
        add.l   d2,(a1)+
        add.l   d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .frozenDirect
        bra.w   .ran

.mono   lea     (a1,d3.l*4),a4
        add.l   d3,ran_frozenMono(a6)

; cost table: frozenMono
.frozenMono
        move.w  (a0,d0.l*2),d2
        move.l  d1,d7
        move.w  2(a0,d0.l*2),d3
        add.w   d5,d1
        addx.l  d6,d0
        ext.l   d2
        ext.l   d3
        sub.l   d2,d3
        muls.l  d7,d3
        swap    d3
        add.w   d2,d3
        muls.w  (a5),d3
        add.l   d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .frozenMono
        bra.w   .ran

.stereo add.l   d3,ran_frozenStereo(a6)

; cost table: frozenStereo
.frozenStereo
        move.w  (a0,d0.l*4),d2
        move.l  d1,d7
        move.w  4(a0,d0.l*4),d3
        ext.l   d2
        ext.l   d3
        move.w  2(a0,d0.l*4),d4
        sub.l   d2,d3
        muls.l  d7,d3
        swap    d3
        add.w   d2,d3
        move.w  6(a0,d0.l*4),d2
        muls.w  (a5),d3
        add.l   d3,(a1)+
        ext.l   d4
        ext.l   d2
        add.w   d5,d1
        addx.l  d6,d0
        sub.l   d4,d2
        muls.l  d7,d2
        swap    d2
        add.w   d4,d2
        muls.w  2(a5),d2
        add.l   d2,(a1)+
        cmpa.l  a4,a1
        bne.s   .frozenStereo
        bra.w   .ran

.scratch
        lea     (a1,d3.l*2),a4
        tst.w   hv_sides(a2)
        bne.s   .sides
        add.l   d3,ran_frozenScratch(a6)

; cost table: frozenScratch
.frozenScratch
        move.w  (a0,d0.l*2),d2
        move.l  d1,d7
        move.w  2(a0,d0.l*2),d3
        add.w   d5,d1
        addx.l  d6,d0
        ext.l   d2
        ext.l   d3
        sub.l   d2,d3
        muls.l  d7,d3
        swap    d3
        add.w   d2,d3
        move.w  d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .frozenScratch
        bra.s   .ran

.sides  add.l   d3,ran_frozenSides(a6)

; cost table: frozenSides
.frozenSides
        move.w  (a0,d0.l*4),d2
        move.l  d1,d7
        move.w  4(a0,d0.l*4),d3
        ext.l   d2
        ext.l   d3
        move.w  2(a0,d0.l*4),d4
        sub.l   d2,d3
        muls.l  d7,d3
        swap    d3
        add.w   d2,d3
        move.w  6(a0,d0.l*4),d2
        move.w  d3,(a1)+
        ext.l   d4
        ext.l   d2
        add.w   d5,d1
        addx.l  d6,d0
        sub.l   d4,d2
        muls.l  d7,d2
        swap    d2
        add.w   d4,d2
        move.w  d2,FROZEN_RIGHT-2(a1)
        cmpa.l  a4,a1
        bne.s   .frozenSides

.ran    swap    d1                      ; back to the high word, the low word as it was
        move.l  d0,hv_pos(a2)
        move.l  d1,hv_frac(a2)
        tst.w   hs_todo(a6)
        bne.w   .run
        moveq   #0,d0
        tst.l   hs_sends(a6)
        beq.s   .exit
        moveq   #1,d0
        add.w   hv_sides(a2),d0
.exit   rts
