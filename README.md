<p align="center">
  <img src="https://raw.githubusercontent.com/basaltbytes/balade/main/site/public/favicon.png" width="64" height="64" alt="balade: a walking boot over green and red diff squares" />
</p>

<h1 align="center">balade</h1>

<p align="center"><em>Human-readable walkthroughs for diffs too large to scan.</em> · <a href="https://balade.dev">balade.dev</a></p>

<p align="center">
  <a href="https://www.npmjs.com/package/balade"><img src="https://img.shields.io/npm/v/balade" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/status-alpha-orange" alt="Status: alpha" />
  <a href="https://pkg.pr.new/~/basaltbytes/balade"><img src="https://pkg.pr.new/badge/basaltbytes/balade" alt="pkg.pr.new previews" /></a>
  <a href="https://github.com/basaltbytes/balade/actions/workflows/ci.yml"><img src="https://github.com/basaltbytes/balade/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/balade" alt="MIT license" /></a>
</p>

`balade` turns large, agent-generated pull requests into guided, human-readable
walkthroughs. It connects explanations to the exact code, validates them
against git, and tailors the complete diff for human review. Balade has its own components and review format in a Markdoc file that you can commit to your repo.

You probably already have an AI review pipeline; balade comes after. It organizes, reframes and explains the changes so humans keep a strong understanding of the codebase.

Example output:
<img width="2456" height="1770" alt="balade-pr-screenshot" src="https://github.com/user-attachments/assets/b14c800f-d88b-40d7-88f1-5a4dc820d294" />

