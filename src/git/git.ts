/**
 * Git-first, gh-optional resolution. Blobs, diffs and the merge-base need only
 * git, so `check` runs in CI with `fetch-depth: 0` and no gh auth; gh only
 * enriches the PR header when it is there and authenticated.
 */

import { Context, Effect, Layer, Match, Option, Result, Schema } from "effect";
import { basename, join, win32 } from "node:path";
import {
  CommitUnresolvable,
  ContextResolver,
  DEFAULT_FILE_CONTENT,
  PullHeader,
  type CommandFailed,
  type FileContentPolicy,
  type PullResolution,
  type ResolveContext,
  type ResolveOptions,
  type SubmoduleUnreadable,
} from "../contract/context.js";
import { contentsFromPin, type FileContents } from "../contract/content.js";
import { sha256 } from "../contract/hash.js";
import { PayloadInvalid } from "../contract/payload.js";
import { langOf } from "../contract/lang.js";
import type {
  CheckDiagnostic,
  ContentOmission,
  FileDiff,
  FileEntry,
  FileStatus,
  PullRequest as PayloadPull,
} from "../contract/types.js";
import { CommandExecutor, firstLine, gh, gitOut, gitToplevel } from "../shell.js";
import { splitDiff } from "./diff.js";
import { changedLines, sourceLines } from "../contract/diff.js";
import type { PullLinkedIssueReference, PullNotice, PullRequestClaimsSource } from "./intent.js";

export interface PullFile {
  readonly path: string;
  readonly status: FileStatus;
  readonly additions: number;
  readonly deletions: number;
  readonly binary: boolean;
  readonly oldPath?: string;
}

export interface ResolvedPull {
  readonly root: string;
  readonly pin: string;
  readonly base: string;
  readonly head: string;
  readonly pull: PayloadPull;
  readonly files: readonly PullFile[];
  readonly notices: readonly PullNotice[];
}

/** What the resolver keeps of `gh pr view`, once every field has been checked. */
export interface PullRequest extends PullRequestClaimsSource {
  readonly url: string;
  readonly state: string;
  readonly author: string | undefined;
  readonly baseRefName: string;
  readonly headRefName: string;
  readonly baseRefOid: string;
  readonly headRefOid: string;
  readonly commits: number;
}

interface PullRequestResult {
  readonly pull: Option.Option<PullRequest>;
  readonly notices: readonly PullNotice[];
}

const PullRequestResponse = Schema.Struct({
  url: Schema.NonEmptyString,
  state: Schema.NonEmptyString,
  author: Schema.NullOr(
    Schema.StructWithRest(Schema.Struct({ login: Schema.NonEmptyString }), [
      Schema.Record(Schema.String, Schema.Unknown),
    ]),
  ),
  baseRefName: Schema.NonEmptyString,
  headRefName: Schema.NonEmptyString,
  baseRefOid: Schema.NonEmptyString,
  headRefOid: Schema.NonEmptyString,
  commits: Schema.Array(Schema.Unknown),
  title: Schema.NonEmptyString,
  body: Schema.String,
  closingIssuesReferences: Schema.Array(
    Schema.StructWithRest(Schema.Struct({ url: Schema.NonEmptyString }), [
      Schema.Record(Schema.String, Schema.Unknown),
    ]),
  ),
});

const decodePullRequest = Schema.decodeUnknownEffect(PullRequestResponse, {
  onExcessProperty: "error",
});
const decodeRepositoryUrl = Schema.decodeUnknownResult(Schema.URLFromString);

class PullRepositoryUrlInvalid extends Schema.TaggedError<PullRepositoryUrlInvalid>()(
  "PullRepositoryUrlInvalid",
  { url: Schema.String, reason: Schema.String },
) {}

