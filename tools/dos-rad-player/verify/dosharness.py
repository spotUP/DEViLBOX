# Minimal DOS for the DOS AdLib players (.COM, or link-flat's .COM-layout .EXE): runs the real program, drives INT 8 once per poll loop, logs AdLib port writes per tick.
import sys
from unicorn import *
from unicorn.x86_const import *
com, ticks = sys.argv[1], int(sys.argv[2])
SEG = 0x1000
mu = Uc(UC_ARCH_X86, UC_MODE_16)
mu.mem_map(0, 0x2000000)                            # 1 MB + 31 MB extended memory
mu.mem_write(0xF0000, b'\xcf')                      # BIOS INT 8 stub: IRET
mu.mem_write(0xF0010, b'\xcd\xfe\xcb')              # XMS entry point: INT FEh (handled below), RETF
XMS_KB, XMS_BASE = 0x7000, 0x110000                  # one 28 MB block past the HMA
mu.mem_write(SEG * 16, b'\xcd\x20\x00\xa0')          # PSP: INT 20h, memory top A000h
img = open(com, 'rb').read()
if img[:2] == b'MZ': img = img[int.from_bytes(img[8:10], 'little') * 16:]  # same layout as a .COM at PSP:100h
mu.mem_write(SEG * 16 + 0x100, img)
for r in (UC_X86_REG_CS, UC_X86_REG_DS, UC_X86_REG_ES, UC_X86_REG_SS): mu.reg_write(r, SEG)
mu.reg_write(UC_X86_REG_SP, 0xFFFE)
st = {'vec': None, 'tick': 0, 'addr': {0x388: 0, 0x38A: 0}, 'polls': 0, 'pit': [], 'period': 0, 'clock': 0, 'latch': []}
out = []
regs, opl3 = {}, False                              # what the card holds, and whether the song switched it to OPL3 mode
def push16(v):
    sp = (mu.reg_read(UC_X86_REG_SP) - 2) & 0xFFFF
    mu.reg_write(UC_X86_REG_SP, sp)
    mu.mem_write(mu.reg_read(UC_X86_REG_SS) * 16 + sp, (v & 0xFFFF).to_bytes(2, 'little'))
def intr(uc, no, _):
    ax = uc.reg_read(UC_X86_REG_AX); ah = ax >> 8
    if no == 0x21:
        if ax == 0x3508: uc.reg_write(UC_X86_REG_ES, 0xF000); uc.reg_write(UC_X86_REG_BX, 0)
        elif ax == 0x2508: st['vec'] = (uc.reg_read(UC_X86_REG_DS), uc.reg_read(UC_X86_REG_DX))
        elif ah == 0x4C: uc.emu_stop()
        else: raise Exception('int21 %04x' % ax)
    elif no == 0x16:
        fl = uc.reg_read(UC_X86_REG_EFLAGS)
        if ah == 1:
            if st['tick'] < ticks:
                fl |= 0x40; uc.reg_write(UC_X86_REG_EFLAGS, fl)
                # hardware IRQ0 lands here: push FLAGS/CS/IP of the next instruction, enter the hooked vector
                push16(fl | 0x200); push16(uc.reg_read(UC_X86_REG_CS)); push16(uc.reg_read(UC_X86_REG_IP))
                st['tick'] += 1; st['clock'] += st['period']  # code takes no time here: PIT channel 2 moves by whole periods
                uc.reg_write(UC_X86_REG_CS, st['vec'][0]); uc.reg_write(UC_X86_REG_IP, st['vec'][1])
            else:
                uc.reg_write(UC_X86_REG_EFLAGS, fl & ~0x40)
                st['tick'] = ticks + 1
        elif ah == 0: uc.reg_write(UC_X86_REG_AX, 0x011B)
    elif no == 0x10: pass
    elif no == 0x2F and ax == 0x4300: uc.reg_write(UC_X86_REG_AX, 0x4380)
    elif no == 0x2F and ax == 0x4310: uc.reg_write(UC_X86_REG_ES, 0xF000); uc.reg_write(UC_X86_REG_BX, 0x10)
    elif no == 0xFE:                                 # XMS: query, alloc, lock (DX:BX = linear), A20, unlock, free
        if ah == 0x08: uc.reg_write(UC_X86_REG_AX, XMS_KB); uc.reg_write(UC_X86_REG_DX, XMS_KB)
        elif ah == 0x09: uc.reg_write(UC_X86_REG_AX, 1); uc.reg_write(UC_X86_REG_DX, 1)
        elif ah == 0x0C: uc.reg_write(UC_X86_REG_AX, 1); uc.reg_write(UC_X86_REG_DX, XMS_BASE >> 16); uc.reg_write(UC_X86_REG_BX, XMS_BASE & 0xFFFF)
        elif ah in (0x05, 0x06, 0x0A, 0x0D): uc.reg_write(UC_X86_REG_AX, 1)
        else: raise Exception('xms %02x' % ah)
    elif no == 0x20: uc.emu_stop()
    else: raise Exception('int %x' % no)
def outp(uc, port, size, val, _):
    # PIT channel 0 reload (mode write on 43h, then low and high byte on 40h): logged as "tick pit <divisor>"
    if port == 0x43:
        if val in (0x34, 0x36): st['pit'] = []
        elif val == 0x80: st['latch'] = list((-st['clock'] & 0xFFFF).to_bytes(2, 'little'))
    elif port == 0x40:
        st['pit'].append(val & 0xff)
        if len(st['pit']) == 2:
            st['period'] = (st['pit'][0] | st['pit'][1] << 8) or 65536
            out.append('%d pit %d' % (st['tick'], st['period']))
    elif port in (0x388, 0x38A): st['addr'][port] = val
    elif port in (0x389, 0x38B):
        global opl3
        b = port - 1
        reg = st['addr'][b] | (0x100 if b == 0x38A else 0)
        regs[reg] = val; opl3 |= reg == 0x105 and val & 1 == 1
        out.append('%d %03x %02x' % (st['tick'], reg, val))
def inp(uc, port, size, _): return st['latch'].pop(0) if port == 0x42 else 0
mu.hook_add(UC_HOOK_INTR, intr)
mu.hook_add(UC_HOOK_INSN, outp, None, 1, 0, UC_X86_INS_OUT)
mu.hook_add(UC_HOOK_INSN, inp, None, 1, 0, UC_X86_INS_IN)
mu.emu_start(SEG * 16 + 0x100, 0)
# The key has ended the program: every channel keyed off, rhythm off, levels and releases at silence, card back in OPL2 mode.
ringing = [r for bank in ([0, 0x100] if opl3 else [0]) for r in
           [bank | 0xB0 + c for c in range(9) if regs.get(bank | 0xB0 + c, 0) & 0x20] +
           [bank | 0x40 + s for g in (0, 8, 16) for s in range(g, g + 6) if regs.get(bank | 0x40 + s, 0) & 0x3F != 0x3F or regs.get(bank | 0x80 + s, 0) & 0x0F != 0x0F]]
if regs.get(0xBD, 0): ringing.append(0xBD)
if regs.get(0x105, 0): ringing.append(0x105)
print('\n'.join(out))
print('%d exit %s' % (ticks + 1, 'rings ' + ' '.join('%03x' % r for r in ringing) if ringing else 'silent'))
vram = mu.mem_read(0xB8000, 4000)
sys.stderr.write('\n'.join(bytes(vram[r*160:(r+1)*160:2]).decode('latin1') for r in range(25)) + '\n')
