; hy_core.s - Amiga hybrid player, the core
;
; One position-independent binary: all assembly, integer only, 68020
; instructions, no hardware register, no operating system call.
; Plan: thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md
; Built so far: steps 1 and 3 to 9 (sample voice and subtractive voice with all
; their variants, acid voice, song layer, sends, two delays, reverb, chorus,
; soft limit, 14-bit split plain or through the correction table, four 8-bit
; channels, public state).
;
; Every entry keeps d2-d7/a2-a6. The song must have passed the validator
; (hy_validate.c): the core does not check it again.
; No entry may be called while hy_mix_block runs on the same work memory.
; The tables come from tools/amiga-hybrid-tables.py.
;
;   vasmm68k_mot -m68020 -no-opt -Fbin -o hy_core.bin hy_core.s

SLICE           equ     32              ; most samples between control updates
MASTER_UNITY    equ     256

ENV_FULL        equ     255*$808080     ; the high word is 32767
NO_PITCH        equ     $7fffffff
NOTES           equ     96
SYNTH_BASE      equ     49              ; C-4
SYNTH_HZ        equ     33488           ; 261.63 Hz x 128

; song header, plan section 8.1
sh_flags        equ     $06             ; see FL_*
sh_period       equ     $08
sh_block        equ     $0a
sh_extras       equ     $0d             ; extra commands per cell, 0 in format version 1
sh_tracks       equ     $10
sh_instruments  equ     $11
sh_orders       equ     $14
sh_restart      equ     $16
sh_speed        equ     $18
sh_switches     equ     $19             ; effects that exist, see EF_*
sh_tempo        equ     $1a
sh_tracktable   equ     $20
sh_ordertable   equ     $24
sh_patterntable equ     $28
sh_insttable    equ     $2c
sh_effects      equ     $30

; pattern entry, plan section 8.4, and one cell of a pattern
pt_data         equ     0
pt_rows         equ     4
PATTERN_SIZE    equ     8
ce_note         equ     0
ce_instrument   equ     1
ce_volume       equ     2
ce_command      equ     3
ce_param        equ     4
CELL_SIZE       equ     6               ; and sh_extras times one more command: command, 0, two parameters
EXTRA_SIZE      equ     4
CELL_NOTEOFF    equ     97

; the commands the cell itself has to know, plan section 10
CMD_SLIDETO     equ     $03
CMD_DELAY       equ     $09
CMD_ACID        equ     $12
CMD_PERIODTO    equ     $15             ; the ProTracker commands, $13 to $1a
CMD_PERIODTOVOL equ     $18
CMD_LAST        equ     $1b

; effect block, plan section 9.5
EFFECT_PARAMS   equ     $80             ; number of its first parameter
EFFECT_SIZE     equ     32
ef_delay1       equ     0               ; time left and right, feedback
ef_delay2       equ     4
ef_reverb       equ     8               ; size, decay, damping
ef_chorus       equ     12              ; rate, depth, base delay
ef_master       equ     16
ef_knee         equ     17

; bits of sh_flags
FL_FOUR         equ     0               ; four 8-bit channels, not 14-bit stereo
FL_CORRECTED    equ     1               ; 14-bit through tab_correction
FL_PERIODS      equ     2               ; every note starts on ProTracker's period
PERIOD_TOP      equ     113             ; ProTracker's slides stop there
PERIOD_BOTTOM   equ     856
PERIOD_NOTE     equ     37              ; note of the first period in tab_period
PERIOD_NOTES    equ     36
PERIOD_OCTAVE   equ     468             ; first period in tab_periodpitch

; bits of sh_switches; the first four are also the order of the send bytes
EF_DELAY1       equ     0
EF_DELAY2       equ     1
EF_REVERB       equ     2
EF_CHORUS       equ     3
EF_LIMIT        equ     4
SENDS           equ     4

; memory of the effects. An effect that is off has none.
DELAY_WORDS     equ     32768           ; one side
DELAY_UNIT      equ     128             ; samples per step of a time byte
DELAY_BYTES     equ     DELAY_WORDS*2*2
COMB_WORDS      equ     2048
COMBS           equ     4
ALLPASS_WORDS   equ     256
ALLPASSES       equ     2
REVERB_LINES    equ     COMBS*COMB_WORDS*2+ALLPASSES*ALLPASS_WORDS*2
REVERB_BYTES    equ     REVERB_LINES+PRE_BYTES ; step 9: the pre-delay behind them
CHORUS_WORDS    equ     2048            ; a power of two: 32 bits are one round
CHORUS_BYTES    equ     CHORUS_WORDS*2+4 ; the first word again behind the last

; A send at 255 of a voice at full level puts sample / 8 into the high word of
; its send bus: room for 8 such voices, and what an effect works with.
SEND_RETURN     equ     16384           ; from there back to the mix bus

VOL_FULL        equ     64              ; volume column
SLIDE_MOST      equ     96*64           ; a slide stops 96 semitones away

; instrument entry, plan section 8.5
in_kind         equ     0
in_rate         equ     2
in_patch        equ     4
in_sample       equ     8
in_length       equ     12
in_loopstart    equ     16
in_looplength   equ     20
INST_SIZE       equ     24

; patch bytes of a sample voice, plan section 9
pb_volume       equ     0
pb_pan          equ     1
pb_transpose    equ     2
pb_fine         equ     3
pb_sends        equ     4               ; delay 1, delay 2, reverb, chorus
pb_attack       equ     8
pb_switches     equ     12
pb_base         equ     13
pb_type         equ     14
pb_cutoff       equ     15
pb_resonance    equ     16
pb_fenvamount   equ     17
pb_fattack      equ     18
pb_follow       equ     22
pb_drive        equ     23
pb_lforate      equ     24
pb_lfoshape     equ     25
pb_lfopitch     equ     26
pb_lfocutoff    equ     27
PATCH_SIZE      equ     48

; patch bytes of a subtractive voice. 20 to 33 are bytes 14 to 27 of the sample
; voice, so the shared control code reads them through a pointer moved by 6.
SYNTH_SHIFT     equ     6
ps_wave1        equ     13
ps_width        equ     14
ps_wave2        equ     15
ps_pitch2       equ     16
ps_detune2      equ     17
ps_level2       equ     18
ps_glide        equ     19
ps_lfowidth     equ     34
ps_penvamount   equ     35
ps_penvdecay    equ     36
ps_voices       equ     37              ; unison: 0 and 1 = one oscillator, to 7
ps_unidetune    equ     38              ; cents of the outer pair, to 100
ps_spread       equ     39
; best-ever plan step 7 (hy_waves.s): bytes 40 to 43
ps_phasemod     equ     40
ps_position     equ     41
ps_posenv       equ     42
ps_poslfo       equ     43
ps_vowel        equ     44              ; step 6, vowel filter: A to U
ps_vowelamount  equ     45              ; 0 = off
ps_vowelenv     equ     46              ; signed
ps_vowellfo     equ     47

; patch bytes of an acid voice, plan section 9.4
pa_wave         equ     12              ; 0 saw, 1 square
pa_cutoff       equ     13
pa_resonance    equ     14
pa_envmod       equ     15
pa_decay        equ     16
pa_accent       equ     17
pa_slide        equ     18
pa_drive        equ     19
pa_grit         equ     22              ; 0 = off: the saturation of the post stages after the ladder
pa_switches     equ     21
SW_TWICE        equ     0               ; oversampling: the ladder twice per sample
NOTE_ACCENT     equ     0               ; bits of the high byte of hy_note_on's d2
NOTE_SLIDE      equ     1

WAVE_PULSE      equ     1               ; oscillator 1; the square of oscillator 2
WAVE_SINE       equ     3
WAVE_NOISE      equ     4
SW_OSC2         equ     0
SW_INTERPOLATE  equ     0
SW_FILTER       equ     1
SW_DRIVE        equ     2

; filter cutoff: positions of tab_cutoff, and the part of the byte that is steep
CUT_TOP         equ     298
CUT_BEND        equ     232
CUT_STEEP       equ     735             ; x 23 = the 66 positions left, x 256

; envelope: level 0 to ENV_FULL, then the stage
                rsreset
en_level        rs.l    1
en_stage        rs.w    1               ; 1 attack, 2 decay, 3 sustain, 4 release
en_pad          rs.w    1
en_sizeof       rs.b    0

; voice record
                rsreset
hv_on           rs.w    1               ; 0 = silent
hv_note         rs.w    1               ; 1-96
hv_gainl        rs.w    1               ; 0-32767; the loops read these three
hv_gainr        rs.w    1
hv_drive        rs.w    1
hv_shift        rs.w    1               ; pitch: step at the base note is
hv_mant         rs.w    1               ; mant x 32768 >> (shift - 64)
hv_pan          rs.w    1               ; start pan of the track, 0-255
hv_sample       rs.l    1               ; address of the 8-bit sample
hv_pos          rs.l    1               ; position, whole bytes
hv_frac         rs.l    1               ; position, fraction in the high word
hv_step         rs.l    1               ; 16.16, 1/65536 to 1024.0
hv_end          rs.l    1               ; first byte not played, 0 = no sample
hv_loop         rs.l    1               ; loop length, 0 = play once
hv_pitch        rs.l    1               ; the pitch hv_step was made for
hv_lfo          rs.l    1               ; phase
hv_amp          rs.b    en_sizeof
hv_fenv         rs.b    en_sizeof
hv_low          rs.l    1               ; filter states, the band first; after the
                                        ; plain low pass that is g x band x 256
hv_band         rs.l    1
hv_kind         rs.w    1               ; 0 = no instrument yet, else kind + 1
hv_type         rs.w    1               ; filter type of this slice, or ACID_STAGES
hv_level2       rs.w    1               ; oscillator 2, 0-128
hv_glidefrom    rs.w    1               ; pitch above the note when it started
hv_glidenow     rs.w    1               ; and in this slice
hv_accent       rs.w    1               ; acid voice: 1 = this note is accented
hv_glide        rs.l    1               ; ENV_FULL to 0
hv_penv         rs.l    1               ; pitch envelope, ENV_FULL to 0
hv_width        rs.l    1               ; pulse width, 2^32 = a cycle
hv_seed         rs.l    1               ; noise
hv_fg           rs.l    1               ; filter: coefficient G of this run
hv_ladderstep   rs.l    1               ; acid voice: 0 = a new note, no hc_now yet
hv_laddergains  rs.w    2               ; left and right gain,
hv_ladderdrive  rs.w    1               ; level into the saturation
hv_instrument   rs.w    1               ; the one in hv_patch, from 1; 0 = none
hv_stages       rs.l    4               ; stages 2, 3, 4 and 1, two bits of room;
                                        ; filter: hv_fnow and hv_fnext
hv_volume       rs.w    1               ; volume column, 0-64
hv_slide        rs.w    1               ; 1/64 semitones from the note, stays
hv_bend         rs.w    1               ; the same, this tick only
hv_vibrato      rs.w    1               ; phase, 256 = a cycle
hv_patch        rs.b    PATCH_SIZE      ; working patch
hv_ffine        rs.l    2               ; filter: hv_fnext with its own shift
hv_uphase       rs.l    6               ; unison: phases, three left, three right
hv_ustep        rs.l    6
hv_utable       rs.l    1
hv_low2         rs.l    2               ; filter states of the right side
hv_wide         rs.l    1               ; 0 = the last slice had one side
; best-ever plan step 7 (hy_waves.s)
hv_wavenow      rs.l    1               ; wavetable position, 2^15 = a frame:
hv_waveto       rs.l    1               ; now, and at the end of this slice
hv_vowel        rs.w    1               ; step 6, vowel filter: at the start of the slice
hv_vowelto      rs.w    1               ; and at its end; 0 = start anew
hv_vowelleft    rs.l    6               ; three b, three l
hv_vowelright   rs.l    6
; the ProTracker commands
hv_period       rs.w    1               ; Paula period of the note, 0 = not known
hv_wanted       rs.w    1               ; where cmd_period_to goes, 0 = it is there
hv_toperiod     rs.b    1               ; its speed
hv_tofalls      rs.b    1               ; not 0: the period falls on the way
hv_wobble       rs.b    1               ; speed and depth of cmd_period_vibrato
hv_loops        rs.b    1               ; pattern loop: rounds left
hv_looprow      rs.w    1               ; and its first row
hv_start        rs.w    1               ; last sample start, in 256 bytes (commands $0a and $1b)
; The steady key, see control and settle: what the last settled slice was made
; from. hv_skey = 0: none, so cleared memory holds none.
hv_skey         rs.l    1               ; its hv_pitch + $80000000
hv_svolume      rs.w    1               ; its hv_volume and hv_slide, as one long,
hv_sslide       rs.w    1
hv_sbend        rs.w    1               ; hv_bend, hv_note and hv_pan,
hv_snote        rs.w    1
hv_span         rs.w    1
hv_ssend        rs.w    1               ; and what it left in hs_sendgain
hv_sgainl       rs.w    1               ; hv_gainl: the loops of a voice with two sides leave it 0
hv_scaled       rs.w    1               ; 1 = the plain low pass left hv_low
hv_sizeof       rs.b    0
SIDE_PHASES     equ     12
UNISON_ROW      equ     101*2           ; bytes per pair in tab_unison

KIND_SAMPLE     equ     1
KIND_SYNTH      equ     2
KIND_ACID       equ     3
KIND_FROZEN     equ     4               ; hy_freeze.s, best-ever plan step 8

; the other voices have no sample; their oscillators use those fields
hv_table1       equ     hv_sample
; the acid voice has no pulse width: the charge of its accents, 0 to ENV_FULL
hv_charge       equ     hv_width
ACID_STAGES     equ     -1              ; hv_type: hv_stages are those of the ladder
ACID_ROW        equ     10              ; bytes, tab_acid
ACID_TOP        equ     6*8192-1
ACID_BARE       equ     950             ; 65536 x 48 / the feedback of tab_acid at the top, between once and twice
; Six longwords its loops read from hc_now, and the same six at the end of this
; slice; hv_lfo is what the note has lost of its level, 0 to ENV_FULL.
                rsreset
hc_steps        rs.l    4               ; stages 1 to 4, x 32768
hc_ring         rs.l    1               ; feedback x 48
hc_level        rs.l    1               ; loudness x 256
hc_sizeof       rs.b    0
hc_next         equ     hv_uphase
hc_now          equ     hv_ustep
hv_phase1       equ     hv_pos          ; 2^32 = a cycle; phase 2 comes next
hv_phase2       equ     hv_frac
hv_step1        equ     hv_step
hv_table2       equ     hv_end
hv_step2        equ     hv_loop

; the other voices have no ladder: their filter loops read hv_fg and this one at
; 96(a5) and 100(a5), a5 = hv_gainl
hv_fk           equ     hv_ladderstep   ; damping x 256
hv_runs         equ     hv_laddergains  ; runs of this slice after this one
hv_run          equ     hv_laddergains+2 ; samples in a run
hv_left         equ     hv_ladderdrive  ; samples after this run
; coefficients A, B, G and their shift, words, at the start and at the end of
; this slice; shift 0 = a new note
hv_fnow         equ     hv_stages
hv_fnext        equ     hv_stages+8

; work memory
                rsreset
hs_song         rs.l    1
hs_block        rs.w    1
hs_tracks       rs.w    1
hs_master       rs.l    1               ; MASTER_UNITY = unity, never above it
hs_high         rs.l    1               ; clip limits
hs_low          rs.l    1
hs_out          rs.l    4               ; next longword of Paula channel 0-3
hs_state        rs.b    0               ; public, see hy_state
hs_blocks       rs.l    1               ; blocks mixed
hs_overruns     rs.l    1               ; written by the layer, plan section 4.3
hs_ran          rs.b    0               ; samples each loop ran, in this order
ran_directPlain rs.l    1
ran_directInterpolated rs.l 1
ran_sourcePlain rs.l    1
ran_sourceInterpolated rs.l 1
ran_sourceOneOscillator rs.l 1
ran_sourceTwoOscillators rs.l 1
ran_sourcePulse rs.l    1
ran_postGain    rs.l    1
ran_postDrive   rs.l    1
ran_postFilter  rs.l    3               ; low, band, high
ran_postFilterDrive rs.l 3
ran_acid        rs.l    1
hs_position     rs.b    0               ; public, hy_state + 72; from here to
hs_order        rs.w    1               ; hs_trace is in the trace of a tick
hs_row          rs.w    1
hs_tick         rs.w    1               ; in the row; -1 = the row is due
hs_speed        rs.w    1               ; ticks per row
hs_tempo        rs.w    1               ; samples per tick
hs_playing      rs.w    1               ; 0 = no ticks, the voices go on
hs_effects      rs.b    EFFECT_SIZE     ; working copy of the effect block
hs_trace        rs.l    1               ; where the next tick writes its trace
hs_traces       rs.l    1               ; ticks still to trace, 0 = off
ran_effects     rs.l    SENDS           ; samples each effect ran, hy_state + 124
ran_send        rs.l    1               ; samples sent, all voices and buses
hs_jump         rs.l    1               ; order position after this row, or -1
hs_break        rs.w    1               ; row to start there, or -1
hs_rows         rs.w    1               ; rows of this pattern
hs_cells        rs.l    1               ; address of the cells of this row
hs_tickleft     rs.w    1               ; samples to the next tick
hs_pad          rs.w    1
hs_left         rs.w    1               ; samples left in the block
hs_count        rs.w    1               ; samples in this slice
hs_todo         rs.w    1               ; samples this voice still has to read
hs_scale        rs.w    1               ; Hz to step, see hy_init
hs_looped       rs.w    1               ; row a pattern loop goes back to, or -1
hs_cellsize     rs.w    1               ; bytes of a cell with its extra commands
                rs.w    2               ; free; the send loops write the second one
hs_scratch      rs.w    SLICE+2         ; one voice before its post loop
hs_sends        rs.l    1               ; send bytes of this voice, 0 where off
hs_sendmask     rs.l    1               ; $ff for every effect that is on
hs_sendgain     rs.w    1               ; level of this voice in front of them
hs_post         rs.w    1               ; 0 = straight to the bus, no post loop
hs_carry        rs.w    1               ; samples left in the buses, 0-3
hs_ready        rs.w    1               ; samples for effects and output
hs_mix          rs.l    1               ; where this slice starts in hs_bus
hs_sendto       rs.l    1               ; and in the first send bus
hs_kneehigh     rs.l    1               ; the output stage limits from here on
hs_kneelow      rs.l    1
hs_softstep     rs.l    1               ; 2^22 / hs_softroom
hs_softroom     rs.l    1               ; from the knee to full scale, 0 = clip
hs_lines        rs.l    SENDS           ; memory of each effect, 0 = off
hs_delayat      rs.w    1               ; next word both delays write
hs_chorusat     rs.w    1
hs_choruslfo    rs.l    1               ; phase
hs_chorustaps   rs.l    2               ; delay left and right, 2^21 = a slot
hs_combs        rs.l    COMBS           ; damping state and position, words
hs_allpasses    rs.l    ALLPASSES       ; output before and position, words
hs_switches     rs.w    1               ; sh_switches
hs_flags        rs.w    1               ; sh_flags
hs_half         rs.w    SLICE/2         ; reverb input at half rate
hs_sum          rs.l    SLICE/2         ; the reverb behind it
hs_sendbus      rs.l    (SLICE+4)*SENDS ; one mono bus after the other, half used:
                                        ; the sends run at half rate, a slot is two samples
SEND_BUS        equ     (SLICE+4)*4
hs_unused       rs.l    2               ; postDrive adds 0 to it before the bus
hs_bus          rs.l    (SLICE+4)*4     ; left, right, ... or, with FL_FOUR, one
                                        ; mono bus of SEND_BUS bytes per channel
ran_unison      rs.l    6               ; samples, hy_state + 1600: 1, 2, 3
                                        ; oscillators, the same for a pulse,
ran_unisonMono  rs.l    1               ; and the loops of unison_fold
ran_unisonStereo rs.l   1
ran_unisonDirect rs.l   1
hs_sidegain     rs.l    2               ; of the sum of both sides and of the
hs_middle       rs.w    1               ; difference; of the middle block
hs_spread       rs.w    1
hs_pairs        rs.w    1
hs_unison       rs.w    1               ; 1 = hs_scratch is only the middle block
hs_sidesleft    rs.w    1               ; 2 = the post loops run left, then right
hs_gainr        rs.w    1
hs_level2       rs.w    1               ; the voice's own hv_level2
                rs.w    1
hs_sides        rs.w    SLICE*2
; best-ever plan step 7 (hy_waves.s)
hs_waves        rs.l    1               ; the built wavetables, 0 = none
ran_waveModulator rs.l  1               ; samples each loop ran
ran_wavePhase   rs.l    1
ran_wavePhasePulse rs.l 1
ran_waveMorph   rs.l    1
ran_waveMorphPhase rs.l 1
ran_waveSecond  rs.l    1
hs_modulation   rs.l    SLICE+1         ; how far oscillator 2 bends the phase;
                                        ; the loops read one too many
hs_mute         rs.l    1               ; hy_mute: bit n = track n is silent
                rs.l    3               ; free
hs_vowelstep    rs.l    1               ; step 6, vowel filter
                rs.w    1               ; free
hs_voweldry     rs.w    1
                rs.w    1               ; free
hs_voweltodo    rs.w    1
ran_vowel       rs.l    1               ; samples through the vowel filter
hs_mixstate     rs.b    0               ; step 9, see hy_mix.s
hs_duck         rs.l    1               ; 0 to ENV_FULL = all of the ducking
hs_duckfalls    rs.w    1               ; 1 = on its way down
hs_preon        rs.w    1               ; the pre-delay line is in use
hs_reduction    rs.l    1               ; of the compressor, octaves x 2^24
hs_gain         rs.l    1               ; the gain it ended with, eor unity
hs_motion       rs.l    1               ; phase of the reverb motion
hs_motionat     rs.l    COMBS           ; how far ahead each comb reads x 32768
hs_moving       rs.l    1               ; 0 = the combs stand still
hs_sharesof     rs.w    1               ; attack and release byte of the shares
hs_attackshare  rs.w    1               ; way per slice, 65535 = all; inverted
hs_releaseshare rs.w    1
hs_second       rs.w    1               ; hy_mix_two: bytes to the other work memory, 0 = none
hs_preat        rs.w    1               ; next byte the pre-delay writes
                rs.w    1               ; free
; best-ever plan step 8 (hy_freeze.s)
hs_frozen       rs.l    1               ; the built memory, 0 = none
hs_capture      rs.l    1               ; the builder's: where the bus goes,
hs_captureshift rs.w    1               ; how far down,
hs_capturesides rs.w    1               ; 1 = both sides of it
ran_frozenDirect rs.l   1               ; samples each loop ran
ran_frozenMono  rs.l    1
ran_frozenStereo rs.l   1
ran_frozenScratch rs.l  1
ran_frozenSides rs.l    1
hs_voices       rs.b    0               ; one record per track

; ---------------------------------------------------------------- jump table

        bra.w   hy_size
        bra.w   hy_init
        bra.w   hy_mix_block
        bra.w   hy_note_on
        bra.w   hy_note_off
        bra.w   hy_set_param
        bra.w   hy_set_pos
        bra.w   hy_state
        bra.w   hy_wave_size            ; best-ever plan step 7 (hy_waves.s)
        bra.w   hy_wave_build
        bra.w   hy_wave_attach
        bra.w   hy_freeze_size          ; best-ever plan step 8 (hy_freeze.s)
        bra.w   hy_freeze_build
        bra.w   hy_freeze_attach
        bra.w   hy_mix_two
        bra.w   hy_mute

; a0 song -> d0 bytes of work memory
hy_size:
        moveq   #0,d0
        move.b  sh_tracks(a0),d0
        mulu.w  #hv_sizeof,d0
        add.l   #hs_voices,d0
        move.b  sh_switches(a0),d1
        lsr.b   #1,d1
        bcc.s   .nodelay1
        add.l   #DELAY_BYTES,d0
.nodelay1
        lsr.b   #1,d1
        bcc.s   .nodelay2
        add.l   #DELAY_BYTES,d0
.nodelay2
        lsr.b   #1,d1
        bcc.s   .noreverb
        add.l   #REVERB_BYTES,d0
.noreverb
        lsr.b   #1,d1
        bcc.s   .nochorus
        add.l   #CHORUS_BYTES,d0
.nochorus
        rts

; a0 work memory -> d0 address of the public state:
; +0 blocks mixed, +4 overruns, +8 loop statistics from hs_ran (longwords),
; +72 position from hs_position (words), +84 working effect block,
; +116 trace address, +120 ticks to trace (longwords, for tests: every tick
; appends hs_position to hs_trace and all voice records), +124 samples each send
; effect ran, +140 samples sent (longwords)
hy_state:
        move.l  a0,d0
        add.l   #hs_state,d0
        rts

; a0 song, a1 work memory (longword aligned). The song starts at order
; position 0; one without an order list only plays hy_note_on.
hy_init:
        bsr.s   hy_size
        lsr.l   #2,d0
        move.l  a1,-(sp)
        moveq   #7,d1
        and.l   d0,d1
        beq.s   .eights
.clear  clr.l   (a1)+
        subq.l  #1,d1
        bne.s   .clear
.eights lsr.l   #3,d0                   ; never 0
.clear8 clr.l   (a1)+
        clr.l   (a1)+
        clr.l   (a1)+
        clr.l   (a1)+
        clr.l   (a1)+
        clr.l   (a1)+
        clr.l   (a1)+
        clr.l   (a1)+
        subq.l  #1,d0
        bne.s   .clear8
        movea.l (sp)+,a1
        move.l  a0,hs_song(a1)
        move.w  sh_block(a0),hs_block(a1)
        move.b  sh_tracks(a0),hs_tracks+1(a1)
        moveq   #0,d0
        move.b  sh_extras(a0),d0
        lsl.w   #2,d0                   ; times EXTRA_SIZE
        addq.w  #CELL_SIZE,d0
        move.w  d0,hs_cellsize(a1)
        move.l  #MASTER_UNITY,hs_master(a1)
        move.l  #32767,hs_high(a1)
        move.l  #-32768,hs_low(a1)
        move.l  hs_high(a1),hs_kneehigh(a1)
        move.l  hs_low(a1),hs_kneelow(a1)
        move.w  sh_period(a0),d0        ; step = Hz x scale >> 14
        mulu.w  #19375,d0               ; 2^36 / 3546895 Hz (error 0.03 cent)
        lsr.l   #6,d0
        move.w  d0,hs_scale(a1)
        movem.l d2/a2,-(sp)
        movea.l a0,a2
        adda.l  sh_tracktable(a0),a2
        lea     hs_voices(a1),a0
        move.w  hs_tracks(a1),d0
        moveq   #0,d2