const resolveContext = Effect.fn("resolveContext")(function* (options: ResolveOptions) {
  const root = yield* gitToplevel(options.cwd);

  const pin = yield* requireCommit(root, options.commit, options.file);
  const undeclared = (yield* unknownSubmodules(root, pin, options.submodules)).map((path) =>
    unknownSubmoduleDiagnostic(path, pin, options.file),
  );
  if (Option.isNone(options.pr)) {
    /* A document walkthrough is a snapshot at its stamp. With no range there is
       no diff to hydrate and nothing for the stamp to fall behind. */
    const { blobs, unreadable } = yield* readPinnedSources(root, pin, new Map(), options);
    const ctx: ResolveContext = {
      repoRoot: root,
      pin,
      baseSha: pin,
      headSha: pin,
      headDistance: 0,
      touched: new Set(),
      pr: Option.none(),
      files: [],
      changed: new Map(),
      blob: (path) => blobs.get(path) ?? Option.none(),
      changedContent: () => Option.none(),
      submoduleUnreadable: unreadable,
    };
    return { ctx, diagnostics: undeclared };
  }
  const number = options.pr.value;
  let resolution = options.resolution;
  if (resolution?._tag === "PullRange") {
    if (resolution.pull !== undefined) {
      const pull = yield* Schema.decodeUnknownEffect(PullHeader, { onExcessProperty: "error" })(
        resolution.pull,
      ).pipe(Effect.mapError((cause) => new PayloadInvalid({ cause })));
      resolution = { ...resolution, pull };
    }
    for (const commit of [resolution.base, resolution.head]) {
      if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(commit)) {
        return yield* new CommitUnresolvable({ commit, file: options.file });
      }
    }
    resolution = {
      ...resolution,
      base: yield* requireCommit(root, resolution.base, options.file),
      head: yield* requireCommit(root, resolution.head, options.file),
    };
  }
  const requested =
    resolution?._tag === "PullRange" || options.useGh === false
      ? undefined
      : yield* readPullRequest(root, number);
  const snapshot = yield* makeResolvedPull({
    root,
    number,
    pin,
    requested,
    resolution,
  });
  const diagnostics = snapshot.notices.map((notice): CheckDiagnostic => ({
    ...notice,
    level: "warning",
    file: options.file,
  }));
  const { entries, contents } = yield* hydrateFiles(
    snapshot,
    options.fileContent ?? DEFAULT_FILE_CONTENT,
  );
  const changed = yield* readOverlay(root, snapshot.base, pin);
  const headDistance = Number(
    (yield* gitOut(["rev-list", "--count", `${pin}..${snapshot.head}`], root)).trim(),
  );
  const touched = new Set(
    (yield* gitOut(["log", "--format=", "--name-only", `${pin}..${snapshot.head}`], root))
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== ""),
  );
  /* The PR files' content at the pin is already read, the content the payload
     leaves out included. Other referenced blobs are fetched before compilation,
     so the compiler's lookup remains pure. */
  const held = new Map<string, Option.Option<readonly string[]>>();
  for (const [path, sides] of contents) {
    held.set(path, sides.new === null ? Option.none() : Option.some(sourceLines(sides.new)));
  }
  const { blobs, unreadable } = yield* readPinnedSources(root, pin, held, options);
  const blob = (path: string): Option.Option<readonly string[]> => {
    return blobs.get(path) ?? Option.none();
  };

  const ctx: ResolveContext = {
    repoRoot: root,
    pin,
    baseSha: snapshot.base,
    headSha: snapshot.head,
    headDistance: Number.isFinite(headDistance) ? headDistance : 0,
    touched,
    pr: Option.some(snapshot.pull),
    files: entries,
    changed,
    blob,
    changedContent: (path) => Option.fromUndefinedOr(contents.get(path)),
    submoduleUnreadable: unreadable,
  };
  return { ctx, diagnostics: [...diagnostics, ...undeclared] };
});

type PinnedBlobs = Map<string, Option.Option<readonly string[]>>;

interface PinnedSources {
  readonly blobs: PinnedBlobs;
  readonly unreadable: Map<string, SubmoduleUnreadable>;
}

/**
 * Adds every referenced path `held` lacks, read at the pin. A path the pin's
 * own tree lacks is looked for in the submodule that contains it; `None` marks
 * a path found in neither.
 */
const readPinnedSources = Effect.fn("readPinnedSources")(function* (
  root: string,
  pin: string,
  held: PinnedBlobs,
  options: Pick<ResolveOptions, "references" | "submodules">,
) {
  const blobs: PinnedBlobs = new Map(held);
  const unreadable = new Map<string, SubmoduleUnreadable>();
  const pending = [...new Set(options.references)].filter((path) => !blobs.has(path));
  if (pending.length === 0) return { blobs, unreadable } satisfies PinnedSources;
  const present = yield* heldPaths(root, pin, pending);
  for (const path of pending) {
    if (present.has(path)) {
      blobs.set(path, Option.some(sourceLines(yield* gitOut(["show", `${pin}:${path}`], root))));
      continue;
    }
    const read = yield* readInSubmodule(root, pin, path, options.submodules);
    blobs.set(path, read._tag === "Held" ? Option.some(read.lines) : Option.none());
    if (read._tag === "Unreadable") unreadable.set(path, read.submodule);
  }
  return { blobs, unreadable } satisfies PinnedSources;
});

