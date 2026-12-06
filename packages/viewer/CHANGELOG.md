# @balade/viewer

## 0.22.0

### Minor Changes

- 8114446: A host with its own page header can now leave the viewer's title out. `Walkthrough.Header` is split into parts that render on their own: `Title` (the icon, the title and the pull request number), `PullRequest` (the state badge and the "wants to merge" line), `Stats` (files changed, additions and deletions, the pinned commit and the meta chips) and `Banners` (the stale banner, the save warning, the reset banner, the "all reviewed" banner and the errors that belong to no section). `Header` still renders all four. `Walkthrough.SheetNav`, the section list below 768px, and `Walkthrough.Footer`, the source path line, are new parts too. Every part is also a named export: `WalkthroughRoot`, `WalkthroughHeader`, `WalkthroughTitle`, `WalkthroughPullRequest`, `WalkthroughStats`, `WalkthroughBanners`, `WalkthroughNav`, `WalkthroughSheetNav`, `WalkthroughSections`, `WalkthroughFooter` and `WalkthroughClarifications`.
  
  Every part, `WalkthroughView` and `Diff` take a `className` that is merged into the part's own classes with tailwind-merge, so a host's `px-0` replaces the part's `px-4` instead of competing with it. `WalkthroughView` also takes `classNames: { layout, aside, main }` for the elements of its layout that are not parts. The integration guide explains how a host's Tailwind classes meet the viewer's stylesheet. `@balade/viewer` depends on `tailwind-merge`.
  
  A long section title no longer drops below its icon in a narrow column: the icon stays on the title's first line and the title wraps under itself, with tighter line spacing. The section's dot on the reading rail lines up with the title's first line.

### Patch Changes

- @balade/core@0.22.0

## 0.21.0

### Minor Changes

- 8548ecc: `WalkthroughView` and `Diff` take an optional `loadFile(request, signal)` that returns a changed file's text: `host.loadFile` for a walkthrough, the `loadFile` prop for `Diff`. When a reader opens a modified or renamed file whose content the payload left out, the viewer asks the host for it by path, pinned commit and blob id, once per blob, checks that the file's hunks apply to the answer, and expands the lines around them. Without a loader, or when it fails, the row shows the hunks and says why. A `Diff` file opts in by naming its `head`: `{ commit, blob }`. `FileLoader` and `FileRequest` are exported from `@balade/viewer`.
- a3d3f16: A built walkthrough holds each changed file once instead of twice. Payloads move to format 2: a text file's entry keeps its unified diff and its content at the pin, and drops `oldContent`, which `fileContents` in `@balade/core` rebuilds by applying the diff in reverse. The viewer renders the same diffs as before, context expansion included. The payload of a pull request that changes 46 files drops from 2.2 MB to 1.2 MB.
  
  Files that `.gitattributes` marks `linguist-generated`, and files over 256 KiB at either side, keep only their diff and the git blob ids of both sides (`contentOmitted`, `oldBlob`, `newBlob`). Their rows show the changed lines and say why the lines around them cannot be expanded. `--file-content-limit` changes the limit (`1m`, `512k`, bytes) or turns it off (`off`). `--file-content none` leaves every changed file's content out, for a host that loads content separately; the walkthrough's own excerpts stay in the payload. The library takes `fileContent` and `fileContentLimit` on `build` and `compilePayload`.
  
  `balade build --stats` prints the payload's size by part and its ten largest changed files. The library's `Built` outcome carries the same figures as `stats`, which replaces `changedFileCount` (`stats.files.count`).
  
  `decodePayload` and the viewer read formats 1 and 2, so payloads stored by earlier versions keep rendering. Earlier versions of `@balade/viewer` and `@balade/core` reject format 2 payloads as unsupported: update them before the CLI that writes the payloads.

### Patch Changes

- Updated dependencies [8548ecc]
- Updated dependencies [a3d3f16]
  - @balade/core@0.21.0

## 0.20.2

### Patch Changes

