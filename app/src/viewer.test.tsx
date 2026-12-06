// @vitest-environment jsdom

/* The parts a host composes in its own layout, the classes it passes them, and
   the default layout that is built from the same parts. */

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Payload, ReviewState } from "./contract";
import { pr96 } from "./fixtures/pr96";
import { mergeClasses } from "./ui/class-names";
import { Diff, Walkthrough, WalkthroughView, type WalkthroughHost } from "./viewer";

/* Section bodies belong to the block renderers and icon paths to Octicons,
   which the layout parts do not touch; dropping them keeps the snapshot about
   the page around them. Class lists are compared token by token, so the
   whitespace between tokens is not part of the DOM. */
function layoutOf(html: string, selector?: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll(".section-body, svg")) {
    element.replaceChildren();
  }
  for (const element of template.content.querySelectorAll("[class]")) {
    const tokens = (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
    if (tokens.length === 0) element.removeAttribute("class");
    else element.setAttribute("class", tokens.join(" "));
  }
  const scope = selector === undefined ? template : template.content.querySelector(selector);
  return (scope?.innerHTML ?? "").replaceAll("><", ">\n<");
}

const { pr: _pr, ...document96 } = pr96;
const withoutPullRequest: Payload = document96;

describe("the default layout", () => {
  it("renders the same DOM as before the parts were split", async () => {
    await expect(
      layoutOf(renderToString(<WalkthroughView payload={{ ...pr96, headDistance: 2 }} />)),
    ).toMatchFileSnapshot("__snapshots__/walkthrough-view.html");
    await expect(
      layoutOf(renderToString(<WalkthroughView payload={withoutPullRequest} />), "main"),
    ).toMatchFileSnapshot("__snapshots__/walkthrough-view-document.html");
  });
});

const payload: Payload = { ...pr96, nav: [], sections: pr96.sections.slice(0, 2), errors: [] };
const [overview] = payload.sections;
if (overview === undefined) throw new Error("the fixture has no section");

const reviewed: ReviewState = {
  version: 1,
  walkthrough: payload.sourcePath,
  pr: pr96.pr.number,
  stamp: payload.commit,
  sections: { [overview.id]: { hash: overview.hash, at: "2026-01-01T09:00:00.000Z" } },
  files: {},
};

const host: WalkthroughHost = {
  reviewState: { load: async () => reviewed, save: async () => undefined },
  clarifications: {
    status: async () => ({ status: "ready" }),
    load: async () => null,
    ask: () => Promise.reject(new Error("no questions in this test")),
  },
};

