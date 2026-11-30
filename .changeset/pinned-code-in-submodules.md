---
"balade": patch
"@balade/core": patch
"@balade/viewer": patch
---

A `{% code %}` block can pin a file inside a git submodule. Before, `check` reported the file as missing. The file is read from the submodule's clone at the commit the stamped tree records, or at the commit declared under the new `submodules` frontmatter key (`<path>: <sha>`). `check` reports `submodule-unresolvable` when the submodule is not initialized or its clone lacks the commit, and `submodule-unknown` when a declared path is not a submodule. The `balade-spec` skill teaches the key. Authoring package 1.39.0.