.pan    move.b  (a2)+,d2
        move.w  d2,hv_pan(a0)
        move.w  #VOL_FULL,hv_volume(a0)
        lea     hv_sizeof(a0),a0
        subq.w  #1,d0
        bne.s   .pan

; the effects that are on: their memory follows the last voice
        movea.l hs_song(a1),a2
        moveq   #0,d2
        move.b  sh_switches(a2),d2
        move.w  sh_flags(a2),hs_flags(a1)
        lea     hs_lines(a1),a2
        move.w  d2,hs_switches(a1)
        moveq   #0,d0
        moveq   #0,d1
.line   lsl.l   #8,d1
        lsr.b   #1,d2
        bcc.s   .off
        st      d1
        move.l  a0,(a2)
        adda.l  effect_sizes(pc,d0.w),a0
.off    addq.l  #4,a2
        addq.w  #4,d0
        cmp.w   #SENDS*4,d0
        bne.s   .line
        move.l  d1,hs_sendmask(a1)
        movem.l (sp)+,d2/a2

        movea.l a1,a0
        movea.l hs_song(a0),a1
        move.b  sh_speed(a1),hs_speed+1(a0)
        move.w  sh_tempo(a1),hs_tempo(a0)
        move.l  sh_effects(a1),d0
        beq.s   .noeffects
        adda.l  d0,a1
        move.l  a0,-(sp)
        lea     hs_effects(a0),a0
        moveq   #EFFECT_SIZE/4-1,d0
.effect move.l  (a1)+,(a0)+
        dbf     d0,.effect
        movea.l (sp)+,a0
        bsr.w   set_master
.noeffects
        moveq   #0,d0
        moveq   #0,d1
        bra.w   hy_set_pos

effect_sizes:
        dc.l    DELAY_BYTES,DELAY_BYTES,REVERB_BYTES,CHORUS_BYTES

; a0 work memory, d0.w track -> a1 voice record; d0 = -1 and ne: no such track
find_track:
        cmp.w   hs_tracks(a0),d0
        bhs.s   .none
        mulu.w  #hv_sizeof,d0
        lea     hs_voices(a0),a1
        adda.l  d0,a1
        moveq   #0,d0
        rts
.none   moveq   #-1,d0
        rts

; a0 work memory, a1 voice, d1.w instrument from 1 -> its patch, kind and sample
; are the voice's, d0 = 0; or -1: it cannot sound, nothing changed. Uses d1.
load_instrument:
        movem.l d2-d3/a2-a3,-(sp)
        move.w  d1,d2
        beq.w   .bad
        movea.l hs_song(a0),a2
        moveq   #0,d3
        move.b  sh_instruments(a2),d3
        cmp.w   d3,d1
        bhi.w   .bad
        subq.w  #1,d1
        mulu.w  #INST_SIZE,d1
        movea.l a2,a3
        adda.l  sh_insttable(a2),a3
        adda.l  d1,a3
        moveq   #0,d3
        move.b  in_kind(a3),d3
        bne.s   .synth
        tst.l   in_length(a3)
        beq.w   .bad
        moveq   #0,d1
        move.w  in_rate(a3),d1
        beq.w   .bad

        mulu.w  hs_scale(a0),d1         ; step at the base note, 18.30
        bsr.w   normalise
        add.w   #13+64,d3
        move.w  d3,hv_shift(a1)
        move.w  #KIND_SAMPLE,hv_kind(a1)

        move.l  a2,d1
        add.l   in_sample(a3),d1
        move.l  d1,hv_sample(a1)
        move.l  in_length(a3),d1
        move.l  in_looplength(a3),d3
        move.l  d3,hv_loop(a1)
        beq.s   .once
        move.l  in_loopstart(a3),d1
        add.l   d3,d1
.once   move.l  d1,hv_end(a1)
        bra.s   .patched

.synth  addq.w  #1,d3
        cmp.w   #KIND_FROZEN,d3
        bhi.w   .bad
        bne.s   .live
        tst.l   hs_frozen(a0)
        bne.s   .live
        moveq   #KIND_SYNTH,d3          ; no memory: not frozen
.live   cmp.w   hv_kind(a1),d3
        beq.s   .again
        clr.w   hv_on(a1)               ; no glide from another kind of voice
        clr.l   hv_charge(a1)
        move.w  d3,hv_kind(a1)
.again  cmp.w   #KIND_FROZEN,d3
        bne.s   .live2
        move.w  #$8000,hv_mant(a1)      ; at the note of the rendering the
        move.w  #14+64,hv_shift(a1)     ; step is 1.0
        bra.s   .patched
.live2  move.w  #SYNTH_HZ,d1
        mulu.w  hs_scale(a0),d1         ; step at the base note x 32
        bsr.w   normalise
        add.w   #4+64,d3
        move.w  d3,hv_shift(a1)

.patched
        adda.l  in_patch(a3),a2
        lea     hv_patch(a1),a3
        moveq   #PATCH_SIZE/4-1,d1
.patch  move.l  (a2)+,(a3)+
        dbf     d1,.patch
        move.w  d2,hv_instrument(a1)
        move.w  #VOL_FULL,hv_volume(a1)
        move.l  #NO_PITCH,hv_pitch(a1)
        moveq   #0,d0
.exit   movem.l (sp)+,d2-d3/a2-a3
        rts
.bad    moveq   #-1,d0
        bra.s   .exit

; Slides stop at SLIDE_MOST: d0.l -> d0.w, and the pitch sums stay in range.
clamp_slide:
        cmp.l   #SLIDE_MOST,d0
        ble.s   .nothigh
        move.l  #SLIDE_MOST,d0
.nothigh
        cmp.l   #-SLIDE_MOST,d0
        bge.s   .notlow
        move.l  #-SLIDE_MOST,d0
.notlow rts

; a0 work memory, d0.w track (from 0), d1.w instrument (from 1; 0 = keep the
; working patch), d2.w note 1-96 + 256 accent + 512 slide into this note, both
; for the acid voice only -> d0 = 0, or -1: not played
hy_note_on:
        movem.l d2-d4,-(sp)
        bsr.w   find_track
        bne.w   .bad
        move.w  d2,d4
        lsr.w   #8,d4
        and.w   #$ff,d2
        subq.w  #1,d2
        cmp.w   #NOTES,d2
        bhs.w   .bad
        addq.w  #1,d2
        tst.w   d1
        beq.s   .play
        bsr.w   load_instrument
        bne.w   .bad

.play   tst.w   hv_kind(a1)
        beq.w   .bad
        moveq   #1<<NOTE_ACCENT,d3
        and.w   d4,d3
        move.w  d3,hv_accent(a1)
        moveq   #0,d3                   ; glide from where the voice is now
        cmp.w   #KIND_ACID,hv_kind(a1)
        beq.s   .acid
        moveq   #0,d4                   ; every note starts again
        cmp.w   #KIND_SAMPLE,hv_kind(a1)
        beq.s   .noglide
        tst.b   hv_patch+ps_glide(a1)
        beq.s   .noglide
        tst.w   hv_on(a1)
        beq.s   .noglide
        bra.s   .glide

; A slide needs a note that is still held; else it is a note of its own.
.acid   and.w   #1<<NOTE_SLIDE,d4
        beq.s   .noglide
        tst.w   hv_on(a1)
        beq.s   .noslide
        cmp.w   #4,hv_amp+en_stage(a1)
        bne.s   .glide
.noslide
        moveq   #0,d4
        bra.s   .noglide
.glide  move.w  hv_note(a1),d3
        sub.w   d2,d3
        lsl.w   #6,d3
        add.w   hv_glidenow(a1),d3
        add.w   hv_slide(a1),d3
        ext.l   d3
        move.l  d3,d0
        bsr.w   clamp_slide
        move.w  d0,d3
.noglide
        clr.w   hv_slide(a1)
        clr.w   hv_vibrato(a1)
        move.w  d3,hv_glidefrom(a1)
        move.w  d3,hv_glidenow(a1)
        move.l  #ENV_FULL,d1
        move.l  d1,hv_glide(a1)
        move.w  d2,hv_note(a1)
        clr.w   hv_period(a1)
        btst    #FL_PERIODS,hs_flags+1(a0)
        beq.s   .tuned
        movem.l d1/a4,-(sp)
        bsr.w   known_period
        movem.l (sp)+,d1/a4
.tuned  move.l  #NO_PITCH,hv_pitch(a1)
        moveq   #0,d0
        tst.w   d4
        bne.w   .exit                   ; slide: envelopes, phase and ladder go on
        bsr.w   mix_note                ; step 9: starts the ducker
        cmp.w   #KIND_ACID,hv_kind(a1)
        bne.s   .fresh
        tst.w   hv_on(a1)
        beq.s   .fresh
        cmp.w   #ACID_STAGES,hv_type(a1)
        bne.s   .fresh
        move.l  d1,hv_penv(a1)          ; the real one starts only its envelopes
        move.l  d0,hv_lfo(a1)
        move.l  d0,hv_amp+en_level(a1)
        move.w  #1,hv_amp+en_stage(a1)
        bra.w   .exit
.fresh  move.w  d0,hv_type(a1)
        move.l  d1,hv_penv(a1)
        move.l  d0,hv_pos(a1)
        move.l  d0,hv_frac(a1)
        move.l  d0,hv_lfo(a1)
        move.l  d0,hv_low(a1)
        move.l  d0,hv_band(a1)
        move.l  d0,hv_stages(a1)
        move.l  d0,hv_stages+4(a1)
        move.l  d0,hv_stages+8(a1)
        move.l  d0,hv_stages+12(a1)
        move.l  d0,hv_wide(a1)
        move.w  d0,hv_vowelto(a1)       ; step 6, vowel filter
        move.l  d0,hv_ladderstep(a1)    ; the ladder starts at its cutoff
        move.l  d0,hv_amp+en_level(a1)
        move.l  d0,hv_fenv+en_level(a1)
        move.l  d1,hv_wavenow(a1)       ; best-ever plan step 7: no slide there
        moveq   #1,d1
        move.w  d1,hv_amp+en_stage(a1)
        move.w  d1,hv_fenv+en_stage(a1)
        move.w  d1,hv_on(a1)
        cmp.w   #KIND_FROZEN,hv_kind(a1)
        beq.s   .frozen
        cmp.w   #KIND_ACID,hv_kind(a1)
        bne.s   .notacid
        move.l  #$c0000000,hv_phase1(a1) ; the first jump of its saw is a quarter
        bra.s   .exit                   ; period away, not a whole silent one
.notacid
        cmp.w   #KIND_SYNTH,hv_kind(a1)
        bne.s   .exit
        movem.l a0/a2,-(sp)
        moveq   #7,d2                   ; phases of the unison oscillators
        moveq   #0,d1
        move.b  hv_patch+ps_voices(a1),d1
        cmp.b   #2,d1
        bcc.s   .phases
        move.w  d2,d1
.phases mulu.w  #6,d1
        lea     tab_unisonphase-12(pc),a0
        adda.l  d1,a0
        lea     hv_uphase(a1),a2
        moveq   #3,d2
.phase  move.w  (a0)+,d1
        swap    d1
        clr.w   d1
        btst    #0,d2
        beq.s   .plus
        neg.l   d1
.plus   move.l  d1,(a2)+
        neg.l   d1
        move.l  d1,SIDE_PHASES-4(a2)
        subq.w  #1,d2
        bne.s   .phase
        movem.l (sp)+,a0/a2
.exit   movem.l (sp)+,d2-d4
        rts
.frozen bsr.w   frozen_note
        bra.s   .exit
.bad    moveq   #-1,d0
        bra.s   .exit

; d1 not 0 -> hv_mant of voice a1 = its top 16 bits, d3 = its leading zeros
normalise:
        moveq   #-1,d3
.shift  addq.w  #1,d3
        add.l   d1,d1
        bcc.s   .shift
        roxr.l  #1,d1
        swap    d1
        move.w  d1,hv_mant(a1)
        rts

; a0 work memory, d0.w track -> d0 = 0, or -1: no such track
hy_note_off:
        bsr.w   find_track
        bne.s   .exit
        move.w  #4,hv_amp+en_stage(a1)
        move.w  #4,hv_fenv+en_stage(a1)
.exit   tst.l   d0
        rts

; ------------------------------------------------------------------ the song

; a0 work memory, d0.w order position, d1.w row -> the song goes on there with
; the next block, d0 = 0. No such position: the song stops, d0 = -1, and what
; sounds goes on. No such row: row 0.
hy_set_pos:
        andi.l  #$ffff,d0
        bsr.s   go_to
        addq.w  #1,d0                   ; 1, or 0 without a position
        move.w  d0,hs_playing(a0)
        subq.w  #1,d0
        ext.l   d0
        move.w  #-1,hs_tick(a0)
        clr.w   hs_tickleft(a0)
        rts

; a0 work memory, d0.l order position, d1.w row -> d0 = 0, or -1: no such
; position, nothing changed. Uses d1/a1.
go_to:
        movem.l d2/a2,-(sp)
        movea.l hs_song(a0),a1
        moveq   #0,d2
        move.w  sh_orders(a1),d2
        cmp.l   d2,d0
        bhs.s   .bad
        move.w  d0,hs_order(a0)
        movea.l a1,a2
        adda.l  sh_ordertable(a1),a2
        moveq   #0,d2
        move.w  (a2,d0.l*2),d2          ; pattern
        movea.l a1,a2
        adda.l  sh_patterntable(a1),a2
        lea     (a2,d2.l*PATTERN_SIZE),a2
        cmp.w   pt_rows(a2),d1
        blo.s   .row
        moveq   #0,d1
.row    move.w  d1,hs_row(a0)
        move.w  pt_rows(a2),hs_rows(a0)
        move.w  hs_cellsize(a0),d0
        mulu.w  hs_tracks(a0),d0        ; bytes per row
        mulu.w  d1,d0
        add.l   pt_data(a2),d0
        add.l   a1,d0
        move.l  d0,hs_cells(a0)
        clr.w   hs_tick(a0)
        moveq   #-1,d0
        move.l  d0,hs_jump(a0)
        move.w  d0,hs_break(a0)
        move.w  d0,hs_looped(a0)
        moveq   #0,d0
.exit   movem.l (sp)+,d2/a2
        rts
.bad    moveq   #-1,d0
        bra.s   .exit

; The row is over. A jump gives the order position, a break the row; both in
; one row work together, and a pattern loop needs a row without them.
; a0 work memory; uses d0-d1/a1
next_row:
        moveq   #0,d1
        move.w  hs_break(a0),d1
        move.l  hs_jump(a0),d0
        bpl.s   .there
        moveq   #0,d0
        move.w  hs_order(a0),d0
        tst.w   d1
        bpl.s   .next
        move.w  hs_looped(a0),d1
        bpl.s   .go
        move.w  hs_row(a0),d1
        addq.w  #1,d1
        cmp.w   hs_rows(a0),d1
        blo.s   .go
        moveq   #0,d1
.next   addq.l  #1,d0
.there  tst.w   d1
        bpl.s   .go
        moveq   #0,d1
.go     bsr.w   go_to
        beq.s   .done
        movea.l hs_song(a0),a1          ; the end: loop
        moveq   #0,d0
        move.w  sh_restart(a1),d0
        bra.w   go_to
.done   rts

; One tick of the song: the cells on the first tick of a row, the commands on
; every tick. a6 work memory; uses everything else
tick:
        movea.l a6,a0
        addq.w  #1,hs_tick(a6)
        beq.s   .due                    ; the first after hy_set_pos
        move.w  hs_tick(a6),d0
        cmp.w   hs_speed(a6),d0
        blo.s   .due
        bsr.s   next_row
.due    moveq   #0,d5
        move.w  hs_tick(a6),d5
        lea     hs_voices(a6),a2
        movea.l hs_cells(a6),a3
        moveq   #0,d6

; a0 = a6 work memory, a1 = a2 voice, a3 cell, d5 tick, d6 track; every command
; gets d3 = both parameter bytes, d4 = the second, and may use d0-d4/a1/a4-a5
.track  movea.l a2,a1
        clr.w   hv_bend(a2)
        moveq   #0,d7
        move.b  ce_command(a3),d7
        tst.w   d5
        bne.s   .command
        cmp.w   #CMD_DELAY,d7
        beq.s   .command
        bsr.w   play_cell
        movea.l a2,a1
.command
        cmp.w   #CMD_LAST,d7
        bhi.s   .next
        moveq   #0,d3
        move.w  ce_param(a3),d3
        moveq   #0,d4
        move.b  d3,d4
        move.w  tab_commands(pc,d7.w*2),d0
        jsr     tab_commands(pc,d0.w)

; the extra commands of the cell, from left to right
.next   moveq   #CELL_SIZE,d7
.extra  cmp.w   hs_cellsize(a6),d7
        beq.s   .cell
        moveq   #0,d0
        move.b  (a3,d7.w),d0
        beq.s   .empty
        moveq   #0,d3
        move.w  2(a3,d7.w),d3
        move.w  d7,-(sp)                ; a command may use d7
        bsr.s   extra_command
        move.w  (sp)+,d7
.empty  addq.w  #EXTRA_SIZE,d7
        bra.s   .extra
.cell   lea     hv_sizeof(a2),a2
        adda.w  d7,a3
        addq.w  #1,d6
        cmp.w   hs_tracks(a6),d6
        blo.w   .track

        move.w  hs_tempo(a6),hs_tickleft(a6)
        tst.l   hs_traces(a6)
        bne.s   .trace
        rts

.trace  subq.l  #1,hs_traces(a6)
        movea.l hs_trace(a6),a1
        lea     hs_position(a6),a0
        moveq   #(hs_trace-hs_position)/4-1,d0
.position
        move.l  (a0)+,(a1)+
        dbf     d0,.position
        lea     hs_voices(a6),a0
.record move.l  (a0)+,(a1)+
        cmpa.l  a2,a0                   ; a2 = the end of the last voice
        bne.s   .record
        move.l  a1,hs_trace(a6)
        rts

; d0 = the command, d3 = its parameters, the rest as in tick
extra_command:
        moveq   #0,d4
        move.b  d3,d4
        movea.l a2,a1
        move.w  tab_commands(pc,d0.w*2),d0
        jmp     tab_commands(pc,d0.w)

cmd_none:
        rts

tab_commands:
        dc.w    cmd_none-tab_commands      ; 00
        dc.w    cmd_up-tab_commands
        dc.w    cmd_down-tab_commands
        dc.w    cmd_slide_to-tab_commands
        dc.w    cmd_vibrato-tab_commands   ; 04
        dc.w    cmd_arpeggio-tab_commands
        dc.w    cmd_volume_slide-tab_commands
        dc.w    cmd_pan-tab_commands
        dc.w    cmd_cut-tab_commands       ; 08
        dc.w    cmd_delay-tab_commands
        dc.w    cmd_offset-tab_commands
        dc.w    cmd_jump-tab_commands
        dc.w    cmd_break-tab_commands     ; 0C
        dc.w    cmd_speed-tab_commands
        dc.w    cmd_tempo-tab_commands
        dc.w    cmd_none-tab_commands      ; 0F, no such command
        dc.w    cmd_set-tab_commands       ; 10
        dc.w    cmd_slide_param-tab_commands
        dc.w    cmd_none-tab_commands      ; 12 acid note: play_cell reads it
        dc.w    cmd_period_up-tab_commands
        dc.w    cmd_period_down-tab_commands ; 14
        dc.w    cmd_period_to-tab_commands
        dc.w    cmd_period_vibrato-tab_commands
        dc.w    cmd_period_volume-tab_commands
        dc.w    cmd_period_to_volume-tab_commands ; 18
        dc.w    cmd_period_vibrato_volume-tab_commands
        dc.w    cmd_loop-tab_commands
        dc.w    cmd_step-tab_commands      ; 1B

; Note, instrument and volume of a cell. Registers as in tick; uses d0-d2/a1
play_cell:
        movea.l a2,a1
        moveq   #0,d1
        move.b  ce_instrument(a3),d1
        moveq   #0,d2
        move.b  ce_note(a3),d2
        beq.s   .patch
        cmp.w   #CELL_NOTEOFF,d2
        beq.s   .patch
        cmp.b   #CMD_SLIDETO,ce_command(a3)
        bne.s   .notslide
        tst.w   hv_on(a2)               ; a slide needs a sound to start from
        beq.s   .start
.held   tst.w   d1
        beq.w   .slide
        cmp.w   hv_instrument(a2),d1
        beq.s   .patch
        bra.s   .start
.notslide
        cmp.b   #CMD_PERIODTO,ce_command(a3)
        beq.s   .period
        cmp.b   #CMD_PERIODTOVOL,ce_command(a3)
        bne.s   .start
.period tst.w   hv_on(a2)
        bne.s   .held
        tst.w   d1                      ; ProTracker never starts a sound here
        bne.s   .patch
        bra.s   .slide

.start  cmp.b   #CMD_ACID,ce_command(a3)
        bne.s   .plain
        moveq   #(1<<NOTE_ACCENT)|(1<<NOTE_SLIDE),d0
        and.b   ce_param+1(a3),d0
        lsl.w   #8,d0
        or.w    d0,d2
.plain  move.w  hs_cellsize(a6),d0
.mark   subq.w  #EXTRA_SIZE,d0          ; an extra command may be the acid note too
        cmp.w   #CELL_SIZE,d0
        blo.s   .marked
        cmp.b   #CMD_ACID,(a3,d0.w)
        bne.s   .mark
        ror.w   #8,d2
        or.b    3(a3,d0.w),d2           ; hy_validate: 0 to 3
        ror.w   #8,d2
        bra.s   .mark
.marked move.w  d6,d0
        bsr.w   hy_note_on
        tst.l   d0
        beq.s   .volume
        bra.s   .silent

; An instrument without a new note reloads the patch under the sounding note.
; Another instrument than the note's ends it.
.patch  tst.w   d1
        beq.s   .patched
        cmp.w   hv_instrument(a2),d1
        beq.s   .same
        clr.w   hv_on(a2)
.same   bsr.w   load_instrument
        bne.s   .silent
.patched
        tst.w   d2
        beq.s   .volume
        cmp.w   #CELL_NOTEOFF,d2
        bne.s   .slide
        move.w  d6,d0
        bsr.w   hy_note_off
        bra.s   .volume

; The voice takes the new note, moved back to the pitch it has now;
; cmd_slide_to brings it home.
.slide  cmp.b   #CMD_SLIDETO,ce_command(a3)
        beq.s   .pitch
        bsr.s   want_period
        bra.s   .volume
.pitch  move.w  hv_note(a2),d0
        sub.w   d2,d0
        lsl.w   #6,d0
        ext.l   d0
        move.w  d2,hv_note(a2)
        move.w  hv_slide(a2),d1
        ext.l   d1
        add.l   d1,d0
        bsr.w   clamp_slide
        move.w  d0,hv_slide(a2)
        bra.s   .volume

.silent clr.w   hv_on(a2)               ; an instrument that cannot sound
        clr.w   hv_kind(a2)
        clr.w   hv_instrument(a2)
.volume moveq   #0,d0
        move.b  ce_volume(a3),d0
        beq.s   .exit
        subq.w  #1,d0
        move.w  d0,hv_volume(a2)
.exit   rts

; --------------------------------------------------- the ProTracker commands
; They work on the period of the note, as pt2_replayer.c does, the replayer of
; ProTracker 2.3D. hv_slide follows the period, and hv_bend the vibrato. A note
; outside tab_period has no period: it stays as it is.

; Voice a1 takes note d2. Its period stays and wants to go to that of the note.
; Uses d0-d1/d3/a4
want_period:
        bsr.s   known_period
        move.w  d0,d3
        move.w  d2,hv_note(a1)
        clr.w   hv_wanted(a1)
        bsr.s   note_period
        bne.s   .inside
        clr.w   hv_period(a1)           ; no way to go there: the note at once
        clr.w   hv_slide(a1)
        rts
.inside tst.w   d3
        bne.s   .from
        move.w  d0,d3
.from   cmp.w   d0,d3
        beq.s   .there
        sgt     hv_tofalls(a1)
        move.w  d0,hv_wanted(a1)
.there  move.w  d3,d0
        bra.s   set_period

; -> d0.w period of voice a1, or 0 and eq: it has none. Uses d0-d1/a4
known_period:
        move.w  hv_period(a1),d0
        bne.s   .exit
        bsr.s   note_period
        beq.s   .exit
        bsr.s   set_period
        move.w  hv_period(a1),d0
.exit   rts

; -> d0.w period of the note of voice a1 at its Fine Tune, 8 of it a step of
; ProTracker's; or 0 and eq. Uses d0-d1/a4
note_period:
        move.w  hv_note(a1),d0
        sub.w   #PERIOD_NOTE,d0
        cmp.w   #PERIOD_NOTES,d0
        bhs.s   .none
        move.b  hv_patch+pb_fine(a1),d1
        asr.b   #3,d1
        ext.w   d1
        cmp.w   #7,d1
        ble.s   .nothigh
        moveq   #7,d1
.nothigh
        cmp.w   #-8,d1
        bge.s   .notlow
        moveq   #-8,d1
.notlow and.w   #15,d1                  ; the rows are 0 to 7, then -8 to -1
        mulu.w  #PERIOD_NOTES,d1
        add.w   d1,d0
        lea     tab_period(pc),a4
        move.w  (a4,d0.w*2),d0
        rts
.none   moveq   #0,d0
        rts

; d0.w period -> that of voice a1, with hv_slide. Uses d0-d1/a4
set_period:
        move.w  d0,hv_period(a1)
        bsr.s   period_slide
        move.w  d0,hv_slide(a1)
        rts

