---
"balade": minor
"@balade/core": minor
"@balade/viewer": minor
---

`WalkthroughView` and `Diff` take an optional `loadFile(request, signal)` that returns a changed file's text: `host.loadFile` for a walkthrough, the `loadFile` prop for `Diff`. When a reader opens a modified or renamed file whose content the payload left out, the viewer asks the host for it by path, pinned commit and blob id, once per blob, checks that the file's hunks apply to the answer, and expands the lines around them. Without a loader, or when it fails, the row shows the hunks and says why. A `Diff` file opts in by naming its `head`: `{ commit, blob }`. `FileLoader` and `FileRequest` are exported from `@balade/viewer`.
