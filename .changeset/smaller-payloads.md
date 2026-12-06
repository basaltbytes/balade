---
"balade": minor
"@balade/core": minor
"@balade/viewer": minor
---

A built walkthrough holds each changed file once instead of twice. Payloads move to format 2: a text file's entry keeps its unified diff and its content at the pin, and drops `oldContent`, which `fileContents` in `@balade/core` rebuilds by applying the diff in reverse. The viewer renders the same diffs as before, context expansion included. The payload of a pull request that changes 46 files drops from 2.2 MB to 1.2 MB.

Files that `.gitattributes` marks `linguist-generated`, and files over 256 KiB at either side, keep only their diff and the git blob ids of both sides (`contentOmitted`, `oldBlob`, `newBlob`). Their rows show the changed lines and say why the lines around them cannot be expanded. `--file-content-limit` changes the limit (`1m`, `512k`, bytes) or turns it off (`off`). `--file-content none` leaves every changed file's content out, for a host that loads content separately; the walkthrough's own excerpts stay in the payload. The library takes `fileContent` and `fileContentLimit` on `build` and `compilePayload`.

`balade build --stats` prints the payload's size by part and its ten largest changed files. The library's `Built` outcome carries the same figures as `stats`, which replaces `changedFileCount` (`stats.files.count`).

`decodePayload` and the viewer read formats 1 and 2, so payloads stored by earlier versions keep rendering. Earlier versions of `@balade/viewer` and `@balade/core` reject format 2 payloads as unsupported: update them before the CLI that writes the payloads.