; d0.w period, 1 to 936 -> d0.w its pitch above the note of voice a1 in 1/64
; semitones. Uses d1/a4
period_slide:
        moveq   #0,d1
.octave cmp.w   #PERIOD_OCTAVE,d0
        bhs.s   .inside
        add.w   d0,d0
        add.w   #12*64,d1
        bra.s   .octave
.inside lea     tab_periodpitch-PERIOD_OCTAVE*2(pc),a4
        add.w   (a4,d0.w*2),d1
        move.b  hv_patch+pb_fine(a1),d0
        ext.w   d0
        sub.w   d0,d1
        move.w  hv_note(a1),d0
        lsl.w   #6,d0
        sub.w   d0,d1
        move.w  d1,d0
        rts

; PERIOD: eq = no period, or the first tick of the row, where nothing moves;
; else d0.w = the period of the voice
PERIOD  macro
        bsr.w   known_period
        beq.s   \1
        tst.w   d5
        beq.s   \1
        endm

cmd_period_up:
        PERIOD  .exit
        sub.w   d4,d0
        cmp.w   #PERIOD_TOP,d0
        bge.s   set_period
        moveq   #PERIOD_TOP,d0
        bra.s   set_period
.exit   rts

cmd_period_down:
        PERIOD  .exit
        add.w   d4,d0
        cmp.w   #PERIOD_BOTTOM,d0
        ble.s   set_period
        move.w  #PERIOD_BOTTOM,d0
        bra.s   set_period
.exit   rts

cmd_period_to:
        tst.w   d5
        beq.s   go_period
        tst.b   d4
        beq.s   go_period               ; 0: the speed it had
        move.b  d4,hv_toperiod(a1)
go_period:
        PERIOD  .exit
        move.w  hv_wanted(a1),d1
        beq.s   .exit
        moveq   #0,d2
        move.b  hv_toperiod(a1),d2
        tst.b   hv_tofalls(a1)
        bne.s   .falls
        add.w   d2,d0
        cmp.w   d1,d0
        blt.w   set_period
        bra.s   .there
.falls  sub.w   d2,d0
        cmp.w   d1,d0
        bgt.w   set_period
.there  clr.w   hv_wanted(a1)
        move.w  d1,d0
        bra.w   set_period
.exit   rts

cmd_period_to_volume:
        bsr.s   go_period
cmd_period_volume:
        tst.w   d5
        beq.s   .exit
        move.w  d4,d0
        lsr.w   #4,d0                   ; up, or if that is 0 down
        bne.s   .add
        sub.w   d4,d0
.add    add.w   hv_volume(a1),d0
        bpl.s   .notlow
        moveq   #0,d0
.notlow cmp.w   #VOL_FULL,d0
        ble.s   .store
        moveq   #VOL_FULL,d0
.store  move.w  d0,hv_volume(a1)
.exit   rts

cmd_period_vibrato_volume:
        bsr.s   cmd_period_volume
        bra.s   wobble

cmd_period_vibrato:
        tst.w   d5
        beq.s   wobble
        moveq   #15,d0
        and.w   d4,d0
        beq.s   .depth                  ; 0: the depth it had
        andi.b  #$f0,hv_wobble(a1)
        or.b    d0,hv_wobble(a1)
.depth  and.w   #$f0,d4
        beq.s   wobble
        andi.b  #$0f,hv_wobble(a1)
        or.b    d4,hv_wobble(a1)
wobble: PERIOD  .exit
        move.w  hv_vibrato(a1),d2       ; phase, steps of 4
        move.w  d2,d1
        lsr.w   #2,d1
        and.w   #31,d1
        lea     tab_periodwave(pc),a4
        moveq   #0,d3
        move.b  (a4,d1.w),d3
        moveq   #0,d4
        move.b  hv_wobble(a1),d4
        moveq   #15,d1
        and.w   d4,d1
        mulu.w  d1,d3
        lsr.w   #7,d3
        tst.b   d2
        bpl.s   .first                  ; the first half lowers the note
        neg.w   d3
.first  add.w   d3,d0
        lsr.w   #2,d4
        and.w   #$3c,d4
        add.w   d4,d2
        and.w   #$ff,d2
        move.w  d2,hv_vibrato(a1)
        bsr.w   period_slide
        sub.w   hv_slide(a1),d0
        move.w  d0,hv_bend(a1)
.exit   rts

; Each track has its own loop, and the last one in a row wins.
cmd_loop:
        tst.w   d5
        bne.s   .exit
        tst.b   d4
        bne.s   .back
        move.w  hs_row(a6),hv_looprow(a1)
        rts
.back   tst.b   hv_loops(a1)
        beq.s   .first
        subq.b  #1,hv_loops(a1)
        beq.s   .exit                   ; played often enough
        bra.s   .again
.first  move.b  d4,hv_loops(a1)
.again  move.w  hv_looprow(a1),hs_looped(a6)
.exit   rts

cmd_down:
        neg.l   d3
cmd_up: move.w  hv_slide(a2),d0
        ext.l   d0
        add.l   d3,d0
        bsr.w   clamp_slide
        move.w  d0,hv_slide(a2)
        rts

cmd_slide_to:
        move.w  hv_slide(a2),d0
        ext.l   d0
        bmi.s   .below
        sub.l   d3,d0
        bpl.s   .store
        bra.s   .home
.below  add.l   d3,d0
        bmi.s   .store
.home   moveq   #0,d0
.store  move.w  d0,hv_slide(a2)
        rts

cmd_vibrato:
        lsr.w   #8,d3
        move.w  hv_vibrato(a2),d0
        add.w   d0,d3
        andi.w  #$ff,d3
        move.w  d3,hv_vibrato(a2)
        lea     tab_lfo(pc),a4          ; sine
        move.w  (a4,d0.w*2),d0
        muls.w  d4,d0
        swap    d0
        rol.l   #1,d0                   ; >> 15
        move.w  d0,hv_bend(a2)
        rts

cmd_arpeggio:
        move.l  d5,d0
        divu.w  #3,d0
        swap    d0
        tst.w   d0
        beq.s   .exit                   ; the note itself
        subq.w  #1,d0
        bne.s   .second
        move.w  d3,d4
        lsr.w   #8,d4
.second lsl.w   #6,d4
        move.w  d4,hv_bend(a2)
.exit   rts

cmd_volume_slide:
        lsr.w   #8,d3
        add.w   hv_volume(a2),d3
        sub.w   d4,d3
        bpl.s   .notlow
        moveq   #0,d3
.notlow cmp.w   #VOL_FULL,d3
        ble.s   .store
        moveq   #VOL_FULL,d3
.store  move.w  d3,hv_volume(a2)
        rts

cmd_cut:
        cmp.w   d4,d5
        bne.s   cmd_exit
        clr.w   hv_on(a2)
cmd_exit:
        rts

cmd_delay:
        cmp.w   d4,d5
        beq.w   play_cell
        rts

; ONCE: the rest of the command runs on the first tick of the row only
ONCE    macro
        tst.w   d5
        bne.s   cmd_exit
        endm

; Z on the tick the cell plays: the first, or that of a Note Delay, which only the
; first column can hold. What a command does to the voice waits for it, because
; play_cell loads the patch, the pan and the start again. Uses d0.
play_tick:
        moveq   #0,d0
        cmp.b   #CMD_DELAY,ce_command(a3)
        bne.s   .plays
        move.b  ce_param+1(a3),d0
.plays  cmp.w   d0,d5
        rts

cmd_pan:
        bsr.s   play_tick
        bne.s   cmd_exit
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   cmd_exit                ; there it is the channel of the track
        move.w  d4,hv_pan(a2)
        rts

cmd_offset:
        bsr.s   play_tick
        bne.s   cmd_exit
        cmp.w   #KIND_SAMPLE,hv_kind(a2)
        bne.s   cmd_exit
        move.w  d3,hv_start(a2)
        lsl.l   #8,d3
        cmp.l   hv_end(a2),d3
        bls.s   .inside
        move.l  hv_end(a2),d3           ; loops or ends at once
.inside move.l  d3,hv_pos(a2)
        clr.l   hv_frac(a2)
        rts

cmd_jump:
        ONCE
        move.l  d3,hs_jump(a6)
        rts

cmd_break:
        ONCE
        move.w  d4,hs_break(a6)
        rts

; The last start of this track plus a signed step. Past the end it is 0; before
; the beginning it is the last whole number of steps inside the sample, so both
; ways visit the same places, also in a sample with twice the bytes.
cmd_step:
        bsr.s   play_tick
        bne.s   .exit
        cmp.w   #KIND_SAMPLE,hv_kind(a2)
        bne.s   .exit
        ext.l   d3
        moveq   #0,d1
        move.w  hv_start(a2),d1
        add.l   d3,d1
        bpl.s   .ahead
        neg.l   d3
        move.l  hv_end(a2),d1
        subq.l  #1,d1
        bmi.s   .first                  ; no sample
        lsr.l   #8,d1
        divu.l  d3,d1
        mulu.l  d3,d1
.ahead  move.l  d1,d0
        lsl.l   #8,d0
        cmp.l   hv_end(a2),d0
        blo.s   .start
.first  moveq   #0,d0
        moveq   #0,d1
.start  move.w  d1,hv_start(a2)
        move.l  d0,hv_pos(a2)
        clr.l   hv_frac(a2)
.exit   rts

cmd_speed:
        tst.w   d5
        bne.s   .exit
        tst.w   d4
        beq.s   .exit
        move.w  d4,hs_speed(a6)
.exit   rts

cmd_tempo:
        tst.w   d5
        bne.s   .exit
        tst.w   d3
        beq.s   .exit                   ; it would never end
        move.w  d3,hs_tempo(a6)
.exit   rts

cmd_set:
        bsr.w   play_tick
        bne.s   no_param
        move.w  d3,d1
        lsr.w   #8,d1
        move.l  d4,d2
        bsr.s   find_param
        beq.w   store_param
no_param:
        rts

cmd_slide_param:
        move.w  d3,d1
        lsr.w   #8,d1
        bsr.s   find_param
        bne.s   no_param
        moveq   #0,d2
        move.b  (a4),d2
        extb.l  d4
        add.l   d4,d2
        bra.s   store_param

; a0 work memory, d0.w track, d1.w parameter number, d2.w value -> d0 = 0, or
; -1: no such track or number. The track means nothing for the effect block.
hy_set_param:
        movem.l d2/a4-a5,-(sp)
        bsr.w   find_track
        bne.s   .exit
        andi.l  #$ffff,d2
        bsr.s   find_param
        bne.s   .exit
        bsr.s   store_param
        moveq   #0,d0
.exit   movem.l (sp)+,d2/a4-a5
        rts

; a0 work memory, a1 voice, d1.w parameter number -> a4 its byte, a5 its limit,
; d0 = 0; or -1 and ne: no such number. Uses only those.
find_param:
        lea     tab_limits(pc),a5
        moveq   #0,d0
        move.w  d1,d0
        cmp.w   #PATCH_SIZE,d0
        bhs.s   .effect
        lea     hv_patch(a1,d0.w),a4
        adda.w  d0,a5
        move.w  hv_kind(a1),d0
        beq.s   .bad                    ; no instrument yet
        cmp.w   #KIND_FROZEN,d0
        bne.s   .live
        moveq   #KIND_SYNTH,d0          ; the same patch, but its level follows
        cmp.w   #pb_switches,d1         ; the switches it was rendered with
        beq.s   .bad
.live   subq.w  #1,d0
        mulu.w  #PATCH_SIZE,d0
        adda.w  d0,a5
        moveq   #0,d0
        rts
.effect sub.w   #EFFECT_PARAMS,d0
        cmp.w   #EFFECT_SIZE,d0
        bhs.s   .bad
        lea     hs_effects(a0,d0.w),a4
        lea     3*PATCH_SIZE(a5,d0.w),a5
        moveq   #0,d0
        rts
.bad    moveq   #-1,d0
        rts

; d2.l value, held between 0 and the limit; a reserved byte has the limit 0.
; Registers from find_param; uses d0-d2
store_param:
        tst.l   d2
        bpl.s   .notlow
        moveq   #0,d2
.notlow moveq   #0,d0
        move.b  (a5),d0
        cmp.l   d0,d2
        bls.s   .inside
        move.l  d0,d2
.inside move.b  d2,(a4)
        move.l  #NO_PITCH,hv_pitch(a1)
        cmp.w   #EFFECT_PARAMS+ef_master,d1
        beq.s   set_master
        cmp.w   #EFFECT_PARAMS+ef_knee,d1
        beq.s   set_master
        rts

; a0 work memory: master level and knee of the effect block -> what the output
; stage reads; uses d0-d1. The knee is at 1/4 to nearly all of full scale.
set_master:
        moveq   #0,d0
        move.b  hs_effects+ef_master(a0),d0
        move.w  d0,d1
        lsr.w   #7,d1
        add.w   d1,d0                   ; 0-256
        move.l  d0,hs_master(a0)
        btst    #EF_LIMIT,hs_switches+1(a0)
        beq.s   .hard
        moveq   #0,d0
        move.b  hs_effects+ef_knee(a0),d0
        mulu.w  #96,d0
        add.w   #8192,d0
        move.l  d0,hs_kneehigh(a0)
        move.l  #32767,d1
        sub.l   d0,d1
        move.l  d1,hs_softroom(a0)
        neg.l   d0
        move.l  d0,hs_kneelow(a0)
        move.l  #1<<22,d0
        divu.l  d1,d0
        move.l  d0,hs_softstep(a0)
.hard   rts

; ------------------------------------------------- control work, per slice

; One slice of an envelope. a0 envelope, a1 its four patch bytes (attack,
; decay, sustain, release), a4 tab_env -> d0 level; uses d1, d2
envelope:
        move.l  (a0),d0
        moveq   #0,d1
        move.w  en_stage(a0),d2
        subq.w  #2,d2
        beq.s   .decay
        bgt.s   .late
        move.b  (a1),d1
        add.l   (a4,d1.l*4),d0
        cmp.l   #ENV_FULL,d0
        blo.s   .store
        move.l  #ENV_FULL,d0
        move.w  #2,en_stage(a0)
.store  move.l  d0,(a0)
        rts
.decay  move.b  1(a1),d1
        sub.l   (a4,d1.l*4),d0
        moveq   #0,d2
        move.b  2(a1),d2
        mulu.l  #$808080,d2
        cmp.l   d2,d0
        bgt.s   .store
        move.w  #3,en_stage(a0)
        move.l  d2,d0
        move.l  d0,(a0)
        rts
.late   subq.w  #2,d2
        beq.s   .release
        move.b  2(a1),d1
        mulu.l  #$808080,d1
        move.l  d1,d0
        move.l  d0,(a0)
        rts
.release
        move.b  3(a1),d1
        sub.l   (a4,d1.l*4),d0
        bpl.s   .store
        moveq   #0,d0
        move.l  d0,(a0)
        rts

; Adds d2.w (1/64 semitones) x a level that falls from ENV_FULL to 0 to the
; pitch d0. a0 level, d1 time byte, a4 tab_env -> d2 what was added; uses d4
fade:
        move.l  (a0),d4
        sub.l   (a4,d1.l*4),d4
        bpl.s   .on
        moveq   #0,d4
.on     move.l  d4,(a0)
        swap    d4
        muls.w  d4,d2
        swap    d2
        rol.l   #1,d2                   ; >> 15
        ext.l   d2
        add.l   d2,d0
        rts

; The same for the acid voice, whose level falls as a capacitor empties: by a
; share of what is left. Uses d3/d4/a4
fall:
        lea     tab_fall(pc),a4
fall_by:
        move.w  (a4,d1.l*2),d1
        move.l  (a0),d4
        move.l  d4,d3
        swap    d3
        mulu.w  d1,d3
        mulu.w  d4,d1
        clr.w   d1
        swap    d1
        add.l   d1,d3                   ; level x share >> 16
        sub.l   d3,d4
        move.l  d4,(a0)
        swap    d4
        muls.w  d4,d2
        swap    d2
        rol.l   #1,d2                   ; >> 15
        ext.l   d2
        add.l   d2,d0
        rts

; Pitch d0 in 1/64 semitones above the base note, voice a2, d2 = least shift
; (it folds a pitch that is too high down by octaves) -> d0 step; uses d1, a0
pitch_step:
        add.l   #64*768,d0              ; never negative
        divu.w  #768,d0
        move.w  hv_shift(a2),d1
        sub.w   d0,d1
        cmp.w   d2,d1
        bge.s   .octave
        move.w  d2,d1
.octave clr.w   d0
        swap    d0
        lea     tab_pitch(pc),a0
        move.w  (a0,d0.l*2),d0
        mulu.w  hv_mant(a2),d0
        lsr.l   d1,d0
        bne.s   .moves
        moveq   #1,d0                   ; the run length divides by it
.moves  rts

; d0 step, d1.l wave (0 saw, 1 square, 2 triangle, 3 sine, 4 noise) -> a0 the
; table without harmonics above half the mix rate; uses d0, d1
wave_table:
        bfffo   d0{0:32},d0
        lsl.w   #5,d1
        add.w   d0,d1
        lea     tab_octave(pc),a0
        move.b  (a0,d1.l),d1
        moveq   #12,d0
        lsl.l   d0,d1
        lea     tab_waves(pc),a0
        adda.l  d1,a0
        rts

; The gains of voice a2 in the second work memory, d1 bytes on, as control makes
; them. d0 level before the volume, 0-32768, a5 patch; keeps d0; uses d1-d4/a0
second_gains:
        lea     (a2,d1.w),a0
        tst.w   hv_on(a0)
        beq.s   .silent
        moveq   #0,d1
        move.b  hv_patch+pb_volume(a0),d1
        move.w  d1,d2
        lsr.w   #7,d2
        add.w   d2,d1
        mulu.w  d0,d1
        lsr.l   #8,d1
        mulu.w  hv_volume(a0),d1
        lsr.l   #6,d1
        move.w  hv_pan(a2),d4
        moveq   #0,d2
        move.b  pb_pan(a5),d2
        add.w   d2,d4
        sub.w   #256,d4
        move.w  #128,d2
        move.w  d2,d3
        tst.w   d4
        ble.s   .toleft
        cmp.w   #127,d4
        blt.s   .right
        move.w  #128,d4
.right  sub.w   d4,d2
        bra.s   .panned
.toleft add.w   d4,d3
        bpl.s   .panned
        moveq   #0,d3
.panned mulu.w  d1,d2
        mulu.w  d1,d3
        moveq   #(1<<SW_FILTER)|(1<<SW_DRIVE),d4
        and.b   hv_patch+pb_switches(a2),d4
        subq.b  #1<<SW_FILTER,d4        ; a filter without drive leaves two bits of
        beq.s   .room                   ; room, see control
        moveq   #2,d4
.room   add.w   #9,d4
        lsr.l   d4,d2
        lsr.l   d4,d3
        move.w  d2,hv_gainl(a0)
        move.w  d3,hv_gainr(a0)
.silent rts

; a2 voice, a5 its patch -> d0 = 0: the voice has ended. Sets hv_step, the
; gains, hv_drive, hv_type and what the oscillators need; for a filter
; d5 = frequency, d6 = damping.
; Uses d0-d7/a0-a1/a4-a5
; A steady voice: settle left a key when a slice ended with nothing on the move.
; While every value below is as it was then, this whole routine would write
; what the record already holds, and it is left out. Every change of the patch,
; of the instrument and every note on sets hv_pitch to NO_PITCH, a note on or
; off moves the envelope stage, and the commands, the tick and the host reach
; the voice through the five words compared here. Nothing has to clear the key.
control:
        move.l  hv_skey(a2),d0
        beq.s   .work
        bchg    #31,d0
        cmp.l   hv_pitch(a2),d0
        bne.s   .woke
        cmp.w   #3,hv_amp+en_stage(a2)
        bne.s   .woke
        move.l  hv_volume(a2),d0        ; and hv_slide
        cmp.l   hv_svolume(a2),d0
        bne.s   .woke
        move.w  hv_bend(a2),d0
        cmp.w   hv_sbend(a2),d0
        bne.s   .woke
        move.w  hv_note(a2),d0
        cmp.w   hv_snote(a2),d0
        bne.s   .woke
        move.w  hv_pan(a2),d0
        cmp.w   hv_span(a2),d0
        bne.s   .woke
        tst.w   hs_second(a6)
        bne.s   .woke
        tst.l   hs_duck(a6)
        bne.s   .woke
.skip   move.w  hv_ssend(a2),hs_sendgain(a6)
        move.w  hv_sgainl(a2),hv_gainl(a2)
        moveq   #1,d0
        rts
.woke   clr.l   hv_skey(a2)             ; this slice is made anew: its key is void
.work   lea     tab_env(pc),a4
        lea     hv_amp(a2),a0
        lea     pb_attack(a5),a1
        bsr.w   envelope
        tst.l   d0
        beq.w   .exit

; level x volume x pan. Full level is 2048, or 8192 after a filter without
; drive, whose loop leaves two bits of room, or 1024 for the acid voice, which
; hc_level makes louder.
        clr.w   d0
        swap    d0
        move.w  d0,d1
        lsr.w   #8,d1
        lsr.w   #6,d1
        add.w   d1,d0                   ; 0-32768
        move.w  hs_second(a6),d1
        beq.s   .onebus
        bsr.w   second_gains
.onebus moveq   #0,d1
        move.b  pb_volume(a5),d1
        move.w  d1,d2
        lsr.w   #7,d2
        add.w   d2,d1                   ; 0-256
        mulu.w  d1,d0
        lsr.l   #8,d0                   ; 0-32768
        mulu.w  hv_volume(a2),d0
        lsr.l   #6,d0                   ; the same
        tst.l   hs_duck(a6)             ; step 9: ducking
        beq.s   .noduck
        bsr.w   mix_duck
.noduck
        tst.l   hs_mute(a6)
        beq.s   .sounds
        move.l  a2,d1                   ; the track of this voice
        sub.l   a6,d1
        sub.l   #hs_voices,d1
        divu.w  #hv_sizeof,d1
        cmp.w   #32,d1                  ; btst counts from 0 again at 32
        bhs.s   .sounds
        move.l  hs_mute(a6),d2
        btst    d1,d2
        beq.s   .sounds
        moveq   #0,d0                   ; it runs on in silence, its sends too
.sounds move.w  #128,d2
        move.w  d2,d3
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   .panned                 ; four channels have no pan
        move.w  hv_pan(a2),d1
        moveq   #0,d2
        move.b  pb_pan(a5),d2
        add.w   d2,d1
        sub.w   #256,d1                 ; both centre = 0
        move.w  #128,d2                 ; d3 has its 128 from above
        tst.w   d1
        ble.s   .toleft
        cmp.w   #127,d1
        blt.s   .right
        move.w  #128,d1
.right  sub.w   d1,d2
        bra.s   .panned
.toleft add.w   d1,d3
        bpl.s   .panned
        moveq   #0,d3
.panned move.w  d0,hs_sendgain(a6)      ; sends come before the pan
        mulu.w  d0,d2
        mulu.w  d0,d3
        moveq   #12,d4
        cmp.w   #KIND_ACID,hv_kind(a2)
        beq.s   .unity
        moveq   #11,d4
        move.b  pb_switches(a5),d0
        and.b   #(1<<SW_FILTER)|(1<<SW_DRIVE),d0
        cmp.b   #1<<SW_FILTER,d0
        bne.s   .unity
        moveq   #9,d4
.unity  lsr.l   d4,d2
        lsr.l   d4,d3
        move.w  d2,hv_gainl(a2)
        move.w  d3,hv_gainr(a2)

; from here d6 = 0: sample voice, 1: subtractive voice
        move.w  hv_kind(a2),d6
        subq.w  #KIND_SAMPLE,d6
        beq.s   .lfo
        cmp.w   #KIND_ACID-KIND_SAMPLE,d6
        beq.w   acid_control
        bhi.w   frozen_control
        addq.l  #SYNTH_SHIFT,a5

; LFO -> d7, -32767 to 32767
.lfo    moveq   #0,d7
        tst.w   pb_lfopitch(a5)         ; both depths
        bne.s   .lforuns
        tst.w   d6
        beq.s   .nolfo
        tst.b   ps_poslfo-SYNTH_SHIFT(a5) ; best-ever plan step 7
        bne.s   .lforuns
        tst.b   ps_lfowidth-SYNTH_SHIFT(a5)
        bne.s   .lforuns
        tst.b   ps_vowellfo-SYNTH_SHIFT(a5) ; step 6, vowel filter
        beq.s   .nolfo
.lforuns
        moveq   #0,d0
        move.b  pb_lforate(a5),d0
        lea     tab_lforate(pc),a0
        move.l  (a0,d0.l*4),d0
        add.l   d0,hv_lfo(a2)
        moveq   #3,d0
        and.b   pb_lfoshape(a5),d0
        lsl.w   #8,d0
        move.b  hv_lfo(a2),d0
        lea     tab_lfo(pc),a0
        move.w  (a0,d0.l*2),d7
.nolfo

; pitch in 1/64 semitones above the base note -> step
        moveq   #0,d3
        move.w  hv_note(a2),d3
        moveq   #SYNTH_BASE,d0
        tst.w   d6
        bne.s   .based
        moveq   #0,d0
        move.b  pb_base(a5),d0
.based  sub.l   d0,d3                   ; semitones, for the key follow too
        move.b  hv_patch+pb_transpose(a2),d0
        extb.l  d0
        add.l   d3,d0
        lsl.l   #6,d0
        move.b  hv_patch+pb_fine(a2),d1
        extb.l  d1
        add.l   d1,d0
        move.w  hv_slide(a2),d1
        add.w   hv_bend(a2),d1
        ext.l   d1
        add.l   d1,d0
        moveq   #0,d1
        tst.w   d7                      ; LFO at 0 or none: the product is 0,
        beq.s   .unbent                 ; d0 and d1 as the multiply leaves them
        move.b  pb_lfopitch(a5),d1
        muls.w  d7,d1
        swap    d1
        rol.l   #1,d1                   ; >> 15
        ext.l   d1
        add.l   d1,d0
