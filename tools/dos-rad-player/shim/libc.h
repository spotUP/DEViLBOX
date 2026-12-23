// Freestanding libc subset for the DOS AdLib players (clang -m16 has no libc). Implemented in a2mplay.cpp.
#pragma once
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
void *memset(void *d, int c, size_t n);
void *memcpy(void *d, const void *s, size_t n);
void *memmove(void *d, const void *s, size_t n);
int memcmp(const void *a, const void *b, size_t n);
size_t strlen(const char *s);
int strncmp(const char *a, const char *b, size_t n);
char *strncpy(char *d, const char *s, size_t n);
void *malloc(size_t n);
void *calloc(size_t n, size_t m);
void *realloc(void *p, size_t n);
void free(void *p);
int abs(int v);
double round(double v);
double pow(double b, double e);
double sqrt(double v);
int strcmp(const char *a, const char *b);
char *strcpy(char *d, const char *s);
int stricmp(const char *a, const char *b);
int toupper(int c);
int snprintf(char *s, size_t n, const char *fmt, ...);
int printf(const char *fmt, ...);
int sscanf(const char *s, const char *fmt, ...); // adlplay5.exe only, hexadecimal fields
void abort(void);
#ifdef __cplusplus
}
#endif