Browse a live walkthrough: [balade.dev/demo](https://balade.dev/demo/).

Let `balade generate` draft the walkthrough with your own model (sign in with
OpenAI Codex or an Anthropic API key; built on pi.dev). Or install the
authoring skill and let your coding agent commit the walkthrough Markdoc file,
then render it with `balade open`.

Agents self-check what they authored with `balade check`: validation errors
say exactly what to fix, so the walkthrough you open is a working one.

The same file format presents a spec or a plan: an agent writes its planning
session down as a walkthrough with no pull request, and you read it with the
same diagrams, structured blocks and reader questions.

## Requirements

- Node.js 22.22.2+, 24.15.0+, or 26+

## Quick start

```sh
# cd into your repository and generate with a GitHub PR number or URL
npx balade generate 96
```

Or if there is an existing walkthrough to visualize
```sh
# existing walkthrough file
npx balade open .agents/walkthroughs/pr-96-loan-refactor.md
npx balade check .agents/walkthroughs/pr-96-loan-refactor.md
npx balade build .agents/walkthroughs/pr-96-loan-refactor.md
```

## Commands

| Command | Behavior |
| --- | --- |
| `generate <pr>` | Draft, validate and open a walkthrough. Accepts `96`, a PR URL, or `'#96'`. |
| `open [target]` | Start a live review. The target may be a file or PR; omit it to discover all walkthroughs. |
| `check [file]` | Validate one walkthrough, or all discovered walkthroughs. Use `--json` for the report and `--base <sha> --head <sha>` for an explicit PR range. |
| `build <file>` | Write a self-contained HTML review or, with `--format json`, a resolved payload. Use `--out` for the destination, `--base <sha> --head <sha>` for an explicit PR range, and `--stats` to print the payload's size and its largest changed files. |
| `agent setup` | Authenticate and choose the model used by generation and live Q&A. |
| `agent logout` | Remove every provider credential stored by Balade. |
| `skills install` | Install the bundled authoring skills for coding agents: one for pull requests, one for specs. |

Run `npx balade <command> --help` for all flags.

### Live review

`open` serves the app from the local repository and launches the default
browser. `--no-browser` prints the URL without launching one; `--port` selects
the port, and `--lang en|fr` selects the interface language.

During a live review, select text inside a walkthrough section and choose
**Ask agent**. Balade anchors the question to that section and passage, runs a
fresh agent against the walkthrough and pinned pull-request diff, and shows the
answer in a local thread. Section badges reopen earlier exchanges and each
thread accepts follow-up questions. A **Clarifications** section in the sidebar
keeps every pending, answered and failed thread reachable, including when its
drawer is closed or several questions are running. If no usable Balade login
and model are configured, the first question opens one-time provider and model
prompts in the terminal that started `balade open`, then submits the original
question automatically. Run `balade agent setup` to configure it ahead of time.
Clarifications are unavailable in static exports. Run `balade agent logout` to
remove stored Balade logins and exercise first-run setup again. Credentials
supplied through the environment remain available.

```sh
npx balade agent setup
npx balade agent setup --provider openai-codex --model gpt-5.4
npx balade agent logout
```

A PR target uses the checked-out walkthrough when available. Otherwise, balade
fetches `pull/<number>/head` and reads the walkthrough from that commit. This
doesn't switch branches or modify the checkout.

Discovery scans tracked files matching `**/walkthroughs/*.md` whose frontmatter
contains `walkthrough`. The default generated path is
`.agents/walkthroughs/`.

### Generate

Run generation inside the repository clone:

```sh
npx balade generate 96
```

Balade pins the PR head, extracts it under `~/.balade/cache/snapshots/`, and
gives the model read-only list, search and source tools. The model can't run
shell commands or write files. Balade keeps the five most recently used
snapshots.

Repository instructions come from the pinned commit. If the PR changes an
`AGENTS.md` or `CLAUDE.md`, balade ignores that file and prints a warning. Pass
`--trust-head-instructions` after reviewing the change. Files containing a
project-context closing tag are rejected.

The first agent-powered run opens a provider and model picker. Balade stores its
Pi credentials and model default under `~/.balade/pi/`; it doesn't read or
modify `~/.pi/agent/`. Generation, `agent setup`, `agent logout`, and live Q&A
share this one configuration.

Anthropic subscription login in third-party tools uses billed extra token
usage. It doesn't consume Claude plan limits.

Common options:

```sh
npx balade generate 96 --provider openai-codex --model gpt-5.4
npx balade generate 96 --preset odoo
npx balade generate 96 --lang fr
npx balade generate 96 --prompt "focus on the migration; the cache change is the risky part"
npx balade generate 96 --budget low
npx balade generate 96 --dir docs/walkthroughs
npx balade generate 96 --force
npx balade generate 96 --trust-head-instructions
npx balade generate 96 --no-browser
npx balade generate 96 --no-open
```

`--lang` controls the authored language during generation. On `open` and
`build`, it changes only the app interface.

`--prompt` steers one run with what you already know about the change — which
part is risky, what to emphasize, what a previous draft missed. It stacks with
`--preset` and is not recorded in the generated file.

`--budget` sizes how much the model may inspect. Both sized tiers scale with
the pull request's changed-file count: `medium`, the default, keeps slack for
paging and adjacent files, while `low` allows one read of each kind per
changed file — a constrained spend that still yields a walkthrough. `high`
removes the caps entirely.

The default output is `.agents/walkthroughs/pr-<number>-<title>.md`. Balade
decides what happens to an existing walkthrough for the same PR and language
before the model runs. One stamped at an older head is refreshed: the run
replaces it, even when the new title picks a different filename. One stamped at
the current head prompts before replacing; scripts and CI stop instead, and
`--force` skips the question. If a replaced file had uncommitted changes, a
copy is kept beside it as `<file>.superseded` — committed content needs no
copy, git already has it. Walkthroughs in another language are left untouched,
and `--dir` writes elsewhere to keep both.

Balade validates the draft and allows up to two model repair turns. If a turn
leaves the same diagnostic codes on the same lines, balade stops early. If
validation still fails, the draft stays on disk and the command exits with
status 1.

On an interactive terminal, the live status names preparation, model generation,
short-lived inspection tools, checks and repair turns, with one cumulative
elapsed clock for the generation run. Finished tools move into history with a
green check or red failure mark and past-tense wording; repeated successful calls
become one distinct milestone per authoring turn. Piped runs log each activity
start once and the same milestone summary. The final summary reports total time
plus preparation, model-turn and check timing.
Use `--no-open` for scripts and CI. Use `--verbose` to print model-visible text
and allowlisted tool calls; provider-hidden reasoning remains hidden.

Generated frontmatter records authoring package version `1.39.0`. See the
[authoring package](docs/authoring-package.md) for the tag catalog, rubric and
version policy.

Inside a [herdr](https://github.com/herdrdev/herdr) pane, `generate` reports
its state over herdr's socket API: working while it authors, blocked while a
login or model prompt waits for you, done when the walkthrough is ready. No
setup is needed; outside herdr the reporting is off.

### Use a gateway with its own API key

For an OpenAI-compatible gateway, merge this entry into `providers` in
`.balade/pi/models.json` under your home directory. Choose a fresh provider
name to keep logins separate. Replace the URL and model ID with your gateway's values. The model
must support streaming tool calls.

```json
{
  "providers": {
    "gateway": {
      "baseUrl": "https://gateway.example.com/team/v1",
      "api": "openai-completions",
      "apiKey": "$BALADE_GATEWAY_KEY",
      "models": [{ "id": "your-model-id" }]
    }
  }
}
```

Set `BALADE_GATEWAY_KEY` in the environment of the shell that runs balade.
Keep the `$` in the file. The client appends `/chat/completions`, so this
example posts to `/team/v1/chat/completions`. Only use a gateway you trust
with the key, PR content and questions.

```sh
npx balade agent setup --provider gateway --model your-model-id
npx balade generate 96 --no-open
```

Use your PR number in place of `96`. Open the generated walkthrough with
the printed command and choose **Ask agent** to use the saved model for
live Q&A too. Restart any already running viewer after changing the settings.
To switch back, select your previous model with `balade agent setup`, remove
the gateway entry and unset the variable. This setup is for API keys only.
It does not redirect OAuth subscriptions.

## Walkthrough format

The frontmatter identifies the PR and commit:

```yaml
---
walkthrough: 1
title: Loan wizard refactor
pr: 96
commit: 9f3c2ad
meta:
  module: acme_loan
  balade-authoring: 1.39.0
---
```

`commit` must be a reachable SHA with 7 to 40 hexadecimal characters. The app
shows a stale notice when the PR head moves past it. `check` reports whether new
commits touch referenced content.

A walkthrough can also present a document that is not a pull request, such as a
spec or a plan. Leave `pr` out of the frontmatter:

```yaml
---
walkthrough: 1
title: Retry failed uploads
commit: 9f3c2ad
---
```

Without `pr`, the walkthrough is a snapshot at `commit`. Code ranges resolve at
that commit and stay valid when later commits change the files, and the app
shows the title and the commit with no pull-request header. The `overview`
opening and the closing `{% files /%}` block described below apply only to a
walkthrough that names a pull request; a `files` block has no diff to list
without one, so `check` rejects it.

A walkthrough can pin code inside a git submodule. By default the file is read
at the commit the stamped tree records for that submodule. When the submodule's
clone is ahead of that record, declare the commit to read instead:

```yaml
submodules:
  backend: 4c1d2e7a90b35f6e8d1c2b3a4f5e6d7c8b9a0f1e
```

The key is the submodule's path from the repository root. `check` reports a
submodule that is not initialized in the clone, or whose clone lacks the commit,
with the command that fixes it.

The body uses Markdoc:

```md
{% group label="Models" %}
{% section id="allocation" title="The allocation model" %}
What changed and why.

{% code file="src/models/allocation.py" from=41 to=58 expect="def allocate" /%}
{% /section %}
{% /group %}
```

`expect` must match part of the range's first line. A mismatch fails validation.
A top-level fenced code block renders as read-only text — highlighted when the
language is known, plain otherwise, so pseudo-code works. A fence tagged
`mermaid` renders as a diagram, drawn by [Pele](https://pele.run). A fence nested in a blockquote or list does not
reach the app. The authoring package documents the other blocks and structural
rules.

A pull-request walkthrough opens with a section whose id is `overview`, and ends with a `{% files /%}` block, the full-PR diff browser that
lists every changed file with a viewed mark. That block can hold
`{% filegroup /%}` children to group the browser into collapsible sections:

```md
{% files %}
{% filegroup label="Tests" only="**/*.test.ts" /%}
{% filegroup label="UI" only="app/**" /%}
{% filegroup label="Misc" /%}
{% /files %}
```

A group takes a required `label`, an optional `only` glob and an optional
`status` list of A, M, D and R. Groups claim files in authored order: each one
takes the changed files its filter matches among those no earlier group claimed,
and a group with no filter takes the rest. Files no group claims render after
the groups. Grouping splits the full diff, it doesn't filter it, so no changed
file disappears from the browser.

## Review data

Live review marks are stored under `.balade/` at the repository root. On the
first write, balade adds that directory to `.git/info/exclude`. Marks are local
to the clone and reviewer. Unchanged sections retain their marks after a
re-stamp; changed sections reset. The directory mirrors each walkthrough's full
repository-relative path, so `.agents/walkthroughs/pr-133.md` stores marks in
`.balade/.agents/walkthroughs/pr-133.md.review.json` and cannot collide with a
same-named walkthrough elsewhere.

Live clarification threads use the matching `.qa.json` sidecar beside the
marks. They belong to one walkthrough commit and are discarded when its PR or
stamp changes. Answers are compiled through the same validated block format as
the walkthrough, but never modify the walkthrough file or appear in a static
export. If the walkthrough changes while it is open, a new question is rejected
with a prompt to reload so it cannot attach to a different generation. If the
server process stops before an answer finishes, opening the walkthrough again
marks that question failed and keeps the thread available for a follow-up.

Static exports store review state in browser `localStorage`. An export contains:

- the old and new contents of every changed file, including files absent from
  the walkthrough narrative.
- each full unified diff and the source lines used by code blocks.
- repository, PR, author, branch, commit and walkthrough metadata;
- file paths, author-supplied metadata and validation messages.

Treat the HTML as a copy of the changed repository source. When opened through
`file://`, Chrome may expose its review state to other local `file://` pages in
the same browser profile. The state contains no source code, but it identifies
the repository, PR, commit, walkthrough and changed paths. Serve sensitive
exports from a dedicated HTTP origin.

## Authoring with another agent

Install the generated authoring skills into the repository:

```sh
npx balade skills install
```

This writes two skills under `.agents/skills/`:

- `balade-authoring/SKILL.md` teaches an agent to write a walkthrough for a
  pull request.
- `balade-spec/SKILL.md` teaches an agent to write a spec down as a walkthrough
  with no pull request. The spec is the current spec or planning session, or
  one that already exists in an issue or a file. Ask the agent for a balade
  spec at the end of the session, or name the issue or the file. The agent
  checks the file and opens it with `balade open`, through `npx balade` when
  the command is not installed.

If the repository has a `.claude/` directory, both skills are also written under
`.claude/skills/`. Re-run the command after upgrading balade; if an installed
skill is stale, `check` reports the version mismatch.

Use `--out <dir>` for another skill layout (other coding agent harnesses). The npm package also includes the rendered skill under `dist/skill/`.

## Library

The package exports commands and a payload compiler as functions, so a script or a CI job
calls them instead of spawning the executable and parsing its output:

```ts
import { build, check, generate } from "balade";

const result = await generate({
  repository: "/path/to/clone", // defaults to the working directory
  pullRequest: 96, // a number, "#96", or the PR URL
  model: { providerId: "openai-codex", modelId: "gpt-5.4" },
  onProgress: (event) => console.log(event._tag),
});
// result.file, result.report, result.usage, result.repairs, result.timing,
// result.superseded, result.siblings, result.notices

const report = await check(result.file); // the report `check --json` prints
const outcome = await build(result.file, { out: "review.html" });
```

`generate` takes the same options as the command: `preset`, `lang`,
`guidance`, `budget`, `directory`, `force` and `headInstructions`
(`"omit-changed"` by default; `"trust-changed"` is the flag's opt-in). `model`
is optional: without it, the preference saved by `balade agent setup` applies.

Nothing on this path prompts. A model that isn't authenticated, an existing
walkthrough for the same head without `force: true`, or a pull request that
can't be resolved rejects the promise with a tagged error — `error._tag` names
the case, its fields carry the details, and `error.message` is the sentence
the command would have printed. `onProgress` receives the events the command
renders, in order.

To compile a walkthrough for a host application or store its resolved payload,
pass the full base and head commit SHAs available in the clone:

```ts
import { compilePayload } from "balade";
import { decodePayload, PAYLOAD_FORMAT } from "@balade/core";
import { Effect } from "effect";

const compiled = await compilePayload({
  repository: "/path/to/clone",
  file: ".agents/walkthroughs/pr-96.md",
  base: baseSha,
  head: headSha,
  pull: {
    url: "https://github.com/acme/project/pull/96",
    author: "octocat",
    state: "open",
    baseRef: "release/2",
    headRef: "feature/pool",
  },
  lang: "en",
});

if (compiled._tag === "Compiled") {
  // compiled.report is the same authoring report returned by check().
  // A payload may contain renderable error cards even when report.ok is false.
  const json = JSON.stringify(compiled.payload);
  const payload = await Effect.runPromise(decodePayload(JSON.parse(json)));
  console.log(payload.format === PAYLOAD_FORMAT);
}
```

`compilePayloadEffect` returns the same outcome as an Effect; provide `liveLayer`
when running it directly. `NotCompiled` carries the report when the document
cannot produce a payload. File, repository, commit, command and path failures
reject with their tagged errors. Invalid supplied header facts reject with
`PayloadInvalid`.

`repository` selects the clone used for Git resolution. The walkthrough `file`
may be outside that clone; relative paths are resolved from `repository`.

Explicit ranges never invoke `gh` or discover the default branch. Both SHAs
must name commits in the clone. File contents remain pinned to the walkthrough's
stamped commit; `head` determines staleness and `headDistance` records the distance
at compile time. Each `pull` field is optional: Git supplies the stamped commit's
author and abbreviated base/head SHAs, the origin supplies the repository for a
GitHub URL, and state defaults to `open`. Supply the facts for another forge or
for a closed or merged PR.

`check(file, { range: { base, head } })` and
`build(file, { range: { base, head }, format: "json" })` use the same resolution.
The CLI accepts the equivalent pair of flags:

```sh
balade check review.md --base "$BASE_SHA" --head "$HEAD_SHA" --json
balade build review.md --format json --base "$BASE_SHA" --head "$HEAD_SHA" --out payload.json
```

JSON builds work without the HTML renderer bundle. They contain the same source
and metadata as HTML exports.

For each changed text file, a payload holds its unified diff and its content at
the pin. The content at the base is not stored: a reader rebuilds it by applying
the diff in reverse, and the viewer uses both sides to expand the lines around a
hunk. Two kinds of file keep only their diff and their git blob ids: files that
`.gitattributes` marks `linguist-generated`, and files larger than 256 KiB at
either side. The viewer shows their changed lines and says why it cannot expand
them. Change the limit with `--file-content-limit 1m` (bytes, or KiB and MiB
with `k` and `m`), or turn it off with `--file-content-limit off`.
`--file-content none` keeps only the diff and blob ids of every changed file, for
a host that stores payloads and loads file content on demand through the
viewer's `loadFile` ([docs/viewer.md](docs/viewer.md)). The walkthrough's
own excerpts stay in the payload either way. The library takes the same choices
as `fileContent: "full" | "none"` and `fileContentLimit: number | "off"` on
`build` and `compilePayload`.

```sh
balade build review.md --format json --base "$BASE_SHA" --head "$HEAD_SHA" --stats
```

`--stats` prints the payload's size by part and its ten largest changed files,
with the reason any of them holds only its diff. `build` returns the same
figures as `stats` on its `Built` outcome.

The payload contract is published separately as `@balade/core`. It is safe to
import in a browser bundle and depends on Effect 4 (a peer), Markdoc and YAML,
not on the CLI or its agent runtime. Its `decodePayload` returns an Effect that strictly checks the payload and requires an absolute
HTTP or HTTPS `pr.url`. Another safe integer format version fails with
`PayloadFormatUnsupported`; malformed data, including unsafe integers, fails with
`PayloadInvalid`.
This version writes payload format 2 and reads formats 1 and 2, so payloads
stored by earlier versions keep decoding and rendering. Format 1 payloads carry
`oldContent` beside `newContent`; format 2 payloads leave it out unless the diff
cannot rebuild it. Read a file's two sides with `fileContents(entry.status,
entry.diff)` from `@balade/core`, which returns `{ old, new }` or fails with
`ContentNotInPayload` for a modified file whose content was left out. The
format is separate from the input's `walkthrough: 1`. Review-storage keys belong
to the renderer and are not part of the payload.

### Clarification answers from your own agent

Build the task context, have your agent write a complete Markdoc answer body,
and check it against a repository or a decoded payload:

```ts
import { checkAnswer, clarificationContext } from "balade";

const task = clarificationContext({
  walkthrough: { sourcePath: "review.md", commit: pinnedSha, source: walkthroughText },
  anchor: { sectionId: "overview", excerpt: "The selected passage" },
  question: "Why does this change the retry behavior?",
  turns: [], // completed QaTurn values
});

const answer = await checkAnswer(markdocBody, {
  _tag: "Repository",
  repository: "/path/to/clone",
  file: "review.md",
  base: baseSha,
  head: headSha,
});
// Accepted: { _tag: "Accepted", blocks }, suitable for QaTurn.answer.
// Rejected: { _tag: "Rejected", diagnostics }, for the agent to repair.
```

The repository source uses full explicit SHAs and reads evidence at the
walkthrough's stamped commit. It needs Git, with no `gh` or model sign-in.
IO and resolution failures reject with typed errors; invalid answer bodies
return `Rejected`. `checkAnswerEffect` returns the same result as an Effect;
provide `liveLayer` for a repository source.

For a host that stores payloads, install `@balade/core`. It uses no Node
built-ins, repository services or agent runtime:

```ts
import { checkAnswer, clarificationContext, decodePayload } from "@balade/core";
import { Effect } from "effect";

const payload = await Effect.runPromise(decodePayload(storedJson));
const task = clarificationContext({ walkthrough: payload, anchor, question, turns });
const answer = await checkAnswer(markdocBody, { _tag: "Payload", payload });
```

Payload references can name only changed files with pinned text in the payload.
Use a repository source for unchanged files. Both sources use the live
clarifier's fragment grammar, including its rejection of frontmatter and
whole-document `section`, `group` and `files` tags. `clarificationContext`
quotes the supplied source or payload, anchor, question and prior turns as
untrusted data for the host's agent task.

The CLI checks a separate answer file and leaves the walkthrough unchanged:

```sh
balade answer check answer.md --walkthrough review.md --base "$BASE_SHA" --head "$HEAD_SHA" --format json
```

`--format json` prints the tagged result with accepted blocks or rejected
diagnostics. Text output reports acceptance or lists diagnostics. Rejected
answers exit with status 1; repair the answer and check again.

## React viewer

Install `@balade/viewer` with React 19, React DOM 19 and Effect 4, then render a
compiled payload:

```sh
npm install @balade/viewer react react-dom effect
```

```tsx
import { WalkthroughView } from "@balade/viewer";
import "@balade/viewer/viewer.css";

<WalkthroughView payload={payload} />;
```

Supply a `WalkthroughHost` to persist review marks, answer clarification
questions, or load the content of changed files that a `--file-content none`
payload leaves out (`loadFile`). `Walkthrough.Root` and its parts (`Header` or
its pieces `Title`, `PullRequest`, `Stats` and `Banners`, then `Nav`, `SheetNav`,
`Sections`, `Footer` and `Clarifications`) let you arrange the review in your
own layout, each with a `className` merged into its defaults. `Diff` renders a pull request's
changed files in the same diff browser without a walkthrough. Each instance
keeps its browser state and CSS scoped to the viewer. Shiki, Pele, Octicons,
Effect and React are dependencies or peers rather than bundled copies, so your
bundler shares them with the rest of the application. See
[the integration guide](docs/viewer.md) for host adapters, navigation, theme
tokens and CSP requirements.

`balade/viewer`, `balade/viewer.css`, `balade/contract` and `balade/answers`
still re-export the new packages in this release and will be removed in the
next minor version. `balade/viewer` now needs `@balade/viewer` installed
alongside `balade`.

## CI

This workflow validates walkthroughs changed by a pull request:

```yaml
name: balade check
on:
  pull_request:
    paths: ["**/walkthroughs/*.md"]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # check resolves blobs at the stamped SHA
      - uses: actions/setup-node@v4
      - run: npx balade check
```

The workflow requires no write permission and doesn't post to the pull request.

## License

[MIT](LICENSE) © Philippe L'ATTENTION