.unbent tst.w   d6
        bne.s   .synth
        cmp.l   hv_pitch(a2),d0
        beq.s   .pitched
        move.l  d0,hv_pitch(a2)
        moveq   #6,d2                   ; 1024.0 at most
        bsr.w   pitch_step
        move.l  d0,hv_step(a2)
        bra.s   .pitched

.synth  move.b  ps_penvamount-SYNTH_SHIFT(a5),d2
        beq.s   .nopenv
        ext.w   d2
        lsl.w   #6,d2
        moveq   #0,d1
        move.b  ps_penvdecay-SYNTH_SHIFT(a5),d1
        lea     hv_penv(a2),a0
        bsr.w   fade
.nopenv move.w  hv_glidefrom(a2),d2
        beq.s   .noglide
        moveq   #0,d1
        move.b  ps_glide-SYNTH_SHIFT(a5),d1
        lea     hv_glide(a2),a0
        bsr.w   fade
        move.w  d2,hv_glidenow(a2)
.noglide
        bsr.w   oscillators
.pitched
        btst    #SW_DRIVE,hv_patch+pb_switches(a2)
        beq.s   .nodrive
        moveq   #0,d0
        move.b  pb_drive(a5),d0
        lea     tab_drive(pc),a0
        move.w  (a0,d0.l*2),d0
        btst    #SW_FILTER,hv_patch+pb_switches(a2)
        beq.s   .drive
        lsl.w   #2,d0                   ; the filter's two bits of room
.drive  move.w  d0,hv_drive(a2)
.nodrive
        cmp.w   #KIND_SYNTH,hv_kind(a2) ; best-ever plan step 7
        bne.s   .plain
        cmp.b   #WAVE_TABLES,hv_patch+ps_wave1(a2)
        blo.s   .nowaves
        bsr.w   waves_control
.nowaves
        tst.b   ps_vowelamount-SYNTH_SHIFT(a5) ; step 6, vowel filter
        beq.s   .novowel
        bsr.w   vowel_control
        bra.s   .voweled
.novowel
        clr.w   hv_vowelto(a2)
.voweled
; Both read the filter envelope. The filter moves it on; without the filter it
; moves here, once for both.
        btst    #SW_FILTER,hv_patch+pb_switches(a2)
        bne.s   .plain
        move.b  ps_posenv-SYNTH_SHIFT(a5),d0
        or.b    ps_vowelenv-SYNTH_SHIFT(a5),d0
        beq.s   .plain
        lea     hv_fenv(a2),a0
        lea     pb_fattack(a5),a1
        bsr.w   envelope
.plain
        btst    #SW_FILTER,hv_patch+pb_switches(a2)
        beq.w   settle

; cutoff + envelope x amount + LFO x depth + key follow -> d0, 256 = one step
; of tab_cutoff. Cutoff 0-232 is that step; the last 23 go on to the table end.
        lea     hv_fenv(a2),a0
        lea     pb_fattack(a5),a1
        bsr.w   envelope
        swap    d0
        move.b  pb_fenvamount(a5),d1
        ext.w   d1
        muls.w  d1,d0
        asr.l   #6,d0
        moveq   #0,d1
        move.b  pb_cutoff(a5),d1
        cmp.w   #CUT_BEND,d1
        bls.s   .straight
        mulu.w  #CUT_STEEP,d1
        sub.l   #CUT_BEND*(CUT_STEEP-256),d1
        bra.s   .bent
.straight
        lsl.l   #8,d1
.bent   add.l   d1,d0
        moveq   #0,d1
        move.b  pb_lfocutoff(a5),d1
        muls.w  d7,d1
        asr.l   #7,d1
        add.l   d1,d0
        moveq   #0,d1
        move.b  pb_follow(a5),d1
        muls.w  d3,d1
        muls.l  #686,d1                 ; 255 = an octave per octave
        asr.l   #8,d1
        add.l   d1,d0
        bpl.s   .notlow
        moveq   #0,d0
.notlow cmp.l   #CUT_TOP*256,d0
        ble.s   .cutoff
        move.l  #CUT_TOP*256,d0
; Damping first: with the cutoff it is all the coefficients are made from.
.cutoff moveq   #0,d4
        move.b  pb_type(a5),d4
        move.w  d4,hv_type(a2)
        lsl.w   #8,d4
        move.b  pb_resonance(a5),d4
        lea     tab_damping(pc),a0
        moveq   #0,d6
        move.w  (a0,d4.l*2),d6          ; k x 256
        move.l  d0,d1
        lsr.l   #8,d1
        move.l  d1,d2                   ; the place in tab_cutoff
        sub.w   #255,d1
        ble.s   .ring
        lsr.w   #1,d1                   ; a low pass above 4767 Hz would ring
        add.w   d1,d6                   ; past the two bits of room
.ring   move.l  d6,hv_fk(a2)

; A steady filter: the same cutoff (17 bits) and damping (15 bits) as in the
; last slice give the same coefficients, and hv_ffine still has them. The two
; spare words of the envelopes hold that pair, inverted: never 0, so cleared
; memory holds none. Only this place writes them and hv_ffine.
        tst.w   d6
        bmi.s   .nokey                  ; no room for this damping
        move.l  d6,d7
        swap    d7
        add.l   d7,d7
        or.l    d0,d7
        not.l   d7
        cmp.w   hv_fenv+en_pad(a2),d7
        bne.s   .newkey
        swap    d7
        cmp.w   hv_amp+en_pad(a2),d7
        bne.s   .newhigh
        movem.w hv_ffine(a2),d0-d1/d4/d7
        bra.w   .steady
.nokey  moveq   #0,d7
.newkey swap    d7
.newhigh
        move.w  d7,hv_amp+en_pad(a2)
        swap    d7
        move.w  d7,hv_fenv+en_pad(a2)
        lea     tab_cutoff(pc),a0
        lea     (a0,d2.l*4),a0
        move.l  (a0)+,d5
        move.l  (a0),d2
        sub.l   d5,d2
        and.l   #$ff,d0
        muls.l  d0,d2
        asr.l   #8,d2
        add.l   d2,d5                   ; g = tan(pi x cutoff / rate) x 2^24

; The filter loops solve the filter exactly for each sample, with
; A = g / (1 + g(g + k)), B = A(g + k) and G = g. All three are words with one
; shift, so that G has 13 bits at every cutoff.
        bfffo   d5{0:32},d7
        moveq   #19,d2
        sub.l   d7,d2
        addq.l  #5,d7                   ; the shift, 10 to 21
        move.l  d5,d4
        lsr.l   d2,d4                   ; G, 4096-8191
        move.l  d5,d1
        moveq   #12,d0
        lsr.l   d0,d1
        move.l  d6,d0
        lsl.l   #4,d0
        add.l   d0,d1                   ; g + k, x 4096
        mulu.w  d4,d1
        move.l  d1,d2
        lsr.l   d7,d2
        lsr.l   #1,d2
        add.l   #2048,d2                ; 1 + g(g + k), x 2048
        move.l  #1<<26,d0
        divu.w  d2,d0                   ; 1 / that, x 32768
        moveq   #12,d2
        lsr.l   d2,d1
        mulu.w  d0,d1
        moveq   #15,d2
        lsr.l   d2,d1                   ; B
        mulu.w  d4,d0
        lsr.l   d2,d0                   ; A
.steady
        lea     hv_fnext(a2),a0
        movem.l hv_ffine(a2),d3/d5
        movem.l d3/d5,hv_fnow-hv_fnext(a0)
        movem.w d0-d1/d4/d7,hv_ffine(a2)
        move.w  d5,d2
        bne.s   .goeson
        movem.w d0-d1/d4/d7,hv_fnow-hv_fnext(a0)
        bra.s   .ends

; Both ends of the slice get the smaller shift of the two; the next slice starts
; from hv_ffine, else a cutoff that fell would never get its low bits back.
.goeson sub.w   d7,d2
        beq.s   .ends
        bgt.s   .finer
        neg.w   d2
        sub.w   d2,d7
        lsr.w   d2,d0
        lsr.w   d2,d1
        lsr.w   d2,d4
        bra.s   .ends
.finer  movem.w hv_fnow-hv_fnext(a0),d3/d5-d6
        lsr.w   d2,d3
        lsr.w   d2,d5
        lsr.w   d2,d6
        movem.w d3/d5-d6,hv_fnow-hv_fnext(a0)
.ends   movem.w d0-d1/d4/d7,(a0)
        bra.s   settle
.exit   rts

; The end of control for a sample, synth or frozen voice that sounds. Leaves the
; steady key when a second run of control on this record would change nothing
; in it: both envelopes hold their sustain level (a pure product of the patch),
; no LFO, pitch envelope, glide, noise, wavetable or vowel filter runs, the
; ducker and the second work memory are off and the filter has the same
; coefficients at both ends of the slice. a2 voice -> d0 = 1; uses d1
settle:
        moveq   #1,d0
        cmp.w   #3,hv_amp+en_stage(a2)
        bne.w   .moves
        tst.w   hs_second(a6)
        bne.w   .moves
        tst.l   hs_duck(a6)
        bne.w   .moves
        move.w  hv_kind(a2),d1
        subq.w  #KIND_SYNTH,d1
        bmi.s   .sample
        bne.s   .glide                  ; a frozen voice has only its glide
        move.b  hv_patch+ps_poslfo(a2),d1
        or.b    hv_patch+ps_lfowidth(a2),d1
        or.b    hv_patch+ps_vowellfo(a2),d1
        or.b    hv_patch+ps_vowelamount(a2),d1
        bne.w   .moves
        tst.w   hv_patch+SYNTH_SHIFT+pb_lfopitch(a2) ; both depths
        bne.w   .moves
        cmp.b   #WAVE_NOISE,hv_patch+ps_wave1(a2)
        bhs.w   .moves                  ; noise or a wavetable
        cmp.b   #WAVE_NOISE,hv_patch+ps_wave2(a2)
        beq.w   .moves
        tst.b   hv_patch+ps_penvamount(a2)
        beq.s   .nopenv
        tst.l   hv_penv(a2)
        bne.w   .moves
.nopenv btst    #SW_FILTER,hv_patch+pb_switches(a2)
        bne.s   .glide
        move.b  hv_patch+ps_posenv(a2),d1 ; these two move the filter envelope
        or.b    hv_patch+ps_vowelenv(a2),d1 ; without a filter
        beq.s   .glide
        cmp.w   #3,hv_fenv+en_stage(a2)
        bne.w   .moves
.glide  tst.w   hv_glidefrom(a2)
        beq.s   .filter
        tst.l   hv_glide(a2)
        bne.w   .moves
        bra.s   .filter
.sample tst.w   hv_patch+pb_lfopitch(a2)
        bne.w   .moves
.filter cmp.w   #KIND_FROZEN,hv_kind(a2)
        beq.s   .key
        btst    #SW_FILTER,hv_patch+pb_switches(a2)
        beq.s   .key
        cmp.w   #3,hv_fenv+en_stage(a2)
        bne.w   .moves
        move.l  hv_ffine(a2),d1
        cmp.l   hv_fnow(a2),d1
        bne.w   .moves
        cmp.l   hv_fnext(a2),d1
        bne.w   .moves
        move.l  hv_ffine+4(a2),d1
        cmp.l   hv_fnow+4(a2),d1
        bne.w   .moves
        cmp.l   hv_fnext+4(a2),d1
        bne.w   .moves
.key    move.l  hv_pitch(a2),d1
        bchg    #31,d1
        move.l  d1,hv_skey(a2)
        move.l  hv_volume(a2),hv_svolume(a2)
        move.w  hv_bend(a2),hv_sbend(a2)
        move.w  hv_note(a2),hv_snote(a2)
        move.w  hv_pan(a2),hv_span(a2)
        move.w  hs_sendgain(a6),hv_ssend(a2)
        move.w  hv_gainl(a2),hv_sgainl(a2)
.moves  rts

; Steps, tables, pulse width, level and noise of a subtractive voice.
; a2 voice, d0 pitch, d7 LFO; keeps d3, d7 and a5; uses d0-d2/d4/a0
; A new wave, or a change of oscillator 2, needs hv_pitch = NO_PITCH.
oscillators:
        cmp.l   hv_pitch(a2),d0
        beq.s   .samepitch
        move.l  d0,hv_pitch(a2)
        move.l  d0,d4
        moveq   #1,d2                   ; below half the mix rate
        bsr.w   pitch_step
        move.l  d0,hv_step1(a2)
        moveq   #0,d1
        move.b  hv_patch+ps_wave1(a2),d1
        cmp.b   #WAVE_TABLES,d1         ; best-ever plan step 7: a wavetable
        bhs.s   .saw                    ; that was not built is a saw
        cmp.b   #WAVE_PULSE,d1
        bne.s   .table1
.saw    moveq   #0,d1                   ; a pulse is two reads of the saw
.table1 bsr.w   wave_table
        move.l  a0,hv_table1(a2)
        move.l  a0,hv_table2(a2)        ; a pulse reads it at level 0
        cmp.b   #2,hv_patch+ps_voices(a2)
        bcs.s   .alone
        cmp.b   #WAVE_NOISE,hv_patch+ps_wave1(a2)
        bhi.s   .alone                  ; a wavetable plays one voice
        bsr.w   unison_steps
.alone
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        beq.s   .samepitch
        move.b  hv_patch+ps_pitch2(a2),d0
        extb.l  d0
        lsl.l   #6,d0
        add.l   d4,d0
        move.b  hv_patch+ps_detune2(a2),d1
        extb.l  d1
        add.l   d1,d0
        bsr.w   pitch_step
        move.l  d0,hv_step2(a2)
        moveq   #0,d1
        move.b  hv_patch+ps_wave2(a2),d1
        bsr.w   wave_table
        move.l  a0,hv_table2(a2)
.samepitch
        moveq   #0,d0
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        beq.s   .level
        move.b  hv_patch+ps_level2(a2),d0
        move.w  d0,d1
        lsr.w   #7,d1
        add.w   d1,d0
        lsr.w   #1,d0
.level  move.w  d0,hv_level2(a2)

; Noise jumps to another place of its table every slice: a table that repeats
; at the pitch of the note is a tone.
        move.l  hv_seed(a2),d0
        cmp.b   #WAVE_NOISE,hv_patch+ps_wave1(a2)
        bne.s   .nonoise1
        mulu.l  #1664525,d0
        add.l   #1013904223,d0
        move.l  d0,hv_phase1(a2)
.nonoise1
        cmp.b   #WAVE_NOISE,hv_patch+ps_wave2(a2)
        bne.s   .nonoise2
        mulu.l  #1664525,d0
        add.l   #1013904223,d0
        move.l  d0,hv_phase2(a2)
.nonoise2
        move.l  d0,hv_seed(a2)

        moveq   #0,d0
        move.b  hv_patch+ps_width(a2),d0
        lsl.l   #8,d0
        moveq   #0,d1
        move.b  hv_patch+ps_lfowidth(a2),d1
        muls.w  d7,d1
        asr.l   #7,d1
        add.l   d1,d0
        cmp.l   #1*256,d0               ; 1 to 255 of 256: a pulse never stops
        bge.s   .wide
        move.w  #1*256,d0
.wide   cmp.l   #255*256,d0
        ble.s   .width
        move.w  #255*256,d0
.width  swap    d0
        clr.w   d0
        move.l  d0,hv_width(a2)
        rts

; Unison, plan section 5.4: 2 to 7 oscillators of wave 1. Pairs lie around the note
; and a pair has one oscillator on each side, so each side is one block of words.
; An odd number has one more in the middle, which is the voice's own oscillator 1.

; a2 synth voice with hv_step1 -> hv_usteps and hv_utable; uses d0-d1/a0
unison_steps:
        movem.l d2-d7/a1/a3,-(sp)
        moveq   #0,d7
        move.b  hv_patch+ps_voices(a2),d7
        lsr.w   #1,d7                   ; pairs, 1-3
        move.w  d7,d0
        subq.w  #1,d0
        mulu.w  d7,d0
        lsr.w   #1,d0                   ; rows of tab_unison before those of
        mulu.w  #UNISON_ROW,d0          ; this number of pairs: 0, 1 or 3
        moveq   #0,d1
        move.b  hv_patch+ps_unidetune(a2),d1
        add.l   d1,d1
        add.l   d1,d0
        lea     tab_unison(pc),a1
        adda.l  d0,a1
        move.l  hv_step1(a2),d6
        bfffo   d6{0:32},d5
        move.l  d6,d4
        lsl.l   d5,d4
        swap    d4                      ; the 16 highest bits of the step
        addq.w  #4,d5
        lea     hv_ustep(a2),a3
.pair   move.w  (a1),d1                 ; f = 2^(cents / 1200) - 1
        lea     UNISON_ROW(a1),a1
        move.w  d4,d0
        mulu.w  d1,d0                   ; step x f
        move.l  d0,d2
        swap    d2
        mulu.w  d1,d2
        lsr.l   #4,d2                   ; step x f x f
        move.l  d6,d3
        sub.l   d2,d0
        lsr.l   d5,d0
        sub.l   d0,d3                   ; down: 1 / (1 + f) = 1 - f + f x f
        lsr.l   d5,d2
        add.l   d2,d0
        add.l   d6,d0                   ; up
        bchg    #16,d7                  ; every second pair the other way round
        beq.s   .thisway
        exg     d0,d3
.thisway
        move.l  d3,SIDE_PHASES(a3)
        move.l  d0,(a3)+
        subq.w  #1,d7
        bne.s   .pair
        move.l  hv_ustep(a2),d0         ; the highest of all
        moveq   #0,d1
        move.b  hv_patch+ps_wave1(a2),d1
        cmp.b   #WAVE_PULSE,d1
        bne.s   .table
        moveq   #0,d1
.table  bsr.w   wave_table
        move.l  a0,hv_utable(a2)
        movem.l (sp)+,d2-d7/a1/a3
        rts

; The pairs of one slice into hs_sides, and the gains of unison_fold.
; a2 voice, a6 work memory -> d0 = 0: hs_scratch is ready too, else the loop of the
; voice's own oscillators has to fill it; uses d0-d7/a0-a1/a4
unison_sides:
        move.l  a3,-(sp)
        moveq   #0,d7
        move.b  hv_patch+ps_voices(a2),d7
        lea     tab_unisonlevel(pc),a0
        moveq   #0,d4
        move.w  (a0,d7.l*2),d4          ; one oscillator x 32768
        move.l  #8192,d5                ; its peak
        cmp.b   #WAVE_PULSE,hv_patch+ps_wave1(a2)
        bne.s   .level

; A narrow pulse has up to twice the peak: seven of them must fit in a word.
        move.l  hv_width(a2),d5
        bmi.s   .broad
        neg.l   d5
.broad  clr.w   d5
        swap    d5
        lsr.l   #2,d5
        moveq   #0,d1
        move.w  hv_level2(a2),d1
        lsl.l   #6,d1
        move.l  #32767,d0
        sub.l   d1,d0
        moveq   #15,d1
        lsl.l   d1,d0
        move.l  d5,d2
        mulu.w  d7,d2
        divu.l  d2,d0
        cmp.l   d4,d0
        bcc.s   .level
        move.l  d0,d4
.level
; Oscillator 2 keeps its level: with an odd number it is in the middle block, which
; gets the gain of one oscillator; with an even number it is that block alone.
        moveq   #0,d6
        move.w  hv_level2(a2),d6
        move.w  d6,hs_level2(a6)
        btst    #0,d7
        beq.s   .even
        moveq   #15,d1
        lsl.l   d1,d6
        divu.w  d4,d6
        move.l  #32767,d0
        sub.l   d5,d0
        lsr.l   #6,d0
        cmp.w   d0,d6
        bls.s   .second
        move.w  d0,d6
.second move.w  d6,hv_level2(a2)
        move.l  d4,d6
        bra.s   .middle
.even   lsl.l   #8,d6
.middle cmp.l   #32767,d6
        ble.s   .fits
        move.w  #32767,d6
.fits   move.w  d6,hs_middle(a6)

; Equal power: near and far side get cos and sin of 45 degrees x spread. The sum of
; the sides gets cos, their difference sin.
        cmp.b   #WAVE_PULSE,hv_patch+ps_wave1(a2)
        bne.s   .whole
        add.l   d4,d4                   ; unison_width leaves half
.whole  moveq   #1,d0
        moveq   #WAVE_SINE,d1
        bsr.w   wave_table
        moveq   #0,d1
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   .spread                 ; a channel of its own is mono
        move.b  hv_patch+ps_spread(a2),d1
.spread move.w  d1,hs_spread(a6)
        lea     (a0,d1.l*2),a0
        move.w  512*2(a0),d0
        move.w  (a0),d1
        mulu.w  d4,d0
        mulu.w  d4,d1
        moveq   #13,d2
        lsr.l   d2,d0
        lsr.l   d2,d1
        movem.l d0-d1,hs_sidegain(a6)

        lsr.w   #1,d7
        move.w  d7,hs_pairs(a6)
        moveq   #0,d0
        move.w  hs_count(a6),d0
        add.l   d0,d0
        lea     ran_unison-4(a6),a0
        lea     (a0,d7.l*4),a0
        add.l   d0,(a0)
        cmp.b   #WAVE_PULSE,hv_patch+ps_wave1(a2)
        bne.s   .ran
        add.l   d0,12(a0)
.ran    lea     hs_sides(a6),a1
        lea     hv_uphase(a2),a3
        bsr.s   unison_side
        lea     hs_sides+SLICE*2(a6),a1
        lea     hv_uphase+SIDE_PHASES(a2),a3
        bsr.s   unison_side

        moveq   #1,d0
        and.b   hv_patch+ps_voices(a2),d0
        bne.s   .done
        tst.w   hs_middle(a6)
        beq.s   .done                   ; what is in hs_scratch counts 0 times
        moveq   #0,d1
        move.w  hs_count(a6),d1
        add.l   d1,ran_unison(a6)
        movea.l hv_table2(a2),a0
        lea     hs_scratch(a6),a1
        move.l  hv_phase2(a2),d0
        move.l  a2,-(sp)
        movea.l hv_step2(a2),a2
        moveq   #-1,d6
        bsr.s   unison_plain
        movea.l (sp)+,a2
        move.l  d0,hv_phase2(a2)
        moveq   #0,d0
.done   movea.l (sp)+,a3
        rts

; a1 block, a2 voice, a3 phases of a side: its oscillators into the block
unison_side:
        movem.l a2-a3/a5-a6,-(sp)
        movem.l (a3),d0-d2
        movea.l hv_utable(a2),a0
        move.w  hs_pairs(a6),d6
        subq.w  #2,d6
        cmp.b   #WAVE_PULSE,hv_patch+ps_wave1(a2)
        bne.s   .plain
        move.l  hv_width(a2),d3         ; a pulse is two reads of the saw
        add.l   d3,d0
        add.l   d3,d1
        add.l   d3,d2
        movem.l hv_ustep-hv_uphase(a3),a2-a3/a5
        movem.l d6/a1,-(sp)
        bsr.s   unison_plain
        movem.l (sp)+,d6/a1
        movea.l 4(sp),a5
        movem.l (a5),d0-d2
        movea.l hv_ustep-hv_uphase+8(a5),a5
        bsr.w   unison_width
        bra.s   .saved
.plain  movem.l hv_ustep-hv_uphase(a3),a2-a3/a5
        bsr.s   unison_plain
.saved  movem.l (sp)+,a2-a3/a5-a6
        movem.l d0-d2,(a3)
        rts

; d6 + 2 oscillators into block a1: a0 table, d0-d2 phases, a2/a3/a5 steps ->
; d0-d2 the new phases; uses d3-d7/a1/a4
unison_plain:
        moveq   #0,d3
        move.w  hs_count(a6),d3
        lea     (a1,d3.l*2),a4
        moveq   #21,d7
        move.l  d0,d3
        lsr.l   d7,d3
        tst.w   d6
        bmi.s   .one
        move.l  d1,d4
        lsr.l   d7,d4
        tst.w   d6
        beq.s   .unisonTwo
        move.l  d2,d5
        lsr.l   d7,d5

; cost table: unisonThree
.unisonThree
        move.w  (a0,d3.l*2),d6
        add.w   (a0,d4.l*2),d6
        add.w   (a0,d5.l*2),d6
        add.l   a2,d0
        move.l  d0,d3
        lsr.l   d7,d3
        add.l   a3,d1
        move.l  d1,d4
        lsr.l   d7,d4
        add.l   a5,d2
        move.l  d2,d5
        lsr.l   d7,d5
        move.w  d6,(a1)+
        cmpa.l  a4,a1
        bne.s   .unisonThree
        rts

; cost table: unisonTwo
.unisonTwo
        move.w  (a0,d3.l*2),d6
        add.w   (a0,d4.l*2),d6
        add.l   a2,d0
        move.l  d0,d3
        lsr.l   d7,d3
        add.l   a3,d1
        move.l  d1,d4
        lsr.l   d7,d4
        move.w  d6,(a1)+
        cmpa.l  a4,a1
        bne.s   .unisonTwo
        rts

.one    add.l   a2,d0                   ; one step ahead: d3 is ready in time

; cost table: unisonOne
.unisonOne
        move.w  (a0,d3.l*2),d6
        move.l  d0,d3
        lsr.l   d7,d3
        add.l   a2,d0
        move.w  d6,(a1)+
        cmpa.l  a4,a1
        bne.s   .unisonOne
        sub.l   a2,d0
        rts

; the same minus what is in the block, halved; uses a6 too
unison_width:
        moveq   #0,d3
        move.w  hs_count(a6),d3
        lea     (a1,d3.l*2),a4
        moveq   #21,d7
        move.l  d0,d3
        lsr.l   d7,d3
        tst.w   d6
        bmi.s   .unisonWidthOne
        move.l  d1,d4
        lsr.l   d7,d4
        tst.w   d6
        beq.s   .unisonWidthTwo
        move.l  d2,d5
        lsr.l   d7,d5

