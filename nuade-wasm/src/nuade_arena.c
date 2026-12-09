/* Allocation arenas for the loop song: a snapshot of a player's whole state.
 *
 * nuade has no copy of a player's state, and its players keep every byte of it on the heap (no mutable statics).
 * So while the glue calls into one song, its allocations go to a private dlmalloc mspace laid out in one block of
 * memory. Saving that block at the loop start and copying it back in place at the loop end puts the player exactly
 * where it stood, at any distance into the song, without rendering from the song start again.
 *
 * malloc/free/calloc/realloc/malloc_usable_size are overridden (libc's are weak aliases of dlmalloc): with an arena
 * selected they allocate there, and free/realloc route by address. An arena that runs full falls back to the normal
 * heap and marks itself spilled: a spilled arena never saves, so the host keeps its render-forward path. */
#include <emscripten/heap.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#define ONLY_MSPACES 1
#define USE_LOCKS 0
#define HAVE_MORECORE 0
#define HAVE_MMAP 0
#define USE_DL_PREFIX 1
#include "dlmalloc.c"

#define NW_ARENAS 2

typedef struct {
  char *base;
  size_t cap;
  mspace space;
  char *save;
  size_t save_len;
  size_t save_cap;
  int saved;
  int spilled;
} Arena;

static Arena s_arena[NW_ARENAS];
static int s_cur = -1;

static Arena *owner(const void *p) {
  for (int i = 0; i < NW_ARENAS; i++) {
    const Arena *a = &s_arena[i];
    if (a->space && (const char *)p >= a->base && (const char *)p < a->base + a->cap) return &s_arena[i];
  }
  return NULL;
}

void *malloc(size_t n) {
  if (s_cur >= 0) {
    Arena *a = &s_arena[s_cur];
    void *p = mspace_malloc(a->space, n);
    if (p) return p;
    a->spilled = 1;
  }
  return emscripten_builtin_malloc(n);
}

void free(void *p) {
  if (!p) return;
  Arena *a = owner(p);
  if (a) mspace_free(a->space, p);
  else emscripten_builtin_free(p);
}

void *calloc(size_t n, size_t size) {
  if (size && n > SIZE_MAX / size) return NULL;
  void *p = malloc(n * size);
  if (p) memset(p, 0, n * size);
  return p;
}

size_t malloc_usable_size(void *p) {
  if (!p) return 0;
  return mspace_usable_size(p); /* reads the chunk header: the same layout in the arena and the normal heap */
}

void *realloc(void *p, size_t n) {
  if (!p) return malloc(n);
  Arena *a = owner(p);
  if (!a) return emscripten_builtin_realloc(p, n);
  void *q = mspace_realloc(a->space, p, n);
  if (q || n == 0) return q;
  /* the arena is full: move the block to the normal heap */
  a->spilled = 1;
  q = emscripten_builtin_malloc(n);
  if (!q) return NULL;
  const size_t old = mspace_usable_size(p);
  memcpy(q, p, old < n ? old : n);
  mspace_free(a->space, p);
  return q;
}

/* An empty arena `i` of `cap` bytes (anything it held is gone). 1 ok. */
int nw_arena_reset(int i, size_t cap) {
  if (i < 0 || i >= NW_ARENAS) return 0;
  Arena *a = &s_arena[i];
  if (a->base && a->cap < cap) {
    emscripten_builtin_free(a->base);
    a->base = NULL;
  }
  if (!a->base) {
    a->base = (char *)emscripten_builtin_malloc(cap);
    if (!a->base) {
      a->space = NULL;
      return 0;
    }
    a->cap = cap;
  }
  a->space = create_mspace_with_base(a->base, a->cap, 0);
  a->saved = a->spilled = 0;
  return a->space != NULL;
}

/* Select arena `i` for allocations (-1: the normal heap). Returns the previous selection. */
int nw_arena_use(int i) {
  const int prev = s_cur;
  s_cur = (i >= 0 && i < NW_ARENAS && s_arena[i].space) ? i : -1;
  return prev;
}

/* Copy arena `i` as it stands. 1 saved, 0 not (spilled or out of memory). */
int nw_arena_save(int i) {
  if (i < 0 || i >= NW_ARENAS) return 0;
  Arena *a = &s_arena[i];
  a->saved = 0;
  if (!a->space || a->spilled) return 0;
  /* everything up to and past the top chunk's header: the mstate, every chunk, the top */
  const char *end = (const char *)((mstate)a->space)->top + TOP_FOOT_SIZE + 64;
  size_t len = (size_t)(end - a->base);
  if (len > a->cap) len = a->cap;
  if (a->save_cap < len) {
    emscripten_builtin_free(a->save);
    a->save = (char *)emscripten_builtin_malloc(len);
    a->save_cap = a->save ? len : 0;
    if (!a->save) return 0;
  }
  memcpy(a->save, a->base, len);
  a->save_len = len;
  a->saved = 1;
  return 1;
}

/* Put arena `i` back as it was saved. 1 restored, 0 nothing saved or it spilled since. */
int nw_arena_restore(int i) {
  if (i < 0 || i >= NW_ARENAS) return 0;
  Arena *a = &s_arena[i];
  if (!a->saved || a->spilled) return 0;
  memcpy(a->base, a->save, a->save_len);
  return 1;
}

int nw_arena_saved(int i) { return i >= 0 && i < NW_ARENAS && s_arena[i].saved && !s_arena[i].spilled; }