/** The subset of `paths` that `commit`'s own tree holds as files. */
const heldPaths = Effect.fn("heldPaths")(function* (
  repository: string,
  commit: string,
  paths: readonly string[],
) {
  const out = yield* gitOut(
    ["ls-tree", "-r", "--name-only", "-z", commit, "--", ...paths.map(literalPath)],
    repository,
  );
  return new Set(out.split("\0").filter((path) => path !== ""));
});

const literalPath = (path: string): string => `:(literal)${path}`;

type SubmoduleRead =
  | { readonly _tag: "Held"; readonly lines: readonly string[] }
  | { readonly _tag: "Absent" }
  | { readonly _tag: "Unreadable"; readonly submodule: SubmoduleUnreadable };

/**
 * Reads a path the stamped tree does not hold as a file. A tree records a
 * submodule as one entry naming a commit, never its files, so the file is read
 * from the submodule's own clone: at the commit the walkthrough declares for
 * it, else at the commit that entry names. The walk repeats for a submodule
 * nested in another one.
 */
const readInSubmodule = Effect.fn("readInSubmodule")(function* (
  root: string,
  pin: string,
  path: string,
  declared: ResolveOptions["submodules"],
) {
  let repository = root;
  let commit = pin;
  let rest = path;
  let outer = "";
  while (rest.includes("/")) {
    const link = yield* submoduleAbove(repository, commit, rest);
    if (Option.isNone(link)) break;
    const submodule = `${outer}${link.value.path}`;
    /* Own keys only: a submodule may be named like an Object.prototype member. */
    const wanted = Object.hasOwn(declared, submodule)
      ? (declared[submodule] ?? link.value.commit)
      : link.value.commit;
    repository = join(repository, link.value.path);
    /* An uninitialized submodule is an empty directory inside its parent, so
       git answers from the parent there; only a submodule's own top level
       reports an empty prefix. A bare repository committed at this path is
       refused by the process adapter (`shell.ts`), so it fails here too. */
    const prefix = yield* gitOut(["-C", repository, "rev-parse", "--show-prefix"], root).pipe(
      Effect.map(Option.some),
      Effect.catchTag("CommandFailed", () => Effect.succeed(Option.none<string>())),
    );
    if (Option.isNone(prefix) || prefix.value.trim() !== "") {
      return {
        _tag: "Unreadable",
        submodule: { submodule, commit: wanted, reason: "not-initialized" },
      } satisfies SubmoduleRead;
    }
    const resolved = yield* resolveCommit(repository, wanted);
    if (Option.isNone(resolved)) {
      return {
        _tag: "Unreadable",
        submodule: { submodule, commit: wanted, reason: "commit-missing" },
      } satisfies SubmoduleRead;
    }
    commit = resolved.value;
    rest = rest.slice(link.value.path.length + 1);
    outer = `${submodule}/`;
    if ((yield* heldPaths(repository, commit, [rest])).has(rest)) {
      const source = yield* gitOut(["show", `${commit}:${rest}`], repository);
      return { _tag: "Held", lines: sourceLines(source) } satisfies SubmoduleRead;
    }
  }
  return { _tag: "Absent" } satisfies SubmoduleRead;
});

/** Every directory above `path`, outermost first. */
function directoriesAbove(path: string): string[] {
  const segments = path.split("/").slice(0, -1);
  return segments.map((_, index) => segments.slice(0, index + 1).join("/"));
}

/** The submodule entries of `commit`'s tree among `paths`. */
const submoduleEntries = Effect.fn("submoduleEntries")(function* (
  repository: string,
  commit: string,
  paths: readonly string[],
) {
  if (paths.length === 0) return [];
  const out = yield* gitOut(["ls-tree", "-z", commit, "--", ...paths.map(literalPath)], repository);
  /* One entry reads `<mode> <type> <object>\t<path>`; mode 160000 is a submodule. */
  return out.split("\0").flatMap((entry) => {
    const match = /^160000 commit ([0-9a-f]+)\t(.+)$/s.exec(entry);
    const [, object, path] = match ?? [];
    return object === undefined || path === undefined ? [] : [{ path, commit: object }];
  });
});

/** The submodule of `commit`'s tree that contains `path`, when there is one. */
const submoduleAbove = Effect.fn("submoduleAbove")(function* (
  repository: string,
  commit: string,
  path: string,
) {
  const [entry] = yield* submoduleEntries(repository, commit, directoriesAbove(path));
  return Option.fromUndefinedOr(entry);
});