; cost table: unisonWidthThree
.unisonWidthThree
        move.w  (a0,d3.l*2),d6
        add.w   (a0,d4.l*2),d6
        add.w   (a0,d5.l*2),d6
        add.l   a2,d0
        move.l  d0,d3
        lsr.l   d7,d3
        add.l   a3,d1
        move.l  d1,d4
        lsr.l   d7,d4
        add.l   a5,d2
        move.l  d2,d5
        lsr.l   d7,d5
        movea.w d6,a6
        suba.w  (a1),a6
        move.l  a6,d6
        asr.l   #1,d6
        move.w  d6,(a1)+
        cmpa.l  a4,a1
        bne.s   .unisonWidthThree
        rts

; cost table: unisonWidthTwo
.unisonWidthTwo
        move.w  (a0,d3.l*2),d6
        add.w   (a0,d4.l*2),d6
        add.l   a2,d0
        move.l  d0,d3
        lsr.l   d7,d3
        add.l   a3,d1
        move.l  d1,d4
        lsr.l   d7,d4
        movea.w d6,a6
        suba.w  (a1),a6
        move.l  a6,d6
        asr.l   #1,d6
        move.w  d6,(a1)+
        cmpa.l  a4,a1
        bne.s   .unisonWidthTwo
        rts

; cost table: unisonWidthOne
.unisonWidthOne
        move.w  (a0,d3.l*2),d6
        add.l   a2,d0
        move.l  d0,d3
        lsr.l   d7,d3
        movea.w d6,a6
        suba.w  (a1),a6
        move.l  a6,d6
        asr.l   #1,d6
        move.w  d6,(a1)+
        cmpa.l  a4,a1
        bne.s   .unisonWidthOne
        rts

; hs_sides and the middle block in hs_scratch -> d0 = 0: the voice in hs_scratch;
; 1 = left there, right in the second block of hs_sides; -1 = already in the bus
; a2 voice, a6 work memory; uses d0-d7/a0-a1/a4
unison_fold:
        movem.l a2-a3/a5-a6,-(sp)
        moveq   #0,d0
        move.w  hs_count(a6),d0
        lea     hs_sides(a6),a0
        lea     hs_sides+SLICE*2(a6),a3
        lea     hs_scratch(a6),a1
        lea     (a1,d0.l*2),a4
        movem.l hs_sidegain(a6),d5-d6
        move.w  hs_middle(a6),d7
        moveq   #15,d4
        tst.w   hs_spread(a6)
        bne.s   .wide
        clr.l   hv_wide(a2)
        add.l   d0,ran_unisonMono(a6)

; cost table: unisonMono
.unisonMono
        movea.w (a0)+,a5
        move.w  (a3)+,d0
        ext.l   d0
        add.l   a5,d0
        move.w  (a1),d2
        muls.l  d5,d0
        muls.w  d7,d2
        add.l   d2,d0
        asr.l   d4,d0
        move.w  d0,(a1)+
        cmpa.l  a4,a1
        bne.s   .unisonMono
        moveq   #0,d0
        bra.w   .folded

.wide   tst.l   hv_wide(a2)
        bne.s   .waswide
        moveq   #1,d1
        move.l  d1,hv_wide(a2)
        movem.l hv_low(a2),d1-d2        ; the right filter goes on from the left
        movem.l d1-d2,hv_low2(a2)
        movem.l hv_vowelleft(a2),d1-d2  ; step 6, vowel filter: the same
        movem.l d1-d2,hv_vowelright(a2)
        movem.l hv_vowelleft+8(a2),d1-d2
        movem.l d1-d2,hv_vowelright+8(a2)
        movem.l hv_vowelleft+16(a2),d1-d2
        movem.l d1-d2,hv_vowelright+16(a2)
.waswide
        tst.b   hv_patch+ps_vowelamount(a2) ; step 6, vowel filter
        bne.s   .blocks
        moveq   #(1<<SW_FILTER)|(1<<SW_DRIVE),d1
        and.b   hv_patch+pb_switches(a2),d1
        bne.s   .blocks
        tst.l   hs_sends(a6)
        bne.s   .blocks
        add.l   d0,ran_unisonDirect(a6)
        move.l  hs_mix(a6),d0
        lea     hv_gainl(a2),a6
        movea.l d0,a2

; cost table: unisonDirect
.unisonDirect
        movea.w (a0)+,a5
        move.w  (a3)+,d0
        ext.l   d0
        move.l  a5,d1
        sub.l   d0,d1
        add.l   a5,d0
        move.w  (a1)+,d2
        muls.l  d5,d0
        muls.l  d6,d1
        muls.w  d7,d2
        add.l   d2,d0
        move.l  d0,d2
        add.l   d1,d0
        sub.l   d1,d2
        asr.l   d4,d0
        asr.l   d4,d2
        muls.w  (a6),d0
        muls.w  2(a6),d2
        add.l   d0,(a2)+
        add.l   d2,(a2)+
        cmpa.l  a4,a1
        bne.s   .unisonDirect
        moveq   #-1,d0
        bra.s   .folded

.blocks add.l   d0,ran_unisonStereo(a6)

; cost table: unisonStereo
.unisonStereo
        movea.w (a0)+,a5
        move.w  (a3),d0
        ext.l   d0
        move.l  a5,d1
        sub.l   d0,d1
        add.l   a5,d0
        move.w  (a1)+,d2
        muls.l  d5,d0
        muls.l  d6,d1
        muls.w  d7,d2
        add.l   d2,d0
        move.l  d0,d2
        add.l   d1,d0
        sub.l   d1,d2
        asr.l   d4,d0
        asr.l   d4,d2
        move.w  d0,-2(a1)
        move.w  d2,(a3)+
        cmpa.l  a4,a1
        bne.s   .unisonStereo
        moveq   #1,d0
.folded movem.l (sp)+,a2-a3/a5-a6
        rts

; The rest of the control work of an acid voice: accent, pitch and slide, then
; hc_next, what its loops read at the end of this slice.
; a2 voice, a5 patch -> d0 = 1; uses d0-d6/a0-a1/a4
acid_control:
        moveq   #ACID_STAGES,d1
        cmp.w   hv_type(a2),d1
        beq.s   .samefilter             ; else a slide came from another kind
        move.w  d1,hv_type(a2)
        moveq   #0,d0
        move.l  d0,hv_stages(a2)
        move.l  d0,hv_stages+4(a2)
        move.l  d0,hv_stages+8(a2)
        move.l  d0,hv_stages+12(a2)
        move.l  d0,hv_phase2(a2)
        move.l  d0,hv_ladderstep(a2)
.samefilter
        moveq   #0,d0
        move.b  pa_drive(a5),d0
        lea     tab_ladderdrive(pc),a0
        move.w  (a0,d0.l*2),hv_ladderdrive(a2)

        moveq   #0,d0
        move.w  hv_note(a2),d0
        moveq   #SYNTH_BASE,d1
        sub.l   d1,d0
        move.b  pb_transpose(a5),d1
        extb.l  d1
        add.l   d1,d0
        lsl.l   #6,d0
        move.b  pb_fine(a5),d1
        extb.l  d1
        add.l   d1,d0
        move.w  hv_slide(a2),d1
        add.w   hv_bend(a2),d1
        ext.l   d1
        add.l   d1,d0
        move.w  hv_glidefrom(a2),d2
        beq.s   .noslide
        moveq   #0,d1
        move.b  pa_slide(a5),d1
        lea     hv_glide(a2),a0
        bsr.w   fall
        move.w  d2,hv_glidenow(a2)
.noslide
        cmp.l   hv_pitch(a2),d0
        beq.s   .samepitch
        move.l  d0,hv_pitch(a2)
        moveq   #1,d2                   ; below half the mix rate
        bsr.w   pitch_step
        move.l  d0,hv_step1(a2)
        moveq   #1,d1
        and.b   pa_wave(a5),d1
        bsr.w   wave_table
        move.l  a0,hv_table1(a2)
.samepitch

; The laws of DB303 (docs/SYNTH_TB303.md), so that a byte / 255 is its knob.
; Cutoff in 1/8192 octaves above 200 Hz, which is also its lowest. An accented
; note always has the shortest decay, 30 ms.
        moveq   #0,d1
        move.b  pa_decay(a5),d1
        tst.w   hv_accent(a2)
        beq.s   .decay
        moveq   #1,d1
.decay  moveq   #0,d0
        moveq   #0,d2
        lea     hv_penv(a2),a0
        lea     tab_acidfall(pc),a4
        bsr.w   fall_by                 ; d4.w the envelope, 0-32767

; Accents charge a capacitor from the envelope, slower at high resonance.
        moveq   #0,d5
        move.b  pa_resonance(a5),d5
        lea     tab_acidskew(pc),a0
        lea     (a0,d5.l*4),a0
        move.w  (a0)+,d5                ; the feedback of this knob x 65535
        moveq   #0,d0
        moveq   #0,d2
        tst.w   hv_accent(a2)
        beq.s   .plain
        move.b  pa_accent(a5),d0
        move.l  hv_penv(a2),d2
.plain  move.l  hv_charge(a2),d1
        sub.l   d1,d2
        swap    d2
        muls.w  (a0),d2
        add.l   d2,d1
        bpl.s   .charged
        moveq   #0,d1
.charged
        move.l  d1,hv_charge(a2)
        swap    d1
        mulu.w  d1,d0
        moveq   #10,d1
        lsr.l   d1,d0                   ; an octave at 255

        moveq   #0,d1
        move.b  pa_cutoff(a5),d1
        move.w  d1,d2
        mulu.w  #24110,d2               ; 2.93 octaves
        lsr.l   #8,d2
        add.l   d2,d0
        add.l   #5324,d0                ; from 314 Hz
        moveq   #0,d3
        move.b  pa_envmod(a5),d3
        move.w  d3,d6
        mulu.w  d1,d6
        mulu.w  #3472,d6
        clr.w   d6
        swap    d6
        mulu.w  #31038,d3
        lsr.l   #8,d3
        add.l   d6,d3
        move.w  d1,d2
        mulu.w  #1048,d2
        lsr.l   #8,d2
        add.l   d2,d3
        add.l   #6037,d3                ; how far the envelope opens it
        mulu.w  #1587,d1
        lsr.l   #8,d1
        add.l   #9647,d1
        moveq   #0,d2
        move.w  d4,d2
        sub.l   d1,d2                   ; it also closes it: from -0.29
        muls.l  d3,d2
        moveq   #15,d1
        asr.l   d1,d2
        add.l   d2,d0
        bpl.s   .notlow
        moveq   #0,d0
.notlow movea.l d5,a4                   ; the feedback of the knob
        cmp.l   #ACID_TOP,d0
        ble.s   .nothigh
; Over the top the peak would be above what the mix rate holds (DB303 has it at
; 17 kHz with the knobs up). Parked at the top it was a whistle at 12.5 kHz under
; every short note. So the feedback goes from the top on, to a half a quarter of an
; octave over: there the peak is no higher than the notes below it. A fade that
; began half an octave over still left a tone at 12.5 kHz at the peak of "Awake".
; Feedback k also holds everything below the peak down to 1 / (1 + k). Without that
; a plain note came out 6 to 13 dB louder and as a dull square ("Awake" from bar 13
; on, owner 2026-12-26), so the level into the ladder goes down by what the fade
; gives back, and the level after it reads the feedback of the knob (a4). Only on
; this path, once per slice, none per sample.
        sub.l   #ACID_TOP+4096,d0
        neg.l   d0                      ; 4095 at the top
        cmp.l   #2048,d0
        bge.s   .faded
        move.l  #2048,d0
.faded  add.l   d0,d0                   ; 8190 at most: under all of it
        mulu.w  d0,d5
        lsr.l   #8,d5
        lsr.l   #5,d5
        move.l  #ACID_BARE,d0
        move.l  d0,d1
        add.l   d5,d0
        add.l   a4,d1
        lsr.l   #1,d0
        lsr.l   #1,d1
        mulu.w  hv_ladderdrive(a2),d0
        divu.w  d1,d0
        move.w  d0,hv_ladderdrive(a2)
        move.l  #ACID_TOP,d0
.nothigh
        move.l  d0,d6
        moveq   #9,d3
        move.l  d0,d1
        lsr.l   d3,d1
        mulu.w  #ACID_ROW,d1
        and.w   #$1ff,d0
        lea     tab_acid(pc),a0
        btst    #SW_TWICE,pa_switches(a5)
        beq.s   .once
        lea     tab_acidtwice(pc),a0
.once   adda.l  d1,a0
        lea     hc_next(a2),a1
        moveq   #5-1,d3
.column moveq   #0,d1
        move.w  (a0)+,d1
        moveq   #0,d2
        move.w  ACID_ROW-2(a0),d2
        sub.l   d1,d2
        muls.w  d0,d2
        asr.l   #8,d2
        asr.l   #1,d2
        add.l   d2,d1
        move.l  d1,(a1)+
        dbf     d3,.column
        mulu.w  d5,d1
        clr.w   d1
        swap    d1
        move.l  d1,-(a1)                ; hc_ring
        move.l  a4,d5

; Loudness: feedback takes level away and the real one gives half of it back;
; the envelope adds 0.45 of the level, and up to 4 more in an accented note.
        mulu.w  #1619,d6                ; the make-up gain follows the cutoff: DB303 holds its level over the knob
        clr.w   d6
        swap    d6
        add.w   #47,d6
        mulu.w  d5,d6
        clr.w   d6
        swap    d6
        add.w   #256,d6
        moveq   #0,d0                   ; Drive keeps the loudness of the line: the level takes back what it adds
        move.b  pa_drive(a5),d0
        lea     tab_drivemake(pc),a0
        mulu.w  (a0,d0.l*2),d6
        lsr.l   #8,d6
        move.l  #ENV_FULL,d1
        sub.l   hv_lfo(a2),d1
        clr.w   d1
        swap    d1
        move.l  d1,d2
        mulu.w  #60,d2                  ; 1.23 s
        add.l   d2,hv_lfo(a2)
        moveq   #0,d0
        tst.w   hv_accent(a2)
        beq.s   .soft
        move.b  pa_accent(a5),d0
        mulu.w  #1028,d0
        lsr.l   #8,d0
.soft   add.w   #115,d0
        mulu.w  d4,d0
        lsr.l   #8,d0
        add.l   d1,d0
        mulu.l  d6,d0
        moveq   #15,d1
        lsr.l   d1,d0
        move.l  d0,hc_level-hc_ring(a1)

        tst.l   hv_ladderstep(a2)
        bne.s   .goeson
        moveq   #1,d0                   ; a new note does not come from another
        move.l  d0,hv_ladderstep(a2)
        lea     hc_now(a2),a0
        lea     hc_next(a2),a1
        moveq   #hc_level/4-1,d1
.first  move.l  (a1)+,(a0)+
        dbf     d1,.first
        clr.l   (a0)
.goeson moveq   #1,d0
        rts

; ---------------------------------------------------------------- one block

; One side of one sample in the output stage, plan section 5.9.
; \1 label number, \2 pack of high bytes, \3 pack of low 6 bits
SIDE    macro
        move.l  (a0)+,d0
        asr.l   #8,d0
        muls.l  d7,d0                   ; master level
        asr.l   #8,d0
        asr.l   #3,d0                   ; to 16 bits
        cmp.l   a5,d0
        bgt.w   .high\1
        cmp.l   a6,d0
        blt.w   .low\1
.done\1 move.w  d0,d1
        lsr.w   #8,d1
        lsl.l   #8,\2
        move.b  d1,\2
        lsr.b   #2,d0
        lsl.l   #8,\3
        move.b  d0,\3
        endm

CLIP    macro
.high\1 bsr.w   limit_high
        bra.w   .done\1
.low\1  bsr.w   limit_low
        bra.w   .done\1
        endm

; One side of one sample through the correction table: the 14-bit level is the
; index, an entry holds the high byte and the low 6 bits. Arguments as for SIDE.
CORRECTED macro
        move.l  (a0)+,d0
        asr.l   #8,d0
        muls.l  d7,d0                   ; master level
        asr.l   #8,d0
        asr.l   #5,d0                   ; to 14 bits
        cmp.l   d1,d0
        bgt.w   .levelhigh\1
        cmp.l   a6,d0
        blt.w   .levellow\1
.level\1
        move.w  (a5,d0.l*2),d0
        lsl.l   #8,\3
        move.b  d0,\3
        lsr.w   #8,d0
        lsl.l   #8,\2
        move.b  d0,\2
        endm

; Outside the limits: once more at 16 bits, which is what the limits work on.
LEVEL16 macro
        move.l  -4(a0),d0
        asr.l   #8,d0
        muls.l  d7,d0
        asr.l   #8,d0
        asr.l   #3,d0
        endm

CLIPLEVEL macro
.levelhigh\1
        LEVEL16
        bsr.w   limit_high
        asr.l   #2,d0
        bra.w   .level\1
.levellow\1
        LEVEL16
        bsr.w   limit_low
        asr.l   #2,d0
        bra.w   .level\1
        endm

; One sample of one 8-bit channel. Paula's volume is the master level there.
CHANNEL macro
        move.l  (a0)+,d0
        asr.l   d7,d0                   ; to 8 bits
        cmp.l   a5,d0
        bgt.w   .bytehigh\1
        cmp.l   a6,d0
        blt.w   .bytelow\1
.byte\1 lsl.l   #8,d2
        move.b  d0,d2
        endm

CLIPBYTE macro
.bytehigh\1
        move.l  -4(a0),d0
        moveq   #11,d1
        asr.l   d1,d0
        bsr.w   limit_high
        asr.l   #8,d0
        bra.w   .byte\1
.bytelow\1
        move.l  -4(a0),d0
        moveq   #11,d1
        asr.l   d1,d0
        bsr.w   limit_low
        asr.l   #8,d0
        bra.w   .byte\1
        endm

; The loops of the post stages that a voice with sends needs as well. With the
; first argument "Send" they also leave the mono result in hs_scratch, with the
; second argument "Mono" they write one channel of the four-channel output;
; otherwise the loops cost nothing more. Second argument "Centre": both gains
; are equal, so one product goes to both sides.
DRIVE   macro
        bra.s   .postDrive\1\2_in

; cost table: postDrive
.postDrive\1\2
        move.w  (a3,d0.l*2),d1
        ifc     '\1','Send'
        move.w  d1,-2(a1)
        endc
        ifc     '\2','Centre'
        muls.w  (a5),d1
        else
        move.w  d1,d3
        muls.w  (a5),d1
        muls.w  2(a5),d3
        endc
.postDrive\1\2_in
        move.w  (a1)+,d0
        muls.w  d4,d0
        asr.l   #8,d0
        cmp.l   d5,d0
        bgt.w   .postDrive\1\2_high
        cmp.l   d6,d0
        blt.w   .postDrive\1\2_low
.postDrive\1\2_done
        asr.l   #4,d0
        add.l   d1,(a2)+
        ifc     '\2','Centre'
        add.l   d1,(a2)+                ; the other side
        else
        add.l   d3,(a2)+
        endc
        cmpa.l  a4,a2
        bne.s   .postDrive\1\2
        bra.w   .shaped

.postDrive\1\2_high
        move.l  d5,d0
        bra.w   .postDrive\1\2_done
.postDrive\1\2_low
        move.l  d6,d0
        bra.w   .postDrive\1\2_done
        endm

; The mono form reaches the table index with one shift: hs_high and hs_low sit
; at the ends of a step of the table, so the limits are 2047 and -2048.
DRIVEMONO macro
        bra.s   .postDriveMono\1_in

; cost table: postDriveMono
.postDriveMono\1
        move.w  (a3,d0.l*2),d1
        ifc     '\1','Send'
        move.w  d1,-2(a1)
        endc
        muls.w  (a5),d1
.postDriveMono\1_in
        move.w  (a1)+,d0
        muls.w  d4,d0
        asr.l   d2,d0
        cmp.l   d5,d0
        bgt.w   .postDriveMono\1_high
        cmp.l   d6,d0
        blt.w   .postDriveMono\1_low
.postDriveMono\1_done
        add.l   d1,(a2)+
        cmpa.l  a4,a2
        bne.s   .postDriveMono\1
        bra.w   .shaped

.postDriveMono\1_high
        move.l  d5,d0
        bra.w   .postDriveMono\1_done
.postDriveMono\1_low
        move.l  d6,d0
        bra.w   .postDriveMono\1_done
        endm

; One run of a slice each: d0 samples, d1/d2 the two integrators, d5/d6 A and B,
; d7 the shift, a5 -> gains, drive, G and k. The integrators hold the middle
; between two samples, so nothing in the loop is a sample late. \1 and \2 choose
; the form; the pick leaves its entry in a4.
FILTERS macro
        move.w  hv_type(a2),d3
        subq.w  #1,d3
        btst    #SW_DRIVE,d0
        bne.w   .filterdrive\1\2
        lea     .postFilter\1\2_in(pc),a4
        tst.w   d3
        bmi.w   .pickedlow
        lea     .postFilterBand\1\2_in(pc),a4
        beq.w   .picked
        lea     .postFilterHigh\1\2_in(pc),a4
        bra.w   .picked
.filterdrive\1\2
        lea     .postFilterDrive\1\2_in(pc),a4
        tst.w   d3
        bmi.w   .pickeddrive
        lea     .postFilterBandDrive\1\2_in(pc),a4
        beq.w   .pickeddrive
        lea     .postFilterHighDrive\1\2_in(pc),a4
        bra.w   .pickeddrive

.postFilter\1\2_in
        lea     (a1,d0.l*2),a4
        cmp.l   hv_fg-hv_gainl(a5),d3
        beq.s   .postFilter\1\2_same
        bsr.w   .regain
.postFilter\1\2_same
        moveq   #-13,d4
        add.l   d7,d4                   ; G / 8192 >> d4 = g, but no shift up
        bpl.s   .postFilter\1\2_fits
        moveq   #0,d4
.postFilter\1\2_fits
        move.l  d7,d3
        sub.l   d4,d3
        mulu.l  96(a5),d5               ; A x G
        lsr.l   d3,d5

; d1 is the band state times G, so the low state grows by d1 >> d4 without a
; multiplication of its own.
; Four samples to a turn, as in sourceOneOscillator.
        moveq   #6,d0
        move.l  a4,d3
        sub.l   a1,d3
        and.w   d3,d0
        beq.s   .postFilter\1\2
        neg.w   d0
        muls.w  #(.postFilter\1\2_end-.postFilter\1\2)/8,d0
        jmp     .postFilter\1\2_end(pc,d0.w)

; cost table: postFilter
.postFilter\1\2
        rept    4
        move.w  (a1)+,d0
        ext.l   d0
        sub.l   d2,d0
        muls.l  d5,d0
        move.l  d1,d3
        muls.l  d6,d3
        sub.l   d3,d0
        asr.l   d7,d0
        add.l   d0,d1
        move.l  d1,d3
        asr.l   d4,d3
        add.l   d0,d1
        add.l   d3,d2
        move.l  d2,d0
        add.l   d3,d2
        asr.l   #2,d0
        ifc     '\1','Send'
        move.w  d0,-2(a1)
        endc
        ifc     '\2','Mono'
        muls.w  (a5),d0
        add.l   d0,(a2)+
        else
        move.w  d0,d3
        muls.w  (a5),d0
        muls.w  2(a5),d3
        add.l   d0,(a2)+
        add.l   d3,(a2)+
        endc
        endr
.postFilter\1\2_end
        cmpa.l  a4,a1
        bne.w   .postFilter\1\2
        bra.w   .filteredlow

.postFilterBand\1\2_in
        lea     (a1,d0.l*2),a4

; cost table: postFilterBand
.postFilterBand\1\2
        move.w  (a1)+,d0
        ext.l   d0
        sub.l   d2,d0
        muls.l  d5,d0
        move.l  d1,d3
        muls.l  d6,d3
        sub.l   d3,d0
        asr.l   d7,d0
        add.l   d0,d1
        move.l  d1,d3
        move.l  d1,d4
        muls.l  96(a5),d4
        asr.l   d7,d4
        add.l   d0,d1
        add.l   d4,d2
        add.l   d4,d2
        asr.l   #2,d3
        ifc     '\1','Send'
        move.w  d3,-2(a1)
        endc
        ifc     '\2','Mono'
        muls.w  (a5),d3
        add.l   d3,(a2)+
        else
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        endc
        cmpa.l  a4,a1
        bne.s   .postFilterBand\1\2
        bra.w   .filtered

.postFilterHigh\1\2_in
        lea     (a1,d0.l*2),a4

; cost table: postFilterHigh
.postFilterHigh\1\2
        move.w  (a1)+,d0
        ext.l   d0
        sub.l   d2,d0
        move.l  d0,d3
        muls.l  d5,d0
        move.l  d1,d4
        muls.l  d6,d4
        sub.l   d4,d0
        asr.l   d7,d0
        add.l   d0,d1
        move.l  d1,d4
        muls.l  96(a5),d4
        asr.l   d7,d4
        sub.l   d4,d3
        add.l   d4,d2
        add.l   d4,d2
        move.l  d1,d4
        muls.l  100(a5),d4
        asr.l   #8,d4
        sub.l   d4,d3
        add.l   d0,d1
        asr.l   #2,d3
        ifc     '\1','Send'
        move.w  d3,-2(a1)
        endc
        ifc     '\2','Mono'
        muls.w  (a5),d3
        add.l   d3,(a2)+
        else
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        endc
        cmpa.l  a4,a1
        bne.s   .postFilterHigh\1\2
        bra.w   .filtered

.postFilterDrive\1\2_in
        ifc     '\2','Mono'
        lea     (a2,d0.l*4),a4
        else
        lea     (a2,d0.l*8),a4
        endc
        move.w  (a1)+,d0
        ext.l   d0
        sub.l   d2,d0

; cost table: postFilterDrive
.postFilterDrive\1\2
        muls.l  d5,d0
        move.l  d1,d3
        muls.l  d6,d3
        sub.l   d3,d0
        asr.l   d7,d0
        add.l   d0,d1
        move.l  d1,d4
        muls.l  96(a5),d4
        asr.l   d7,d4
        add.l   d0,d1
        add.l   d4,d2
        move.l  d2,d3
        add.l   d4,d2
        asr.l   #2,d3
        muls.w  4(a5),d3
        asr.l   #8,d3
        cmp.l   a0,d3
        bgt.w   .postFilterDrive\1\2_high
        cmp.l   a6,d3
        blt.w   .postFilterDrive\1\2_low
