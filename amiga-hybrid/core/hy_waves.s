; hy_waves.s - Amiga hybrid player: phase modulation and morphing wavetables
; (best-ever plan step 7). Included by hy_core.s, same rules.
;
; A song holds a wavetable as frames of harmonic levels. hy_wave_build makes
; the waveforms from them before the song plays: for every frame one copy for
; 1, 2, 4, ... harmonics, so that no harmonic is above half the mix rate. The
; player reads the two frames beside the position and fades between them.
; All harmonics are sines that start together, so a fade between two waveforms
; is the same as a fade between their harmonic levels: only the frames of the
; song need memory, and the position is continuous.
;
; Wavetable block, at the longword 0x3C of the song header (0 = none):
;   +0 b number of wavetables, 1 to 8   +1 3 bytes zero
;   +4 per wavetable: +0 l offset of the levels in the song
;                     +4 b frames, 2 to 64
;                     +5 b harmonics as a power of two, 0 to 7
;                     +6 w zero
; Levels: one byte per harmonic, frame after frame. 255 is full, 16 less is
; half (6.02 dB), 0 is off. At most 2048 per wavetable. The builder brings
; every frame to the same peak, so only the levels inside a frame matter.
;
; Wave memory: 8 entries of WE_SIZE bytes, the frames, then room to work.

sh_wavetables   equ     $3c
WAVE_TABLES     equ     5               ; ps_wave1 of the first wavetable
WAVE_MOST       equ     8
WAVE_SINE_AT    equ     $19*4096        ; the sine in tab_waves
WAVE_PEAK       equ     8192

                rsreset
we_frames       rs.l    1               ; address of frame 0, 0 = no wavetable
we_stride       rs.l    1               ; bytes per frame
we_last         rs.w    1               ; frames - 1
we_harmonics    rs.w    1               ; as a power of two
we_pad          rs.l    1
WE_SIZE         rs.b    0
WAVE_HEAD       equ     WE_SIZE*WAVE_MOST
WAVE_LEVELS     equ     128*4           ; work room: levels, then half a cycle
WAVE_ROOM       equ     WAVE_LEVELS+512*4

; Copies: byte offset in a frame, then the length in words as a power of two.
; Every copy has its first word again behind the last, for the interpolation.
tab_copies:
        dc.w    0,132,264,524,784,1300,1816,2844,4896
tab_copylength:
        dc.b    6,6,7,7,8,8,9,10
; 32768 x 2^(-n / 16), 32767 at most
tab_level:
        dc.w    32767,31379,30048,28774,27554,26386,25268,24196
        dc.w    23170,22188,21247,20347,19484,18658,17867,17109

; ------------------------------------------------------------ before the song

; a0 song -> d0 bytes of wave memory, 0 = the song has no wavetables
hy_wave_size:
        move.l  d2,-(sp)
        moveq   #0,d0
        move.l  sh_wavetables(a0),d1
        beq.s   .exit
        lea     4(a0,d1.l),a1           ; the first description
        move.l  #WAVE_HEAD+WAVE_ROOM,d0
        moveq   #0,d2
        move.b  -4(a1),d2
.table  moveq   #0,d1
        move.b  5(a1),d1
        move.w  tab_copies+2(pc,d1.w*2),d1
        swap    d2
        clr.w   d2
        move.b  4(a1),d2
        mulu.w  d2,d1
        add.l   d1,d0
        clr.w   d2
        swap    d2
        addq.l  #8,a1
        subq.w  #1,d2
        bne.s   .table
.exit   move.l  (sp)+,d2
        rts

; Makes one frame. a0 song, a1 wave memory of hy_wave_size bytes (longword
; aligned), d0 step: 0 first, then what the last call returned -> d0 next step,
; or 0: all frames are made. Needs no work memory; the song must not play yet
; with these wavetables (hy_wave_attach comes after the last step).
hy_wave_build:
        movem.l d2-d7/a2-a6,-(sp)
        move.l  d0,d7
        move.l  sh_wavetables(a0),d1
        beq.w   .done
        lea     (a0,d1.l),a2
        tst.l   d7
        bne.s   .headed

