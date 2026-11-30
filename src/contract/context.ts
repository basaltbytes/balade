/**
 * The resolution contract: everything the compiler and the preset macros read
 * from git, and the service that answers it. `git/git.ts` provides the live
 * resolver; a test or a future adapter can supply any object with this shape,
 * which is how `walkthrough/` compiles without ever importing `git/`.
 */

import { Context, Schema, type Effect, type Option } from "effect";
import { PullUrl } from "./schema.js";
import type { PayloadInvalid } from "./payload.js";
import type { CheckDiagnostic, FileEntry, PullRequest } from "./types.js";

export interface ResolveContext {
  /** Absolute path of the repository root. */
  repoRoot: string;
  /** Full SHA the walkthrough is stamped against. */
  pin: string;
  /** Full SHA of the diff base (PR base, else merge-base with the default branch); the pin for a document. */
  baseSha: string;
  /** Full SHA of the current PR head; the pin for a document. The branch names live on `pr.base` / `pr.head`. */
  headSha: string;
  /** Commits between the stamp and the head; > 0 shows the stale banner. Always 0 for a document. */
  headDistance: number;
  /** Paths any commit in `stamp..head` touched. */
  touched: ReadonlySet<string>;
  /** `None` for a document walkthrough: a snapshot at its stamp, with no range and no diff. */
  pr: Option.Option<PullRequest>;
  /** Every changed file of the PR at the pin, without author-supplied fields; empty for a document. */
  files: readonly FileEntry[];
  /** Change overlay per path: new-file line numbers the PR added or modified. */
  changed: ReadonlyMap<string, ReadonlySet<number>>;
  /** Source lines of a file at the pinned commit; `None` when it does not exist. */
  blob(path: string): Option.Option<readonly string[]>;
  /** Referenced paths `blob` cannot answer because their submodule is not readable in this clone. */
  submoduleUnreadable: ReadonlyMap<string, SubmoduleUnreadable>;
}

/** A referenced file that lives in a submodule this clone cannot read. */
export interface SubmoduleUnreadable {
  /** Path of the submodule from the repository root. */
  readonly submodule: string;
  /** The submodule commit the walkthrough reads. */
  readonly commit: string;
  readonly reason: "not-initialized" | "commit-missing";
}

/** Pinned evidence the block compiler and preset macros consume, independent of Git. */
export type BlockContext = Pick<
  ResolveContext,
  "pin" | "files" | "changed" | "blob" | "submoduleUnreadable"
>;

/** How a pull request range is anchored when it is not derived from the checkout. */
export type PullResolution =
  | { readonly _tag: "PullHead"; readonly head: string }
  | ({ readonly _tag: "PullRange" } & PullRange);

export interface PullRange {
  readonly base: string;
  readonly head: string;
  readonly pull?: PullHeader;
}

/** Header facts supplied by a host; absent facts use local Git defaults. */
export const PullHeader = Schema.Struct({
  url: Schema.optionalKey(PullUrl),
  author: Schema.optionalKey(Schema.String),
  state: Schema.optionalKey(Schema.Literals(["open", "closed", "merged"])),
  baseRef: Schema.optionalKey(Schema.String),
  headRef: Schema.optionalKey(Schema.String),
});
export type PullHeader = typeof PullHeader.Type;

/* The process-port failure vocabulary. Produced by `shell.ts`, carried across
   module boundaries by resolution and discovery, translated at the command
   boundaries that can explain them. */

export class CommandFailed extends Schema.TaggedError<CommandFailed>()("CommandFailed", {
  file: Schema.String,
  args: Schema.Array(Schema.String),
  cwd: Schema.String,
  stderr: Schema.String,
  code: Schema.Finite,
}) {}

export class NotARepository extends Schema.TaggedError<NotARepository>()("NotARepository", {
  cwd: Schema.String,
}) {
  get note(): string {
    return "Not inside a git repository — run balade from the repository that holds the walkthrough.";
  }
}

export class CommitUnresolvable extends Schema.TaggedError<CommitUnresolvable>()(
  "CommitUnresolvable",
  { commit: Schema.String, file: Schema.String },
) {}

export interface ResolveOptions {
  /** Any directory inside the repository. */
  cwd: string;
  /** The frontmatter's pull request number; `None` resolves a document walkthrough. */
  pr: Option.Option<number>;
  /** The stamped commit SHA from the frontmatter. */
  commit: string;
  /** The frontmatter's submodule commits, by submodule path; an absent path reads the commit the stamped tree records. */
  submodules: Readonly<Record<string, string>>;
  /** Repo-relative path of the walkthrough file, for diagnostics. */
  file: string;
  /** Stamped blobs the pure compiler may inspect. */
  references: readonly string[];
  /** Fetched head or prepared range to rehydrate instead of using the current checkout. */
  resolution?: PullResolution;
  /** `false` skips gh entirely — CI without auth, and the test fixtures. */
  useGh?: boolean;
}

export interface ResolveResult {
  ctx: ResolveContext;
  diagnostics: CheckDiagnostic[];
}

export type ResolveError = NotARepository | CommandFailed | CommitUnresolvable | PayloadInvalid;

export interface ContextResolverPort {
  readonly resolve: (options: ResolveOptions) => Effect.Effect<ResolveResult, ResolveError>;
}

/** The one resolution port the compiler pipeline reads a repository through. */
export class ContextResolver extends Context.Service<ContextResolver, ContextResolverPort>()(
  "@balade/ContextResolver",
) {}
