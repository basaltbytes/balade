/**
 * `build`: one walkthrough to one self-contained HTML file. Soft, like `open` —
 * a stale reference rides along as an error card and is printed, only a payload
 * that could not be built at all stops the command.
 */

import { fileURLToPath } from "node:url";
import { Effect, FileSystem, Match, Path, Predicate, Schema } from "effect";
import {
  discoverWalkthroughs,
  NO_WALKTHROUGH,
  NOT_A_REPO,
  type DiscoveryError,
} from "../../walkthrough/discovery.js";
import { softReport } from "../../walkthrough/checker.js";
import { loadWalkthrough, type LoadError, type LoadOptions } from "../../walkthrough/pipeline.js";
import { describeFailure } from "../../failure.js";
import type { Lang, CheckReport } from "../../contract/types.js";
import type { FileContentPolicy, PullResolution } from "../../contract/context.js";
import { exportHtml, type ExportAssets } from "./html.js";
import { payloadStats, type PayloadStats } from "./stats.js";

export interface BuildOptions {
  cwd: string;
  /** The command line's file arguments; exactly one builds. */
  paths: readonly string[];
  /** Output path, absolute or relative to `cwd`. Defaults to `<walkthrough>.<format>`. */
  out?: string;
  /** Chrome language override (`--lang`). */
  lang?: Lang;
  /** `false` skips gh entirely. */
  useGh?: boolean;
  /** Where the export bundle is read from; defaults to the one shipped beside the CLI. */
  bundleDir?: string;
  format?: "html" | "json";
  resolution?: PullResolution;
  /** What the payload holds for each changed file; defaults to full content under 256 KiB. */
  fileContent?: FileContentPolicy;
}

/** Written; `reports` may still carry warnings and renderable error cards. */
export interface Built {
  readonly _tag: "Built";
  readonly file: string;
  readonly bytes: number;
  /** The payload's size and its largest changed-file entries. */
  readonly stats: PayloadStats;
  readonly reports: readonly CheckReport[];
}

/** The walkthrough parsed but could not produce a payload. */
export interface BuildFailed {
  readonly _tag: "BuildFailed";
  readonly reports: readonly CheckReport[];
}

/** Nothing to build, and the sentence that says why. */
export interface BuildNotRun {
  readonly _tag: "BuildNotRun";
  readonly message: string;
}

export type BuildOutcome = Built | BuildFailed | BuildNotRun;

export class ExportBundleReadFailed extends Schema.TaggedError<ExportBundleReadFailed>()(
  "ExportBundleReadFailed",
  { dir: Schema.String, file: Schema.String, cause: Schema.Defect() },
) {}

export class ExportWriteFailed extends Schema.TaggedError<ExportWriteFailed>()(
  "ExportWriteFailed",
  { path: Schema.String, cause: Schema.Defect() },
) {}

export type BuildError = DiscoveryError | LoadError | ExportBundleReadFailed | ExportWriteFailed;

/** The export bundle ships beside the compiled CLI: `dist/cli.js` next to `dist/export/`. */
const BUNDLE_DIR = fileURLToPath(new URL("../../export/", import.meta.url));

const EXPORT_BUNDLE_REPAIR =
  " In a checkout, run `pnpm run build:app`; in an install, reinstall balade.";

/** The two files the export vite mode emits, read as text. */
const readExportBundle = Effect.fn("readExportBundle")(function* (dir: string = BUNDLE_DIR) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const read = (name: string) => {
    const file = path.join(dir, name);
    return fs
      .readFileString(file)
      .pipe(Effect.mapError((cause) => new ExportBundleReadFailed({ dir, file, cause })));
  };
  return {
    js: yield* read("app.js"),
    css: yield* read("app.css"),
  } satisfies ExportAssets;
});