; the entries
        movea.l a1,a3
        moveq   #WAVE_HEAD/4-1,d0
.clear  clr.l   (a3)+
        dbf     d0,.clear               ; a3 = the first frame
        movea.l a1,a4
        lea     4(a2),a5
        moveq   #0,d3
        move.b  (a2),d3
.entry  move.l  a3,we_frames(a4)
        moveq   #0,d0
        move.b  4(a5),d0
        moveq   #0,d1
        move.b  5(a5),d1
        move.w  d1,we_harmonics(a4)
        moveq   #0,d2
        move.w  tab_copies+2(pc,d1.w*2),d2
        move.l  d2,we_stride(a4)
        mulu.w  d0,d2
        adda.l  d2,a3
        subq.w  #1,d0
        move.w  d0,we_last(a4)
        lea     WE_SIZE(a4),a4
        addq.l  #8,a5
        subq.w  #1,d3
        bne.s   .entry
.headed

; which frame of which wavetable: a4 entry, a5 its description, d1 frame
        movea.l a1,a4
        lea     4(a2),a5
        moveq   #0,d3
        move.b  (a2),d3
        move.l  d7,d1
.find   moveq   #0,d2
        move.w  we_last(a4),d2
        cmp.l   d2,d1
        bls.s   .found
        sub.l   d2,d1
        subq.l  #1,d1
        lea     WE_SIZE(a4),a4
        addq.l  #8,a5
        subq.w  #1,d3
        bne.s   .find
        bra.w   .done                   ; no such step
.found  addq.l  #1,d7                   ; the next step, or 0 after the last
        cmp.l   d2,d1
        bne.s   .more
        cmp.w   #1,d3
        bne.s   .more
        moveq   #0,d7
.more
; the work room is behind the last frame
        movea.l a1,a3
        moveq   #0,d3
        move.b  (a2),d3
        subq.w  #1,d3
        lsl.w   #4,d3
        adda.w  d3,a3
        move.w  we_last(a3),d2
        addq.w  #1,d2
        move.l  we_stride(a3),d3
        mulu.w  d3,d2
        movea.l we_frames(a3),a6
        adda.l  d2,a6
        moveq   #0,d6
        move.w  we_harmonics(a4),d6
        move.l  d1,d2
        lsl.l   d6,d2
        add.l   (a5),d2
        lea     (a0,d2.l),a0            ; levels of this frame
        move.l  we_stride(a4),d2
        mulu.w  d2,d1
        movea.l we_frames(a4),a1
        adda.l  d1,a1
        bsr.s   wave_frame
        move.l  d7,d0
.exit   movem.l (sp)+,d2-d7/a2-a6
        rts
.done   moveq   #0,d0
        bra.s   .exit

; a0 work memory, a1 wave memory that hy_wave_build finished, or 0: there was
; not enough memory, and every wavetable sounds as a saw. After every hy_init,
; which forgets it. -> d0 = 0
hy_wave_attach:
        movem.l d1/a2,-(sp)
        movea.l hs_song(a0),a2
        move.l  sh_wavetables(a2),d0
        beq.s   .none
        move.l  a1,d0
.none   move.l  d0,hs_waves(a0)
        moveq   #0,d0
        movem.l (sp)+,d1/a2
        rts

; One frame. a0 levels, a1 frame, a6 work room, d6 harmonics as a power of two.
; Keeps d7; uses everything else
wave_frame:
        move.l  d7,-(sp)

; Levels to 15 bits, then all by one shift so that their sum has 18: a sum of
; sines of 14 bits then fits in a longword.
        moveq   #1,d5
        lsl.l   d6,d5                   ; harmonics
        lea     tab_level(pc),a2
        movea.l a6,a3
        move.l  d5,d4
        moveq   #0,d2                   ; sum
