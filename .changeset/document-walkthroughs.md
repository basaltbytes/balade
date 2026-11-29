---
"balade": minor
"@balade/core": minor
"@balade/viewer": minor
---

A walkthrough can present a spec or a plan instead of a pull request. Leave `pr` out of the frontmatter: the walkthrough is then a snapshot at its `commit`, with no diff, no staleness check, no `overview` or closing `{% files /%}` requirement, and a header that shows only the title and the commit. `balade skills install` now also writes a `balade-spec` skill that teaches a coding agent to write the current spec or planning session down as such a walkthrough.

The payload's `pr` block is optional, and so is `pr` in review state, clarification state and index entries. Hosts that read `payload.pr` must handle its absence. A `files` block in a walkthrough without `pr` fails `check` with `files-without-pull`.
