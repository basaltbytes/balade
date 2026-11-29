# The src/ layout

`src/` is a folder-per-verb boundary over autonomous concept modules.

`src/` holds
one folder per CLI verb under `commands/`, the concept folders — `walkthrough/`
(the document, bytes to contract), `git/` (facts from the repository and forge),
`contract/` (shared vocabulary: shapes that cross module boundaries), `preset/`,
`authoring/` (the versioned authoring package: typed data plus its renderings),
`pi/` (the Pi adapter and agent sessions), `agent/` (shared provider/model
configuration), `server/` (live session runtime) — and the root files `cli.ts`,
`library.ts`, `core.ts`, `clarification.ts`, `shell.ts`, `state.ts`, `terminal.ts`, `failure.ts`, `presence.ts`,
`submission.ts`, `clarification.ts`.

All imports flow one direction; peers never import each other:

```
cli.ts  library.ts  core.ts     entries + layer wiring — the executable and the package exports
commands/    server/        orchestrators — the ONLY places product concepts compose
agent/                      → pi, presence, terminal
pi/                         → authoring, git (type imports), contract, shell
walkthrough/                → preset, contract, shell        (never git/)
git/                        → contract, shell                (never walkthrough/)
preset/                     → contract
authoring/                  → nothing internal
contract/                   → nothing internal
shell.ts  state.ts  terminal.ts  failure.ts  presence.ts  submission.ts  clarification.ts
                                                            root ports & utils → contract
```

1. `Command.make` appears only in `commands/<verb>/index.ts` (plus the root
   `balade` command in `cli.ts`). `ls src/commands` **is** the CLI surface.
2. A file lives in `commands/<verb>/` only if that verb is its sole importer.
   Nothing outside `commands/` may import from `commands/` (except the two
   entries, `cli.ts` and `library.ts`). The review lifecycle shared by `open`
   and a successful generation therefore lives in `server/review.ts`, not
   under either verb. Nothing imports an entry: importing `cli.ts` would run
   it, importing `library.ts` would wire a second service stack.
3. `walkthrough/`, `git/`, `preset/` are autonomous: they import only
   `contract/` and root ports (`walkthrough/` may additionally import
   `preset/` — the tag catalog is an extension of the format). Concepts compose
   only in `commands/` and `server/`, plus the deliberately shared `agent/`
   workflow and layer wiring in `cli.ts`.
4. Outside `commands/`, a concept with one file is a root file, not a folder.
5. Module files are nouns; verbs live in exports. The thing, not the action:
   `compiler.ts` exports `compileDocument`, `pipeline.ts` exports
   `loadWalkthrough`, `locator.ts` holds `PrLocator`. A file named after a
   phase (`load.ts`, `compile.ts`, `serve.ts`) misstates what it is.

The one seam that makes rule 3 hold: `contract/context.ts` owns the resolution
contract — `ResolveContext`, `ResolveOptions`, `ResolveResult`, a
`ContextResolver` service tag, and the process-port failure vocabulary
(`CommandFailed`, `NotARepository`, `CommitUnresolvable`). `walkthrough/pipeline.ts`
yields the service; `git/git.ts` provides the live layer wrapping the unchanged
`resolveContext`. The failure classes sit in the contract rather than `shell.ts`
because they cross every module boundary — `shell.ts` produces them, boundaries
translate them, and `contract/` must import nothing internal, in that order.

Enforced two ways: oxlint's `import/no-cycle` (import plugin, `.oxlintrc.json`)
rejects file cycles, and `test/architecture.test.ts` walks the real `src/`
import graph and asserts the rules above. The published API (`library.ts`)
did not version `contract/`: the package's own 0.x version is the API
version, and `src/contract/types.ts` reaches consumers only as re-exported
types. What would still move this: a second renderer.