.level  moveq   #0,d0
        move.b  (a0)+,d0
        beq.s   .silent
        neg.w   d0
        add.w   #255,d0
        moveq   #15,d1
        and.w   d0,d1
        lsr.w   #4,d0
        move.w  (a2,d1.w*2),d1
        lsr.w   d0,d1
        moveq   #0,d0
        move.w  d1,d0
.silent move.l  d0,(a3)+
        add.l   d0,d2
        subq.l  #1,d4
        bne.s   .level
        bfffo   d2{0:32},d3
        moveq   #14,d4
        sub.w   d3,d4
        bpl.s   .shift
        moveq   #0,d4                   ; they have 15 bits already
.shift  movea.l a6,a3
        lsr.l   d4,d2
        bfffo   d2{0:32},d3
        moveq   #30,d2
        sub.l   d3,d2                   ; from the sum of sines to 15 bits
        bpl.s   .down
        moveq   #0,d2                   ; a silent frame
.down   move.l  d5,d3
.scale  move.l  (a3),d0
        lsr.l   d4,d0
        move.l  d0,(a3)+
        subq.l  #1,d3
        bne.s   .scale

; half a cycle of the longest copy; the other half is the same upside down
        lea     tab_copylength(pc),a2
        moveq   #0,d0
        move.b  (a2,d6.w),d0            ; its length as a power of two
        lea     WAVE_LEVELS(a6),a3
        moveq   #1,d3
        lsl.l   d0,d3
        lsr.l   #1,d3                   ; words in half a cycle
        lea     (a3,d3.l*4),a4
        movea.l a3,a5
.zero   clr.l   (a5)+
        clr.l   (a5)+
        clr.l   (a5)+
        clr.l   (a5)+
        cmpa.l  a4,a5
        bne.s   .zero

; stack: 0 harmonic from 1, 4 the next copy's harmonics, 8 number of the next
; copy, 12 shift to 15 bits, 16 frame, 20 length power, 24 harmonics, 28 peak
        lea     -32(sp),sp
        moveq   #1,d1
        move.l  d1,(sp)
        move.l  d1,4(sp)
        clr.l   8(sp)
        move.l  d2,12(sp)
        move.l  a1,16(sp)
        move.l  d0,20(sp)
        move.l  d5,24(sp)
        clr.l   28(sp)
        lea     tab_waves(pc),a2        ; the table lies near its label
        adda.l  #WAVE_SINE_AT,a2

.harmonic
        move.l  (sp),d5
        move.l  -4(a6,d5.l*4),d4
        beq.s   .added
        moveq   #11,d0
        sub.l   20(sp),d0
        lsl.l   d0,d5                   ; table words per sample
        move.l  #2047,d6
        moveq   #0,d2                   ; index of the even samples
        move.l  d5,d7                   ; and of the odd ones
        and.l   d6,d7
        add.l   d5,d5
        lea     WAVE_LEVELS(a6),a5
        move.l  d4,d3
        muls.w  (a2,d2.l*2),d3

; four samples a round
; cost table: waveBuild
.waveBuild
        add.l   d5,d2
        move.l  d4,d1
        and.l   d6,d2
        muls.w  (a2,d7.l*2),d1
        add.l   d5,d7
        add.l   d3,(a5)+
        and.l   d6,d7
        add.l   d1,(a5)+
        move.l  d4,d3
        muls.w  (a2,d2.l*2),d3
        add.l   d5,d2
        move.l  d4,d1
        and.l   d6,d2
        muls.w  (a2,d7.l*2),d1
        add.l   d5,d7
        add.l   d3,(a5)+
        and.l   d6,d7
        add.l   d1,(a5)+
        move.l  d4,d3
        muls.w  (a2,d2.l*2),d3
        cmpa.l  a4,a5
        bne.s   .waveBuild