/**
 * Declared submodule paths that name no submodule of the stamped tree. A path
 * inside a submodule is accepted: it can only name a nested one, which the
 * stamped tree does not describe.
 */
const unknownSubmodules = Effect.fn("unknownSubmodules")(function* (
  root: string,
  pin: string,
  declared: ResolveOptions["submodules"],
) {
  const unknown: string[] = [];
  for (const path of Object.keys(declared)) {
    const entries = yield* submoduleEntries(root, pin, [...directoriesAbove(path), path]);
    if (entries.length === 0) unknown.push(path);
  }
  return unknown;
});

const unknownSubmoduleDiagnostic = (path: string, pin: string, file: string): CheckDiagnostic => ({
  code: "submodule-unknown",
  level: "error",
  file,
  message: `\`submodules\` names \`${path}\`, which is not a submodule at the stamped commit ${pin.slice(0, 7)}.`,
  hint: "Use the submodule's path from the repository root, as `git submodule status` prints it.",
});

interface MakeResolvedPullOptions {
  readonly root: string;
  readonly number: number;
  readonly pin: string;
  readonly requested: PullRequestResult | undefined;
  readonly resolution: PullResolution | undefined;
}

export const makeResolvedPull = Effect.fn("makeResolvedPull")(function* (
  options: MakeResolvedPullOptions,
) {
  let probedDefault: string | undefined;
  const defaultBranch = Effect.suspend(() =>
    probedDefault === undefined
      ? findDefaultBranch(options.root).pipe(
          Effect.tap((branch) => Effect.sync(() => (probedDefault = branch))),
        )
      : Effect.succeed(probedDefault),
  );
  const pull =
    options.requested === undefined ? undefined : Option.getOrUndefined(options.requested.pull);
  const deriveRange = Effect.fn("derivePullRange")(function* (headCandidate: string | undefined) {
    const head = Option.getOrElse(
      yield* firstSha(options.root, [headCandidate, pull?.headRefOid, pull?.headRefName, "HEAD"]),
      () => options.pin,
    );
    const directBase = yield* firstSha(options.root, [pull?.baseRefOid]);
    if (Option.isSome(directBase)) return { base: directBase.value, head };
    const branch = yield* defaultBranch;
    const merged = yield* mergeBase(options.root, branch, options.pin);
    if (Option.isSome(merged)) return { base: merged.value, head };
    const parent = yield* parentOf(options.root, options.pin);
    return { base: Option.getOrElse(parent, () => options.pin), head };
  });
  const range = yield* options.resolution === undefined
    ? deriveRange(undefined)
    : Match.valueTags(options.resolution, {
        PullHead: ({ head }) => deriveRange(head),
        PullRange: (resolved) => Effect.succeed(resolved),
      });
  const { base, head } = range;
  const explicit = options.resolution?._tag === "PullRange" ? options.resolution : undefined;
  const header = explicit?.pull;
  const files = yield* readFileSummaries(options.root, base, options.pin);
  const stats = files.reduce(
    (acc, entry) => ({
      files: acc.files + 1,
      additions: acc.additions + entry.additions,
      deletions: acc.deletions + entry.deletions,
    }),
    { files: 0, additions: 0, deletions: 0 },
  );
  const slug = yield* repoSlug(options.root);
  const pr: PayloadPull = {
    number: options.number,
    url: header?.url ?? pull?.url ?? `https://github.com/${slug}/pull/${options.number}`,
    author:
      header?.author ??
      pull?.author ??
      ((yield* gitOut(["log", "-1", "--format=%an", options.pin], options.root)).trim() ||
        "unknown"),
    state: header?.state ?? prState(pull?.state),
    base:
      header?.baseRef ??
      pull?.baseRefName ??
      (explicit === undefined ? yield* defaultBranch : base.slice(0, 7)),
    head:
      header?.headRef ??
      pull?.headRefName ??
      (explicit === undefined
        ? Option.getOrElse(yield* symbolicHead(options.root), () => "HEAD")
        : head.slice(0, 7)),
    commits:
      pull?.commits ??
      Number((yield* gitOut(["rev-list", "--count", `${base}..${head}`], options.root)).trim()),
    stats,
  };
  return {
    root: options.root,
    pin: options.pin,
    base,
    head,
    pull: pr,
    files,
    notices: options.requested?.notices ?? [],
  } satisfies ResolvedPull;
});

/* ------------------------------------------------------------------ */
/* git plumbing                                                        */
/* ------------------------------------------------------------------ */