.postFilterDrive\1\2_done
        asr.l   #4,d3
        move.w  (a1)+,d0
        ext.l   d0
        sub.l   d2,d0
        move.w  (a3,d3.l*2),d3
        ifc     '\1','Send'
        move.w  d3,-4(a1)
        endc
        ifc     '\2','Mono'
        muls.w  (a5),d3
        add.l   d3,(a2)+
        else
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        endc
        cmpa.l  a4,a2
        bne.s   .postFilterDrive\1\2
        bra.w   .driven

.postFilterBandDrive\1\2_in
        ifc     '\2','Mono'
        lea     (a2,d0.l*4),a4
        else
        lea     (a2,d0.l*8),a4
        endc
        move.w  (a1)+,d0
        ext.l   d0
        sub.l   d2,d0

; cost table: postFilterBandDrive
.postFilterBandDrive\1\2
        muls.l  d5,d0
        move.l  d1,d3
        muls.l  d6,d3
        sub.l   d3,d0
        asr.l   d7,d0
        add.l   d0,d1
        move.l  d1,d3
        move.l  d1,d4
        muls.l  96(a5),d4
        asr.l   d7,d4
        add.l   d0,d1
        add.l   d4,d2
        add.l   d4,d2
        asr.l   #2,d3
        muls.w  4(a5),d3
        asr.l   #8,d3
        cmp.l   a0,d3
        bgt.w   .postFilterBandDrive\1\2_high
        cmp.l   a6,d3
        blt.w   .postFilterBandDrive\1\2_low
.postFilterBandDrive\1\2_done
        asr.l   #4,d3
        move.w  (a1)+,d0
        ext.l   d0
        sub.l   d2,d0
        move.w  (a3,d3.l*2),d3
        ifc     '\1','Send'
        move.w  d3,-4(a1)
        endc
        ifc     '\2','Mono'
        muls.w  (a5),d3
        add.l   d3,(a2)+
        else
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        endc
        cmpa.l  a4,a2
        bne.s   .postFilterBandDrive\1\2
        bra.w   .driven

.postFilterHighDrive\1\2_in
        ifc     '\2','Mono'
        lea     (a2,d0.l*4),a4
        else
        lea     (a2,d0.l*8),a4
        endc
        move.w  (a1)+,d0
        ext.l   d0
        sub.l   d2,d0

; cost table: postFilterHighDrive
.postFilterHighDrive\1\2
        move.l  d0,d3
        muls.l  d5,d0
        move.l  d1,d4
        muls.l  d6,d4
        sub.l   d4,d0
        asr.l   d7,d0
        add.l   d0,d1
        move.l  d1,d4
        muls.l  96(a5),d4
        asr.l   d7,d4
        sub.l   d4,d3
        add.l   d4,d2
        add.l   d4,d2
        move.l  d1,d4
        muls.l  100(a5),d4
        asr.l   #8,d4
        sub.l   d4,d3
        add.l   d0,d1
        asr.l   #2,d3
        muls.w  4(a5),d3
        asr.l   #8,d3
        cmp.l   a0,d3
        bgt.w   .postFilterHighDrive\1\2_high
        cmp.l   a6,d3
        blt.w   .postFilterHighDrive\1\2_low
.postFilterHighDrive\1\2_done
        asr.l   #4,d3
        move.w  (a1)+,d0
        ext.l   d0
        sub.l   d2,d0
        move.w  (a3,d3.l*2),d3
        ifc     '\1','Send'
        move.w  d3,-4(a1)
        endc
        ifc     '\2','Mono'
        muls.w  (a5),d3
        add.l   d3,(a2)+
        else
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        endc
        cmpa.l  a4,a2
        bne.s   .postFilterHighDrive\1\2
        bra.w   .driven

.postFilterDrive\1\2_high
        move.l  a0,d3
        bra.w   .postFilterDrive\1\2_done
.postFilterDrive\1\2_low
        move.l  a6,d3
        bra.w   .postFilterDrive\1\2_done
.postFilterBandDrive\1\2_high
        move.l  a0,d3
        bra.w   .postFilterBandDrive\1\2_done
.postFilterBandDrive\1\2_low
        move.l  a6,d3
        bra.w   .postFilterBandDrive\1\2_done
.postFilterHighDrive\1\2_high
        move.l  a0,d3
        bra.w   .postFilterHighDrive\1\2_done
.postFilterHighDrive\1\2_low
        move.l  a6,d3
        bra.w   .postFilterHighDrive\1\2_done
        endm

; The ladder of an acid voice, one step: d0 = wave x level, \1 label number. The
; input goes through a high pass, hv_phase2; the feedback can go beyond tab_ladder.
; Every stage has its own step, the fastest first, as in the diode ladder. The
; last one has four more bits, or it would stand still at a low cutoff.
ACIDSTEP macro
        sub.l   hv_phase2-hc_now(a5),d0
        ifnc    '\2','Half'
        move.l  d0,d3
        asr.l   #6,d3
        add.l   d3,hv_phase2-hc_now(a5)
        endc
        move.l  d7,d3
        muls.l  hc_ring(a5),d3
        sub.l   d3,d0
        swap    d0
        move.w  d0,d3
        add.w   #4096,d3
        cmp.w   #8192,d3
        bcc.w   .clip\1
.clipped\1
        add.l   a6,d1
        move.l  d1,d2
        lsr.l   d4,d2
        lsr.l   #6,d2
        move.l  (a3,d0.w*4),d0
        sub.l   a1,d0
        muls.l  (a5),d0
        asr.l   d4,d0
        adda.l  d0,a1
        move.l  a1,d3
        sub.l   d5,d3
        muls.l  4(a5),d3
        asr.l   d4,d3
        add.l   d3,d5
        move.l  d5,d3
        sub.l   d6,d3
        muls.l  8(a5),d3
        asr.l   d4,d3
        add.l   d3,d6
        move.l  d6,d3
        lsl.l   #4,d3
        sub.l   d7,d3
        muls.l  12(a5),d3
        asr.l   d4,d3
        add.l   d3,d7
        endm

ACIDCLIP macro
.clip\1 spl     d0                      ; 4095 or -4096
        extb.l  d0
        lsl.w   #8,d0
        lsl.w   #4,d0
        not.w   d0
        bra.w   .clipped\1
        endm

; \3 = Loud: the loop of a run whose gain is over 32767. It takes two bits less
; off the sample and .acidrun takes them off the gains: the same shift, so no
; cycle more per sample. The sample must stay in a word, under 8192 before the
; shift by 4: the largest measured in such runs is 1078 (grid of cutoff,
; resonance, accent, envelope and drive, report aciddrive9), not a proven bound.
ACID    macro
; cycles: acid and acidTwice in cost-table.json
.acid\2\1\3
        move.w  (a0,d2.l*2),d0
        muls.w  hv_ladderdrive-hc_now(a5),d0
        ifc     '\2','Twice'
        ACIDSTEP Half\1\3,Half
        move.w  (a0,d2.l*2),d0
        muls.w  hv_ladderdrive-hc_now(a5),d0
        endc
        ACIDSTEP \2\1\3
        move.l  d7,d3
        ifc     '\1','Send'
        muls.l  hc_level(a5),d3
        asr.l   #8,d3
        asr.l   #6,d3
        move.w  d3,(a2)+
        else
        ifc     '\3','Loud'
        asr.l   #2,d3
        else
        asr.l   #4,d3
        endc
        ifnc    '\1','Mono'
        move.w  d3,d0
        endc
        muls.w  hv_laddergains-hc_now(a5),d3
        ifnc    '\1','Mono'
        muls.w  hv_laddergains+2-hc_now(a5),d0
        endc
        add.l   d3,(a2)+
        ifnc    '\1','Mono'
        add.l   d0,(a2)+
        endc
        endc
        cmpa.l  a4,a2
        bne.w   .acid\2\1\3
        bra.w   .acidran
        ACIDCLIP \2\1\3
        ifc     '\2','Twice'
        ACIDCLIP Half\1\3
        endc
        endm

; Mixes the voices once into two outputs. a0 work memory and a1-a4 its Paula
; channels, as for hy_mix_block; d0 a second work memory of the same song, less
; than 32 kB behind a0; d1 its first Paula channel, the others follow every d2 bytes.
; From each voice record of the second one only hv_on, hv_volume and the volume
; byte of hv_patch are read: whether and how loud that voice sounds there too.
; Only for a song without ticks, effects and ducking, on two sides, with
; interpolated sample voices without filter and drive, and subtractive voices;
; none of them with a send of its own.
hy_mix_two:
        movem.l a0/a5,-(sp)
        movea.l d0,a5
        move.l  d1,hs_out(a5)
        add.l   d2,d1
        move.l  d1,hs_out+4(a5)
        add.l   d2,d1
        move.l  d1,hs_out+8(a5)
        add.l   d2,d1
        move.l  d1,hs_out+12(a5)
        sub.l   a0,d0
        move.w  d0,hs_second(a0)
        neg.w   d0
        move.w  d0,hs_second(a5)
        bsr.w   hy_mix_block
        movea.l (sp),a0
        movea.l a0,a1
        adda.w  hs_second(a0),a1
        clr.w   hs_second(a1)
        clr.w   hs_second(a0)
        movem.l (sp)+,a0/a5
        rts

; a0 work memory, d0 the tracks to silence, bit n = track n, for the first 32.
; Later tracks always sound, as in the wasm host. Between two blocks. The voices
; run on, so a track comes back where it would have been. Solo is the mask of all
; the other tracks. hy_mix_two: only in this work memory. Uses d0/d1/a0.
hy_mute:
        move.l  d0,hs_mute(a0)
        move.w  hs_tracks(a0),d1
        lea     hs_voices(a0),a0
        bra.s   .next
.voice  clr.l   hv_skey(a0)             ; control makes the gains anew
        lea     hv_sizeof(a0),a0
.next   dbf     d1,.voice
        rts

; a0 work memory, a1-a4 buffers of Paula channels 0-3, one block each:
; 0 left high bytes, 1 right high bytes, 2 right low 6 bits, 3 left low 6 bits
hy_mix_block:
        movem.l d2-d7/a2-a6,-(sp)
        movea.l a0,a6
        movem.l a1-a4,hs_out(a6)
        move.w  hs_block(a6),hs_left(a6)

; A slice ends at a tick, so ticks fall on exact samples.
.slice  moveq   #SLICE,d0
        tst.w   hs_playing(a6)
        beq.s   .noticks
        tst.w   hs_tickleft(a6)
        bne.s   .notdue
        bsr.w   tick
        moveq   #SLICE,d0
.notdue cmp.w   hs_tickleft(a6),d0
        bls.s   .noticks
        move.w  hs_tickleft(a6),d0
.noticks
        cmp.w   hs_left(a6),d0
        ble.s   .sized
        move.w  hs_left(a6),d0
.sized  sub.w   d0,hs_tickleft(a6)      ; means nothing without ticks
        sub.w   d0,hs_left(a6)
        move.w  d0,hs_count(a6)

; Effects and output work on groups of 4 samples. The 0 to 3 that are over wait
; at the start of the buses; this slice goes behind them.
        move.w  hs_carry(a6),d1
        lea     hs_sendbus(a6),a1
        move.w  d1,d3
        lsr.w   #1,d3                   ; the sends run at half rate
        lea     (a1,d3.w*4),a1
        move.l  a1,hs_sendto(a6)
        move.l  hs_sendmask(a6),d2
        beq.s   .nosends
        btst    #0,d1
        beq.s   .wholeslot
        addq.l  #4,a1                   ; the last slice left half a slot: it stays
.wholeslot
        move.w  d0,d3
        addq.w  #7,d3                   ; up to 3 slots too many: still in the bus
        and.w   #$fff8,d3
.sendbus
        add.l   d2,d2
        bcc.s   .busoff
        lea     (a1,d3.w*2),a5
        movea.l a1,a0

; cost table: clearSend
.clearSend
        clr.l   (a0)+
        clr.l   (a0)+
        clr.l   (a0)+
        clr.l   (a0)+
        cmpa.l  a5,a0
        bne.s   .clearSend
.busoff lea     SEND_BUS(a1),a1
        lsl.l   #7,d2
        bne.s   .sendbus
.nosends
        lea     hs_bus(a6),a1
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   .fourbuses
        lea     (a1,d1.w*8),a1
        move.l  a1,hs_mix(a6)
        lea     (a1,d0.w*8),a5
.clear  clr.l   (a1)+
        clr.l   (a1)+
        cmpa.l  a5,a1
        bne.s   .clear
        move.w  hs_second(a6),d2
        beq.s   .cleared
        move.w  d0,hs_count(a6,d2.w)
        lea     (a6,d2.w),a1
        lea     hs_bus(a1),a1
        lea     (a1,d1.w*8),a1
        lea     (a1,d0.w*8),a5
.clearSecond
        clr.l   (a1)+
        clr.l   (a1)+
        cmpa.l  a5,a1
        bne.s   .clearSecond
        bra.s   .cleared

.fourbuses
        lea     (a1,d1.w*4),a1
        addq.w  #3,d0                   ; up to 3 too many: still in the bus
        and.w   #$fffc,d0
        moveq   #4-1,d2
.fourbus
        lea     (a1,d0.w*4),a5
        movea.l a1,a0

; cost table: clearFour
.clearFour
        clr.l   (a0)+
        clr.l   (a0)+
        clr.l   (a0)+
        clr.l   (a0)+
        cmpa.l  a5,a0
        bne.s   .clearFour
        lea     SEND_BUS(a1),a1
        dbf     d2,.fourbus
.cleared
        bsr.w   mix_slice               ; step 9: the ducker
        lea     hs_voices(a6),a2
        move.w  hs_tracks(a6),d0
        mulu.w  #hv_sizeof,d0
        lea     (a2,d0.l),a3
.voice  tst.w   hv_on(a2)
        bne.s   .alive
        move.l  hv_charge(a2),d0        ; empties between the notes too
        lsr.l   #7,d0
        sub.l   d0,hv_charge(a2)
        bra.w   .next
.alive
        lea     hv_patch(a2),a5
        bsr.w   control
        tst.l   d0
        bne.s   .sounds
        clr.w   hv_on(a2)
        bra.w   .next
.sounds btst    #FL_FOUR,hs_flags+1(a6)
        beq.s   .panning
        move.w  hv_pan(a2),d0           ; the bus of the track's channel
        mulu.w  #SEND_BUS,d0
        moveq   #0,d1
        move.w  hs_carry(a6),d1
        lea     hs_bus(a6),a0
        lea     (a0,d1.l*4),a0
        adda.l  d0,a0
        move.l  a0,hs_mix(a6)
.panning
        moveq   #(1<<SW_FILTER)|(1<<SW_DRIVE),d0
        and.b   hv_patch+pb_switches(a2),d0
        add.w   hv_kind(a2),d0
        subq.w  #KIND_SAMPLE,d0
        move.l  hv_patch+pb_sends(a2),d1
        and.l   hs_sendmask(a6),d1
        cmp.w   #KIND_SYNTH,hv_kind(a2)
        bne.s   .sends
        move.w  hs_second(a6),d2
        beq.s   .sends
        tst.w   hv_on(a2,d2.w)
        beq.s   .sends
        moveq   #1,d1                   ; the loops leave the mono voice for .secondbus
.sends  move.l  d1,hs_sends(a6)
        beq.s   .unsent
        addq.w  #1,d0
.unsent tst.b   hv_patch+ps_vowelamount(a2) ; step 6, vowel filter: not straight
        beq.s   .nopost                 ; to the bus
        addq.w  #1,d0
.nopost move.w  d0,hs_post(a6)
        cmp.w   #KIND_SYNTH,hv_kind(a2)
        beq.w   .oscillators
        bhi.w   .ladder
        move.w  hs_count(a6),hs_todo(a6)
        lea     hv_gainl(a2),a5
        movea.l hs_mix(a6),a1           ; straight to the bus, or
        tst.w   hs_post(a6)
        beq.s   .run
        lea     hs_scratch(a6),a1       ; mono, then a post loop

; One run: to the end of the slice or of the sample, so the inner loop needs
; no end test of its own.
.run    move.l  hv_end(a2),d2
        sub.l   hv_pos(a2),d2           ; bytes left
        bgt.s   .inside
        move.l  hv_loop(a2),d3
        beq.w   .ended
        sub.l   d3,hv_pos(a2)
        bra.s   .run

.inside moveq   #0,d3
        move.w  hs_todo(a6),d3          ; samples wanted
        move.l  hv_step(a2),d5
        move.l  d5,d4
        clr.w   d4
        swap    d4
        addq.l  #1,d4
        mulu.w  d3,d4                   ; no run can use more bytes than this
        cmp.l   d4,d2
        bge.s   .fits
        swap    d2                      ; bytes left, 16.16, below 2^32
        clr.w   d2
        moveq   #0,d4
        move.w  hv_frac(a2),d4
        sub.l   d4,d2
        add.l   d5,d2
        subq.l  #1,d2
        divu.l  d5,d2                   ; samples to the end, rounded up
        cmp.l   d3,d2
        bcc.s   .fits
        move.l  d2,d3
.fits   sub.w   d3,hs_todo(a6)

        movea.l hv_sample(a2),a0
        move.l  hv_pos(a2),d0
        move.l  hv_frac(a2),d1
        move.l  d5,d6
        clr.w   d6
        swap    d6                      ; whole part of the step
        swap    d5
        clr.w   d5                      ; fraction in the high word
        tst.w   hs_post(a6)
        bne.w   .scratch
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.w   .mono
        lea     (a1,d3.l*8),a4
        btst    #SW_INTERPOLATE,hv_patch+pb_switches(a2)
        bne.s   .interpolated
        add.l   d3,ran_directPlain(a6)
        move.w  hv_gainl(a2),d4
        move.w  hv_gainr(a2),d7
        cmp.w   d4,d7                   ; centre: one product is both sides
        beq.s   .directPlainCentre

; cost table: directPlain
.directPlain
        move.b  (a0,d0.l),d2
        add.l   d5,d1
        addx.l  d6,d0
        lsl.w   #8,d2
        move.w  d2,d3
        muls.w  d4,d2
        muls.w  d7,d3
        add.l   d2,(a1)+
        add.l   d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .directPlain
        bra.w   .ran

; cost table: directPlainCentre
.directPlainCentre
        move.b  (a0,d0.l),d2
        add.l   d5,d1
        addx.l  d6,d0
        lsl.w   #8,d2
        muls.w  d4,d2
        add.l   d2,(a1)+
        add.l   d2,(a1)+                ; the other side
        cmpa.l  a4,a1
        bne.s   .directPlainCentre
        bra.w   .ran

.interpolated
        add.l   d3,ran_directInterpolated(a6)
        swap    d1                      ; fraction in the low words: the loop needs no swap
        swap    d5
        move.w  hs_second(a6),d4
        beq.s   .directSingle
        tst.w   hv_on(a2,d4.w)
        bne.w   .directBoth
.directSingle
        move.w  (a5),d4
        cmp.w   2(a5),d4
        beq.w   .directInterpolatedCentre

; cost table: directInterpolated
.directInterpolated
        move.b  (a0,d0.l),d2
        move.b  1(a0,d0.l),d3
        move.w  d1,d7
        add.w   d5,d1
        addx.l  d6,d0
        ext.w   d2
        ext.w   d3
        sub.w   d2,d3
        lsr.w   #8,d7
        muls.w  d7,d3
        lsl.w   #8,d2
        add.w   d3,d2
        move.w  d2,d3
        muls.w  (a5),d2
        muls.w  2(a5),d3
        add.l   d2,(a1)+
        add.l   d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .directInterpolated
        bra.w   .ranWord

; the same to the buses of both work memories, d4 apart like the gains
; cost table: directBoth
.directBoth
        move.b  (a0,d0.l),d2
        move.b  1(a0,d0.l),d3
        move.w  d1,d7
        add.w   d5,d1
        addx.l  d6,d0
        ext.w   d2
        ext.w   d3
        sub.w   d2,d3
        lsr.w   #8,d7
        muls.w  d7,d3
        lsl.w   #8,d2
        add.w   d3,d2
        move.w  d2,d3
        move.w  d2,d7
        muls.w  (a5),d3
        muls.w  2(a5),d7
        add.l   d3,(a1)
        move.w  d2,d3
        add.l   d7,4(a1)
        muls.w  (a5,d4.w),d3
        muls.w  2(a5,d4.w),d2
        add.l   d3,(a1,d4.w)
        add.l   d2,4(a1,d4.w)
        addq.l  #8,a1
        cmpa.l  a4,a1
        bne.s   .directBoth
        bra.w   .ranWord

; cost table: directInterpolatedCentre
.directInterpolatedCentre
        move.b  (a0,d0.l),d2
        move.b  1(a0,d0.l),d3
        move.w  d1,d7
        add.w   d5,d1
        addx.l  d6,d0
        ext.w   d2
        ext.w   d3
        sub.w   d2,d3
        lsr.w   #8,d7
        muls.w  d7,d3
        lsl.w   #8,d2
        add.w   d3,d2
        muls.w  (a5),d2
        add.l   d2,(a1)+
        add.l   d2,(a1)+                ; the other side
        cmpa.l  a4,a1
        bne.s   .directInterpolatedCentre
        bra.w   .ranWord

; the same two to one channel of the four-channel output
.mono   lea     (a1,d3.l*4),a4
        btst    #SW_INTERPOLATE,hv_patch+pb_switches(a2)
        bne.s   .monoInterpolated
        add.l   d3,ran_directPlain(a6)
        move.w  hv_gainl(a2),d4

; cost table: directPlainMono
.directPlainMono
        move.b  (a0,d0.l),d2
        add.l   d5,d1
        addx.l  d6,d0
        lsl.w   #8,d2
        muls.w  d4,d2
        add.l   d2,(a1)+
        cmpa.l  a4,a1
        bne.s   .directPlainMono
        bra.w   .ran

.monoInterpolated
        add.l   d3,ran_directInterpolated(a6)
        swap    d1                      ; fraction in the low words: the loop needs no swap
        swap    d5

; cost table: directInterpolatedMono
.directInterpolatedMono
        move.b  (a0,d0.l),d2
        move.b  1(a0,d0.l),d3
        move.w  d1,d7
        add.w   d5,d1
        addx.l  d6,d0
        ext.w   d2
        ext.w   d3
        sub.w   d2,d3
        lsr.w   #8,d7
        muls.w  d7,d3
        lsl.w   #8,d2
        add.w   d3,d2
        muls.w  (a5),d2
        add.l   d2,(a1)+
        cmpa.l  a4,a1
        bne.s   .directInterpolatedMono
        bra.w   .ranWord

.scratch
        lea     (a1,d3.l*2),a4
        btst    #SW_INTERPOLATE,hv_patch+pb_switches(a2)
        bne.s   .scratchInterpolated
        add.l   d3,ran_sourcePlain(a6)

; cost table: sourcePlain
.sourcePlain
        move.b  (a0,d0.l),d2
        add.l   d5,d1
        addx.l  d6,d0
        lsl.w   #8,d2
        move.w  d2,(a1)+
        cmpa.l  a4,a1
        bne.s   .sourcePlain
        bra.w   .ran

.scratchInterpolated
        add.l   d3,ran_sourceInterpolated(a6)
        swap    d1                      ; fraction in the low words: the loop needs no swap
        swap    d5

; cost table: sourceInterpolated
.sourceInterpolated
        move.b  (a0,d0.l),d2
        move.b  1(a0,d0.l),d3
        move.w  d1,d7
        add.w   d5,d1
        addx.l  d6,d0
        ext.w   d2
        ext.w   d3
        sub.w   d2,d3
        lsr.w   #8,d7
        muls.w  d7,d3
        lsl.w   #8,d2
        add.w   d3,d2
        move.w  d2,(a1)+
        cmpa.l  a4,a1
        bne.s   .sourceInterpolated

.ranWord
        swap    d1                      ; back to the high word, the low word as it was
.ran    move.l  d0,hv_pos(a2)
        move.l  d1,hv_frac(a2)
        tst.w   hs_todo(a6)
        bne.w   .run
        bra.w   .post

.ended  clr.w   hv_on(a2)
        tst.w   hs_post(a6)
        beq.w   .next
        move.w  hs_todo(a6),d0          ; silence for the rest of the slice
.pad    clr.w   (a1)+
        subq.w  #1,d0
        bne.s   .pad
        bra.w   .post

; A subtractive voice: the oscillators into the scratch block. The table
; indexes are made one sample ahead.
.oscillators
        cmp.b   #2,hv_patch+ps_voices(a2)
        bcc.w   .unison
.single bsr.w   waves_voice             ; best-ever plan step 7
        bne.w   .waves
        lea     hv_gainl(a2),a5
        movea.l hv_table1(a2),a0
        lea     hs_scratch(a6),a1
        moveq   #0,d3
        move.w  hs_count(a6),d3
        lea     (a1,d3.l*2),a4
        moveq   #21,d7
        movem.l hv_phase1(a2),d0-d1
        move.l  d0,d2
        lsr.l   d7,d2
        move.l  hv_step1(a2),d5
        cmp.b   #WAVE_PULSE,hv_patch+ps_wave1(a2)
        beq.w   .pulse
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        bne.w   .two
        add.l   d3,ran_sourceOneOscillator(a6)
        add.l   d5,d0

; Four samples to a turn. A count that is no multiple of 4 starts inside the
; loop, so that the last turn is always a whole one.
        moveq   #3,d4
        and.w   d3,d4
        beq.s   .sourceOneOscillator
        neg.w   d4
        muls.w  #(.sourceOneEnd-.sourceOneOscillator)/4,d4
        jmp     .sourceOneEnd(pc,d4.w)

; cost table: sourceOneOscillator
.sourceOneOscillator
        rept    4
        move.w  (a0,d2.l*2),d3
        move.l  d0,d2
        lsr.l   d7,d2
        move.w  d3,(a1)+
        add.l   d5,d0
        endr
.sourceOneEnd
        cmpa.l  a4,a1
        bne.w   .sourceOneOscillator
        sub.l   d5,d0
        move.l  d0,hv_phase1(a2)
        bra.w   .post