.added
        move.l  (sp),d0
        cmp.l   4(sp),d0
        bne.s   .next

; 1, 2, 4, ... harmonics are in: that is a copy
        lsl.w   4+2(sp)
        move.l  8(sp),d1
        addq.l  #1,8(sp)
        lea     tab_copylength(pc),a5
        moveq   #0,d2
        move.b  (a5,d1.l),d2            ; length power
        movea.l 16(sp),a0
        lea     tab_copies(pc),a5
        adda.w  (a5,d1.l*2),a0          ; forwards from the start
        moveq   #2,d3
        lsl.l   d2,d3
        lea     (a0,d3.l),a1            ; backwards from the end
        move.l  20(sp),d1
        sub.l   d2,d1
        moveq   #4,d5
        lsl.l   d1,d5                   ; step in the sum
        movea.l d5,a5
        lsr.l   #2,d3                   ; samples
        clr.w   2(a1)
        addq.l  #2,a1
        move.l  12(sp),d1
        move.l  28(sp),d4
        lea     WAVE_LEVELS(a6),a3
.copy   move.l  (a3),d2
        adda.l  a5,a3
        asr.l   d1,d2
        move.w  d2,(a0)+
        neg.l   d2
        move.w  d2,-(a1)
        bpl.s   .positive
        neg.l   d2
.positive
        cmp.l   d4,d2
        bls.s   .lower
        move.l  d2,d4
.lower  subq.l  #1,d3
        bne.s   .copy
        clr.w   (a0)
        move.l  d4,28(sp)
.next   addq.l  #1,(sp)
        move.l  (sp),d0
        cmp.l   24(sp),d0
        bls.w   .harmonic

; all copies by one factor, so that the loudest sample of the frame is WAVE_PEAK
        move.l  28(sp),d1
        movea.l 16(sp),a1
        move.l  8(sp),d2                ; copies
        lea     32(sp),sp
        tst.l   d1
        beq.s   .exit
        move.l  #WAVE_PEAK<<15,d3
        divu.l  d1,d3
        lea     tab_copies(pc),a5
        move.w  (a5,d2.l*2),d2
        lea     (a1,d2.w),a4
        moveq   #15,d1
        move.l  #16384,d2
.peak   move.w  (a1),d0
        ext.l   d0
        muls.l  d3,d0
        add.l   d2,d0
        asr.l   d1,d0
        move.w  d0,(a1)+
        cmpa.l  a4,a1
        bne.s   .peak
.exit   move.l  (sp)+,d7
        rts

; ------------------------------------------------------ control, per slice

; Position of the wavetable at the end of this slice. a2 voice, a5 its patch
; moved by SYNTH_SHIFT, a4 tab_env, a6 work memory, d7 LFO; keeps d3-d7/a2-a6
; Position + envelope x amount + LFO x depth: 0 to 65535 is the whole table.
; The position is in frames, 15 bits behind the point.
waves_control:
        bsr.w   find_wave
        beq.s   .exit
        movem.l d3-d4,-(sp)
        move.w  we_last(a0),d4
        moveq   #0,d3
        move.b  ps_position-SYNTH_SHIFT(a5),d3
        move.w  d3,d0
        lsl.w   #8,d3
        move.b  d0,d3
        move.b  ps_posenv-SYNTH_SHIFT(a5),d0
        beq.s   .still
        ext.w   d0
        lea     hv_fenv(a2),a0
        muls.w  (a0),d0                 ; the level of the filter envelope
        asr.l   #6,d0
        add.l   d0,d3
        btst    #SW_FILTER,hv_patch+pb_switches(a2)
        bne.s   .still                  ; the filter moves it on
        lea     pb_fattack(a5),a1
        bsr.w   envelope
.still  moveq   #0,d0
        move.b  ps_poslfo-SYNTH_SHIFT(a5),d0
        muls.w  d7,d0
        asr.l   #8,d0
        add.l   d0,d3
        bpl.s   .notlow
        moveq   #0,d3