const firstSha = Effect.fn("firstSha")(function* (
  root: string,
  candidates: readonly (string | undefined)[],
) {
  for (const candidate of candidates) {
    if (candidate === undefined || candidate === "") continue;
    const probe = yield* resolveCommit(root, candidate);
    if (Option.isSome(probe)) return probe;
  }
  return Option.none<string>();
});

const mergeBase = Effect.fn("mergeBase")(function* (root: string, branch: string, pin: string) {
  for (const ref of [`origin/${branch}`, branch]) {
    const resolved = yield* resolveCommit(root, ref);
    if (Option.isNone(resolved)) continue;
    const probe = yield* optionOnExitOne(gitOut(["merge-base", resolved.value, pin], root));
    if (Option.isSome(probe) && probe.value.trim() !== "") return Option.some(probe.value.trim());
  }
  return Option.none<string>();
});

const parentOf = (root: string, pin: string) => resolveCommit(root, `${pin}^1`);

const findDefaultBranch = Effect.fn("findDefaultBranch")(function* (root: string) {
  const head = yield* optionOnExitOne(
    gitOut(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], root),
  );
  if (Option.isSome(head) && head.value.trim().startsWith("origin/")) {
    return head.value.trim().slice("origin/".length);
  }
  for (const name of ["main", "master", "dev", "develop"]) {
    const local = yield* resolveCommit(root, `refs/heads/${name}`);
    if (Option.isSome(local)) return name;
    const remote = yield* resolveCommit(root, `refs/remotes/origin/${name}`);
    if (Option.isSome(remote)) return name;
  }
  return "main";
});

/**
 * `owner/name` from the origin remote, else the repository directory name.
 * The fallback accepts both POSIX and Windows absolute paths.
 */
export const repoSlug = Effect.fn("repoSlug")(function* (root: string) {
  const remote = yield* optionOnExitOne(gitOut(["config", "--get", "remote.origin.url"], root));
  if (Option.isSome(remote) && remote.value.trim() !== "") {
    const url = remote.value.trim();
    const match = /[:/]([^/:]+\/[^/]+?)(?:\.git)?$/.exec(url);
    if (match?.[1] !== undefined) return match[1];
  }
  return repoName(root);
});

/** Repository directory name for POSIX and Windows absolute paths. */
export const repoName = (root: string): string =>
  win32.isAbsolute(root) ? win32.basename(root) : basename(root);

/** A commit-ish resolved by a quiet probe; only git's documented exit 1 is absence. */
export const resolveCommit = Effect.fn("resolveCommit")(function* (root: string, revision: string) {
  const out = yield* optionOnExitOne(
    gitOut(["rev-parse", "--verify", "--quiet", "--end-of-options", `${revision}^{commit}`], root),
  );
  return Option.flatMap(out, (value) => {
    const sha = value.trim();
    return sha === "" ? Option.none() : Option.some(sha);
  });
});

const requireCommit = Effect.fn("requireCommit")(function* (
  root: string,
  commit: string,
  file: string,
) {
  const resolved = yield* resolveCommit(root, commit);
  if (Option.isNone(resolved)) return yield* new CommitUnresolvable({ commit, file });
  return resolved.value;
});

const symbolicHead = (root: string) =>
  optionOnExitOne(gitOut(["symbolic-ref", "--quiet", "--short", "HEAD"], root)).pipe(
    Effect.map(Option.map((out) => out.trim())),
  );

const optionOnExitOne = <A, R>(
  effect: Effect.Effect<A, CommandFailed, R>,
): Effect.Effect<Option.Option<A>, CommandFailed, R> =>
  effect.pipe(
    Effect.map(Option.some),
    Effect.catchTag("CommandFailed", (error): Effect.Effect<Option.Option<A>, CommandFailed> =>
      error.code === 1 ? Effect.succeed(Option.none<A>()) : Effect.fail(error),
    ),
  );

function prState(state: string | undefined): "open" | "closed" | "merged" {
  const value = (state ?? "").toLowerCase();
  return value === "merged" || value === "closed" ? value : "open";
}

/**
 * `gh pr view` enriches the header; git alone resolves everything else. A gh
 * that is missing, unauthenticated or offline is a warning the report carries,
 * never a silent downgrade of the PR header.
 */
