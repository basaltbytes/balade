# balade

## 0.22.0

### Patch Changes

- Updated dependencies [8114446]
  - @balade/viewer@0.22.0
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
  - @balade/viewer@0.21.0

## 0.20.2

### Patch Changes

- 78ce277: `balade` now depends on Effect 4.2.0. A project that installed `balade` beside `@balade/core` after Effect 4.2.0 was released got two copies of Effect, and the library calls failed to type-check.
- 5d6392b: A `mermaid` fence is now drawn by [Pele](https://pele.run) instead of Mermaid.js. The fence tag and the diagram syntax are unchanged. Diagrams follow the viewer's theme colours and fonts, and only the diagram types a walkthrough uses are loaded. Labels with `<br/>`, HTML entities, backslashes or bold and italic text now draw; before, such a diagram showed its source as text. A `click … href`, a link or an image node draws as its label only. Node positions and edge routing differ from Mermaid.js. `@balade/viewer` depends on `pele` and no longer on `mermaid`.
- Updated dependencies [78ce277]
- Updated dependencies [5d6392b]
  - @balade/core@0.20.2
  - @balade/viewer@0.20.2

## 0.20.1

### Patch Changes

- f9afef3: A `{% code %}` block can pin a file inside a git submodule. Before, `check` reported the file as missing. The file is read from the submodule's clone at the commit the stamped tree records, or at the commit declared under the new `submodules` frontmatter key (`<path>: <sha>`). `check` reports `submodule-unresolvable` when the submodule is not initialized or its clone lacks the commit, and `submodule-unknown` when a declared path is not a submodule. The `balade-spec` skill teaches the key. Authoring package 1.39.0.
- b2b274c: balade no longer resolves a walkthrough against a bare repository whose files sit in the working tree. A branch could commit such files into the walkthrough's directory, and git adopted that repository and its configuration in place of the real one. Every git call now runs with `safe.bareRepository=explicit`.
- 19a6089: The `balade-spec` skill opens the finished spec with `balade open` instead of handing the command to the user, and runs balade through `npx balade` when the command is not installed. Authoring package 1.38.0.
- Updated dependencies [f9afef3]
- Updated dependencies [b2b274c]
- Updated dependencies [19a6089]
  - @balade/core@0.20.1
  - @balade/viewer@0.20.1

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
  - @balade/viewer@0.20.0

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
- f8e8741: Render a pull request's changed files without a walkthrough with the `Diff`
  component from `@balade/viewer`. Each file takes a path, status, line counts and
  a text, binary or omitted patch; a truncated text patch shows a notice. Hosts
  can expand files by default, link each file to their own view, and label test
  and generated files. Walkthrough files sections render through the same
  component and now show "No content changes" for a patch without a hunk.

### Patch Changes

- Updated dependencies [f95f878]
  - @balade/core@0.19.0
  - @balade/viewer@0.19.0

## 0.18.0

### Minor Changes

- 9262a79: Compile walkthroughs into resolved payloads with `compilePayload` and
  `compilePayloadEffect`. Supply full base/head SHAs and optional PR header facts
  without requiring GitHub CLI or default-branch discovery. `check` and `build`
  accept `--base`/`--head`; `build --format json` writes the resolved payload.
  
  Expose the browser-safe `balade/contract` decoder and `PAYLOAD_FORMAT`. Payloads
  now carry `format: 1`, require an HTTP or HTTPS PR link, and leave review-storage
  keys to the renderer. Recompile previously stored payloads from their walkthrough
  source; `headDistance` records staleness at compile time.
- f04a7c3: Let external agents produce clarification answers with `checkAnswer`, its Effect variant, and `clarificationContext`. Check pinned evidence from a repository or use the portable `balade/answers` entry with a decoded payload. `balade answer check` validates a separate Markdoc answer file and returns diagnostics or accepted answer blocks; the authoring skill documents the repair loop.
- 8a00d7f: Render compiled walkthroughs in React applications with `balade/viewer` and
  `balade/viewer.css`. Compose the header, navigation, sections and clarification
  list, and supply promise-based host adapters for review storage and questions.
  Each viewer scopes its navigation, styles and browser access to its own instance.

## 0.17.1

### Patch Changes

- 2add08e: Upgrade the Pi coding-agent SDK from 0.83.0 to 1.1.0. The model picker and `--model` now accept the current Anthropic and OpenAI catalog: Claude Fable 5.1, Opus 5.5, Sonnet 5.5 and Haiku 5.5, and the GPT-6 family on both the OpenAI and OpenAI Codex providers.

## 0.17.0

### Minor Changes

- 1275a0b: Add a library entry point: `import { generate, check, build } from "balade"` runs the three commands from a script or a CI job without a terminal. `generate` takes the command's options plus an explicit `model` and `onProgress`; it never prompts — an unresolved model, a missing credential or an existing same-head walkthrough without `force: true` rejects with a tagged error whose `message` is the sentence the command prints. `check` returns the report, `build` the outcome. The published package now carries type declarations and an `exports` map.

## 0.16.1

### Patch Changes

- f9ccb33: Reword `balade check` diagnostics in plain language. Messages now say what is wrong directly ("`matrix` contains no table", "Text outside a section is ignored", "Lines 3-9 are out of range: `f` has 5 lines") instead of describing the compiler's internals. Diagnostic codes are unchanged.

## 0.16.0

### Minor Changes

- 9774de5: Teach walkthrough structure as a language, never as a document to copy.
  
  The authoring package shipped a canonical skeleton of five named groups, and
  generated walkthroughs copied it: the same five headings in every sidebar,
  each above a single section, whatever the pull request contained. Rules added
  against that copying accumulated into prose the skeleton itself contradicted.
  
  The package now teaches its tags as a language and dictates no outline. It
  never shows a finished walkthrough: the block catalog carries one example per
  tag family, and the guidance shows small composition moves, such as two
  sidebar entries declared under one group. The prompt addresses the model as
  the senior engineer explaining its own work, with two enforced boundaries (the
  overview opens, the bare full-PR diff closes) and two standing expectations
  (every section sits in a change-named group and carries a subject icon). The
  offline evaluation asserts that structure on every fixture, so a prompt
  regression fails `pnpm test` instead of a paid run.
  
  Authoring package 1.33.0.
- 9774de5: Reject a repeated group label, and teach composition from a fictional domain.
  
  A generated walkthrough came back with every narrative group labeled with the
  guidance's own example label: the composition example was drawn from a real
  walkthrough, so when a pull request matched its domain the model took the
  example label as the sanctioned answer and repeated it. The example now comes
  from a fictional pull request and says so.
  
  `check` also gains `group-label-duplicate`: two groups sharing a label is a
  broken outline, reported as an error on the second occurrence, so a generated
  draft that repeats a label is repaired in the generation loop instead of
  reaching the reviewer.
  
  Authoring package 1.33.0.
- 9774de5: Teach the inline Markdown vocabulary in walkthrough narrative.
  
  The renderer has always carried bold, italic, inline code, bulleted and
  numbered lists, and headings through the payload, but the authoring package
  never named them, so generated narrative came out as bare paragraphs. The
  Markdoc rules now state the vocabulary and its documentation idiom: inline
  code for identifiers and paths, bold for the term a paragraph introduces, a
  short list for parallel points that do not warrant a block. They also state
  the one deliberate absence: hyperlinks render as their text, because the app
  links no external URL from walkthrough prose.
  
  Authoring package 1.33.0.
- 9774de5: Open every walkthrough with a standalone overview group, and state the voice.
  
  The overview rule required only the id, so a generated walkthrough could fold
  its overview into the first thematic group and the sidebar lost its anchor.
  `check` now requires the walkthrough to open with a group holding only the
  overview section (`overview-group-shared`), so the generation loop repairs a
  draft that buries it.
  
  The guidance also gains the authoring voice rules: concrete language over
  abstractions-about-abstractions, named calls over role descriptions, explain
  why complexity exists instead of describing it, no padding for simple things,
  no forced analogies.
  
  Authoring package 1.33.0.
- 9774de5: Require a walkthrough to open with its overview.
  
  `check` already refuses a walkthrough that does not end with the unfiltered
  full-PR diff. It now refuses one that does not start with the overview: the
  first section carries `id="overview"`, and anything else reports
  `overview-section-missing` with the line of the offending section.
  
  The authoring package states the rule in the same place it states the closing
  one, so a generated draft that opens with something else is repaired in the
  generation loop rather than reaching the reviewer.
  
  Authoring package 1.30.0.
- 9774de5: Teach section icons and badges in the authoring package, so a generated
  walkthrough's navigation shows what each section is about.
  
  The section tag has always accepted `icon=`, `badge=` and `badgeTone=`, but the
  authoring package named none of them. A generated walkthrough therefore carried
  an icon only on the closing full-PR-diff section, whose template ships one, and
  every other entry in the sidebar rendered the neutral `dot-fill` fallback.
  
  The catalog now teaches the three attributes. The icon vocabulary is grouped by
  the subject each name states, so the model picks by meaning; no narrative
  template carries an icon, because an icon shipped in a template gets copied by
  position instead of chosen. The renderer's map grew from 48 names to 89 to cover
  the subjects walkthroughs actually have — state, workflow, agents, defects,
  translations, packaging — and the compiler holds the map to the canonical list
  while a test holds the taught vocabulary inside it.
  
  `check` is unchanged: an icon stays optional, and an unrecognized name still
  falls back to a dot.
  
  Authoring package 1.23.0.

## 0.15.0

### Minor Changes

- d924201: Coalesce repeated file-group labels into one diff-browser section, and document how one group can match several path globs.
- ecbd589: Redesign the review app's visual system, and give it a compact-viewport layout.
  
  The palette moves off GitHub's blue-grey onto a near-neutral dark ground, so
  syntax highlighting and diff state are the only chromatic things on the page.
  The accent, the five status hues and every neutral were regenerated in OKLCH;
  every text token now clears WCAG AA contrast on both the page and card
  surfaces, which `context` and the open-PR badge did not before.
  
  Authored prose reads at 15px over 1.7 and is capped at 72 characters, while
  code, diffs and tables keep the full column: a walkthrough is read for an hour,
  and the old 13px body text was an instrument label pressed into service.
  Section titles, the PR title and prose headings all move up with it.
  
  Sections now sit on a rail — a continuous line down the document's left margin
  with a node at each section that fills as you mark it reviewed, showing review
  progress as position rather than only as a count.
  
  Below 768px the walkthrough is usable for the first time. The sidebar's two
  jobs split into a fixed bottom bar carrying progress, the section count and
  next-unreviewed, and a sheet that opens the full navigation tree, both review
  toggles and the clarification list. Split diffs become unified, card grids go
  to one column, and touch targets meet 44px.
  
  Container corners are unified at 10px against 6px controls, the active
  navigation item drops its accent border for a fill, and text selection, the
  caret, focus rings and scrollbars are themed instead of shipping as browser
  defaults.

## 0.14.0

### Minor Changes

- 21942bf: Show truthful live progress during `balade generate`: an interactive status spinner follows owned preparation, model, tool, check, and repair states without freezing during git work, with one cumulative elapsed clock for the generation run, while completed tools enter history as distinct, marked milestones per authoring turn. Piped output records each activity start once and the same milestone summary. The final summary includes total, per-turn, and per-check elapsed time.

## 0.13.0

### Minor Changes

- 5bd9738: `balade generate` resolves the overwrite decision before the paid model turn instead of failing after it. A walkthrough stamped at an older head is refreshed without a prompt or flag — regenerating after the pull request moved is the intended path — and a stale file with a different title slug is removed when the new one is written, so a re-rolled title no longer leaves a stale duplicate. A walkthrough stamped at the current head asks for confirmation on a TTY; non-interactive runs stop immediately, where `--force` skips the question. If a replaced file had uncommitted changes, a copy is kept beside it as `<file>.superseded`. The post-payment collision error, its `-recovered-` draft files, and the advice to re-run a paid turn are gone; the generated draft is always checked and repaired before the session ends.

### Patch Changes

- 7931712: Add `balade agent logout` to remove every provider credential stored by Balade.
- 302028e: Stop generation repairs when diagnostic locations do not change.
- 2d91555: `balade generate` now labels each turn's running cost as cumulative, so the last reported amount is clearly the session total rather than a per-turn charge.
- 039e382: Ask an agent for rich, evidence-backed clarification from selected walkthrough passages, check and repair invalid answer submissions in the same agent session, continue the conversation in generation-bound review threads, and follow every thread from the walkthrough sidebar. Skill-authored walkthroughs can start Q&A without running generation first: the initial question guides the reviewer through one-time terminal setup and continues automatically. Same-named walkthroughs keep independent review data, and refused submissions preserve their draft for retry.
  Stale open pages ask the reviewer to reload before submitting, and questions interrupted by a server restart become retryable failed threads.
- ad1001e: Check generated drafts against the same pull request range used for authoring, avoiding false repair diagnostics after the pull request has merged.

## 0.12.0

### Minor Changes

- 7880e05: `--budget` now takes `low`, `medium`, or `high`. `medium`, the default, keeps the scaled budget that grows with the pull request's changed-file count. `low` allows one diff read, one search, and one source read per changed file — a constrained spend that still produces a walkthrough. `high` removes the caps. The `base`, `x2`, and `unlimited` names are gone. Authoring package 1.21.0.
- 7b9599e: `balade generate` now reports its lifecycle to herdr when it runs inside a herdr pane: working while authoring, blocked while a login or model prompt waits for input, idle when the walkthrough is done. Detection uses herdr's own pane environment and socket API, so there is nothing to configure, and outside herdr nothing is reported.

### Patch Changes

- 49bad3e: CLI output is colored on interactive terminals: `check` diagnostics paint their error and warning marks, labels, and verdict lines, warnings share a painted three-line shape across commands, and served URLs, generated files, and stop messages are styled. Piped output, `check --json`, and `NO_COLOR` environments keep byte-identical plain text. The terminal-injection guard is documented in docs/threat-model.md: untrusted values are control-stripped where they are interpolated, and the write edge admits only balade's own color codes.

## 0.11.0

### Minor Changes

- 18b6ed2: The core tag catalog now teaches the `pseudo` fence by example, in both of its shapes: condition/action lines for a decision path and an indented call tree for runtime flow. The mermaid entry cedes straight-line algorithm logic to it. Authoring package 1.20.0.

## 0.10.0

### Minor Changes

- 0367335: The authoring guidance now teaches the `pseudo` fence for pseudo-code explanations in the Mechanism group, tells the model not to omit load-bearing files, and states the current fence rendering rules. Authoring package 1.19.0.
- 7f663b3: Top-level fenced code blocks now render in the review app as read-only text — highlighted when the language is known, plain otherwise, so pseudo-code explanations reach the reader. ```mermaid fences still render as diagrams. A fence nested in a blockquote or list keeps the warning.
- e19d463: The authoring skeleton's closing Full PR diff section now demonstrates the grouped `{% filegroup /%}` form, so generated walkthroughs group large diffs into thematic sections instead of leaving one flat file list.
- 328dc0a: `balade generate` now sizes its inspection budget from the pull request's changed-file count, with room for reading files adjacent to the diff, and a new `--budget` flag selects the tier: `base` (scaled), `x2` (doubled), or `unlimited` (no caps). The ten-code-range ceiling and the fixed section suggestions are gone — the walkthrough is sized by the change, not by constants.

## 0.9.1

### Patch Changes

- 675fa9a: `balade generate --prompt "…"` steers one authoring run with reviewer guidance — which part is risky, what to emphasize, what a previous draft missed. The guidance enters the authoring prompt as trusted operator input in its own labeled block, stacks with `--preset`, survives repair turns, and is not recorded in the generated walkthrough.
- dd3b89e: Point the no-walkthrough errors from `open`, `check` and `build` at `npx balade generate`.
- b1e83a0: Print the CLI and authoring package versions when `balade generate` starts.
- f390f77: `balade generate --force` now replaces an existing walkthrough with the same generated filename through an atomic write. Without `--force`, balade warns before authoring when the output directory already holds walkthroughs for that PR, and a completed draft that collides is retained under a unique sibling filename instead of being discarded.

## 0.9.0

### Minor Changes

- 935c363: The `{% flow %}`/`{% step %}` block is removed from the walkthrough format: the contract schema, the compiler, the renderer, and the authoring catalog no longer know it, and `balade check` now reports it as an unknown tag. Sequences and branching belong to the ```mermaid fence, which the authoring catalog now designates for ordered paths; the grid `{% diagram %}` block keeps its relation-map job. Authoring package 1.15.0.

## 0.8.0

### Minor Changes

- 1bcf72f: The closing `{% files %}` block now accepts `{% filegroup label="Tests" only="**/*.test.ts" /%}` children, and the app renders the full-PR diff browser as collapsible thematic sections. A group takes a required `label`, an optional `only` glob and an optional `status` list of A, M, D and R; groups claim files in authored order, each taking the changed files its filter matches among those no earlier group claimed, and a group with no filter takes the rest. Files that no group claims still render after the groups, so grouping partitions the diff instead of filtering it and cannot hide a changed file. The authoring guidance teaches the syntax and the partition rule, and tells the agent to group the closing block once a pull request touches more than ten files, with labels drawn from the change itself.
- 83645eb: A ```mermaid fence in walkthrough prose now renders as a diagram in the app. Mermaid runs with strict security settings, loads as a separate chunk in the served app, ships inline in static exports, and falls back to the plain source with a note when a diagram does not parse. The authoring guidance encourages a mermaid diagram when it makes the logic clearer than prose, bounds `collapsed=true` to evidence ranges under a substantial Mechanism explanation — code blocks everywhere else stay open — and reserves the grid diagram block for relation maps between changed parts instead of sequential logic.

## 0.7.0

### Minor Changes

- 6b9d3c8: Walkthroughs can now separate understanding from verification. The `{% code %}` tag accepts `collapsed=true`, so a block starts collapsed in the app and opens with the existing toggle. The authoring guidance teaches the pattern that uses it: when a change carries an algorithm or non-obvious logic worth explaining, a Mechanism section placed right after Orientation explains what the solution does and the logic behind it, and each critical claim carries its real hunk as a collapsed code block the reviewer opens on demand. The Mechanism group replaces the former Deep dive group in the canonical skeleton.

### Patch Changes

- 5f15abd: Keep walkthrough generation from reading credential files, identify linked issues from other repositories as third-party claims, and keep concurrent source searches inside the pinned snapshot.
- 5024432: Bound syntax highlighting and diagram rendering for attacker-controlled pull-request content, and keep crafted frontmatter keys and ref names from crashing or aborting the CLI.
- c473955: Harden the local review server against DNS rebinding, oversized review-state bodies, clickjacking, and filesystem-path disclosure in error responses.
- de33745: Show the balade boot-and-diff favicon across the site, review app, and standalone exports.
- aec0bc7: Use shell-safe bare pull-request numbers in command guidance and announce when `balade open` serves every discovered walkthrough.
- 4dcc674: Describe balade by its value — human-readable walkthroughs for agent-scale pull requests — in the CLI help, the walkthrough index subtitle, and the package description, instead of the "committed, validated" shorthand.

## 0.6.3

### Patch Changes

- 054d9fa: Disclose the source embedded in static exports, warn when a fetched PR head supplies unreviewed walkthrough content, and restrict export and served pages with content-security policies.
- 52ee0a0: Keep pull-request changes to `AGENTS.md` and `CLAUDE.md` out of the authoring prompt unless `generate --trust-head-instructions` explicitly enables them, reject project-context closing tags, and report authoring startup failures with action-specific guidance.

## 0.6.2

### Patch Changes

- 9fdf589: Review state is now git-excluded when reviewing from a linked worktree or a submodule. The CLI resolves the clone's real git directory (`git rev-parse --git-common-dir`) instead of assuming `.git` is a directory at the repository root, so `.balade/` lands in the shared `info/exclude` and never shows up in `git status`.

## 0.6.1

### Patch Changes

- 78ca297: Releases are now cut by changesets: each pull request declares its own release note, CI maintains a rolling "Version Packages" pull request, and merging that publishes to npm with a generated CHANGELOG.
