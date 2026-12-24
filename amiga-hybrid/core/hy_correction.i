; The correction table of the 14-bit output, plan section 5.9: one word per
; 14-bit level from -8192 on, the byte of the loud channel and the 6 bits of the
; quiet one. This is the plain split; step 13 puts measured entries here.
tab_correction:
level   set     -8192
        rept    16384
        dc.w    (((level>>6)&255)<<8)|(level&63)
level   set     level+1
        endr