export const readPullRequest = Effect.fn("readPullRequest")((root: string, number: number) =>
  gh(
    [
      "pr",
      "view",
      String(number),
      "--json",
      "url,state,author,baseRefName,headRefName,baseRefOid,headRefOid,commits,title,body,closingIssuesReferences",
    ],
    root,
  ).pipe(
    Effect.matchEffect({
      onFailure: (error) =>
        Effect.succeed<PullRequestResult>({
          pull: Option.none(),
          notices: [ghNotice(`exit ${error.code}: ${firstLine(error.stderr)}`)],
        }),
      onSuccess: (stdout) =>
        Effect.try({
          /* SAFETY: JSON.parse returns `any`; the assertion only forgets it down to `unknown`. */
          try: () => JSON.parse(stdout) as unknown,
          catch: () => ghNotice("its answer was not JSON"),
        }).pipe(
          Effect.flatMap((body) =>
            decodePullRequest(body).pipe(
              Effect.flatMap((response) => Effect.fromResult(pullRequestFromResponse(response))),
              Effect.mapError(() => ghNotice("its answer did not match the requested fields")),
            ),
          ),
          Effect.match({
            onFailure: (notice): PullRequestResult => ({
              pull: Option.none(),
              notices: [notice],
            }),
            onSuccess: (pull): PullRequestResult => ({
              pull: Option.some(pull),
              notices: [],
            }),
          }),
        ),
    }),
  ),
);

interface RepositoryLocation {
  readonly url: string;
  readonly host: string;
  readonly slug: string;
}

function pullRequestFromResponse(
  response: typeof PullRequestResponse.Type,
): Result.Result<PullRequest, PullRepositoryUrlInvalid> {
  return Result.all({
    pull: repositoryLocation(response.url),
    issues: Result.all(response.closingIssuesReferences.map(({ url }) => repositoryLocation(url))),
  }).pipe(
    Result.map(({ pull, issues }) => ({
      url: response.url,
      state: response.state,
      author: response.author?.login,
      baseRefName: response.baseRefName,
      headRefName: response.headRefName,
      baseRefOid: response.baseRefOid,
      headRefOid: response.headRefOid,
      commits: response.commits.length,
      title: response.title,
      body: response.body,
      linkedIssues: issues.map((issue) => linkedIssueReference(pull, issue)),
    })),
  );
}

function repositoryLocation(
  value: string,
): Result.Result<RepositoryLocation, PullRepositoryUrlInvalid> {
  return decodeRepositoryUrl(value).pipe(
    Result.mapError(
      () => new PullRepositoryUrlInvalid({ url: value, reason: "The value is not a URL." }),
    ),
    Result.flatMap((url) => {
      const [owner, repository] = url.pathname.split("/").filter((segment) => segment !== "");
      return owner === undefined || repository === undefined
        ? Result.fail(
            new PullRepositoryUrlInvalid({
              url: value,
              reason: "The URL does not identify a repository.",
            }),
          )
        : Result.succeed({ url: value, host: url.host, slug: `${owner}/${repository}` });
    }),
  );
}

function linkedIssueReference(
  pull: RepositoryLocation,
  issue: RepositoryLocation,
): PullLinkedIssueReference {
  if (
    pull.host.toLowerCase() === issue.host.toLowerCase() &&
    pull.slug.toLowerCase() === issue.slug.toLowerCase()
  ) {
    return { _tag: "SameRepositoryLinkedIssue", url: issue.url };
  }
  return {
    _tag: "ThirdPartyLinkedIssue",
    url: issue.url,
    repository: issue.slug,
  };
}

function ghNotice(detail: string): PullNotice {
  return {
    code: "gh-unavailable",
    message: `gh unavailable — PR header uses git fallbacks (${detail}).`,
    hint: "Install gh and run `gh auth login` to fill the PR header and author-stated intent; git alone resolves every range and commit subject.",
  };
}

/* ------------------------------------------------------------------ */
/* Changed files                                                       */
/* ------------------------------------------------------------------ */

interface NameStatus {
  status: FileStatus;
  path: string;
  oldPath?: string;
}

function parseNameStatus(out: string): NameStatus[] {
  const parts = out.split("\0").filter((part) => part !== "");
  const records: NameStatus[] = [];
  for (let i = 0; i < parts.length;) {
    const code = (parts[i] ?? "").trim();
    i++;
    const letter = code.charAt(0);
    if (letter === "R" || letter === "C") {
      const oldPath = parts[i] ?? "";
      const path = parts[i + 1] ?? "";
      i += 2;
      records.push({ status: letter === "R" ? "R" : "A", path, oldPath });
      continue;
    }
    const path = parts[i] ?? "";
    i++;
    records.push({ status: statusOf(letter), path });
  }
  return records;
}

interface BlobIds {
  /** `null` for an added file. */
  readonly oldBlob: string | null;
  /** `null` for a deleted file. */
  readonly newBlob: string | null;
}

