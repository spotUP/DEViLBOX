; core.s - the core as one block, for the linker. core.bin is built from ../core by tools/amiga-hybrid-workbench.py.
        section core,code
        xdef    _hy_core
        cnop    0,4
_hy_core:
        incbin  "core.bin"
        cnop    0,4
