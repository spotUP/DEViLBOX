; DEViLBOX native player screen (matches thoughts/shared/design/player-ui/player-screens.html, pce entry)
; 32x28 cells in a 64-wide BAT (init_vdc size, row stride 64): logo/title rows 1-3, six VU bars rows 5-22, labels 23, time+song 24, scroll 26.
	.macro stxt
	  ldx	#\1
	  lda	#\2
	  jsr	s_at
	  lda	#\3
	  stw	#\4,<_si
	  jsr	s_puts
	.endm

	.proc s_screen
	  lda	s_mode
	  bne	.f
	  jmp	s_init
.f:	  jmp	s_frame

s_at:
	  stx	s_c
	  sta	s_t
	  lsr	A
	  lsr	A
	  sta	s_h
	  lda	s_t
	  and	#3
	  asl	A
	  asl	A
	  asl	A
	  asl	A
	  asl	A
	  asl	A
	  ora	s_c
	  tax
	  lda	s_h
	  jmp	_put.vram

s_chr:
	  sec
	  sbc	#32
	  add	s_fb
	  sta	video_data_l
	  cla
	  adc	s_fbh
	  ora	s_pal
	  sta	video_data_h
	  rts

s_puts:
	  asl	A
	  asl	A
	  asl	A
	  asl	A
	  sta	s_pal
	  cly
.l:	  lda	[_si],y
	  beq	.d
	  phy
	  jsr	s_chr
	  ply
	  iny
	  bra	.l
.d:	  rts

s_emit:
	  cmp	#$FF
	  beq	.sp
	  add	s_cb
	  sta	video_data_l
	  cla
	  adc	s_cbh
	  ora	#$20
	  sta	video_data_h
	  rts
.sp:	  lda	s_fb
	  sta	video_data_l
	  lda	s_fbh
	  ora	#$20
	  sta	video_data_h
	  rts

s_two:
	  ldx	#0
.l:	  cmp	#10
	  bcc	.d
	  sbc	#10
	  inx
	  bra	.l
.d:	  pha
	  txa
	  add	#48
	  jsr	s_chr
	  pla
	  add	#48
	  jmp	s_chr

s_app:
	  cly
.l:	  lda	[_si],y
	  beq	.d
	  ldx	s_len
	  sta	s_msg,x
	  inc	s_len
	  iny
	  bra	.l
.d:	  rts

s_init:
	  lda	_font_base
	  sta	s_fb
	  lda	_font_base+1
	  and	#$0F
	  sta	s_fbh
	  lda	s_fb
	  add	#96
	  sta	s_cb
	  cla
	  adc	s_fbh
	  sta	s_cbh
	  ; palettes
	  cly
	  ldx	#0
.pl:	  tya
	  asl	A
	  asl	A
	  asl	A
	  asl	A
	  sta	color_reg
	  stz	color_reg+1
	  lda	#4
	  sta	s_c
.il:	  lda	s_paltab,x
	  sta	color_data_l
	  inx
	  lda	s_paltab,x
	  sta	color_data_h
	  inx
	  dec	s_c
	  bne	.il
	  iny
	  cpy	#6
	  bne	.pl
	  ; custom tiles
	  lda	s_cb
	  lsr	A
	  lsr	A
	  lsr	A
	  lsr	A
	  sta	s_t
	  lda	s_cbh
	  asl	A
	  asl	A
	  asl	A
	  asl	A
	  ora	s_t
	  sta	s_h
	  lda	s_cb
	  asl	A
	  asl	A
	  asl	A
	  asl	A
	  tax
	  lda	s_h
	  jsr	_put.vram
	  ; bar tiles, generated: index v*90 + c*9 + f. v 0 = inner column, 1 = right edge column;
	  ; f = filled pixel rows from the cell bottom (0-8); cap pixel rows c-1 and c from the bottom (c 9 = no cap),
	  ; so bar tops and peak caps move one pixel at a time (design bars(): cy = bot - cap - 2, 2 px tall).
	  stz	s_i
.gv:	  stz	s_m
.gc:	  stz	s_base
.gf:	  lda	#7
	  sta	s_r
.gr:	  lda	s_r
	  inc	A
	  cmp	s_m
	  beq	.gk
	  lda	s_r
	  cmp	s_m
	  beq	.gk
	  cmp	s_base
	  bcc	.gl
	  stz	video_data_l
	  stz	video_data_h
	  bra	.gn
