/** The host's file loader for one viewer, and the content a row draws its diff from. */

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { RowContent } from "../data/diff-files";
import { fileContentCache, type FileContentCache } from "../data/file-content";
import type { FileLoader } from "../host";
import { useRenderEffect } from "./render-runtime";

const FileContent = createContext<FileContentCache | null>(null);

/** One cache per viewer: keep `loadFile` stable, or every change starts a new one. */
export function FileContentProvider({
  loadFile,
  children,
}: {
  loadFile: FileLoader | undefined;
  children: ReactNode;
}) {
  const cache = useMemo(
    () => (loadFile === undefined ? null : fileContentCache(loadFile)),
    [loadFile],
  );
  useEffect(() => () => cache?.dispose(), [cache]);
  return <FileContent.Provider value={cache}>{children}</FileContent.Provider>;
}

/**
 * What an open row draws its diff from. A loadable file is loaded when its row
 * first opens and shows its hunks meanwhile; without a loader it falls back.
 */
export function useRowContent(content: RowContent, open: boolean): RowContent {
  const cache = useContext(FileContent);
  const run = useRenderEffect();
  const [loaded, setLoaded] = useState<{ readonly blob: string; readonly content: RowContent }>();
  const request = content._tag === "Loadable" ? content.request : undefined;
  const settled = loaded !== undefined && loaded.blob === request?.blob;

  useEffect(() => {
    if (!open || cache === null || content._tag !== "Loadable" || settled) return;
    const scope = new AbortController();
    run(cache.load(content), (next) => setLoaded({ blob: content.request.blob, content: next }), {
      signal: scope.signal,
    });
    return () => scope.abort();
  }, [open, cache, content, settled, run]);

  if (content._tag !== "Loadable") return content;
  if (cache === null) return content.fallback;
  return settled ? loaded.content : { _tag: "Patch" };
}
