/* hy_validate.h - see hy_validate.c */
#ifndef HY_VALIDATE_H
#define HY_VALIDATE_H

/* Checks a whole .hyb file of `length` bytes. Returns 0 when the core can play
 * it, else what is wrong with it. */
const char *hy_validate(const unsigned char *file, unsigned long length);

#endif
