// FILESYSTEM=0 leaves __syscall_openat a stub that returns undefined (fd 0) without ASSERTIONS, so fopen "opens"
// every file and OPNA::LoadRhythmSample spins forever in pmd_init looking for a "data" chunk. No filesystem: ENOENT.
addToLibrary({
  __syscall_openat__sig: 'iipip',
  __syscall_openat: (dirfd, path, flags, varargs) => -44,
});
