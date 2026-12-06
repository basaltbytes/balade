/**
 * What a payload holds of each changed file: the content at the pin and the
 * hunks, from which every reader rebuilds the base, or only the hunks and the
 * blob ids for a generated file, a large file, or a build that asks for none.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Option, Result } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "@effect/vitest";
import { applyPatch, fileContents } from "../src/contract/content.js";
import {
  ContextResolver,
  type FileContentPolicy,
  type ResolveContext,
  type ResolveOptions,
} from "../src/contract/context.js";
import type { FileEntry } from "../src/contract/types.js";
import { provideLive } from "./support/effect.js";

function git(dir: string, args: readonly string[]): Buffer {
  return execFileSync(
    "git",
    ["-c", "core.autocrlf=false", "-c", "maintenance.auto=false", "-c", "gc.auto=0", ...args],
    {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
}

const numbered = (count: number, label: string) =>
  Array.from({ length: count }, (_, index) => `${label} ${index + 1}\n`).join("");

/** About 7.5 MB of generated JSON, one route per line. */
const openapi = (version: string) =>
  `{"openapi": "${version}", "paths": [\n${Array.from(
    { length: 110_000 },
    (_, index) => `  {"route": "/api/v1/resources/${index}", "operation": "list-${index}"},\n`,
  ).join("")}  {}\n]}\n`;

const BASE = {
  ".gitattributes": "gen/** linguist-generated\n",
  "added-line.txt": "one\ntwo\nthree\n",
  "deleted-line.txt": "one\ntwo\nthree\n",
  "no-final-newline.txt": "one\ntwo",
  "gains-final-newline.txt": "one\ntwo",
  "crlf.txt": "one\r\ntwo\r\nthree\r\n",
  "old-name.txt": numbered(20, "line"),
  "many-hunks.txt": numbered(60, "row"),
  "deleted.txt": "gone\nfor good\n",
  "gen/openapi.json": openapi("3.0.0"),
  "big.txt": numbered(20_000, "a line long enough to make the file large"),
} satisfies Record<string, string>;

const PIN = {
  "added-line.txt": "one\ntwo\ninserted\nthree\n",
  "deleted-line.txt": "one\nthree\n",
  "no-final-newline.txt": "one\n2",
  "gains-final-newline.txt": "one\ntwo\n",
  "crlf.txt": "one\r\nTWO\r\nthree\r\n",
  "old-name.txt": null,
  "new-name.txt": numbered(20, "line").replace("line 7\n", "line seven\n"),
  "many-hunks.txt": numbered(60, "row").replace("row 2\n", "").replace("row 50\n", "row L\n"),
  "deleted.txt": null,
  "added.txt": "new\nfile\n",
  "gen/openapi.json": openapi("3.1.0"),
  "big.txt": numbered(20_000, "a line long enough to make the file large").replace(
    "large 9\n",
    "large, changed\n",
  ),
} satisfies Record<string, string | null>;