.gk:	  lda	#255
	  ldx	s_i
	  beq	.gk2
	  dec	A
.gk2:	  sta	video_data_l
	  sta	video_data_h
	  bra	.gn
.gl:	  ldx	s_i
	  bne	.ge
	  lda	#255
	  sta	video_data_l
	  stz	video_data_h
	  bra	.gn
.ge:	  lda	#252
	  sta	video_data_l
	  lda	#2
	  sta	video_data_h
.gn:	  dec	s_r
	  bpl	.gr
	  ldx	#8
.gz:	  stz	video_data_l
	  stz	video_data_h
	  dex
	  bne	.gz
	  inc	s_base
	  lda	s_base
	  cmp	#9
	  bne	.gf
	  inc	s_m
	  lda	s_m
	  cmp	#10
	  bne	.gc
	  inc	s_i
	  lda	s_i
	  cmp	#2
	  bne	.gv
	  ; copy title and author out of the song bank
	  cly
.ct:	  lda	LL0,y
	  sta	s_title,y
	  beq	.cd
	  iny
	  cpy	#12
	  bne	.ct
	  cla
	  sta	s_title,y
.cd:	  cly
.ca:	  lda	LL0+25,y
	  sta	s_author,y
	  beq	.ad
	  iny
	  cpy	#19
	  bne	.ca
	  cla
	  sta	s_author,y
.ad:	  stz	s_len
	  stw	#s_title,<_si
	  jsr	s_app
	  lda	s_author
	  beq	.nb
	  stw	#s_by,<_si
	  jsr	s_app
	  stw	#s_author,<_si
	  jsr	s_app
.nb:
	  stw	#s_sep,<_si
	  jsr	s_app
	  stz	s_sp
	  stz	s_sd
	  ; two HuC scroll windows: 0 = static screen lines 0-207 at BAT y 0, 1 = scroll row lines 208-223 at BAT y 208.
	  ; Window 0 must exist: with only the scroll window, the whole frame kept its BYR and the screen showed
	  ; the scroll row at the top and everything else pushed down.
	  stz	scroll_xl
	  stz	scroll_xh
	  stz	scroll_yl
	  stz	scroll_yh
	  stz	scroll_top
	  stz	scroll_xl+1
	  stz	scroll_xh+1
	  stz	scroll_yh+1
	  stz	scroll_cr+2
	  stz	scroll_cr+3
	  lda	#208
	  sta	scroll_bottom
	  sta	scroll_yl+1
	  sta	scroll_top+1
	  lda	#224
	  sta	scroll_bottom+1
	  lda	#$C1
	  sta	scroll_cr
	  sta	scroll_cr+1
	  stz	s_f
	  stz	s_sec
	  stz	s_min
	  ldx	#5
.z:	  stz	s_lvl,x
	  stz	s_cap,x
	  stz	s_hold,x
	  dex
	  bpl	.z
	  ; static text
	  stxt	1,1,3,s_logo
	  stxt	10,1,0,s_title
	  lda	s_author
	  beq	.nb2
	  stxt	10,2,1,s_by2
	  stxt	13,2,1,s_author
.nb2:
	  stxt	1,3,2,s_chip
	  stxt	22,3,1,s_plat
	  stxt	23,24,0,s_song
	  stz	s_i
.lb:	  lda	s_i
	  asl	A
	  asl	A
	  add	#5
	  tax
	  lda	#23
	  jsr	s_at
	  lda	#$10
	  sta	s_pal
	  lda	s_i
	  add	#49
	  jsr	s_chr
	  inc	s_i
	  lda	s_i
	  cmp	#6
	  bcc	.lb
	  rts

s_frame:
	  inc	s_f
	  lda	s_f
	  cmp	#60
	  bcc	.t1
	  stz	s_f
	  inc	s_sec
	  lda	s_sec
	  cmp	#60
	  bcc	.t1
	  stz	s_sec
	  inc	s_min
.t1:	  ldx	#5
.u:	  lda	_ch_lastvol,x
	  and	#31
	  sta	s_t
	  asl	A
	  asl	A
	  sta	s_t2
	  lda	s_t
	  lsr	A
	  add	s_t2
	  sta	s_tg
	  cmp	s_lvl,x
	  bcc	.fall
	  sta	s_lvl,x
	  bra	.cap
.fall:	  lda	s_lvl,x
	  sec
	  sbc	#4
	  bcs	.a
	  cla