.two    add.l   d3,ran_sourceTwoOscillators(a6)
        move.l  hv_step2(a2),d6
        move.w  hv_level2(a2),d4
        move.l  d1,d3
        lsr.l   d7,d3
        move.l  a2,-(sp)
        movea.l hv_table2(a2),a2

; cost table: sourceTwoOscillators
.sourceTwoOscillators
        move.w  (a2,d3.l*2),d3
        muls.w  d4,d3
        asr.l   #7,d3
        move.w  (a0,d2.l*2),d2
        add.w   d3,d2
        add.l   d6,d1
        move.l  d1,d3
        lsr.l   d7,d3
        move.w  d2,(a1)+
        add.l   d5,d0
        move.l  d0,d2
        lsr.l   d7,d2
        cmpa.l  a4,a1
        bne.s   .sourceTwoOscillators
        movea.l (sp)+,a2
        movem.l d0-d1,hv_phase1(a2)
        bra.s   .post

.pulse  add.l   d3,ran_sourcePulse(a6)
        movem.l a2-a3/a5-a6,-(sp)
        move.w  hv_level2(a2),d4
        move.l  d1,d3
        lsr.l   d7,d3
        movea.l d5,a5
        movea.l hv_step2(a2),a6
        movea.l hv_width(a2),a3
        movea.l hv_table2(a2),a2
        move.l  d0,d5
        add.l   a3,d5
        lsr.l   d7,d5

; cost table: sourcePulse
.sourcePulse
        move.w  (a2,d3.l*2),d3
        muls.w  d4,d3
        asr.l   #7,d3
        move.w  (a0,d2.l*2),d2
        sub.w   (a0,d5.l*2),d2
        add.w   d3,d2
        add.l   a6,d1
        move.l  d1,d3
        lsr.l   d7,d3
        move.w  d2,(a1)+
        add.l   a5,d0
        move.l  d0,d2
        lsr.l   d7,d2
        move.l  d0,d5
        add.l   a3,d5
        lsr.l   d7,d5
        cmpa.l  a4,a1
        bne.s   .sourcePulse
        movem.l (sp)+,a2-a3/a5-a6
        movem.l d0-d1,hv_phase1(a2)

        bra.s   .post
.waves  lea     hv_gainl(a2),a5         ; best-ever plan step 7
.post   tst.w   hs_unison(a6)
        bne.w   .fold
        tst.b   hv_patch+ps_vowelamount(a2) ; step 6, vowel filter
        beq.s   .unvoweled
        bsr.w   vowel_filter
.unvoweled
        moveq   #0,d7
        move.w  hs_count(a6),d7
        move.b  hv_patch+pb_switches(a2),d0
        btst    #SW_FILTER,d0
        bne.w   .filter
        btst    #SW_DRIVE,d0
        bne.w   .shape
        tst.w   hs_post(a6)
        beq.w   .next                   ; it went straight to the bus
.gain   add.l   d7,ran_postGain(a6)
        move.l  a2,-(sp)
        lea     hs_scratch(a6),a1
        lea     (a1,d7.l*2),a4
        movea.l hs_mix(a6),a2
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   .postGainMono
        move.w  (a5),d3
        move.w  2(a5),d4
        cmp.w   d4,d3
        beq.s   .postGainCentre
        tst.w   d4
        beq.s   .postGainSide           ; the left side of a voice with two
        tst.w   d3
        bne.s   .postGain
        move.w  d4,d3
        addq.l  #4,a2
        bra.s   .postGainSide

; cost table: postGain
.postGain
        move.w  (a1)+,d3
        move.w  d3,d4
        muls.w  (a5),d3
        muls.w  2(a5),d4
        add.l   d3,(a2)+
        add.l   d4,(a2)+
        cmpa.l  a4,a1
        bne.s   .postGain
        movea.l (sp)+,a2
        bra.w   .send

; cost table: postGainMono
.postGainMono
        move.w  (a1)+,d3
        muls.w  (a5),d3
        add.l   d3,(a2)+
        cmpa.l  a4,a1
        bne.s   .postGainMono
        movea.l (sp)+,a2
        bra.w   .send

; cost table: postGainCentre
.postGainCentre
        move.w  (a1)+,d3
        muls.w  (a5),d3
        add.l   d3,(a2)+
        add.l   d3,(a2)+                ; the other side
        cmpa.l  a4,a1
        bne.s   .postGainCentre
        movea.l (sp)+,a2
        bra.w   .send

; the other side has gain 0: the loop of postGain without its half
; cost table: postGainSide
.postGainSide
        move.w  (a1)+,d4
        muls.w  d3,d4
        add.l   d4,(a2)
        addq.l  #8,a2
        cmpa.l  a4,a1
        bne.s   .postGainSide
        movea.l (sp)+,a2
        bra.w   .send

; The loop writes the sample it read one turn before; the first turn adds
; zero to the two longwords before the bus.
.shape  add.l   d7,ran_postDrive(a6)
        move.l  a2,-(sp)
        move.l  a3,-(sp)
        move.w  hv_drive(a2),d4
        move.l  hs_high(a6),d5
        move.l  hs_low(a6),d6
        moveq   #0,d1
        moveq   #0,d3
        lea     hs_scratch(a6),a1
        movea.l hs_mix(a6),a2
        lea     tab_shape(pc),a3
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.w   .shapeMono
        lea     (a2,d7.l*8),a4
        subq.l  #8,a2
        move.w  (a5),d2
        cmp.w   2(a5),d2
        beq.w   .shapeCentre
        tst.l   hs_sends(a6)
        bne.w   .shapeSend
        DRIVE   Dry,Stereo
.shapeSend
        DRIVE   Send,Stereo
.shapeCentre
        tst.l   hs_sends(a6)
        bne.w   .shapeCentreSend
        DRIVE   Dry,Centre
.shapeCentreSend
        DRIVE   Send,Centre
.shapeMono
        lea     (a2,d7.l*4),a4
        subq.l  #4,a2
        moveq   #12,d2
        move.l  #2047,d5
        move.l  #-2048,d6
        tst.l   hs_sends(a6)
        bne.w   .shapeMonoSend
        DRIVEMONO
.shapeMonoSend
        DRIVEMONO Send
.shaped movea.l (sp)+,a3
        movea.l (sp)+,a2
        bra.w   .send

.filter moveq   #0,d4
        move.w  hv_type(a2),d4
        btst    #SW_DRIVE,d0
        beq.s   .counted
        addq.l  #3,d4
.counted
        add.l   d7,ran_postFilter(a6,d4.l*4)
        move.l  a2,-(sp)
        movem.l hv_low(a2),d1-d2
        lea     hs_scratch(a6),a1

; While the cutoff moves, a slice is four runs whose coefficients go from
; hv_fnow to hv_fnext in equal parts; the last run has those of hv_fnext.
        move.w  d7,hv_left(a2)
        moveq   #0,d3
        move.l  hv_fnow(a2),d4
        cmp.l   hv_fnext(a2),d4
        bne.s   .sweeps
        move.l  hv_fnow+4(a2),d4
        cmp.l   hv_fnext+4(a2),d4
        beq.s   .holds
.sweeps moveq   #3,d3
        addq.l  #3,d7
        lsr.l   #2,d7
.holds  move.w  d3,hv_runs(a2)
        move.w  d7,hv_run(a2)
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.w   .filterMono
        tst.l   hs_sends(a6)
        bne.w   .filterSend
        FILTERS Dry,Stereo
.filterSend
        FILTERS Send,Stereo
.filterMono
        tst.l   hs_sends(a6)
        bne.w   .filterMonoSend
        FILTERS Dry,Mono
.filterMonoSend
        FILTERS Send,Mono

; The band state in hv_low between two slices: the plain low pass keeps
; g x band x 256 at every cutoff, all other forms band. With G and the shift d7 of this slice that is
; band x G >> (d7 - 8). The first side of two leaves hv_scaled for the second.
.pickedlow
        movea.l (sp),a0
        move.w  hv_fnext+6(a0),d7
        move.w  hv_scaled(a0),d3
        bne.s   .isscaled
        moveq   #0,d3
        move.w  hv_fnow+4(a0),d3
        muls.l  d3,d1
        moveq   #-8,d3
        add.w   d7,d3
        asr.l   d3,d1
        moveq   #1,d3
        bsr.s   .setscaled
.isscaled
        moveq   #0,d3
        move.w  hv_fnow+4(a0),d3
        move.l  d3,hv_fg(a0)
        moveq   #21,d3                  ; and in the loop 2^(d7 - 13) x g x band,
        sub.w   d7,d3                   ; or g x band
        cmp.w   #8,d3
        ble.s   .roomy
        moveq   #8,d3
.roomy  asr.l   d3,d1
        movea.l hs_mix(a6),a2
        bra.w   .entered

; G went from d3 to hv_fg: the band state d1 goes with it, d1 x new / old. The
; quotient is 16.16, so no product is wider than the new state.
.regain
        move.l  hv_fg-hv_gainl(a5),d4
        sub.l   d3,d4
        bpl.s   .wider
        neg.l   d4
.wider  lsl.l   #4,d4
        cmp.l   d3,d4
        bls.s   .regained               ; a step under 1/16: not worth a division
        tst.l   d3
        beq.s   .regained
        move.l  hv_fg-hv_gainl(a5),d4
        swap    d4
        divu.l  d3,d4
        moveq   #0,d0
        move.w  d4,d0
        clr.w   d4
        swap    d4
        muls.l  d1,d4
        move.w  d1,d3
        mulu.w  d0,d3
        clr.w   d3
        swap    d3
        add.l   d3,d4
        swap    d1
        ext.l   d1
        muls.l  d0,d1
        add.l   d4,d1
.regained
        rts

.setscaled
        cmp.w   #2,hs_sidesleft(a6)
        beq.s   .firstside
        move.w  d3,hv_scaled(a0)
.firstside
        rts
.picked movea.l (sp),a0
        tst.w   hv_scaled(a0)
        beq.s   .isplain
        bsr.s   .unscale
.isplain
        movea.l hs_mix(a6),a2
        bra.s   .entered
.unscale
        moveq   #-8,d3
        add.w   hv_fnext+6(a0),d3
        lsl.l   d3,d1
        moveq   #0,d3
        move.w  hv_fnow+4(a0),d3
        divs.l  d3,d1
        moveq   #0,d3
        bra.s   .setscaled

.pickeddrive
        movea.l (sp),a0
        tst.w   hv_scaled(a0)
        beq.s   .plaindrive
        bsr.s   .unscale
.plaindrive
        movea.l hs_mix(a6),a2
        move.l  a3,-(sp)
        move.l  a6,-(sp)
        lea     tab_shape(pc),a3
        movea.l hs_high(a6),a0
        movea.l hs_low(a6),a6
.entered
        move.l  a4,-(sp)
.filterrun
        move.w  hv_runs-hv_gainl(a5),d3
        bne.s   .partway
        moveq   #0,d5                   ; the last run, or the only one
        move.w  hv_fnext-hv_gainl(a5),d5
        moveq   #0,d6
        move.w  hv_fnext+2-hv_gainl(a5),d6
        moveq   #0,d4
        move.w  hv_fnext+4-hv_gainl(a5),d4
        bra.s   .thisrun
.partway
        moveq   #0,d5
        move.w  hv_fnext-hv_gainl(a5),d5
        move.w  hv_fnow-hv_gainl(a5),d0
        sub.w   d5,d0
        muls.w  d3,d0
        asr.l   #2,d0
        add.l   d0,d5
        moveq   #0,d6
        move.w  hv_fnext+2-hv_gainl(a5),d6
        move.w  hv_fnow+2-hv_gainl(a5),d0
        sub.w   d6,d0
        muls.w  d3,d0
        asr.l   #2,d0
        add.l   d0,d6
        moveq   #0,d4
        move.w  hv_fnext+4-hv_gainl(a5),d4
        move.w  hv_fnow+4-hv_gainl(a5),d0
        sub.w   d4,d0
        muls.w  d3,d0
        asr.l   #2,d0
        add.l   d0,d4
.thisrun
        move.l  hv_fg-hv_gainl(a5),d3   ; the G in the band state of the low pass
        move.l  d4,hv_fg-hv_gainl(a5)
        move.w  hv_fnext+6-hv_gainl(a5),d7
        moveq   #0,d0
        move.w  hv_run-hv_gainl(a5),d0
        sub.w   d0,hv_left-hv_gainl(a5)
        bpl.s   .fullrun
        add.w   hv_left-hv_gainl(a5),d0
        clr.w   hv_left-hv_gainl(a5)
.fullrun
        movea.l (sp),a4
        jmp     (a4)

.driven subq.l  #2,a1                   ; these loops read one sample ahead
        tst.w   hv_left-hv_gainl(a5)
        bne.s   .nextrun
        addq.l  #4,sp
        movea.l (sp)+,a6
        movea.l (sp)+,a3
        bra.s   .filterdone
.nextrun
        subq.w  #1,hv_runs-hv_gainl(a5)
        bra.w   .filterrun
.filteredlow
        tst.w   hv_left-hv_gainl(a5)
        bne.s   .nextrun
        moveq   #8,d3
        sub.l   d4,d3
        asl.l   d3,d1
        addq.l  #4,sp
        bra.s   .filterdone
.filtered
        tst.w   hv_left-hv_gainl(a5)
        bne.s   .nextrun
        addq.l  #4,sp
.filterdone
        movea.l (sp)+,a2
        movem.l d1-d2,hv_low(a2)
        bra.w   .send

; An acid voice: oscillator, saturation and four stages in one loop, straight
; to the bus. a1, d5, d6, d7 the stages; with oversampling the ladder runs twice
; per sample, from half a phase step to the next, and the second one is the sample.
; A slice is always four runs, because the level always moves; before each of
; them all six values go a quarter, a half, a half and then all of what is left
; of the way.
                rsreset
cr_bytes        rs.l    1               ; of a run in the bus
cr_left         rs.l    1               ; runs with this one
cr_end          rs.l    1               ; end of the slice in the bus
cr_loop         rs.l    1
cr_loud         rs.l    1               ; the same loop for a gain over 32767
cr_sizeof       rs.b    0

.ladder cmp.w   #KIND_FROZEN,hv_kind(a2)
        beq.w   .frozen
        moveq   #0,d3
        move.w  hs_count(a6),d3
        add.l   d3,ran_acid(a6)
        movem.l a2-a3/a6,-(sp)
        moveq   #3,d0                   ; bytes per sample, as a shift
        movea.l hs_mix(a6),a3
        tst.l   hs_sends(a6)
        bne.s   .tomono
        tst.b   hv_patch+pa_grit(a2)    ; grit shapes the mono result
        beq.s   .tobus
.tomono moveq   #1,d0
        lea     hs_scratch(a6),a3
        bra.s   .toany
.tobus  btst    #FL_FOUR,hs_flags+1(a6)
        beq.s   .toany
        moveq   #2,d0
.toany
        moveq   #1,d2
        and.b   hv_patch+pa_switches(a2),d2
        lsl.w   #2,d2
        add.w   d0,d2
        lea     .acidloops(pc),a4
        movea.l a4,a5
        adda.w  16(a4,d2.w*2),a5
        adda.w  (a4,d2.w*2),a4
        move.l  d3,d1
        addq.l  #3,d1
        lsr.l   #2,d1
        lsl.l   d0,d1
        lsl.l   d0,d3
        add.l   a3,d3
        moveq   #4,d2
        movem.l d1-d3/a4-a5,-(sp)
        lea     hc_now(a2),a5
        movea.l hv_table1(a2),a0
        moveq   #1,d2
        and.b   hv_patch+pa_switches(a2),d2
        move.l  hv_step1(a2),d1
        lsr.l   d2,d1
        movea.l d1,a6
        move.l  hv_phase1(a2),d1
        movem.l hv_stages(a2),d5-d7/a1
        movea.l a3,a2
        moveq   #15,d4
        move.l  d1,d2
        lsr.l   d4,d2
        lsr.l   #6,d2
        lea     tab_waves(pc),a3
        adda.l  #tab_ladder-tab_waves,a3
        bra.s   .acidrun

.acidran
        cmpa.l  cr_end(sp),a2
        beq.w   .aciddone
        subq.l  #1,cr_left(sp)
.acidrun
        move.l  cr_left(sp),d3
        lsr.l   #1,d3
ACIDMOVE        set     0
        rept    hc_sizeof/4
        move.l  hc_next-hc_now+ACIDMOVE(a5),d0
        sub.l   ACIDMOVE(a5),d0
        asr.l   d3,d0
        add.l   d0,ACIDMOVE(a5)
ACIDMOVE        set     ACIDMOVE+4
        endr
        movem.w hv_gainl-hc_now(a5),d0/d3
        muls.l  hc_level(a5),d0
        muls.l  hc_level(a5),d3
        asr.l   #8,d0
        asr.l   #8,d3
        movea.l a2,a4
        adda.l  cr_bytes(sp),a4
        cmpa.l  cr_end(sp),a4
        bls.s   .acidfits
        movea.l cr_end(sp),a4
.acidfits
        cmp.l   #32767,d0
        bgt.s   .acidloud
        cmp.l   #32767,d3
        bgt.s   .acidloud
        movem.w d0/d3,hv_laddergains-hc_now(a5)
        jmp     ([cr_loop,sp])
; a gain of up to 4 x 32767: a quarter of it, and the loop that leaves the
; sample four times as large (measured top 3.89 x 32767, at Drive 0)
.acidloud
        asr.l   #2,d0
        asr.l   #2,d3
        cmp.l   #32767,d0
        ble.s   .leftfits
        move.l  #32767,d0
.leftfits
        cmp.l   #32767,d3
        ble.s   .rightfits
        move.l  #32767,d3
.rightfits
        movem.w d0/d3,hv_laddergains-hc_now(a5)
        jmp     ([cr_loud,sp])

.aciddone
        lea     cr_sizeof(sp),sp
        movem.l (sp)+,a2-a3/a6
        move.l  d1,hv_phase1(a2)
        movem.l d5-d7/a1,hv_stages(a2)
        tst.b   hv_patch+pa_grit(a2)
        bne.s   .acidgrit
        tst.l   hs_sends(a6)
        beq.w   .next
        movem.w hv_gainl(a2),d0-d1      ; hs_scratch has a quarter of the level
        lsl.l   #2,d0
        lsl.l   #2,d1
        movem.w d0-d1,hv_laddergains(a2)
        moveq   #0,d7
        move.w  hs_count(a6),d7
        lea     hv_laddergains(a2),a5
        bra.w   .gain

; Grit: the mono result goes through the postDrive loop (tab_shape) on its way
; to the bus and to the sends. tab_grit has the gain into the table and what
; the gains after it take back; cycles: acid + postDrive in cost-table.json.
.acidgrit
        moveq   #0,d0
        move.b  hv_patch+pa_grit(a2),d0
        lea     tab_grit(pc),a0
        lea     (a0,d0.l*4),a0
        move.w  (a0)+,hv_drive(a2)
        move.w  (a0),d2
        move.w  hv_gainl(a2),d0
        move.w  hv_gainr(a2),d1
        mulu.w  d2,d0                   ; x 65536, and hs_scratch has a quarter of the level
        mulu.w  d2,d1
        lsr.l   #8,d0
        lsr.l   #8,d1
        lsr.l   #6,d0
        lsr.l   #6,d1
        movem.w d0-d1,hv_laddergains(a2)
        moveq   #0,d7
        move.w  hs_count(a6),d7
        lea     hv_laddergains(a2),a5
        bra.w   .shape

.acidloops
        dc.w    0,.acidOnceSend-.acidloops,.acidOnceMono-.acidloops,.acidOnceStereo-.acidloops
        dc.w    0,.acidTwiceSend-.acidloops,.acidTwiceMono-.acidloops,.acidTwiceStereo-.acidloops
        dc.w    0,.acidOnceSend-.acidloops,.acidOnceMonoLoud-.acidloops,.acidOnceStereoLoud-.acidloops
        dc.w    0,.acidTwiceSend-.acidloops,.acidTwiceMonoLoud-.acidloops,.acidTwiceStereoLoud-.acidloops

        ACID    Stereo,Once
        ACID    Mono,Once
        ACID    Send,Once
        ACID    Stereo,Twice
        ACID    Mono,Twice
        ACID    Send,Twice
        ACID    Stereo,Once,Loud
        ACID    Mono,Once,Loud
        ACID    Stereo,Twice,Loud
        ACID    Mono,Twice,Loud

; The gain of one send, as .sendto makes it: the next byte of d1, 0-256, times d2.
FOURGAIN macro
        rol.l   #8,d1
        moveq   #0,\1
        move.b  d1,\1
        move.w  \1,d0
        lsr.w   #7,d0
        add.w   d0,\1
        mulu.w  d2,\1
        lsr.l   #8,\1
        endm

; The mono voice in hs_scratch into the bus of every send that is not 0. A
; voice at full level is worth 8192 here, see SEND_RETURN: the acid loop leaves
; half, a filter without drive a quarter of what the other loops leave.
.send   move.l  hs_sends(a6),d5
        beq.w   .next
        move.w  hs_second(a6),d4
        bne.w   .secondbus
        moveq   #0,d2
        move.w  hs_sendgain(a6),d2      ; 0-32768
        cmp.w   #KIND_ACID,hv_kind(a2)
        beq.s   .acidsend
        moveq   #(1<<SW_FILTER)|(1<<SW_DRIVE),d0
        and.b   hv_patch+pb_switches(a2),d0
        cmp.b   #1<<SW_FILTER,d0
        beq.s   .filtersend
        lsr.w   #2,d2
        bra.s   .sendgain
.filtersend
        tst.w   d2
        bpl.s   .sendgain
        move.w  #32767,d2
        bra.s   .sendgain
.acidsend
        lsr.w   #1,d2                   ; its level is in the samples
        moveq   #0,d0
        move.b  hv_patch+pa_grit(a2),d0
        beq.s   .sendgain
        lea     tab_grit+2(pc),a0       ; the shaped samples are louder
        mulu.w  (a0,d0.l*4),d2
        clr.w   d2
        swap    d2
.sendgain
        moveq   #0,d3
        move.w  hs_count(a6),d3

; The effects run at half rate: the mean of two samples goes into one slot of
; the bus. The pairs stand still against the groups of 4 of the output, so a
; slice can start or end inside one; the missing sample counts as 0 and the
; next slice adds its half.
        movea.l hs_sendto(a6),a1
        lea     hs_scratch(a6),a0
        clr.w   (a0,d3.l*2)
        moveq   #1,d6
        and.w   hs_carry(a6),d6
        beq.s   .wholepair
        clr.w   -(a0)
.wholepair
        add.l   d3,d6
        addq.l  #1,d6
        lsr.l   #1,d6
        lea     (a0,d6.l*4),a4
        move.l  a0,d7
        move.l  a1,d6

; All four sends on: one loop reads the samples once and adds the same four
; products to the four buses that four turns of sendLoop add.
        move.l  d5,d0
        moveq   #3,d1
.allfour
        tst.b   d0
        beq.w   .sendto
        lsr.l   #8,d0
        dbra    d1,.allfour
        move.l  d5,d1
        FOURGAIN d4
        FOURGAIN d5
        FOURGAIN d6
        FOURGAIN d7
        lsl.l   #2,d3
        add.l   d3,ran_send(a6)         ; four sends, as sendLoop counts them

; Four pairs to a turn, as in sourceOneOscillator.
        moveq   #12,d0
        move.l  a4,d1
        sub.l   a0,d1
        and.w   d1,d0
        beq.s   .sendFour
        neg.w   d0
        muls.w  #(.sendFourEnd-.sendFour)/16,d0
        jmp     .sendFourEnd(pc,d0.w)

; cost table: sendFour
.sendFour
        rept    4
        movea.w (a0)+,a5
        adda.w  (a0)+,a5
        move.l  a5,d0
        asr.l   #1,d0
        move.w  d0,d1
        muls.w  d4,d1
        add.l   d1,(a1)+
        move.w  d0,d2
        muls.w  d5,d2
        add.l   d2,SEND_BUS-4(a1)
        move.w  d0,d1
        muls.w  d6,d1
        add.l   d1,2*SEND_BUS-4(a1)
        muls.w  d7,d0
        add.l   d0,3*SEND_BUS-4(a1)
        endr
.sendFourEnd
        cmpa.l  a4,a0
        bne.w   .sendFour
        bra.w   .next

.sendto rol.l   #8,d5
        moveq   #0,d4
        move.b  d5,d4
        beq.s   .nosend
        move.w  d4,d0
        lsr.w   #7,d0
        add.w   d0,d4                   ; 0-256
        mulu.w  d2,d4
        lsr.l   #8,d4
        movea.l d7,a0
        movea.l d6,a1
        add.l   d3,ran_send(a6)

; cost table: sendLoop
.sendLoop
        movea.w (a0)+,a5
        adda.w  (a0)+,a5
        move.l  a5,d0
        asr.l   #1,d0
        muls.w  d4,d0
        add.l   d0,(a1)+
        cmpa.l  a4,a0
        bne.s   .sendLoop
        clr.b   d5
.nosend add.l   #SEND_BUS,d6
        tst.l   d5
        bne.s   .sendto
        bra.s   .next

; hy_mix_two: the mono voice in hs_scratch into the bus of the other work
; memory, with the gains second_gains has made there. Of a voice with two sides
; this is one side.
.secondbus
        moveq   #0,d3
        move.w  hs_count(a6),d3
        add.l   d3,ran_send(a6)
        movem.w hv_gainl(a2,d4.w),d1-d2
        move.w  hs_sidesleft(a6),d0     ; 2 = this is the left side, 1 = the right
        beq.s   .bothsides
        subq.w  #1,d0
        bne.s   .leftside
        moveq   #0,d1
        bra.s   .bothsides
.leftside
        moveq   #0,d2
.bothsides
        lea     hs_scratch(a6),a0
        movea.l hs_mix(a6),a1
        adda.w  d4,a1
        lea     (a1,d3.l*8),a4

; cost table: postSecond
.postSecond
        move.w  (a0)+,d0
        move.w  d0,d4
        muls.w  d1,d0
        muls.w  d2,d4
        add.l   d0,(a1)+
        add.l   d4,(a1)+
        cmpa.l  a4,a1
        bne.s   .postSecond

