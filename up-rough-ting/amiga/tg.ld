/* The program lies at IMG_BASE when the boot block has read it: head, code, the longwords to change when it moves, memory. */
OUTPUT_FORMAT("elf32-m68k")
ENTRY(tg_image)
SECTIONS {
  . = IMG_BASE;
  .text : { tg_head.o(.text) tg_code = .; *(.text .text.*) tg_code_end = .; *(.rodata .rodata.*) *(.data .data.*) . = ALIGN(4); }
  .relocs : { tg_relocs = .; LONG(0) . += RELOCS_ROOM; . = ALIGN(16); tg_image_end = .; }
  .bss (NOLOAD) : { *(.bss .bss.* COMMON) . = ALIGN(16); . += 0x10000; tg_stack = .; tg_end = .; }
  /DISCARD/ : { *(.comment) *(.debug*) *(.eh_frame) *(.note*) }
}