.notlow cmp.l   #65535,d3
        ble.s   .nothigh
        move.l  #65535,d3
.nothigh
        mulu.w  d4,d3
        lsr.l   #1,d3
        move.l  d3,hv_waveto(a2)
        movem.l (sp)+,d3-d4
.exit   rts

; a2 voice, a6 work memory -> a0 entry of its wavetable, ne; or eq: its wave is
; not a wavetable, or that one was not built. Uses d0
find_wave:
        moveq   #0,d0
        move.b  hv_patch+ps_wave1(a2),d0
        subq.w  #WAVE_TABLES,d0
        bmi.s   .none
        tst.l   hs_waves(a6)
        beq.s   .none
        lsl.w   #4,d0                   ; WE_SIZE
        movea.l hs_waves(a6),a0
        adda.w  d0,a0
        tst.l   we_frames(a0)
        rts
.none   moveq   #0,d0
        rts

; ------------------------------------------------------ sound, per slice

; A subtractive voice with a wavetable or phase modulation into the scratch
; block. a2 voice, a6 work memory -> ne: done; eq: neither, the loops of
; hy_mix_block play it. Keeps a2-a3/a5-a6; uses everything else
waves_voice:
        bsr.s   find_wave
        bne.s   .table
        tst.b   hv_patch+ps_phasemod(a2)
        beq.w   .ordinary
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        beq.w   .ordinary
        suba.l  a0,a0
.table  movem.l a2-a3/a5-a6,-(sp)
        movea.l a0,a3                   ; entry, 0 = an ordinary wave
        moveq   #0,d5
        move.w  hs_count(a6),d5
        moveq   #0,d4

; oscillator 2 bends the phase: a longword per sample, 2^32 = a cycle. At 255
; and full level that is 2 cycles to either side.
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        beq.s   .carrier
        move.b  hv_patch+ps_phasemod(a2),d4
        beq.s   .carrier
        add.l   d5,ran_waveModulator(a6)
        moveq   #12,d0
        lsl.l   d0,d4
        movea.l hv_table2(a2),a0
        move.l  hv_phase2(a2),d1
        move.l  hv_step2(a2),d6
        lea     hs_modulation(a6),a1
        lea     (a1,d5.l*4),a4
        moveq   #21,d7
        move.l  d1,d3
        lsr.l   d7,d3

; cost table: waveModulator
.waveModulator
        move.w  (a0,d3.l*2),d2
        add.l   d6,d1
        move.l  d1,d3
        ext.l   d2
        lsr.l   d7,d3
        muls.l  d4,d2
        move.l  d2,(a1)+
        cmpa.l  a4,a1
        bne.s   .waveModulator
        moveq   #1,d4
.carrier
        move.l  a3,d0
        beq.s   .bent
        bsr.w   wave_morph              ; d4 = 0: nothing bends the phase
        bra.w   .second

; an ordinary wave with a bent phase
.bent   movea.l hv_table1(a2),a0
        move.l  hv_phase1(a2),d0
        move.l  hv_step1(a2),d6
        lea     hs_modulation(a6),a3
        lea     hs_scratch(a6),a1
        lea     (a1,d5.l*2),a4
        moveq   #21,d7
        move.l  d0,d2
        add.l   (a3)+,d2
        cmp.b   #WAVE_PULSE,hv_patch+ps_wave1(a2)
        beq.s   .pulse
        add.l   d5,ran_wavePhase(a6)
        lsr.l   d7,d2
        add.l   d6,d0

; cost table: wavePhase
.wavePhase
        move.w  (a0,d2.l*2),d3
        move.l  d0,d2
        add.l   (a3)+,d2
        lsr.l   d7,d2
        move.w  d3,(a1)+
        add.l   d6,d0
        cmpa.l  a4,a1
        bne.s   .wavePhase
        bra.s   .second

