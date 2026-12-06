/** What a built payload weighs, and which changed files weigh the most. */

import { sanitizeTerminalText, size } from "../../terminal.js";
import type { ContentOmission, FileEntry, Payload, Section } from "../../contract/types.js";

/** How many of the largest file entries the report names. */
const LARGEST = 10;

export interface FileStat {
  readonly path: string;
  /** The entry's size as JSON: its diff, its content when it has it, and its metadata. */
  readonly bytes: number;
  /** `full` when the entry carries the file's content; otherwise `binary`, or why it carries only its diff. */
  readonly content: "full" | "binary" | ContentOmission;
}

export interface PayloadStats {
  /** The payload's size as JSON, in bytes. */
  readonly bytes: number;
  /** The changed files' entries together. */
  readonly files: {
    readonly count: number;
    /** Entries that carry the file's content, so a reader can expand context around a hunk. */
    readonly withContent: number;
    readonly bytes: number;
  };
  /** The resolved sections together: prose and blocks. */
  readonly sectionBytes: number;
  /** The largest changed-file entries, largest first. */
  readonly largest: readonly FileStat[];
}

const bytesOf = (value: Payload | FileEntry | Section): number =>
  Buffer.byteLength(JSON.stringify(value), "utf8");

function contentOf(entry: FileEntry): FileStat["content"] {
  if (entry.diff === null) return "binary";
  return "contentOmitted" in entry.diff ? entry.diff.contentOmitted : "full";
}

export function payloadStats(payload: Payload): PayloadStats {
  const files = payload.files.map((entry): FileStat => ({
    path: entry.path,
    bytes: bytesOf(entry),
    content: contentOf(entry),
  }));
  return {
    bytes: bytesOf(payload),
    files: {
      count: files.length,
      withContent: files.filter((file) => file.content === "full").length,
      bytes: files.reduce((sum, file) => sum + file.bytes, 0),
    },
    sectionBytes: payload.sections.reduce((sum, section) => sum + bytesOf(section), 0),
    largest: files.toSorted((a, b) => b.bytes - a.bytes).slice(0, LARGEST),
  };
}

const CONTENT_NOTE = {
  binary: "binary",
  generated: "diff only: generated",
  large: "diff only: over the size limit",
  referenced: "diff only",
} satisfies Record<Exclude<FileStat["content"], "full">, string>;

/** The `--stats` report: the payload's parts, then its largest file entries. */
export function statsReport(stats: PayloadStats): string {
  const other = stats.bytes - stats.files.bytes - stats.sectionBytes;
  const lines = [
    `payload ${size(stats.bytes)}: changed files ${size(stats.files.bytes)}, ` +
      `sections ${size(stats.sectionBytes)}, other ${size(other)}`,
  ];
  if (stats.largest.length > 0) {
    const sizes = stats.largest.map((file) => size(file.bytes));
    const width = Math.max(...sizes.map((text) => text.length));
    lines.push("largest changed files:");
    stats.largest.forEach((file, index) => {
      const note = file.content === "full" ? "" : `  (${CONTENT_NOTE[file.content]})`;
      lines.push(
        `  ${(sizes[index] ?? "").padStart(width)}  ${sanitizeTerminalText(file.path)}${note}`,
      );
    });
  }
  return lines.join("\n");
}