describe("file content in the payload", () => {
  let dir: string;
  let base: string;
  let pin: string;

  const write = (files: Readonly<Record<string, string | null>>) => {
    for (const [path, content] of Object.entries(files)) {
      const full = join(dir, path);
      if (content === null) {
        rmSync(full);
        continue;
      }
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "--no-gpg-sign", "-q", "-m", "change"]);
    return git(dir, ["rev-parse", "HEAD"]).toString().trim();
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "balade-content-"));
    git(dir, ["init", "-q", "-b", "main"]);
    base = write(BASE);
    pin = write(PIN);
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

  const resolve = (fileContent?: FileContentPolicy) =>
    provideLive(
      Effect.gen(function* () {
        const resolver = yield* ContextResolver;
        const options: ResolveOptions = {
          cwd: dir,
          pr: Option.some(1),
          commit: pin,
          submodules: {},
          file: "walkthrough.md",
          references: [],
          resolution: { _tag: "PullRange", base, head: pin },
          useGh: false,
        };
        if (fileContent !== undefined) options.fileContent = fileContent;
        const { ctx } = yield* resolver.resolve(options);
        return ctx;
      }),
    );

  const entry = (ctx: ResolveContext, path: string): FileEntry => {
    const found = ctx.files.find((file) => file.path === path);
    if (found === undefined) throw new Error(`${path} is not a changed file`);
    return found;
  };

  const show = (revision: string) => git(dir, ["show", revision]);
  const revParse = (revision: string) => git(dir, ["rev-parse", revision]).toString().trim();

  it.effect("rebuilds each file's base, byte for byte, from the pin content and the hunks", () =>
    Effect.gen(function* () {
      const ctx = yield* resolve();
      for (const path of [
        "added-line.txt",
        "deleted-line.txt",
        "no-final-newline.txt",
        "gains-final-newline.txt",
        "crlf.txt",
        "new-name.txt",
        "many-hunks.txt",
        "deleted.txt",
      ]) {
        const file = entry(ctx, path);
        if (file.diff === null || !("newContent" in file.diff))
          throw new Error(`${path}: no content`);
        expect(file.diff, path).not.toHaveProperty("oldContent");
        const sides = Result.getOrThrow(fileContents(file.status, file.diff));
        expect(Buffer.from(sides.old ?? ""), path).toEqual(show(`${base}:${file.oldPath ?? path}`));
        if (file.status === "D") expect(sides.new).toBeNull();
        else expect(Buffer.from(sides.new ?? ""), path).toEqual(show(`${pin}:${path}`));
      }
      expect(entry(ctx, "new-name.txt")).toMatchObject({ status: "R", oldPath: "old-name.txt" });
      expect(Result.getOrThrow(fileContents("A", entry(ctx, "added.txt").diff!)).old).toBeNull();
    }),
  );

  it("refuses hunks that do not fit the content instead of writing a third file", () => {
    const unified = "@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n";
    expect(Result.getOrThrow(applyPatch("one\nTWO\nthree\n", unified, "reverse"))).toBe(
      "one\ntwo\nthree\n",
    );
    expect(Result.getOrThrow(applyPatch("one\ntwo\nthree\n", unified, "forward"))).toBe(
      "one\nTWO\nthree\n",
    );
    for (const content of ["one\nTWO\nthird\n", "one\n", ""]) {
      expect(applyPatch(content, unified, "reverse")).toMatchObject({
        failure: { _tag: "PatchMismatch" },
      });
    }
    expect(applyPatch("one\n", "@@ -1,999999999 +1,1 @@\n one\n", "reverse")).toMatchObject({
      failure: { _tag: "PatchMismatch" },
    });
  });

  it.effect("keeps a generated file's hunks and blob ids, and none of its content", () =>
    Effect.gen(function* () {
      const ctx = yield* resolve();
      const generated = entry(ctx, "gen/openapi.json");
      expect(Buffer.byteLength(show(`${pin}:gen/openapi.json`))).toBeGreaterThan(7_000_000);
      expect(generated.diff).toEqual({
        unified:
          '@@ -1,4 +1,4 @@\n-{"openapi": "3.0.0", "paths": [\n+{"openapi": "3.1.0", "paths": [\n   {"route": "/api/v1/resources/0", "operation": "list-0"},\n   {"route": "/api/v1/resources/1", "operation": "list-1"},\n   {"route": "/api/v1/resources/2", "operation": "list-2"},\n',
        contentOmitted: "generated",
        oldBlob: revParse(`${base}:gen/openapi.json`),
        newBlob: revParse(`${pin}:gen/openapi.json`),
      });
      expect(Buffer.byteLength(JSON.stringify(generated))).toBeLessThan(1_000);
      /* `blob(path)` and the i18n count still read it from git at compile time. */
      expect(Option.getOrThrow(ctx.blob("gen/openapi.json"))).toHaveLength(110_003);
      expect(Option.getOrThrow(ctx.changedContent("gen/openapi.json")).old).toBe(openapi("3.0.0"));
    }),
  );

  it.effect("keeps only the hunks of a file over the size limit, unless the limit moves", () =>
    Effect.gen(function* () {
      const large = entry(yield* resolve(), "big.txt");
      expect(large.diff).toMatchObject({ contentOmitted: "large" });

      for (const limit of [Option.none(), Option.some(2 * 1024 * 1024)]) {
        const kept = entry(yield* resolve({ _tag: "Full", limit }), "big.txt");
        expect(kept.diff).toEqual({ unified: expect.any(String), newContent: PIN["big.txt"] });
      }
    }),
  );

  it.effect("leaves every file's content out on request; added and deleted files stay whole", () =>
    Effect.gen(function* () {
      const ctx = yield* resolve({ _tag: "None" });
      for (const file of ctx.files) {
        expect(file.diff, file.path).toMatchObject({
          contentOmitted: file.path === "gen/openapi.json" ? "generated" : "referenced",
        });
      }
      /* An added or deleted file's hunks hold all of it. */
      expect(fileContents("A", entry(ctx, "added.txt").diff!)).toEqual(
        Result.succeed({ old: null, new: "new\nfile\n" }),
      );
      expect(fileContents("D", entry(ctx, "deleted.txt").diff!)).toEqual(
        Result.succeed({ old: "gone\nfor good\n", new: null }),
      );
      expect(fileContents("M", entry(ctx, "crlf.txt").diff!)).toMatchObject({
        failure: { _tag: "ContentNotInPayload", reason: "referenced" },
      });
    }),
  );
});