.a:	  cmp	s_tg
	  bcs	.b
	  lda	s_tg
.b:	  sta	s_lvl,x
.cap:	  lda	s_lvl,x
	  cmp	s_cap,x
	  bcc	.nc
	  sta	s_cap,x
	  lda	#32
	  sta	s_hold,x
	  bra	.nx
.nc:	  lda	s_hold,x
	  beq	.fl
	  dec	s_hold,x
	  bra	.nx
.fl:	  lda	s_cap,x
	  beq	.nx
	  dec	s_cap,x
.nx:	  dex
	  bpl	.u
	  stz	s_i
.bar:	  lda	s_i
	  asl	A
	  asl	A
	  add	#4
	  sta	s_col
	  stz	s_r
.row:	  lda	#17
	  sec
	  sbc	s_r
	  sta	s_m
	  asl	A
	  asl	A
	  asl	A
	  sta	s_base
	  ldx	s_col
	  lda	s_r
	  add	#5
	  jsr	s_at
	  ; cell tile = c*9 + f (see s_init): f = clamp(level - base, 0, 8), c = cap + 1 - base when in 0-8, else 9
	  ldx	s_i
	  lda	s_lvl,x
	  sec
	  sbc	s_base
	  bcs	.f1
	  cla
.f1:	  cmp	#9
	  bcc	.f2
	  lda	#8
.f2:	  sta	s_ka
	  lda	s_cap,x
	  beq	.n9
	  inc	A
	  sec
	  sbc	s_base
	  bcc	.n9
	  cmp	#9
	  bcs	.n9
	  sta	s_t
	  asl	A
	  asl	A
	  asl	A
	  add	s_t
	  bra	.ck
.n9:	  lda	#81
.ck:	  add	s_ka
	  sta	s_ka
	  add	#90
	  sta	s_kb
.wr:	  lda	s_ka
	  jsr	s_emit
	  lda	s_ka
	  jsr	s_emit
	  lda	s_ka
	  jsr	s_emit
	  lda	s_kb
	  jsr	s_emit
	  inc	s_r
	  lda	s_r
	  cmp	#18
	  bcs	.rd
	  jmp	.row
.rd:	  inc	s_i
	  lda	s_i
	  cmp	#6
	  bcs	.bd
	  jmp	.bar
.bd:	  ldx	#1
	  lda	#24
	  jsr	s_at
	  lda	#$40
	  sta	s_pal
	  lda	#62
	  jsr	s_chr
	  lda	#32
	  jsr	s_chr
	  lda	s_min
	  jsr	s_two
	  lda	#58
	  jsr	s_chr
	  lda	s_sec
	  jsr	s_two
	  ; smooth scroll: the vsync hook (_vsync_drv in main.s) moves BXR of window 1 one pixel per frame, so the motion
	  ; does not depend on how long this loop takes. The BAT row is 64 cells (512 px) wide; keep the text written
	  ; up to 40 cells past the left edge (33 are visible), one cell per pass. s_sd = next BAT column to write.
.wa:	  sei
	  lda	scroll_xl+1
	  ldx	scroll_xh+1
	  cli
	  lsr	A
	  lsr	A
	  lsr	A
	  cpx	#0
	  beq	.wc
	  ora	#32
.wc:	  sta	s_t
	  lda	s_sd
	  sec
	  sbc	s_t
	  and	#63
	  cmp	#40
	  bcs	.rt
	  ldx	s_sd
	  lda	#26
	  jsr	s_at
	  lda	#$10
	  sta	s_pal
	  ldy	s_sp
	  lda	s_msg,y
	  jsr	s_chr
	  iny
	  cpy	s_len
	  bcc	.ok
	  cly
.ok:	  sty	s_sp
	  lda	s_sd
	  inc	A
	  and	#63
	  sta	s_sd
	  bra	.wa
.rt:	  rts

s_logo:	.db "DEVILBOX",0
s_by:	.db " BY ",0
s_by2:	.db "BY",0
s_chip:	.db "HUC6280",0
s_plat:	.db "PC ENGINE",0
s_song:	.db "SONG 1/1",0
s_sep:	.db "   *** ",0
s_paltab:
	.dw $049,$1ff,$049,$049
	.dw $049,$124,$049,$049
	.dw $049,$138,$0a8,$18f
	.dw $049,$0ba,$049,$049
	.dw $049,$18f,$049,$049
	.dw $049,$049,$049,$049
	.endp