- 78ce277: `balade` now depends on Effect 4.2.0. A project that installed `balade` beside `@balade/core` after Effect 4.2.0 was released got two copies of Effect, and the library calls failed to type-check.
- 5d6392b: A `mermaid` fence is now drawn by [Pele](https://pele.run) instead of Mermaid.js. The fence tag and the diagram syntax are unchanged. Diagrams follow the viewer's theme colours and fonts, and only the diagram types a walkthrough uses are loaded. Labels with `<br/>`, HTML entities, backslashes or bold and italic text now draw; before, such a diagram showed its source as text. A `click … href`, a link or an image node draws as its label only. Node positions and edge routing differ from Mermaid.js. `@balade/viewer` depends on `pele` and no longer on `mermaid`.
- Updated dependencies [78ce277]
- Updated dependencies [5d6392b]
  - @balade/core@0.20.2

## 0.20.1

### Patch Changes

- f9afef3: A `{% code %}` block can pin a file inside a git submodule. Before, `check` reported the file as missing. The file is read from the submodule's clone at the commit the stamped tree records, or at the commit declared under the new `submodules` frontmatter key (`<path>: <sha>`). `check` reports `submodule-unresolvable` when the submodule is not initialized or its clone lacks the commit, and `submodule-unknown` when a declared path is not a submodule. The `balade-spec` skill teaches the key. Authoring package 1.39.0.
- b2b274c: balade no longer resolves a walkthrough against a bare repository whose files sit in the working tree. A branch could commit such files into the walkthrough's directory, and git adopted that repository and its configuration in place of the real one. Every git call now runs with `safe.bareRepository=explicit`.
- 19a6089: The `balade-spec` skill opens the finished spec with `balade open` instead of handing the command to the user, and runs balade through `npx balade` when the command is not installed. Authoring package 1.38.0.
- Updated dependencies [f9afef3]
- Updated dependencies [b2b274c]
- Updated dependencies [19a6089]
  - @balade/core@0.20.1

## 0.20.0

### Minor Changes

- d127691: A walkthrough can present a spec or a plan instead of a pull request. Leave `pr` out of the frontmatter: the walkthrough is then a snapshot at its `commit`, with no diff, no staleness check, no `overview` or closing `{% files /%}` requirement, and a header that shows only the title and the commit. `balade skills install` now also writes a `balade-spec` skill that teaches a coding agent to write the current spec or planning session down as such a walkthrough.
  
  The payload's `pr` block is optional, and so is `pr` in review state, clarification state and index entries. Hosts that read `payload.pr` must handle its absence. A `files` block in a walkthrough without `pr` fails `check` with `files-without-pull`.

### Patch Changes

- 11dfa28: Depend on `effect` and `@effect/platform-node` 4.1.7. A project that installed `balade` received two copies of `effect`: 4.1.2 for the CLI and the latest 4.x for the `@balade/core` peer, so the library's Effect types did not match the project's own.
- 0110bcd: The `balade-spec` skill also covers a spec that already exists in an issue or a file: the agent reads the source in full, keeps its decisions and open questions as written, and records the origin under `meta.source`. Authoring package 1.36.0.
- 8a53169: The authoring guidance and both skills teach the statechart as one more way to explain logic: a `mermaid` fence that starts with `stateDiagram-v2`. A state diagram that marks a choice, fork or join state (`<<choice>>`, `<<fork>>`, `<<join>>`) now draws; before, the app showed its source instead. Authoring package 1.37.0.
- Updated dependencies [d127691]
- Updated dependencies [11dfa28]
- Updated dependencies [0110bcd]
- Updated dependencies [8a53169]
  - @balade/core@0.20.0

## 0.19.0

### Minor Changes

- f95f878: Publish the viewer and the payload contract as separate packages, so an
  application no longer installs the CLI to render or check walkthroughs.
  `@balade/core` holds `decodePayload`, `PAYLOAD_FORMAT`, the contract types,
  `checkAnswer` and `checkAnswerEffect` for payload sources, and
  `clarificationContext`, with no Node built-ins. `@balade/viewer` holds
  `WalkthroughView`, the `Walkthrough` parts, `Diff`, the `WalkthroughHost` types
  and `@balade/viewer/viewer.css`; its API is unchanged from `balade/viewer`.
  React, React DOM and Effect are peers, and Shiki, Mermaid and Octicons are
  dependencies that the host's bundler can share instead of bundled copies. The
  packed viewer is 143 KB instead of shipping 17 MB inside `balade`.
  
  `balade/viewer`, `balade/viewer.css`, `balade/contract` and `balade/answers`
  re-export the new packages for this release and will be removed in the next
  minor version. `balade/viewer` now requires installing `@balade/viewer`
  alongside `balade`. balade moves to the stable Effect 4.1.2 release; library
  callers that provide `liveLayer` or compose the Effect variants need Effect 4.

### Patch Changes

- Updated dependencies [f95f878]
  - @balade/core@0.19.0