describe("parts in a host layout", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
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
    Reflect.deleteProperty(globalThis, "IntersectionObserver");
    Reflect.deleteProperty(globalThis, "ResizeObserver");
    globalThis.IS_REACT_ACT_ENVIRONMENT = undefined;
  });

  const mount = async (node: ReactNode): Promise<void> => {
    await act(async () => root.render(node));
  };

  const element = (selector: string): Element => {
    const found = container.querySelector(selector);
    if (found === null) throw new Error(`nothing matches ${selector}`);
    return found;
  };

  const classesOf = (selector: string): string[] => [...element(selector).classList];

  it("leaves the title to the host and keeps the stale banner and the review marks", async () => {
    await mount(
      <Walkthrough.Root payload={payload} host={host} headDistance={2}>
        <Walkthrough.Stats />
        <Walkthrough.Banners />
        <Walkthrough.Sections />
        <Walkthrough.Nav />
      </Walkthrough.Root>,
    );

    expect(container.querySelector("h1")).toBeNull();
    expect(container.querySelector("header")).toBeNull();
    expect(container.textContent).not.toContain(payload.title);
    expect(container.textContent).not.toContain("wants to merge");
    expect(container.textContent).toContain(pr96.commit.slice(0, 10));
    expect(container.textContent).toContain("head moved by 2 commits");
    await vi.waitFor(() =>
      expect(element(`[data-balade-section="${overview.id}"]`).classList).toContain(
        "reviewed-section",
      ),
    );
    expect(element("nav").textContent).toContain("1/2 sections reviewed");
  });

  it("hides the banners' element while no banner shows", async () => {
    await mount(
      <Walkthrough.Root payload={payload} headDistance={0}>
        <Walkthrough.Banners className="mb-6" />
      </Walkthrough.Root>,
    );
    const banners = element(".balade-viewer > :not(.balade-overlay-viewport)");
    expect(banners.childElementCount).toBe(0);
    expect([...banners.classList]).toEqual(["empty:hidden", "mb-6"]);
  });

  it("keeps a section's icon and title together however long the title", async () => {
    const long = "A section title long enough to wrap onto a second line in a narrow column";
    const [, second] = payload.sections;
    if (second === undefined) throw new Error("the fixture has one section");
    await mount(
      <Walkthrough.Root payload={{ ...payload, sections: [overview, { ...second, title: long }] }}>
        <Walkthrough.Sections />
      </Walkthrough.Root>,
    );
    const heads = [...container.querySelectorAll(".section-head")];
    expect(heads).toHaveLength(2);
    for (const head of heads) {
      const title = head.querySelector("h2");
      const group = title?.parentElement;
      expect(group?.parentElement).toBe(head);
      expect([...(group?.children ?? [])].map((child) => child.tagName.toLowerCase())).toEqual([
        "svg",
        "h2",
      ]);
      expect([...(group?.classList ?? [])]).toEqual(
        expect.arrayContaining(["flex", "items-baseline", "min-w-0"]),
      );
      expect(group?.classList).not.toContain("flex-wrap");
      expect(title?.classList).toContain("min-w-0");
    }
    expect(heads[1]?.querySelector("h2")?.textContent).toBe(long);
  });

  /* Each part, the selector of the element that receives `className`, a host
     class, the default it replaces and the defaults it keeps. */
  const cases: ReadonlyArray<[string, ReactNode, string, string, string, string[]]> = [
    ["Header", <Walkthrough.Header className="mb-4" />, "header", "mb-4", "mb-10", []],
    ["Title", <Walkthrough.Title className="mb-0" />, "div:has(> h1)", "mb-0", "mb-2", ["flex"]],
    [
      "PullRequest",
      <Walkthrough.PullRequest className="text-sm" />,
      "div:has(> span > b)",
      "text-sm",
      "text-[13px]",
      ["text-muted-foreground"],
    ],
    [
      "Stats",
      <Walkthrough.Stats className="mt-0" />,
      ".balade-viewer > :not(.balade-overlay-viewport)",
      "mt-0",
      "mt-3",
      ["flex", "text-[12.5px]"],
    ],
    [
      "Banners",
      <Walkthrough.Banners className="empty:block" />,
      ".balade-viewer > :not(.balade-overlay-viewport)",
      "empty:block",
      "empty:hidden",
      [],
    ],
    [
      "Nav",
      <Walkthrough.Nav className="text-sm" />,
      "nav",
      /* Tailwind's text-sm also sets the line height, so leading-tight goes too. */
      "text-sm",
      "text-[13px]",
      [],
    ],
    [
      "SheetNav",
      <Walkthrough.SheetNav className="bg-card" />,
      "[data-section-bar]",
      "bg-card",
      "bg-background",
      ["border-border", "@min-[768px]:hidden"],
    ],
    [
      "Sections",
      <Walkthrough.Sections className="mt-0" />,
      ".sections-rail",
      "mt-0",
      "mt-10",
      ["sections-rail"],
    ],
    ["Footer", <Walkthrough.Footer className="pt-0" />, "footer", "pt-0", "pt-4", ["border-t"]],
    [
      "Clarifications",
      <Walkthrough.Clarifications className="static" />,
      "[data-qa-panel]",
      "static",
      "relative",
      [],
    ],
  ];

  it.each(cases)(
    "merges className into %s",
    async (_name, part, selector, added, replaced, kept) => {
      await mount(
        <Walkthrough.Root payload={payload} host={host}>
          {part}
        </Walkthrough.Root>,
      );
      await vi.waitFor(() => element(selector));
      const classes = classesOf(selector);
      expect(classes).toContain(added);
      expect(classes).not.toContain(replaced);
      for (const name of kept) expect(classes).toContain(name);
    },
  );

  it("merges className into the root of Root, WalkthroughView and Diff", async () => {
    await mount(
      <>
        <Walkthrough.Root payload={payload} className="host-root text-sm">
          <Walkthrough.Title />
        </Walkthrough.Root>
        <Diff files={[]} className="host-diff" />
      </>,
    );
    expect(classesOf(".host-root")).toEqual(["balade-viewer", "host-root", "text-sm"]);
    expect(classesOf(".host-diff")).toEqual(["balade-viewer", "host-diff"]);
  });

  it("merges classNames into the default layout's row and columns", async () => {
    await mount(
      <WalkthroughView
        payload={payload}
        className="host-view"
        classNames={{ layout: "px-0 flex-row-reverse", aside: "w-[300px]", main: "max-w-none" }}
      />,
    );
    expect(classesOf(".host-view")).toContain("balade-viewer");
    const layout = classesOf(".flex-row-reverse");
    expect(layout).toContain("px-0");
    expect(layout).not.toContain("px-4");
    expect(layout).toContain("@min-[640px]:px-6");
    const aside = classesOf("aside");
    expect(aside).toContain("w-[300px]");
    expect(aside).not.toContain("w-[268px]");
    const main = classesOf("main");
    expect(main).toContain("max-w-none");
    expect(main).not.toContain("max-w-[960px]");
  });
});

describe("class merging", () => {
  it("reads the theme's reading sizes as font sizes", () => {
    expect(mergeClasses("text-page font-semibold", "text-red-500")).toBe(
      "text-page font-semibold text-red-500",
    );
    expect(mergeClasses("text-page font-semibold", "text-[13px]")).toBe(
      "font-semibold text-[13px]",
    );
  });
});
