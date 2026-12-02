;;;
;;; nullsound - modular sound driver
;;; Copyright (c) 2020-2026 Damien Ciabrini
;;; This file is part of ngdevkit
;;;
;;; ngdevkit is free software: you can redistribute it and/or modify
;;; it under the terms of the GNU Lesser General Public License as
;;; published by the Free Software Foundation, either version 3 of the
;;; License, or (at your option) any later version.
;;;
;;; ngdevkit is distributed in the hope that it will be useful,
;;; but WITHOUT ANY WARRANTY; without even the implied warranty of
;;; MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
;;; GNU Lesser General Public License for more details.
;;;
;;; You should have received a copy of the GNU Lesser General Public License
;;; along with ngdevkit.  If not, see <http://www.gnu.org/licenses/>.

        .module nullsound

        .include "ports.inc"
        .include "ym2610.inc"
        .include "timer.inc"

        .equ    YM_DEFER_MAX, 33        ; DEViLBOX patch: same as stream.s


        .lclequ  CTX_NO_WRITE,       0
        .lclequ  CTX_WRITE_PORT_A,   1
        .lclequ  CTX_WRITE_PORT_B,   2


        .area DATA


;;; The interrupt handler currently writes to the YM2610 to reset and
;;; rearm interrupts, so ongoing port writes from user space must
;;; be reentrant. Possible values:
;;;   - 0: no write in progress
;;;   - 1: write to port A in progress
;;;   - 2: write to port B in progress
;;; Address context must be preserved for both ports A and B, because
;;; a write to data port X is only effective if the port previously
;;; written to was the same port X (see ngdevkit#123).
state_ym2610_context_write::
        .blkb   1

;;; target address when a write to port A or port B was initiated
state_ym2610_context_address::
        .blkb   1


        .area CODE


;;; ym2610_write_port_a
;;; -------------------
;;; IN:
;;;    b: register address in ym2610
;;;    c: data to set
;;; (all registers are preserved)
ym2610_write_port_a::
        push    af
        ;; DEViLBOX patch: inside the stream update, key-on class writes wait for the next tick
        ld      a, (state_ym_defer_on)
        or      a
        jr      nz, _ym_a_check_defer
_ym_a_write:
        ;; reentrant: save register context
        ld      a, b
        ld      (state_ym2610_context_address), a
        ld      a, #CTX_WRITE_PORT_A
        ld      (state_ym2610_context_write), a
        ;; select register address
        ld      a, b
        out     (PORT_YM2610_A_ADDR), a
        call    _ym2610_wait_address_write
        ;; set data in the selected register
        ld      a, c
        out     (PORT_YM2610_A_VALUE), a
        call    _ym2610_wait_data_write
        ;; reentrant: clear register context
        xor     a
        ld      (state_ym2610_context_write), a
        pop     af
        ret

;;; ym2610_write_port_a_no_ctx
;;; --------------------------
;;; IN:
;;;    b: register address in ym2610
;;;    c: data to set
;;; (all registers are preserved)
ym2610_write_port_a_no_ctx::
        push    af
        ;; select register address
        ld      a, b
        out     (PORT_YM2610_A_ADDR), a
        call    _ym2610_wait_address_write
        ;; set data in the selected register
        ld      a, c
        out     (PORT_YM2610_A_VALUE), a
        call    _ym2610_wait_data_write
        pop     af
        ret

;;; ym2610_write_port_b
;;; -------------------
;;; IN:
;;;    b: register address in ym2610
;;;    c: data to set
;;; (all registers are preserved)
ym2610_write_port_b::
        push    af
        ;; DEViLBOX patch: inside the stream update, key-on class writes wait for the next tick
        ld      a, (state_ym_defer_on)
        or      a
        jr      nz, _ym_b_check_defer
_ym_b_write:
        ;; reentrant: save register context
        ld      a, b
        ld      (state_ym2610_context_address), a
        ld      a, #CTX_WRITE_PORT_B
        ld      (state_ym2610_context_write), a
        ;; select register address
        ld      a, b
        out     (PORT_YM2610_B_ADDR), a
        call    _ym2610_wait_address_write
        ;; set data in the selected register
        ld      a, c
        out     (PORT_YM2610_B_VALUE), a
        call    _ym2610_wait_data_write
        ;; reentrant: clear register context
        xor     a
        ld      (state_ym2610_context_write), a
        pop     af
        ret

;;; DEViLBOX patch: deferred key-on class writes
;;; ----------------------------------------------
;;; While the stream update runs (state_ym_defer_on set), writes that start, stop,
;;; pitch or level a note are queued in state_ym_defer_keys / _vals (stream.s) instead of
;;; being sent. ym2610_flush_deferred sends them in one burst when the next timer
;;; tick is reached, so every channel's note starts at the tick instead of after the
;;; opcode and pipeline work of the channels processed before it.
;;; Deferred:  port A: SSG 0x00-0x0d, ADPCM-B start/stop 0x10, delta-N and volume
;;;            0x19-0x1b, FM key on/off 0x28, FM frequency 0xa0-0xaf
;;;            port B: ADPCM-A start/stop and levels 0x00-0x0d, FM frequency 0xa0-0xaf
;;; Not deferred: timer registers 0x24-0x27 (the flush depends on the timer), FM
;;; operator parameters, sample addresses; these land one tick before the note
;;; and only take effect at its key-on. A full queue is flushed before queueing
;;; more, so the write order is always kept.
_ym_a_check_defer:
        ld      a, (state_timer_tick_reached)
        bit     TIMER_CONSUMER_STREAM_BIT, a
        jr      nz, _ym_a_late
        ld      a, b
        ;; FM operator registers 0x30-0x9f and 0xb0-0xb6 are most of an instrument
        ;; load: test the high range first, they go out after two compares
        cp      #0x30
        jr      nc, _ym_a_check_fm
        cp      #0x0e
        jr      c, _ym_a_defer
        cp      #0x10
        jr      z, _ym_a_defer
        cp      #0x28
        jr      z, _ym_a_defer
        cp      #0x19
        jr      c, _ym_a_nodefer
        cp      #0x1c
        jr      c, _ym_a_defer
_ym_a_nodefer:
        jp      _ym_a_write
_ym_a_check_fm:
        and     #0xf0
        cp      #0xa0
        jr      z, _ym_a_defer
        jp      _ym_a_write
_ym_a_late:
        call    _ym_defer_late
        jp      _ym_a_write
_ym_a_defer:
        xor     a
        call    _ym2610_defer_write
        pop     af
        ret

_ym_b_check_defer:
        ld      a, (state_timer_tick_reached)
        bit     TIMER_CONSUMER_STREAM_BIT, a
        jr      nz, _ym_b_late
        ld      a, b
        cp      #0x0e
        jr      c, _ym_b_defer
        and     #0xf0
        cp      #0xa0
        jr      z, _ym_b_defer
        jp      _ym_b_write
_ym_b_defer:
        ld      a, #1
        call    _ym2610_defer_write
        pop     af
        ret
_ym_b_late:
        call    _ym_defer_late
        jp      _ym_b_write

;;; The next tick fired while this update pass was still running (an instrument-load
;;; row can take longer than one tick): the queued writes are due now, so send them
;;; at once instead of at the end of the pass, and send the rest of this pass's
;;; writes as they come (they are late already; queueing them would make them later).
;;; The tick bit stays set, so the next pass starts right after this one.
;;; (a modified)
_ym_defer_late:
        call    ym2610_flush_deferred
        xor     a
        ld      (state_ym_defer_on), a
        ret

;;; queue one write: a = port (0: A, 1: B), b = register, c = value
;;; (bc, de, hl preserved)
;;; Keys and values sit in two arrays (state_ym_defer_keys / _vals): the key is the
;;; register, with bit 6 set for port B (no deferred port A register has bit 6 set).
;;; A register already queued gets its value replaced in place, so a dense row
;;; (pitch set, then slide, then volume...) takes one entry per register; the lookup
;;; is one cpir over the keys (21 T-states per entry), cheap enough that a dense
;;; tick's update still ends inside the tick. Key on/off 0x28, ADPCM-B start/stop
;;; 0x10, ADPCM-A start/stop and SSG envelope shape 0x0d are always appended, each
;;; of those writes counts.
_ym2610_defer_write:
        push    hl
        push    de
        push    bc
        ld      d, c
        or      a
        ld      a, b
        jr      z, _ym_defer_key
        or      #0x40
_ym_defer_key:
        ld      e, a
        cp      #0x28
        jr      z, _ym_defer_append
        cp      #0x10
        jr      z, _ym_defer_append
        cp      #0x40
        jr      z, _ym_defer_append
        cp      #0x0d
        jr      z, _ym_defer_append
        ld      a, (state_ym_defer_n)
        or      a
        jr      z, _ym_defer_append
        ld      c, a
        ld      b, #0
        ld      a, e
        ld      hl, #state_ym_defer_keys
        cpir
        jr      nz, _ym_defer_append
        dec     hl
        jr      _ym_defer_value
_ym_defer_append:
        ld      a, (state_ym_defer_n)
        cp      #YM_DEFER_MAX
        jr      c, _ym_defer_store
        call    ym2610_flush_deferred
        xor     a
_ym_defer_store:
        ld      c, a
        inc     a
        ld      (state_ym_defer_n), a
        ld      b, #0
        ld      hl, #state_ym_defer_keys
        add     hl, bc
        ld      (hl), e
_ym_defer_value:
        ld      bc, #YM_DEFER_MAX
        add     hl, bc
        ld      (hl), d
        pop     bc
        pop     de
        pop     hl
        ret

;;; ym2610_flush_deferred
;;; ---------------------
;;; Send the queued writes in order and empty the queue.
;;; The burst writes the ports directly with the timer IRQ held off (the IRQ writes
;;; 0x27 and would otherwise land between an address and its data), about half the
;;; cost of a ym2610_write_port call per write, so the notes of one tick start
;;; closer together and the update that follows starts sooner.
;;; Only called from the main loop (interrupts enabled).
;;; (all registers are preserved)
ym2610_flush_deferred::
        push    af
        ld      a, (state_ym_defer_n)
        or      a
        jr      z, _ym_flush_end
        push    bc
        push    de
        push    hl
        ld      b, a
        xor     a
        ld      (state_ym_defer_n), a
        ld      hl, #state_ym_defer_keys
        ld      de, #state_ym_defer_vals
        di
_ym_flush_loop:
        ld      a, (hl)
        inc     hl
        bit     6, a
        jr      nz, _ym_flush_b
        out     (PORT_YM2610_A_ADDR), a
        call    _ym2610_wait_address_write
        ld      a, (de)
        out     (PORT_YM2610_A_VALUE), a
        jr      _ym_flush_next
_ym_flush_b:
        and     #0xbf
        out     (PORT_YM2610_B_ADDR), a
        call    _ym2610_wait_address_write
        ld      a, (de)
        out     (PORT_YM2610_B_VALUE), a
_ym_flush_next:
        inc     de
        call    _ym2610_wait_data_write
        djnz    _ym_flush_loop
        ei
        pop     hl
        pop     de
        pop     bc
_ym_flush_end:
        pop     af
        ret

;;; From https://wiki.neogeodev.org/index.php?title=Z80/YM2610_interface
;;; YM2610 requires at least 2.125us before accepting another write
;;; call + nop + ret = 24 T-cycles (6us?)
_ym2610_wait_address_write:
        nop
        ret

;;; From https://wiki.neogeodev.org/index.php?title=Z80/YM2610_interface
;;; YM2610 requires at least 10.375us before accepting another write
;;; call + pushes + ret = 83 T-cycles (20.75us?)
_ym2610_wait_data_write:
        push    bc
        pop     bc
        push    bc
        pop     bc
        push    bc
        pop     bc
        ret


;;; ym2610_wait_available
;;; ---------------------
;;; Wait before writing anything on the address or data port
;;; One could check the busy state of the chip, but it is not clear
;;; it is sufficient for real hardware. So instead, wait as much
;;; time as necessary to guarantee that both the previous data are
;;; integrated and the next writes will be successful
;;; (all registers are preserved)
ym2610_wait_available::
        call    _ym2610_wait_address_write
        call    _ym2610_wait_data_write
        ret


;;; ym2610_restore_port_context
;;; ---------------------------
;;; If an interrupt was triggered while the YM2610 was being
;;; written to by the sound driver, restore the register context
;;; before exiting from the interrupt handler.
;;; (registers preserved, except a)
ym2610_restore_port_context::
        ld      a, (state_ym2610_context_write)
        cp      #CTX_NO_WRITE
        jr      z, _end_restore_context
        cp      #CTX_WRITE_PORT_A
        ld      a, (state_ym2610_context_address)
        jr      z, _restore_context_port_a
        out     (PORT_YM2610_B_ADDR), a
        jr      _restore_wait_write
_restore_context_port_a:
        out     (PORT_YM2610_A_ADDR), a
_restore_wait_write:
        call    _ym2610_wait_address_write
_end_restore_context:
        ret


;;; Reset YM2610
;;; ------------
;;; Reset ym2610 timers, channels playback and volumes
;;;  a : leave ADPCM-A master volume untouched
ym2610_reset::
        push    bc
        push    de

        push    af              ; +keep A-master volume
        ;; DEViLBOX patch: no deferred writes (RAM is not cleared at boot), reset goes out now
        xor     a
        ld      (state_ym_defer_on), a
        ld      (state_ym_defer_n), a

        ;; reset all timers
        ld      b, #REG_TIMER_FLAGS
        ld      c, #0x30
        call    ym2610_write_port_a

        ;; FM playback can't be reset, the quickest way of stopping
        ;; sound output from a channel is to configure its OPs for a
        ;; very fast release rate and "key off" the channel's OPs.
        ;; This helps prevent a "pop" noise when a music is restarted
        ;; too quickly after ym2610_reset and operators's level are
        ;; reconfigured while a note release is still ongoing.
        ld      d, #4
        ld      e, d
        ld      a, #REG_FM1_OP1_SUSTAIN_LEVEL_RELEASE_RATE
        ld      b, a
        ld      c, #0x1f        ; sustain level: 1, release rate: 15
_release_ops:
        call    ym2610_write_port_a
        call    ym2610_write_port_b
        inc     b
        call    ym2610_write_port_a
        call    ym2610_write_port_b
        add     a, e
        ld      b, a
        dec     d
        jp      nz, _release_ops

        ;; stop note of all FM channels
        ld      b, #REG_FM_KEY_ON_OFF_OPS
        ld      c, #YM2610_FM1
        call    ym2610_write_port_a
        ld      c, #YM2610_FM2
        call    ym2610_write_port_a
        ld      c, #YM2610_FM3
        call    ym2610_write_port_a
        ld      c, #YM2610_FM4
        call    ym2610_write_port_a

        ;; clear FM LFO setting
        ld      b, #REG_FM_LFO_CONTROL
        ld      c, #0
        call    ym2610_write_port_a

        ;; stop SSG output
        ld      b, #REG_SSG_A_VOLUME
        ld      c, #0
        call    ym2610_write_port_a
        inc     b
        call    ym2610_write_port_a
        inc     b
        call    ym2610_write_port_a
        ld      b, #REG_SSG_ENABLE
        ld      c, #0x3f
        call    ym2610_write_port_a

        ;; ADPCM-A
        ld      b, #REG_ADPCM_A_START_STOP
        ld      c, #0xbf        ; stop all channels A
        call    ym2610_write_port_b
        ld      b, #REG_ADPCM_PLAYBACK_MASK
        ld      c, #0x3f        ; reset and mask stop flag: all channels A
        call    ym2610_write_port_a
        pop     af              ; -keep A-master volume
        cp      #0
        jr      nz, _post_ym2610_reset_a
        ld      b, #REG_ADPCM_A_MASTER_VOLUME
        ld      c, #0x3f        ; loudest
        call    ym2610_write_port_b
_post_ym2610_reset_a:
        ;; ADPCM-B
        ld      b, #REG_ADPCM_B_START_STOP
        ld      c, #0x01        ; channel B reset (stop)
        call    ym2610_write_port_a
        ld      b, #REG_ADPCM_B_START_STOP
        ld      c, #0x00        ; channel B no start, no repeat
        call    ym2610_write_port_a
        ld      b, #REG_ADPCM_PLAYBACK_MASK
        ld      c, #0x80        ; reset and mask stop flag: channel B
        call    ym2610_write_port_a
        ;; once all ADPCM channels are stopped and their stop flag is reset
        ;; unmask them to allow the driver to get notified of future stops
        ld      b, #REG_ADPCM_PLAYBACK_MASK
        ld      c, #0x00        ; unmask all channels
        call    ym2610_write_port_a

        pop     de
        pop     bc
        ret
