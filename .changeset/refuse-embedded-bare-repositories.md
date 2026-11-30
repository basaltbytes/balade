---
"balade": patch
"@balade/core": patch
"@balade/viewer": patch
---

balade no longer resolves a walkthrough against a bare repository whose files sit in the working tree. A branch could commit such files into the walkthrough's directory, and git adopted that repository and its configuration in place of the real one. Every git call now runs with `safe.bareRepository=explicit`.