.next   tst.w   hs_sidesleft(a6)
        bne.w   .otherside
.nextvoice
        lea     hv_sizeof(a2),a2
        cmpa.l  a3,a2
        bne.w   .voice
        bra.w   .voices

; Unison, see unison_sides. With a spread the post loops run once per side, each
; with one gain at 0 and a filter of its own; a send gets half of each side.
.unison cmp.b   #WAVE_NOISE,hv_patch+ps_wave1(a2)
        bhs.w   .single                 ; noise has no pitch to detune, a
                                        ; wavetable plays one voice, and so
        tst.b   hv_patch+ps_phasemod(a2) ; does phase modulation
        beq.s   .sides
        btst    #SW_OSC2,hv_patch+pb_switches(a2)
        bne.w   .single
.sides
        bsr.w   unison_sides
        tst.l   d0
        beq.s   .fold
        move.w  d0,hs_unison(a6)
        bra.w   .single
.fold   clr.w   hs_unison(a6)
        move.w  hs_level2(a6),hv_level2(a2)
        bsr.w   unison_fold
        lea     hv_gainl(a2),a5
        tst.l   d0
        beq.w   .post
        bmi.s   .nextvoice
        move.w  #2,hs_sidesleft(a6)
        lsr.w   hs_sendgain(a6)
        move.w  hv_gainr(a2),hs_gainr(a6)
        clr.w   hv_gainr(a2)
        bra.w   .post
.otherside
        movem.l hv_low(a2),d0-d1
        movem.l hv_low2(a2),d2-d3
        movem.l d0-d1,hv_low2(a2)
        movem.l d2-d3,hv_low(a2)
        subq.w  #1,hs_sidesleft(a6)
        beq.w   .nextvoice
        clr.w   hv_gainl(a2)
        move.w  hs_gainr(a6),hv_gainr(a2)
        lea     hs_sides+SLICE*2(a6),a0
        lea     hs_scratch(a6),a1
        rept    SLICE/2
        move.l  (a0)+,(a1)+
        endr
        lea     hv_gainl(a2),a5
        cmp.w   #KIND_FROZEN,hv_kind(a2)
        bne.w   .post
        bra.s   .frozengain

; A frozen voice, hy_freeze.s: its filter and drive are in the rendering
.frozen bsr.w   frozen_voice
        lea     hv_gainl(a2),a5
        subq.w  #1,d0
        bmi.w   .nextvoice
        beq.s   .frozengain
        move.w  #2,hs_sidesleft(a6)
        lsr.w   hs_sendgain(a6)
        move.w  hv_gainr(a2),hs_gainr(a6)
        clr.w   hv_gainr(a2)
.frozengain
        moveq   #0,d7
        move.w  hs_count(a6),d7
        bra.w   .gain
.voices tst.l   hs_capture(a6)
        beq.s   .audible
        bsr.w   freeze_capture
        bra.w   .mixed
.audible

        moveq   #0,d7
        move.w  hs_carry(a6),d7
        add.w   hs_count(a6),d7
        moveq   #3,d0
        and.w   d7,d0
        move.w  d0,hs_carry(a6)
        sub.w   d0,d7
        move.w  d7,hs_ready(a6)
        beq.w   .mixed                  ; 1 to 3 samples: nothing to put out yet
        tst.l   hs_sendmask(a6)
        beq.s   .dry
        bsr.w   run_effects
.dry
        bsr.w   mix_out                 ; step 9: width and compressor
; output stage, four samples to one longword per Paula channel
        move.w  hs_flags(a6),d0
        lsr.w   #1,d0
        bcs.w   .fourout
        bne.w   .corrected
        move.l  a6,-(sp)
        lea     hs_bus(a6),a0
        movem.l hs_out(a6),a1-a4
        move.w  hs_ready(a6),d6
        lsr.w   #2,d6
        move.l  hs_master(a6),d7
        movea.l hs_kneehigh(a6),a5
        movea.l hs_kneelow(a6),a6
.group  SIDE    1,d2,d3
        SIDE    2,d4,d5
        SIDE    3,d2,d3
        SIDE    4,d4,d5
        SIDE    5,d2,d3
        SIDE    6,d4,d5
        SIDE    7,d2,d3
        SIDE    8,d4,d5
        move.l  d2,(a1)+
        move.l  d4,(a2)+
        move.l  d5,(a3)+
        move.l  d3,(a4)+
        subq.w  #1,d6
        bne.w   .group
.put    movea.l (sp)+,a6
        movem.l a1-a4,hs_out(a6)

; the samples that are over, to the start of the buses; none at the end of a
; block, which is a multiple of 4
.tail   tst.w   hs_carry(a6)
        beq.s   .mixed
        moveq   #0,d1
        move.w  hs_ready(a6),d1
        lea     hs_bus(a6),a1
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   .overfour
        lea     (a1,d1.l*8),a0
        moveq   #3*2-1,d0
.over   move.l  (a0)+,(a1)+
        dbf     d0,.over
        bra.s   .overbus
.overfour
        moveq   #4-1,d0
        bsr.w   carry_over
.overbus
        tst.l   hs_sendmask(a6)
        beq.s   .mixed
        lea     hs_sendbus(a6),a1
        lsr.w   #1,d1                   ; slots
        moveq   #SENDS-1,d0
        bsr.w   carry_over
.mixed  move.w  hs_second(a6),d0
        beq.s   .bothout
        adda.w  d0,a6
        tst.w   d0
        bpl.w   .audible                ; the other bus; its way back is negative
.bothout
        tst.w   hs_left(a6)
        bne.w   .slice
        addq.l  #1,hs_blocks(a6)
        movem.l (sp)+,d2-d7/a2-a6
        rts

        CLIP    1
        CLIP    2
        CLIP    3
        CLIP    4
        CLIP    5
        CLIP    6
        CLIP    7
        CLIP    8

; the 14-bit output through the correction table
.corrected
        move.l  a6,-(sp)
        lea     hs_bus(a6),a0
        movem.l hs_out(a6),a1-a4
        move.w  hs_ready(a6),d6
        lsr.w   #2,d6
        move.l  hs_master(a6),d7
        lea     tab_waves(pc),a5
        adda.l  #tab_correction-tab_waves+16384,a5 ; level 0
        move.l  hs_kneehigh(a6),d1
        asr.l   #2,d1
        move.l  hs_kneelow(a6),d0
        asr.l   #2,d0
        movea.l d0,a6
.correctedgroup
        CORRECTED 1,d2,d3
        CORRECTED 2,d4,d5
        CORRECTED 3,d2,d3
        CORRECTED 4,d4,d5
        CORRECTED 5,d2,d3
        CORRECTED 6,d4,d5
        CORRECTED 7,d2,d3
        CORRECTED 8,d4,d5
        move.l  d2,(a1)+
        move.l  d4,(a2)+
        move.l  d5,(a3)+
        move.l  d3,(a4)+
        subq.w  #1,d6
        bne.w   .correctedgroup
        bra.w   .put

        CLIPLEVEL 1
        CLIPLEVEL 2
        CLIPLEVEL 3
        CLIPLEVEL 4
        CLIPLEVEL 5
        CLIPLEVEL 6
        CLIPLEVEL 7
        CLIPLEVEL 8

; four 8-bit channels, one bus after the other
.fourout
        move.l  a6,-(sp)
        lea     hs_bus(a6),a3
        lea     hs_out(a6),a2
        move.w  hs_ready(a6),d5
        lsr.w   #2,d5
        move.l  hs_kneehigh(a6),d0
        asr.l   #8,d0
        movea.l d0,a5
        move.l  hs_kneelow(a6),d0
        asr.l   #8,d0
        movea.l d0,a6
        moveq   #19,d7
        moveq   #4-1,d4
.outbus movea.l a3,a0
        movea.l (a2),a1
        move.w  d5,d6
.bytes  CHANNEL 1
        CHANNEL 2
        CHANNEL 3
        CHANNEL 4
        move.l  d2,(a1)+
        subq.w  #1,d6
        bne.w   .bytes
        move.l  a1,(a2)+
        lea     SEND_BUS(a3),a3
        dbf     d4,.outbus
        movea.l (sp)+,a6
        bra.w   .tail

        CLIPBYTE 1
        CLIPBYTE 2
        CLIPBYTE 3
        CLIPBYTE 4

; The samples d1 to d1 + 2 of d0 + 1 mono buses from a1 on, to their start.
carry_over:
        lea     (a1,d1.l*4),a0
        move.l  (a0)+,(a1)
        move.l  (a0)+,4(a1)
        move.l  (a0)+,8(a1)
        lea     SEND_BUS(a1),a1
        dbf     d0,carry_over
        rts

; A sample outside the limits of the output stage: d0 the sample at 16 bits, the
; work memory on the stack -> d0. Without soft limit it clips. With it:
; knee + room x tanh((sample - knee) / room).
LIMIT   macro
        movem.l d1-d2/a0,-(sp)
        movea.l 16(sp),a0
        move.l  hs_softroom(a0),d1
        beq.s   .clip
        \2
        sub.l   hs_kneehigh(a0),d0
        move.l  d1,d2
        lsl.l   #2,d2
        cmp.l   d2,d0
        bge.s   .clip                   ; 4 rooms above the knee: full scale
        move.l  hs_softstep(a0),d2
        mulu.l  d0,d2                   ; (sample - knee) / room x 2^22
        moveq   #14,d0
        lsr.l   d0,d2
        move.l  hs_kneehigh(a0),d0
        lea     tab_soft(pc),a0
        mulu.w  (a0,d2.l*2),d1
        lsr.l   #8,d1
        lsr.l   #7,d1
        add.l   d1,d0
        \2
        bra.s   .limited
.clip   move.l  #\1,d0
.limited
        movem.l (sp)+,d1-d2/a0
        rts
        endm

limit_high:
        LIMIT   32767
limit_low:
        LIMIT   -32768,<neg.l d0>

; ----------------------------------------------------------------- effects

; The word \1 after an add.w or sub.w that overflowed -> the limit it passed.
SATURATE macro
        smi     \1
        ext.w   \1
        eor.w   #$8000,\1
        endm

; Every effect that is on: its send bus into the mix bus. a6 work memory, d7
; samples, a multiple of 4 up to 32; keeps only a6. All four run at half rate:
; one slot of a send bus stands for two samples, and what a delay or the chorus
; makes of it goes to both.
run_effects:
        tst.l   hs_lines(a6)
        beq.s   .nodelay1
        add.l   d7,ran_effects(a6)
        movea.l hs_lines(a6),a3
        lea     hs_effects+ef_delay1(a6),a5
        lea     hs_sendbus(a6),a0
        bsr.s   delay
.nodelay1
        tst.l   hs_lines+4(a6)
        beq.s   .nodelay2
        moveq   #0,d7
        move.w  hs_ready(a6),d7
        add.l   d7,ran_effects+4(a6)
        movea.l hs_lines+4(a6),a3
        lea     hs_effects+ef_delay2(a6),a5
        lea     hs_sendbus+SEND_BUS(a6),a0
        bsr.s   delay
.nodelay2
        move.w  hs_ready(a6),d0         ; two words a slot
        add.w   d0,hs_delayat(a6)
        tst.l   hs_lines+8(a6)
        beq.s   .noreverb
        bsr.w   reverb
.noreverb
        tst.l   hs_lines+12(a6)
        beq.s   .nochorus
        bsr.w   chorus
.nochorus
        rts

; The effects return left and right to the stereo bus. With the argument "Four"
; their loops write to the first two of the four mono buses instead: Paula's
; channels 0 and 1, left and right.
DELAY   macro
; cost table: delay
.delay\1
        move.l  (a0)+,d0
        swap    d0
        move.w  (a3,d5.w*2),d1
        addq.w  #2,d5
        move.w  d1,d2
        muls.w  d3,d1
        add.l   d1,(a1)+
        ifc     '\1','Four'
        add.l   d1,(a1)+
        else
        add.l   d1,4(a1)
        endc
        muls.w  d7,d2
        asr.l   #8,d2
        add.w   d0,d2
        bvs.w   .delay\1_high
.delay\1_left
        move.w  d2,(a3,d4.w*2)
        addq.w  #1,d4
        move.w  (a3,d6.w*2),d1
        addq.w  #2,d6
        move.w  d1,d2
        muls.w  d3,d1
        ifc     '\1','Four'
        add.l   d1,(a2)+
        add.l   d1,(a2)+
        else
        add.l   d1,(a1)+
        add.l   d1,4(a1)
        addq.l  #8,a1
        endc
        muls.w  d7,d2
        asr.l   #8,d2
        add.w   d0,d2
        bvs.w   .delay\1_low
.delay\1_right
        move.w  d2,(a3,d4.w*2)
        addq.w  #1,d4
        cmpa.l  a4,a1
        bne.s   .delay\1
        rts

.delay\1_high
        SATURATE d2
        bra.w   .delay\1_left
.delay\1_low
        SATURATE d2
        bra.w   .delay\1_right
        endm

; One stereo delay: line = send + echo x feedback / 256, per side. The line is
; 65536 words, left and right in turn, so a word index wraps by itself.
; a0 send bus, a3 line, a5 time left, time right (0 counts as 1), feedback
delay:
        adda.l  #DELAY_BYTES/2,a3       ; index 0
        move.w  hs_delayat(a6),d4
        moveq   #0,d5
        move.b  (a5),d5
        bne.s   .left
        moveq   #1,d5
.left   lsl.w   #7,d5                   ; x 64 slots x 2 sides
        neg.w   d5
        add.w   d4,d5
        moveq   #0,d6
        move.b  1(a5),d6
        bne.s   .right
        moveq   #1,d6
.right  lsl.w   #7,d6
        neg.w   d6
        add.w   d4,d6
        addq.w  #1,d6
        moveq   #0,d0
        move.w  hs_ready(a6),d0
        lea     hs_bus(a6),a1
        moveq   #0,d7
        move.b  2(a5),d7
        move.w  #SEND_RETURN,d3

        btst    #FL_FOUR,hs_flags+1(a6)
        bne.w   .fourdelay
        lea     (a1,d0.l*8),a4
        DELAY
.fourdelay
        lea     (a1,d0.l*4),a4
        lea     SEND_BUS(a1),a2
        DELAY   Four

; Lengths of the reverb's lines at size 255, half rate; primes.
comb_lengths:
        dc.w    1447,1543,1657,1759
allpass_lengths:
        dc.w    149,197                 ; left, right

; Next run of a reverb line, up to its end. a3 line, d6.w length, d7.w samples
; to go, a5 position -> a1 from, a4 to; d7 and the position move on; uses d0-d1
line_run:
        moveq   #0,d0
        move.w  (a5),d0
        cmp.w   d6,d0
        bcs.s   .inside
        moveq   #0,d0                   ; its end, or the line got shorter
.inside lea     (a3,d0.l*2),a1
        moveq   #0,d1
        move.w  d6,d1
        sub.w   d0,d1
        cmp.w   d7,d1
        bls.s   .fits
        move.w  d7,d1
.fits   lea     (a1,d1.l*2),a4
        add.w   d1,d0
        move.w  d0,(a5)
        sub.w   d1,d7
        rts

ALLPASS macro
; cost table: reverbAllpass
.reverbAllpass\1
        move.l  (a0)+,d0
        asr.l   #2,d0
        move.w  (a1),d1
        move.w  d1,d2
        asr.w   #1,d2
        add.w   d0,d2
        bvs.w   .reverbAllpass\1_high
.reverbAllpass\1_in
        move.w  d2,(a1)+
        asr.w   #1,d2
        sub.w   d2,d1
        bvs.w   .reverbAllpass\1_low
.reverbAllpass\1_out
        muls.w  d5,d1
        add.l   d1,d3
        add.l   d3,(a2)+
        ifnc    '\1','Four'
        addq.l  #4,a2
        endc
        move.l  d1,d3
        add.l   d1,d1
        add.l   d1,(a2)+
        ifnc    '\1','Four'
        addq.l  #4,a2
        endc
        cmpa.l  a4,a1
        bne.s   .reverbAllpass\1
        bra.w   .passed

.reverbAllpass\1_high
        SATURATE d2
        bra.w   .reverbAllpass\1_in
.reverbAllpass\1_low
        SATURATE d1
        bra.w   .reverbAllpass\1_out
        endm

; Reverb at half the rate: four damped combs added up, one allpass per side,
; the samples between are the average of their neighbours.
; shortcut: products are rounded down, so a tail ends on a constant below 1 %
; of full scale instead of 0, add a rounding term if that is ever heard.
reverb:
        moveq   #0,d7
        move.w  hs_ready(a6),d7
        add.l   d7,ran_effects+8(a6)
        lea     hs_sendbus+2*SEND_BUS(a6),a0
        lea     (a0,d7.l*2),a4
        lea     hs_half(a6),a2
        lea     hs_sum(a6),a1

; cost table: reverbInput
.reverbInput
        move.l  (a0)+,d0
        asr.l   #1,d0
        swap    d0
        move.w  d0,(a2)+
        clr.l   (a1)+
        cmpa.l  a4,a0
        bne.s   .reverbInput
        bsr.w   mix_reverb              ; step 9: pre-delay and motion

; feedback 0.5 to 0.98; damping: 0 to 0.8 of it from the sample before
        moveq   #0,d0
        move.b  hs_effects+ef_reverb+1(a6),d0
        mulu.w  #62,d0
        add.w   #16384,d0
        moveq   #0,d5
        move.b  hs_effects+ef_reverb+2(a6),d5
        mulu.w  #103,d5
        move.w  #32767,d4
        sub.w   d5,d4
        mulu.w  d0,d4
        add.l   d4,d4
        swap    d4
        movea.l hs_lines+8(a6),a3
        lea     comb_lengths(pc),a2
        lea     hs_combs(a6),a5
.comb   moveq   #0,d6                   ; size: 1/8 to all of the length
        move.b  hs_effects+ef_reverb(a6),d6
        mulu.w  #225,d6
        lsr.l   #8,d6
        add.w   #32,d6
        mulu.w  (a2)+,d6
        lsr.l   #8,d6
        move.l  a2,-(sp)
        lea     hs_half(a6),a0
        lea     hs_sum(a6),a2
        move.w  hs_ready(a6),d7
        lsr.w   #1,d7
        move.w  (a5)+,d2
        tst.l   hs_moving(a6)           ; step 9: a delay that moves
        beq.s   .combrun
        bsr.w   mix_motion
        bra.s   .combdone
.combrun
        bsr.w   line_run

; cost table: reverbComb
.reverbComb
        move.w  (a1),d0
        move.w  d0,d1
        muls.w  d4,d1
        muls.w  d5,d2
        add.l   d1,d2
        add.l   d2,d2
        swap    d2
        ext.l   d0
        add.l   d0,(a2)+
        move.w  d2,d3
        add.w   (a0)+,d3
        bvs.w   .reverbComb_high
.reverbComb_done
        move.w  d3,(a1)+
        cmpa.l  a4,a1
        bne.s   .reverbComb
        tst.w   d7
        bne.s   .combrun
.combdone
        move.w  d2,-2(a5)
        addq.l  #2,a5
        lea     COMB_WORDS*2(a3),a3
        movea.l (sp)+,a2
        lea     comb_lengths+COMBS*2(pc),a0
        cmpa.l  a0,a2
        bne.w   .comb

; hs_allpasses follows hs_combs, allpass_lengths comb_lengths
        moveq   #0,d4
.side   move.w  (a2)+,d6
        move.l  a2,-(sp)
        lea     hs_sum(a6),a0
        lea     hs_bus(a6),a2
        move.w  d4,d0
        lsl.w   #2,d0                   ; left or right of the stereo bus
        btst    #FL_FOUR,hs_flags+1(a6)
        beq.s   .sided
        mulu.w  #SEND_BUS/4,d0          ; the bus of channel 0 or 1
.sided  adda.w  d0,a2
        move.w  hs_ready(a6),d7
        lsr.w   #1,d7
        move.w  (a5)+,d3
        muls.w  #SEND_RETURN/2,d3
        move.w  #SEND_RETURN/2,d5
.allpassrun
        bsr.w   line_run

        btst    #FL_FOUR,hs_flags+1(a6)
        bne.s   .fourpass
        ALLPASS
.fourpass
        ALLPASS Four
.passed
        tst.w   d7
        bne.w   .allpassrun
        moveq   #13,d0                  ; / (SEND_RETURN / 2)
        asr.l   d0,d3
        move.w  d3,-2(a5)
        addq.l  #2,a5
        lea     ALLPASS_WORDS*2(a3),a3
        movea.l (sp)+,a2
        addq.w  #1,d4
        cmp.w   #ALLPASSES,d4
        bne.w   .side
        rts

.reverbComb_high
        SATURATE d3
        bra.w   .reverbComb_done

        include "hy_mix.s"              ; step 9
TAPS    macro
; cost table: chorusTaps
.chorusTaps\1
        move.l  d4,d0
        lsr.l   d7,d0
        move.l  d4,d2
        lsr.l   #6,d2
        and.w   d6,d2
        move.w  (a3,d0.l*2),d1
        move.w  2(a3,d0.l*2),d3
        add.l   a0,d4
        sub.w   d1,d3
        muls.w  d2,d3
        muls.w  d6,d1
        add.l   d3,d1
        add.l   d1,(a1)+
        ifc     '\1','Four'
        add.l   d1,(a1)+
        else
        add.l   d1,4(a1)
        endc
        move.l  d5,d0
        lsr.l   d7,d0
        move.l  d5,d2
        lsr.l   #6,d2
        and.w   d6,d2
        move.w  (a3,d0.l*2),d1
        move.w  2(a3,d0.l*2),d3
        add.l   a5,d5
        sub.w   d1,d3
        muls.w  d2,d3
        muls.w  d6,d1
        add.l   d3,d1
        ifc     '\1','Four'
        add.l   d1,(a2)+
        add.l   d1,(a2)+
        else
        add.l   d1,(a1)+
        add.l   d1,4(a1)
        addq.l  #8,a1
        endc
        cmpa.l  a4,a1
        bne.s   .chorusTaps\1
        rts
        endm

; Chorus: one line, two taps that move against each other on a triangle.
; Delay = 1 + 2 x base + 0 to depth slots of two samples. The line holds half the send,
; so that the difference of two samples fits a word.
chorus:
        moveq   #0,d7
        move.w  hs_ready(a6),d7
        add.l   d7,ran_effects+12(a6)
        lsr.w   #1,d7                   ; slots
        lea     hs_sendbus+3*SEND_BUS(a6),a0
        movea.l hs_lines+12(a6),a3
        moveq   #0,d0
        move.w  hs_chorusat(a6),d0
        move.l  d0,d4
        moveq   #21,d6
        lsl.l   d6,d4                   ; 2^32 = the line
.write  move.w  #CHORUS_WORDS,d1
        sub.w   d0,d1
        cmp.w   d7,d1
        bls.s   .fits
        move.w  d7,d1
.fits   sub.w   d1,d7
        lea     (a3,d0.l*2),a1
        lea     (a1,d1.w*2),a4
        add.w   d1,d0
        and.w   #CHORUS_WORDS-1,d0

; cost table: chorusWrite
.chorusWrite
        move.l  (a0)+,d1
        asr.l   #1,d1
        swap    d1
        move.w  d1,(a1)+
        cmpa.l  a4,a1
        bne.s   .chorusWrite
        tst.w   d7
        bne.s   .write
        move.w  d0,hs_chorusat(a6)
        move.w  (a3),CHORUS_WORDS*2(a3)

; the two delays this slice moves to, 2^21 = a slot
        lea     tab_lforate(pc),a0
        moveq   #0,d0
        move.b  hs_effects+ef_chorus(a6),d0
        move.l  (a0,d0.l*4),d0          ; per 32 samples
        lsr.l   #5,d0
        moveq   #0,d7
        move.w  hs_ready(a6),d7
        mulu.l  d7,d0
        add.l   hs_choruslfo(a6),d0
        move.l  d0,hs_choruslfo(a6)
        add.l   d0,d0
        bcc.s   .rises
        not.l   d0
.rises  clr.w   d0
        swap    d0                      ; triangle, 0-65535
        moveq   #0,d1
        move.b  hs_effects+ef_chorus+2(a6),d1
        add.w   d1,d1
        addq.w  #1,d1
        lsl.l   d6,d1
        moveq   #0,d2
        move.b  hs_effects+ef_chorus+1(a6),d2
        lsl.w   #5,d2
        move.l  d2,d3
        mulu.w  d0,d2
        not.w   d0
        mulu.w  d0,d3
        add.l   d1,d2
        add.l   d1,d3

; The delays go there on a line: 1/16 of the way per slot, so in a slice of
; 32 samples all of it and in a shorter one a part.
        lsr.w   #1,d7
        move.l  hs_chorustaps(a6),d0
        sub.l   d0,d2
        asr.l   #4,d2
        move.l  d4,d5
        sub.l   d0,d4
        move.l  d2,d1
        muls.l  d7,d1
        add.l   d1,hs_chorustaps(a6)
        move.l  hs_chorustaps+4(a6),d0
        sub.l   d0,d3
        asr.l   #4,d3
        sub.l   d0,d5
        move.l  d3,d1
        muls.l  d7,d1
        add.l   d1,hs_chorustaps+4(a6)
        movea.l #1<<21,a0
        movea.l a0,a5
        suba.l  d2,a0
        suba.l  d3,a5
        lea     hs_bus(a6),a1
        move.w  #SEND_RETURN*2-1,d6     ; also the mask of 15 bits of fraction
        btst    #FL_FOUR,hs_flags+1(a6)
        bne.w   .fourtaps
        lsl.l   #4,d7
        lea     (a1,d7.l),a4
        moveq   #21,d7
        TAPS
.fourtaps
        lea     (a1,d7.l*8),a4
        lea     SEND_BUS(a1),a2
        moveq   #21,d7
        TAPS    Four

        include "hy_vowel.s"            ; step 6, vowel filter
        include "hy_waves.s"            ; best-ever plan step 7
        include "hy_freeze.s"           ; best-ever plan step 8
        include "hy_tables.i"
        include "hy_correction.i"