/**
 * Both blob ids of every changed path, by its path at the pin, from
 * `git diff --raw -z --no-abbrev`: `:<modes> <old id> <new id> <status>`, then
 * one path, or two for a rename. The all-zero id marks the missing side.
 */
function parseBlobIds(out: string): Map<string, BlobIds> {
  const absent = (id: string): string | null => (/^0+$/.test(id) ? null : id);
  const parts = out.split("\0").filter((part) => part !== "");
  const ids = new Map<string, BlobIds>();
  for (let i = 0; i < parts.length;) {
    const [, , oldId = "", newId = "", code = ""] = (parts[i] ?? "").split(" ");
    const paths = code.startsWith("R") || code.startsWith("C") ? 2 : 1;
    ids.set(parts[i + paths] ?? "", { oldBlob: absent(oldId), newBlob: absent(newId) });
    i += 1 + paths;
  }
  return ids;
}

function statusOf(letter: string): FileStatus {
  return letter === "A" || letter === "D" || letter === "R" ? letter : "M";
}

interface NumStat {
  additions: number;
  deletions: number;
  binary: boolean;
}

function parseNumStat(out: string): Map<string, NumStat> {
  const stats = new Map<string, NumStat>();
  const parts = out.split("\0").filter((part) => part !== "");
  for (let i = 0; i < parts.length;) {
    const record = parts[i] ?? "";
    i++;
    const fields = record.split("\t");
    const additions = fields[0] ?? "0";
    const deletions = fields[1] ?? "0";
    const inline = fields[2];
    const binary = additions === "-" || deletions === "-";
    const value: NumStat = {
      additions: binary ? 0 : Number(additions),
      deletions: binary ? 0 : Number(deletions),
      binary,
    };
    if (inline !== undefined && inline !== "") {
      stats.set(inline, value);
      continue;
    }
    /* Rename: the two paths follow as their own NUL-separated fields. */
    const path = parts[i + 1] ?? parts[i] ?? "";
    i += 2;
    stats.set(path, value);
  }
  return stats;
}

const readFileSummaries = Effect.fn("readFileSummaries")(function* (
  root: string,
  base: string,
  pin: string,
) {
  const nameStatus = parseNameStatus(
    yield* gitOut(["diff", "-M", "--name-status", "-z", base, pin], root),
  );
  const numStat = parseNumStat(yield* gitOut(["diff", "-M", "--numstat", "-z", base, pin], root));
  return nameStatus.map((record): PullFile => {
    const stat = numStat.get(record.path) ?? { additions: 0, deletions: 0, binary: false };
    const facets: OldPathFacet = {};
    if (record.oldPath !== undefined) facets.oldPath = record.oldPath;
    return {
      path: record.path,
      status: record.status,
      additions: stat.additions,
      deletions: stat.deletions,
      binary: stat.binary,
      ...facets,
    };
  });
});

type OldPathFacet = { oldPath?: string };

/** `check-attr` answers in batches, so a large pull request stays under every platform's argument limit. */
const ATTRIBUTE_BATCH = 64;

/**
 * The paths `.gitattributes` marks `linguist-generated` at the pin. Git before
 * 2.40 has no `--source`; it answers from the checkout's own attribute files.
 */
const generatedPaths = Effect.fn("generatedPaths")(function* (
  root: string,
  pin: string,
  paths: readonly string[],
) {
  const generated = new Set<string>();
  for (let start = 0; start < paths.length; start += ATTRIBUTE_BATCH) {
    const batch = paths.slice(start, start + ATTRIBUTE_BATCH);
    const query = ["-z", "linguist-generated", "--", ...batch];
    const out = yield* gitOut(["check-attr", `--source=${pin}`, ...query], root).pipe(
      Effect.catchTag("CommandFailed", (error) =>
        error.code === 129 ? gitOut(["check-attr", ...query], root) : Effect.fail(error),
      ),
    );
    /* NUL-separated `<path> <attribute> <value>` triples. */
    const fields = out.split("\0");
    for (let i = 0; i + 2 < fields.length; i += 3) {
      const value = fields[i + 2];
      if (value === "set" || value === "true") generated.add(fields[i] ?? "");
    }
  }
  return generated;
});

/** Why `sides` stays out of the payload under `policy`, if it does. */
function omission(
  policy: FileContentPolicy,
  generated: boolean,
  sides: FileContents,
): ContentOmission | undefined {
  if (generated) return "generated";
  if (policy._tag === "None") return "referenced";
  const over = (content: string | null) =>
    content !== null &&
    Option.isSome(policy.limit) &&
    Buffer.byteLength(content, "utf8") > policy.limit.value;
  return over(sides.old) || over(sides.new) ? "large" : undefined;
}

