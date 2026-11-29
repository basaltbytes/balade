---
"balade": patch
"@balade/core": patch
"@balade/viewer": patch
---

Depend on `effect` and `@effect/platform-node` 4.1.7. A project that installed `balade` received two copies of `effect`: 4.1.2 for the CLI and the latest 4.x for the `@balade/core` peer, so the library's Effect types did not match the project's own.
