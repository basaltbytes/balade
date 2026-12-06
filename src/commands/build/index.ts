/** `balade build`: read flags, run the typed build Effect, print the outcome. */

import { Effect, Match, Option, Result } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import {
  printSoft,
  size,
  stdoutTheme,
  stopMessage,
  stopReports,
  writeStdout,
} from "../../terminal.js";
import { fileContentPolicy } from "./content.js";
import {
  buildErrorMessage,
  exportContentsMessage,
  runBuild,
  type BuildOptions,
} from "./pipeline.js";
import { statsReport } from "./stats.js";

const langFlag = Flag.Literals("lang", ["en", "fr"]).pipe(
  Flag.withDescription("Chrome language; overrides meta.lang"),
  Flag.optional,
);

const fileContentFlag = Flag.Literals("file-content", ["full", "none"]).pipe(
  Flag.withDescription(
    "What the payload holds for each changed file: full (its content, so the reader can expand context) or none (its diff and blob ids, for a host that loads content)",
  ),
  Flag.withDefault("full"),
);

const fileContentLimitFlag = Flag.String("file-content-limit").pipe(
  Flag.withDescription(
    "With full content, a file larger than this at either side keeps only its diff: bytes, or KiB/MiB with k/m (default 256k); off turns the limit off",
  ),
  Flag.optional,
);

const statsFlag = Flag.Boolean("stats").pipe(
  Flag.withDescription("Print the payload's size and its largest changed files"),
  Flag.withDefault(false),
);

const outFlag = Flag.String("out").pipe(
  Flag.withDescription(
    "Where to write the export; defaults to <walkthrough>.<format> beside the file",
  ),
  Flag.optional,
);

/* Variadic so that "none" and "several" are answered by `build` itself — with
   the discovered paths (#21) — rather than by the argument parser. */
const buildFile = Argument.String("file").pipe(
  Argument.withDescription("The one walkthrough file to export"),
  Argument.variadic(),
);

export const buildCommand = Command.make(
  "build",
  {
    files: buildFile,
    lang: langFlag,
    out: outFlag,
    format: Flag.Literals("format", ["html", "json"]).pipe(Flag.withDefault("html")),
    base: Flag.String("base").pipe(
      Flag.withDescription(
        "Full base commit SHA; requires --head; skips gh and default-branch discovery",
      ),
      Flag.optional,
    ),
    head: Flag.String("head").pipe(
      Flag.withDescription("Full PR head commit SHA; requires --base"),
      Flag.optional,
    ),
    fileContent: fileContentFlag,
    fileContentLimit: fileContentLimitFlag,
    stats: statsFlag,
  },
  (config) =>
    Effect.gen(function* () {
      if (Option.isSome(config.base) !== Option.isSome(config.head)) {
        return yield* Effect.sync(() =>
          stopMessage("--base and --head must be supplied together."),
        );
      }
      const policy = fileContentPolicy(
        config.fileContent,
        Option.getOrUndefined(config.fileContentLimit),
      );
      if (Result.isFailure(policy)) {
        return yield* Effect.sync(() =>
          stopMessage(
            `--file-content-limit takes a size such as 262144, 256k or 1m, or off; not ${policy.failure.value}.`,
          ),
        );
      }
      const buildOptions: BuildOptions = {
        cwd: process.cwd(),
        paths: config.files,
        format: config.format,
        fileContent: policy.success,
      };
      if (Option.isSome(config.base) && Option.isSome(config.head)) {
        buildOptions.resolution = {
          _tag: "PullRange",
          base: config.base.value,
          head: config.head.value,
        };
      }
      if (Option.isSome(config.lang)) buildOptions.lang = config.lang.value;
      if (Option.isSome(config.out)) buildOptions.out = config.out.value;
      const result = yield* runBuild(buildOptions);
      return yield* Match.valueTags(result, {
        Built: ({ reports, file, bytes, stats }) =>
          Effect.sync(() => {
            printSoft(reports);
            writeStdout(
              `balade wrote ${stdoutTheme.emphasis(file)} (${size(bytes)})\n` +
                `${exportContentsMessage(stats)}\n` +
                (config.stats ? `${statsReport(stats)}\n` : ""),
            );
          }),
        BuildNotRun: ({ message }) => Effect.sync(() => stopMessage(message)),
        BuildFailed: ({ reports }) => Effect.sync(() => stopReports(reports)),
      });
    }).pipe(Effect.catch((error) => Effect.sync(() => stopMessage(buildErrorMessage(error))))),
).pipe(Command.withDescription("Export one self-contained HTML review or a resolved JSON payload"));