export const runBuild = Effect.fn("runBuild")(function* (options: BuildOptions) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = yield* pick(options);
  if (!Predicate.isString(target)) return target;

  const loadOptions: LoadOptions = { cwd: options.cwd, path: target };
  if (options.lang !== undefined) loadOptions.lang = options.lang;
  if (options.useGh !== undefined) loadOptions.useGh = options.useGh;
  if (options.resolution !== undefined) loadOptions.resolution = options.resolution;
  if (options.fileContent !== undefined) loadOptions.fileContent = options.fileContent;
  const loaded = yield* loadWalkthrough(loadOptions);
  const report = softReport(loaded);
  if (loaded.payload === null) {
    return { _tag: "BuildFailed", reports: [report] } satisfies BuildFailed;
  }

  const file = outputPath(path, options, target);
  const contents =
    options.format === "json"
      ? `${JSON.stringify(loaded.payload)}\n`
      : exportHtml(loaded.payload, yield* readExportBundle(options.bundleDir));
  yield* fs
    .writeFileString(file, contents)
    .pipe(Effect.mapError((cause) => new ExportWriteFailed({ path: file, cause })));
  return {
    _tag: "Built",
    file,
    bytes: Buffer.byteLength(contents),
    stats: payloadStats(loaded.payload),
    reports: [report],
  } satisfies Built;
});

/** What of the repository the written file discloses. */
export function exportContentsMessage({ files }: PayloadStats): string {
  if (files.count === 0) return "contains only the code ranges the walkthrough pins";
  const changed = `${files.count} changed ${files.count === 1 ? "file" : "files"}`;
  if (files.withContent === files.count) {
    return `contains the full contents of all ${changed} at both revisions`;
  }
  if (files.withContent === 0) return `contains the diffs of the ${changed}, not their contents`;
  return (
    `contains the full contents of ${files.withContent} of the ${changed} at both revisions, ` +
    "and the diffs of the others"
  );
}

/** Zero arguments list what discovery found (#21): the index is served-mode
    only, so `build` never picks for the author. */
const pick = Effect.fn("pickBuildTarget")(function* (options: BuildOptions) {
  const [first, second] = options.paths;
  if (second !== undefined) {
    return {
      _tag: "BuildNotRun",
      message: `balade build exports one walkthrough at a time. Name one of the ${options.paths.length} you passed.`,
    } satisfies BuildOutcome;
  }
  if (first !== undefined) return first;

  const found = yield* discoverWalkthroughs(options.cwd).pipe(
    Effect.catchTag("NotARepository", () => Effect.void),
  );
  if (found === undefined)
    return { _tag: "BuildNotRun", message: NOT_A_REPO } satisfies BuildOutcome;
  if (found.paths.length === 0)
    return { _tag: "BuildNotRun", message: NO_WALKTHROUGH } satisfies BuildOutcome;
  return {
    _tag: "BuildNotRun",
    message: [
      "balade build exports one walkthrough at a time. Name one of:",
      ...found.paths.map((path) => `  ${path}`),
    ].join("\n"),
  } satisfies BuildOutcome;
});

function outputPath(path: Path.Path, options: BuildOptions, target: string): string {
  if (options.out !== undefined) {
    return path.isAbsolute(options.out) ? options.out : path.resolve(options.cwd, options.out);
  }
  const absolute = path.isAbsolute(target) ? target : path.resolve(options.cwd, target);
  return path.join(
    path.dirname(absolute),
    `${path.basename(absolute, path.extname(absolute))}.${options.format ?? "html"}`,
  );
}

export function buildErrorMessage(error: BuildError): string {
  return Match.valueTags(error, {
    PayloadInvalid: () =>
      "balade: the supplied pull request header is invalid; use an HTTP or HTTPS URL and the documented header fields.",
    ExportBundleReadFailed: ({ dir, file, cause }) =>
      `balade: could not read export bundle ${file} (${describeFailure(cause)}).` +
      (dir === BUNDLE_DIR ? EXPORT_BUNDLE_REPAIR : ""),
    ExportWriteFailed: ({ path, cause }) =>
      `balade: could not write ${path} (${describeFailure(cause)}).`,
    WalkthroughFileReadFailed: ({ path, cause }) =>
      `balade: could not read ${path} (${describeFailure(cause)}).`,
    NotARepository: () => NOT_A_REPO,
    CommitUnresolvable: ({ commit }) =>
      `balade: commit ${commit} is not a resolvable commit in this clone; explicit ranges require full SHAs.`,
    PathResolutionFailed: ({ path, cause }) =>
      `balade: could not resolve ${path} (${describeFailure(cause)}).`,
    CommandFailed: ({ file, args, code }) =>
      `balade: ${file} ${args.join(" ")} failed (exit ${code}).`,
    WalkthroughReadFailed: ({ path, cause }) =>
      `balade: could not read ${path} (${describeFailure(cause)}).`,
  });
}