.pulse  add.l   d5,ran_wavePhasePulse(a6)
        movea.l hv_width(a2),a5
        move.l  d2,d4
        add.l   a5,d4
        lsr.l   d7,d2
        lsr.l   d7,d4
        add.l   d6,d0

; cost table: wavePhasePulse
.wavePhasePulse
        move.w  (a0,d2.l*2),d3
        move.l  d0,d2
        add.l   (a3)+,d2
        sub.w   (a0,d4.l*2),d3
        move.l  d2,d4
        lsr.l   d7,d2
        add.l   a5,d4
        lsr.l   d7,d4
        add.l   d6,d0
        move.w  d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .wavePhasePulse

; oscillator 2 as a sound of its own
.second btst    #SW_OSC2,hv_patch+pb_switches(a2)
        beq.s   .phases
        move.w  hv_level2(a2),d4
        beq.s   .phases
        add.l   d5,ran_waveSecond(a6)
        movea.l hv_table2(a2),a0
        move.l  hv_phase2(a2),d1
        move.l  hv_step2(a2),d6
        lea     hs_scratch(a6),a1
        lea     (a1,d5.l*2),a4
        moveq   #21,d7
        move.l  d1,d3
        lsr.l   d7,d3

; cost table: waveSecond
.waveSecond
        move.w  (a0,d3.l*2),d2
        add.l   d6,d1
        move.l  d1,d3
        muls.w  d4,d2
        lsr.l   d7,d3
        asr.l   #7,d2
        add.w   d2,(a1)+
        cmpa.l  a4,a1
        bne.s   .waveSecond

; both phases at the end of the slice; without oscillator 2 its step is old
.phases move.l  hv_step1(a2),d0
        mulu.l  d5,d0
        add.l   d0,hv_phase1(a2)
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        beq.s   .one
        move.l  hv_step2(a2),d0
        mulu.l  d5,d0
        add.l   d0,hv_phase2(a2)
.one    movem.l (sp)+,a2-a3/a5-a6
        moveq   #1,d0
        rts
.ordinary
        moveq   #0,d0
        rts

; a2 voice, a3 entry of its wavetable, a6 work memory, d4 0 = the phase is not
; bent, d5 samples -> hs_scratch. Keeps d5/a2/a6; uses everything else
wave_morph:
        movem.l d5/a2/a6,-(sp)
        lea     -20(sp),sp              ; 0 position now, 4 end of the block,
                                        ; 8 frame 0, 12 stride, 16 d4
        move.l  d4,16(sp)

; the copy without harmonics above half the mix rate
        move.l  hv_step1(a2),d0
        movea.l d0,a5
        bfffo   d0{0:32},d1
        subq.w  #1,d1                   ; the step is below 2^31
        cmp.w   we_harmonics(a3),d1
        bls.s   .copy
        move.w  we_harmonics(a3),d1
.copy   moveq   #0,d2
        move.w  tab_copies(pc,d1.w*2),d2
        moveq   #16,d7
        move.b  tab_copylength(pc,d1.w),d1
        sub.b   d1,d7                   ; phase: word index, 16 bits behind it
        add.l   we_frames(a3),d2
        move.l  d2,8(sp)
        move.l  we_stride(a3),12(sp)

; The position goes to its new value in equal steps, whole units of 2^-15
; frames. What the division leaves over is made up in the next slice. A new
; note, or another wavetable, starts where it should be.
        moveq   #0,d1
        move.w  we_last(a3),d1
        moveq   #15,d2
        lsl.l   d2,d1
        move.l  hv_waveto(a2),d3
        move.l  hv_wavenow(a2),d2
        cmp.l   d1,d2
        blo.s   .goeson
        move.l  d3,d2
.goeson move.l  d2,(sp)
        suba.l  a3,a3
        sub.l   d2,d3
        beq.s   .steady
        divs.l  d5,d3
        movea.l d3,a3