/**
 * The payload's diff of one text file. The base content is left out whenever
 * the hunks applied in reverse to the pin content give it back, which is what
 * every reader rebuilds; a diff git wrote some other way keeps it.
 */
function fileDiff(
  status: FileStatus,
  unified: string,
  sides: FileContents,
  blobs: BlobIds,
  omitted: ContentOmission | undefined,
): FileDiff {
  if (omitted !== undefined) return { unified, contentOmitted: omitted, ...blobs };
  const rebuilt = contentsFromPin(status, unified, sides.new);
  return Result.isSuccess(rebuilt) && rebuilt.success.old === sides.old
    ? { unified, newContent: sides.new }
    : { unified, newContent: sides.new, oldContent: sides.old };
}

const hydrateFiles = Effect.fn("hydrateFiles")(function* (
  snapshot: ResolvedPull,
  policy: FileContentPolicy,
) {
  const { root, base, pin } = snapshot;
  /* The hunks must describe the stored bytes, which a reader rebuilds from:
     no external diff program and no textconv filter. */
  const diffs = new Map(
    splitDiff(
      yield* gitOut(
        ["diff", "-M", "--unified=3", "--no-color", "--no-ext-diff", "--no-textconv", base, pin],
        root,
      ),
    ).map((record) => [record.path, record]),
  );
  const blobIds = parseBlobIds(
    yield* gitOut(["diff", "-M", "--raw", "-z", "--no-abbrev", base, pin], root),
  );
  const blobsOf = (path: string): BlobIds => blobIds.get(path) ?? { oldBlob: null, newBlob: null };
  const isText = (record: PullFile) => !record.binary && diffs.get(record.path)?.binary !== true;
  const generated = yield* generatedPaths(
    root,
    pin,
    snapshot.files.filter(isText).map((record) => record.path),
  );

  const read = (sha: string, path: string) => gitOut(["show", `${sha}:${path}`], root);

  const entries: FileEntry[] = [];
  const contents = new Map<string, FileContents>();
  for (const record of snapshot.files) {
    const diff = diffs.get(record.path);
    const oldPath = record.oldPath ?? diff?.oldPath ?? undefined;
    const unified = diff?.body ?? "";
    let text: FileDiff | null = null;
    if (isText(record)) {
      const sides: FileContents = {
        old: record.status === "A" ? null : yield* read(base, oldPath ?? record.path),
        new: record.status === "D" ? null : yield* read(pin, record.path),
      };
      contents.set(record.path, sides);
      text = fileDiff(
        record.status,
        unified,
        sides,
        blobsOf(record.path),
        omission(policy, generated.has(record.path), sides),
      );
    }
    const renameFacet: OldPathFacet = {};
    if (oldPath !== undefined && record.status === "R") renameFacet.oldPath = oldPath;
    entries.push({
      path: record.path,
      status: record.status,
      additions: record.additions,
      deletions: record.deletions,
      hash: entryHash(record.path, blobsOf(record.path), unified),
      lang: langOf(record.path),
      diff: text,
      ...renameFacet,
    });
  }
  return { entries, contents };
});

/**
 * The review-state reset key. A pure rename and a binary change carry no diff
 * body, and hashing the empty string would give every one of them the same key:
 * the path plus the blob at the pin keeps them apart and moves when the bytes do.
 */
const entryHash = (path: string, blobs: BlobIds, body: string): string =>
  body !== "" ? sha256(body) : sha256(`${path}\0${blobs.newBlob ?? ""}`);

const readOverlay = Effect.fn("readOverlay")(function* (root: string, base: string, pin: string) {
  const overlay = new Map<string, ReadonlySet<number>>();
  const diff = yield* gitOut(["diff", "-M", "--unified=0", base, pin], root);
  for (const record of splitDiff(diff)) {
    overlay.set(record.path, changedLines(record.body));
  }
  return overlay;
});

/** The live resolution port: `resolveContext` behind the `ContextResolver` seam. */
export const contextResolverLive = Layer.effect(
  ContextResolver,
  Effect.gen(function* () {
    const dependencies = Context.pick(CommandExecutor)(yield* Effect.context<CommandExecutor>());
    return {
      resolve: Effect.fn("ContextResolver.resolve")((options: ResolveOptions) =>
        resolveContext(options).pipe(Effect.provide(dependencies)),
      ),
    };
  }),
);
