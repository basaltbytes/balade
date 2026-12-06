/**
 * One walkthrough file to one payload: read, parse, resolve, compile. The
 * served mode calls this per request; `check` calls it per discovered file.
 */

import { Effect, Match, Option, Path } from "effect";
import type { Lang, CheckDiagnostic, Payload, RangeEcho } from "../contract/types.js";
import {
  ContextResolver,
  type CommandFailed,
  type FileContentPolicy,
  type PullResolution,
  type ResolveError,
  type ResolveOptions,
} from "../contract/context.js";
import { repoRelative, type PathResolutionFailed } from "../contract/paths.js";
import { compileDocument, referencedFiles, type CompileInput } from "./compiler.js";
import { parseDocument, type ValidDocument } from "./document.js";
import { readWalkthrough, type WalkthroughFileReadFailed } from "./source.js";

export interface LoadOptions {
  cwd: string;
  /** Explicit clone to resolve Git facts from instead of the walkthrough's directory. */
  repository?: string;
  /** Path of the walkthrough file, absolute or relative to `cwd`. */
  path: string;
  /** Walkthrough text already read — ref mode, where the file may not be in the working tree. */
  source?: string;
  /** Fetched head or prepared pull range to rehydrate instead of using the current checkout. */
  resolution?: PullResolution;
  /** Chrome language override (`--lang`). */
  lang?: Lang;
  /** `false` skips gh entirely. */
  useGh?: boolean;
  /** What the payload holds for each changed file; defaults to full content under the size limit. */
  fileContent?: FileContentPolicy;
}

export interface LoadResult {
  /** Repo-relative path when the repository resolves, else the given path. */
  sourcePath: string;
  payload: Payload | null;
  diagnostics: CheckDiagnostic[];
  ranges: RangeEcho[];
}

export type LoadError = ResolveError | PathResolutionFailed | WalkthroughFileReadFailed;

export const loadWalkthrough = Effect.fn("loadWalkthrough")(function* (options: LoadOptions) {
  const path = yield* Path.Path;
  const absolute = path.isAbsolute(options.path)
    ? options.path
    : path.resolve(options.cwd, options.path);
  const givenPath = toGivenPath(path, absolute, options.cwd);

  const source = options.source ?? (yield* readWalkthrough(absolute, givenPath));

  const doc = parseDocument(source, givenPath);
  const { frontmatter } = doc;
  if (frontmatter === null) {
    return { sourcePath: givenPath, payload: null, diagnostics: doc.diagnostics, ranges: [] };
  }
  const valid: ValidDocument = {
    ast: doc.ast,
    source: doc.source,
    raw: doc.raw,
    frontmatter,
    preset: doc.preset,
  };

  /* A host can select a clone independently of where it stores the source.
     Ref mode uses `cwd`: the walkthrough's directory may not exist on disk. */
  const resolver = yield* ContextResolver;
  const request: ResolveOptions = {
    cwd:
      options.repository ?? (options.source === undefined ? path.dirname(absolute) : options.cwd),
    pr: Option.fromUndefinedOr(frontmatter.pr),
    commit: frontmatter.commit,
    submodules: frontmatter.submodules ?? {},
    file: givenPath,
    references: referencedFiles(valid),
  };
  if (options.resolution !== undefined) request.resolution = options.resolution;
  if (options.useGh !== undefined) request.useGh = options.useGh;
  if (options.fileContent !== undefined) request.fileContent = options.fileContent;
  const resolved = yield* resolver.resolve(request);
  const diagnostics = [...doc.diagnostics, ...resolved.diagnostics];
  const sourcePath =
    options.source === undefined
      ? (yield* repoRelative(resolved.ctx.repoRoot, absolute)) || givenPath
      : givenPath;
  const compileInput: CompileInput = { doc: valid, ctx: resolved.ctx, sourcePath };
  if (options.lang !== undefined) compileInput.lang = options.lang;
  const compiled = compileDocument(compileInput);

  return {
    sourcePath,
    payload: compiled.payload,
    diagnostics: [...diagnostics, ...compiled.diagnostics].map((diagnostic) => ({
      ...diagnostic,
      file: sourcePath,
    })),
    ranges: compiled.ranges,
  };
});

/** Translates a real load failure into `check`'s product vocabulary at its boundary. */
export function loadErrorDiagnostic(error: LoadError, file: string): CheckDiagnostic {
  return Match.valueTags(error, {
    WalkthroughFileReadFailed: ({ path }): CheckDiagnostic => ({
      code: "file-unresolvable",
      level: "error",
      file: path,
      message: "The walkthrough file does not exist or cannot be read.",
      hint: "Check the path, or run `balade check` with no argument to validate every discovered walkthrough.",
    }),
    NotARepository: ({ cwd }): CheckDiagnostic => ({
      code: "repo-unresolvable",
      level: "error",
      file: cwd,
      message: "This directory is not inside a git repository.",
      hint: "Run balade from the repository that contains the walkthrough.",
    }),
    CommitUnresolvable: ({ commit, file }): CheckDiagnostic => ({
      code: "commit-unresolvable",
      level: "error",
      file,
      message: `Commit \`${commit}\` cannot be resolved in this clone.`,
      hint: "Fetch the branch (CI needs `fetch-depth: 0`). Explicit --base and --head ranges require full commit SHAs.",
    }),
    PathResolutionFailed: ({ path }): CheckDiagnostic => ({
      code: "file-unresolvable",
      level: "error",
      file: path,
      message: "The walkthrough path could not be resolved.",
      hint: "Check that the repository and walkthrough path are readable.",
    }),
    CommandFailed: commandDiagnostic,
    PayloadInvalid: (): CheckDiagnostic => ({
      code: "schema",
      level: "error",
      file,
      message: "The supplied pull request header is invalid.",
      hint: "Use an HTTP or HTTPS pull URL and the documented header fields.",
    }),
  });
}

const commandDiagnostic = (error: CommandFailed): CheckDiagnostic => ({
  code: "git-unresolvable",
  level: "error",
  file: error.cwd,
  message: `\`${error.file} ${error.args.join(" ")}\` failed (exit ${error.code}).`,
  hint: "Run the command directly to inspect the repository failure.",
});

/** The given path spelled relative to `cwd` where it fits beneath it, with forward slashes. */
function toGivenPath(path: Path.Path, absolute: string, cwd: string): string {
  const rel = path.relative(cwd, absolute);
  return rel === "" || rel.startsWith("..") ? absolute : rel.replaceAll(path.sep, "/");
}
