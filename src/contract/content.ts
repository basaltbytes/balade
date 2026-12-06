/**
 * A changed file's whole content, rebuilt from one side and its unified diff.
 * A payload keeps a file's content at the pin and its hunks; the content at
 * the base is the pin content with the hunks applied in reverse. Pure and
 * browser-safe: the compiler checks with it what every reader will rebuild.
 */

import { Result, Schema } from "effect";
import { ContentOmission } from "./schema.js";
import type { FileDiff, FileStatus } from "./types.js";

/** The hunks do not fit the content: a line differs, or a hunk is malformed or out of place. */
export class PatchMismatch extends Schema.TaggedError<PatchMismatch>()("PatchMismatch", {
  /** 1-based line of the unified diff where the mismatch shows. */
  line: Schema.Int,
}) {}

/** The payload has only the hunks of this modified file; `reason` says why. */
export class ContentNotInPayload extends Schema.TaggedError<ContentNotInPayload>()(
  "ContentNotInPayload",
  { reason: ContentOmission },
) {}

/** A changed text file's whole content at the base and at the pin; `null` where the file does not exist. */
export interface FileContents {
  readonly old: string | null;
  readonly new: string | null;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** `content` cut after each `\n`; the last line keeps no terminator when the file has no final newline. */
function linesOf(content: string): string[] {
  const parts = content.split("\n");
  const last = parts.pop() ?? "";
  const lines = parts.map((part) => `${part}\n`);
  if (last !== "") lines.push(last);
  return lines;
}

/**
 * `content` with the hunks of `unified` applied: `forward` turns the base into
 * the pin, `reverse` turns the pin into the base. Every context line and every
 * line the hunks take away must match `content`, so a diff of other content
 * fails instead of producing a third file. Lines before the first hunk, such
 * as a `---`/`+++` header, are skipped. Linear in the size of both inputs.
 */
export function applyPatch(
  content: string,
  unified: string,
  direction: "forward" | "reverse",
): Result.Result<string, PatchMismatch> {
  const source = linesOf(content);
  const diff = unified.split("\n");
  /* Lines only the source has, and lines only the result has. */
  const taken = direction === "forward" ? "-" : "+";
  const given = direction === "forward" ? "+" : "-";
  const out: string[] = [];
  const mismatch = (index: number) => Result.fail(new PatchMismatch({ line: index + 1 }));
  let cursor = 0;
  let index = diff.findIndex((line) => HUNK.test(line));
  if (index === -1) index = diff.length;

  while (index < diff.length) {
    const header = diff[index] ?? "";
    /* `unified` ends with a newline; the empty string after it is not a line. */
    if (header === "" && index === diff.length - 1) break;
    const hunk = HUNK.exec(header);
    if (hunk === null) return mismatch(index);
    const oldSide = { start: Number(hunk[1]), count: Number(hunk[2] ?? 1) };
    const newSide = { start: Number(hunk[3]), count: Number(hunk[4] ?? 1) };
    const [from, to] = direction === "forward" ? [oldSide, newSide] : [newSide, oldSide];
    /* An empty side names the line it follows; any other side, its first line. */
    const before = from.count === 0 ? from.start : from.start - 1;
    if (before < cursor || before > source.length) return mismatch(index);
    while (cursor < before) out.push(source[cursor++] ?? "");
    if (out.length !== (to.count === 0 ? to.start : to.start - 1)) return mismatch(index);

    let fromSeen = 0;
    let toSeen = 0;
    index++;
    while (fromSeen < from.count || toSeen < to.count) {
      const line = diff[index];
      if (line === undefined) return mismatch(index);
      const marker = line.charAt(0);
      const noNewline = diff[index + 1]?.startsWith("\\") === true;
      const value = `${line.slice(1)}${noNewline ? "" : "\n"}`;
      /* An empty line is an empty context line, as `diff.suppressBlankEmpty` writes it. */
      if (marker === " " || line === "") {
        if (source[cursor] !== value) return mismatch(index);
        out.push(value);
        cursor++;
        fromSeen++;
        toSeen++;
      } else if (marker === taken) {
        if (source[cursor] !== value) return mismatch(index);
        cursor++;
        fromSeen++;
      } else if (marker === given) {
        out.push(value);
        toSeen++;
      } else {
        return mismatch(index);
      }
      index += noNewline ? 2 : 1;
    }
    if (fromSeen !== from.count || toSeen !== to.count) return mismatch(index - 1);
  }
  while (cursor < source.length) out.push(source[cursor++] ?? "");
  return Result.succeed(out.join(""));
}

/**
 * Both sides from the content at the pin. An added file has no base, and a
 * deleted file's hunks hold all of its base.
 */
export function contentsFromPin(
  status: FileStatus,
  unified: string,
  pin: string | null,
): Result.Result<FileContents, PatchMismatch> {
  if (status === "A") return Result.succeed({ old: null, new: pin });
  return applyPatch(pin ?? "", unified, "reverse").pipe(Result.map((old) => ({ old, new: pin })));
}

/**
 * A text entry's content at both sides, from the payload alone. The base is
 * the entry's `oldContent` when it has one, else the pin content with the
 * hunks applied in reverse. An added or deleted file's hunks hold all of it,
 * so it has both sides even when the payload leaves its content out; a
 * modified or renamed file without content fails with `ContentNotInPayload`.
 */
export function fileContents(
  status: FileStatus,
  diff: FileDiff,
): Result.Result<FileContents, ContentNotInPayload | PatchMismatch> {
  if ("contentOmitted" in diff) {
    if (status === "A") {
      return applyPatch("", diff.unified, "forward").pipe(
        Result.map((pin) => ({ old: null, new: pin })),
      );
    }
    if (status === "D") return contentsFromPin(status, diff.unified, null);
    return Result.fail(new ContentNotInPayload({ reason: diff.contentOmitted }));
  }
  if (diff.oldContent !== undefined) {
    return Result.succeed({ old: diff.oldContent, new: diff.newContent });
  }
  return contentsFromPin(status, diff.unified, diff.newContent);
}
