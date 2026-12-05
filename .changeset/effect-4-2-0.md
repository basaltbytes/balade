---
"balade": patch
"@balade/core": patch
"@balade/viewer": patch
---

`balade` now depends on Effect 4.2.0. A project that installed `balade` beside `@balade/core` after Effect 4.2.0 was released got two copies of Effect, and the library calls failed to type-check.
