/* string.h - what the core takes from the C library, for a program without one. tg_main.c has the bodies. */
#ifndef TG_STRING_H
#define TG_STRING_H

#include <stddef.h>

void *memcpy(void *to, const void *from, size_t n);
void *memset(void *to, int value, size_t n);

#endif
