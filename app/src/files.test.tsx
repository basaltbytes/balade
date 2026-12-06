// @vitest-environment jsdom

/* A payload's changed files in the walkthrough's diff browser: a file whose
   content the payload holds can expand the lines around its hunks, its base
   rebuilt from the pin content. A file whose content was left out shows its
   hunks, and either the host loads it or the row says why it cannot expand. */

import { webcrypto } from "node:crypto";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileEntry, Payload } from "./contract";
import { pr96 } from "./fixtures/pr96";
import { WalkthroughView, type FileLoader, type FileRequest } from "./viewer";

const lines = (from: number, to: number, label: string) =>
  Array.from({ length: to - from + 1 }, (_, index) => `${label} ${from + index}`);

/* Thirty lines, the fifteenth changed: context around the hunk stays hidden until expanded. */
const before = lines(1, 30, "const line");
const after = before.map((line, index) => (index === 14 ? "const line fifteen" : line));
const unified = [
  "@@ -12,7 +12,7 @@",
  ...before.slice(11, 14).map((line) => ` ${line}`),
  `-${before[14]}`,
  `+${after[14]}`,
  ...before.slice(15, 18).map((line) => ` ${line}`),
  "",
].join("\n");

const entry = (path: string, diff: NonNullable<FileEntry["diff"]>): FileEntry => ({
  path,
  status: "M",
  additions: 1,
  deletions: 1,
  hash: `sha256:${path}`,
  lang: "typescript",
  diff,
});

const pinText = `${after.join("\n")}\n`;
const blob = "b".repeat(40);
const whole = entry("src/whole.ts", { unified, newContent: pinText });
const leftOut = (path: string, reason: "large" | "referenced") =>
  entry(path, { unified, contentOmitted: reason, oldBlob: "a".repeat(40), newBlob: blob });
const large = leftOut("src/large.ts", "large");

const payloadOf = (...files: FileEntry[]): Payload => ({
  ...pr96,
  format: 2,
  files,
  nav: [],
  sections: [
    {
      id: "files",
      title: "Files",
      hash: "sha256:files",
      blocks: [{ b: "files", paths: files.map((file) => file.path) }],
    },
  ],
  errors: [],
});
const payload = payloadOf(whole, large);

describe("a payload's changed files", () => {
  const jsdomCrypto = globalThis.crypto;
  const canvas = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
    /* The diff view measures text widths and watches rows; jsdom has neither. */
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: () => ({ font: "", measureText: (text: string) => ({ width: text.length * 7 }) }),
    });
    const Observer = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
    /* The viewer sizes itself and tracks the section in view; jsdom lays nothing out. */
    for (const name of ["IntersectionObserver", "ResizeObserver"]) {
      Object.defineProperty(globalThis, name, { configurable: true, value: Observer });
    }
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: jsdomCrypto });
    if (canvas !== undefined)
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", canvas);
    Reflect.deleteProperty(globalThis, "IntersectionObserver");
    Reflect.deleteProperty(globalThis, "ResizeObserver");
    globalThis.IS_REACT_ACT_ENVIRONMENT = undefined;
  });

  /* A loaded file arrives through the renderer's runtime, after the click that opened its row. */
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  const openRow = async (path: string): Promise<HTMLElement> => {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const head = [...container.querySelectorAll<HTMLElement>(".file-head")].find((element) =>
      element.textContent?.includes(name),
    );
    const row = head?.parentElement;
    const toggle = row?.querySelector<HTMLButtonElement>("button[aria-expanded]");
    if (row == null || toggle == null) throw new Error(`no row for ${path}`);
    await act(async () => toggle.click());
    return row;
  };

  const expanders = (row: HTMLElement) =>
    row.querySelectorAll<HTMLButtonElement>('button[title^="Expand"]');

  it("expands the lines around a hunk from the pin content and the rebuilt base", async () => {
    await act(async () => root.render(<WalkthroughView payload={payload} />));
    const row = await openRow(whole.path);

    expect(row.textContent).toContain("const line fifteen");
    expect(row.textContent).not.toContain("const line 2");
    expect(row.textContent).not.toContain("The walkthrough holds only");
    const [expand] = expanders(row);
    if (expand === undefined) throw new Error("no expand control");
    await act(async () => expand.click());
    expect(row.textContent).toContain("const line 2");
  });

  it("shows the hunks of a file whose content was left out, and says why it cannot expand", async () => {
    await act(async () => root.render(<WalkthroughView payload={payload} />));
    const row = await openRow(large.path);

    expect(row.textContent).toContain("const line fifteen");
    expect(row.textContent).toContain("const line 12");
    expect(expanders(row)).toHaveLength(0);
    expect(row.textContent).toContain(
      "Large file: the walkthrough holds only its changed lines, so the lines around them cannot be expanded.",
    );
  });

  describe("without their content", () => {
    const referenced = [
      leftOut("src/a.ts", "referenced"),
      leftOut("src/copy-of-a.ts", "referenced"),
    ];

    it("shows the hunks and says the walkthrough holds only them, without a loader", async () => {
      await act(async () => root.render(<WalkthroughView payload={payloadOf(...referenced)} />));
      const row = await openRow("src/a.ts");

      expect(row.textContent).toContain("const line fifteen");
      expect(expanders(row)).toHaveLength(0);
      expect(row.textContent).toContain(
        "The walkthrough holds only this file's changed lines, so the lines around them cannot be expanded.",
      );
    });

    it("loads each blob once from the host and expands the lines around the hunks", async () => {
      const requests: FileRequest[] = [];
      const loadFile: FileLoader = (request) => {
        requests.push(request);
        return Promise.resolve(pinText);
      };
      await act(async () =>
        root.render(<WalkthroughView payload={payloadOf(...referenced)} host={{ loadFile }} />),
      );
      expect(requests).toEqual([]);

      const row = await openRow("src/a.ts");
      await settle();
      expect(requests).toEqual([{ path: "src/a.ts", commit: pr96.commit, blob }]);
      expect(row.textContent).not.toContain("The walkthrough holds only");
      const [expand] = expanders(row);
      if (expand === undefined) throw new Error("no expand control");
      await act(async () => expand.click());
      expect(row.textContent).toContain("const line 2");

      /* Another file with the same blob, and the same row opened again, ask nothing more. */
      const copy = await openRow("src/copy-of-a.ts");
      await settle();
      expect(expanders(copy).length).toBeGreaterThan(0);
      await openRow("src/a.ts");
      await openRow("src/a.ts");
      await settle();
      expect(requests).toHaveLength(1);
    });

    it("says why when the host cannot load the file, or loads one its hunks do not fit", async () => {
      const unavailable =
        "The whole file could not be loaded, so the lines around the changes cannot be expanded.";
      for (const loadFile of [
        vi.fn<FileLoader>(() => Promise.reject(new Error("offline"))),
        vi.fn<FileLoader>(() => Promise.resolve("another file\n")),
      ]) {
        await act(async () =>
          root.render(<WalkthroughView payload={payloadOf(large)} host={{ loadFile }} />),
        );
        const row = await openRow(large.path);
        await settle();

        expect(loadFile).toHaveBeenCalledOnce();
        expect(row.textContent).toContain("const line fifteen");
        expect(expanders(row)).toHaveLength(0);
        expect(row.textContent).toContain(unavailable);
        await act(async () => root.unmount());
        root = createRoot(container);
      }
    });
  });
});
