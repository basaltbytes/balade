/** The `build` options that choose what a payload holds for each changed file. */

import { Option, Result, Schema } from "effect";
import { DEFAULT_FILE_CONTENT, type FileContentPolicy } from "../../contract/context.js";

/** `--file-content-limit` or `fileContentLimit` names no positive size. */
export class FileContentLimitInvalid extends Schema.TaggedError<FileContentLimitInvalid>()(
  "FileContentLimitInvalid",
  { value: Schema.String },
) {}

const UNITS = { "": 1, k: 1024, m: 1024 * 1024 } as const;

/**
 * A size limit as the command line or a script writes it: `off`, a byte
 * count, or a count of KiB or MiB with a `k` or `m` suffix (`256k`, `1m`).
 */
function parseContentLimit(
  value: number | string,
): Result.Result<Option.Option<number>, FileContentLimitInvalid> {
  if (value === "off") return Result.succeed(Option.none());
  const match = /^(\d+)(k|m|)$/.exec(String(value).trim().toLowerCase());
  const unit = match?.[2];
  const bytes =
    match === null || (unit !== "" && unit !== "k" && unit !== "m")
      ? NaN
      : Number(match[1]) * UNITS[unit];
  return Number.isSafeInteger(bytes) && bytes > 0
    ? Result.succeed(Option.some(bytes))
    : Result.fail(new FileContentLimitInvalid({ value: String(value) }));
}

/** `full` keeps each file's content under the limit, 256 KiB unless given; `none` keeps only diffs and blob ids. */
export function fileContentPolicy(
  content: "full" | "none",
  limit: number | string | undefined,
): Result.Result<FileContentPolicy, FileContentLimitInvalid> {
  if (content === "none") return Result.succeed({ _tag: "None" });
  if (limit === undefined) return Result.succeed(DEFAULT_FILE_CONTENT);
  return parseContentLimit(limit).pipe(Result.map((bytes) => ({ _tag: "Full", limit: bytes })));
}
