/* Whole files a host loads for rows whose diff carries only hunks. One request
   per blob for the lifetime of a viewer: rows that share a blob, and a row
   opened twice, share the answer. */

import { Effect, Predicate, Result } from "effect";
import { contentsFromPin } from "../../../src/contract/content";
import type { FileLoader, FileRequest } from "../host";
import type { RowContent } from "./diff-files";
import { HostOperationFailed } from "./host";

export interface FileContentCache {
  /** The row's whole content from the file at the pin, or why it has only its hunks. */
  readonly load: (content: Extract<RowContent, { _tag: "Loadable" }>) => Effect.Effect<RowContent>;
  readonly dispose: () => void;
}

const UNAVAILABLE: RowContent = { _tag: "LeftOut", reason: "unavailable" };

export function fileContentCache(loadFile: FileLoader): FileContentCache {
  /* Aborted only when the viewer unmounts: a closing row must not cancel a load another row awaits. */
  const lifetime = new AbortController();
  const answers = new Map<string, Promise<string>>();
  const text = (request: FileRequest): Promise<string> => {
    const cached = answers.get(request.blob);
    if (cached !== undefined) return cached;
    const pending = loadFile(request, lifetime.signal);
    answers.set(request.blob, pending);
    /* A failed answer is forgotten, so opening the row again asks again. */
    pending.catch(() => answers.delete(request.blob));
    return pending;
  };
  return {
    load: (content) =>
      Effect.tryPromise({
        try: () => text(content.request),
        catch: (cause) => new HostOperationFailed({ cause }),
      }).pipe(
        Effect.tapError((error) =>
          Effect.logWarning("balade: host file load failed", { error: error._tag }),
        ),
        Effect.match({
          onFailure: () => UNAVAILABLE,
          /* The only check the text gets: the hunks must apply to it. */
          onSuccess: (pin) =>
            Predicate.isString(pin)
              ? Result.match(contentsFromPin(content.status, content.unified, pin), {
                  onSuccess: (sides): RowContent => ({ _tag: "Whole", ...sides }),
                  onFailure: () => UNAVAILABLE,
                })
              : UNAVAILABLE,
        }),
      ),
    dispose: () => lifetime.abort(),
  };
}