.steady move.l  a3,d3
        muls.l  d5,d3
        add.l   d2,d3
        move.l  d3,hv_wavenow(a2)

        move.l  hv_phase1(a2),d0
        lea     hs_scratch(a6),a1
        lea     (a1,d5.l*2),a4
        move.l  a4,4(sp)
        move.l  d0,d2
        add.l   a5,d0
        tst.l   d4
        beq.s   .unbent
        add.l   d5,ran_waveMorphPhase(a6)
        lea     hs_modulation(a6),a6
        add.l   (a6)+,d2
        bra.s   .first
.unbent add.l   d5,ran_waveMorph(a6)
.first  lsr.l   d7,d2
        move.w  d2,d6
        swap    d2
        lsr.w   #1,d6

; a run: samples between the same two frames
.run    move.l  (sp),d3
        move.l  d3,d4
        moveq   #15,d5
        lsr.l   d5,d4                   ; frame
        mulu.w  12+2(sp),d4
        movea.l 8(sp),a0
        adda.l  d4,a0
        movea.l a0,a2
        adda.l  12(sp),a2
        and.l   #32767,d3
        move.l  d3,d1                   ; share of the second frame, 15 bits
        move.l  4(sp),d5
        sub.l   a1,d5
        lsr.l   #1,d5                   ; samples left
        move.l  a3,d4
        beq.s   .length
        bmi.s   .falls
        eor.w   #32767,d3               ; room above
.falls  tst.l   d4
        bpl.s   .away
        neg.l   d4
.away   divu.l  d4,d3
        addq.l  #1,d3
        cmp.l   d5,d3
        bhs.s   .length
        move.l  d3,d5
.length lea     (a1,d5.l*2),a4
        move.l  a3,d4
        muls.l  d5,d4
        add.l   d4,(sp)
        tst.l   16(sp)
        bne.s   .waveMorphPhase

; cost table: waveMorph
.waveMorph
        move.l  (a0,d2.w*2),d3
        move.l  (a2,d2.w*2),d4
        move.w  d3,d5
        sub.w   (a0,d2.w*2),d5
        muls.w  d6,d5
        add.l   d5,d5
        add.l   d5,d3
        move.w  d4,d5
        sub.w   (a2,d2.w*2),d5
        muls.w  d6,d5
        move.l  d0,d2
        add.l   a5,d0
        add.l   d5,d5
        add.l   d5,d4
        lsr.l   d7,d2
        sub.l   d3,d4
        move.w  d2,d6
        swap    d4
        swap    d2
        muls.w  d1,d4
        lsr.w   #1,d6
        add.w   a3,d1
        add.l   d4,d4
        add.l   d4,d3
        swap    d3
        move.w  d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .waveMorph
        cmpa.l  4(sp),a1
        bne.w   .run
        bra.s   .done

; cost table: waveMorphPhase
.waveMorphPhase
        move.l  (a0,d2.w*2),d3
        move.l  (a2,d2.w*2),d4
        move.w  d3,d5
        sub.w   (a0,d2.w*2),d5
        muls.w  d6,d5
        add.l   d5,d5
        add.l   d5,d3
        move.w  d4,d5
        sub.w   (a2,d2.w*2),d5
        muls.w  d6,d5
        move.l  d0,d2
        add.l   a5,d0
        add.l   (a6)+,d2
        add.l   d5,d5
        add.l   d5,d4
        lsr.l   d7,d2
        sub.l   d3,d4
        move.w  d2,d6
        swap    d4
        swap    d2
        muls.w  d1,d4
        lsr.w   #1,d6
        add.w   a3,d1
        add.l   d4,d4
        add.l   d4,d3
        swap    d3
        move.w  d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .waveMorphPhase
        cmpa.l  4(sp),a1
        bne.w   .run
.done   lea     20(sp),sp
        movem.l (sp)+,d5/a2/a6
        rts
