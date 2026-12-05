/* A ```mermaid fence is PR-authored diagram source. Pele draws it as SVG markup
   the app injects, which makes this module a trust boundary. The conditions that
   hold the sink safe are recorded in docs/threat-model.md, "the diagram's SVG
   output"; this file is where they are set. Pele is loaded lazily, and only the
   diagram types a payload uses, so the served app pays for neither without a
   diagram. */

import { Effect, Schema } from "effect";
import type { RenderOptions } from "pele/lazy";

/**
 * The only options the app gives pele; the diagram source supplies none.
 *
 * `links: false` and `images: false` keep every `click … href`, link and image
 * a diagram declares out of the markup, so a walkthrough still cannot express a
 * link and no PR-derived URL is fetched. No `icons` or `math` resolver is
 * given: pele does not filter what those return.
 */
export const DIAGRAM_OPTIONS = {
  links: false,
  images: false,
} satisfies RenderOptions;

export class MermaidRenderFailed extends Schema.TaggedError<MermaidRenderFailed>()(
  "MermaidRenderFailed",
  { cause: Schema.Defect() },
) {}

/** The label font, measured before layout. */
export interface DiagramFont {
  readonly fontFamily: string;
}

/** Pele's own default, for a page that resolves no font. */
export const DEFAULT_DIAGRAM_FONT: DiagramFont = { fontFamily: "sans-serif" };

/** The seam: a fake renderer stands in for pele without touching the module graph. */
export interface MermaidRenderer {
  readonly render: (id: string, source: string, font: DiagramFont) => Promise<string>;
}

/** The production renderer: pele arrives as its own chunk on first use. */
export const lazyMermaidRenderer: MermaidRenderer = {
  render: async (id, source, { fontFamily }) => {
    const { renderAsync } = await import("pele/lazy");
    const drawn = await renderAsync(source, { ...DIAGRAM_OPTIONS, idPrefix: id, fontFamily });
    return drawn.svg;
  },
};

/* `target` and `ping` carry no URL of their own but only make sense on a link. */
const URL_ATTRIBUTES = new Set([
  "href",
  "xlink:href",
  "src",
  "xlink:show",
  "target",
  "ping",
  "formaction",
]);

/**
 * The sink's own guard, applied to whatever the renderer returned.
 *
 * Pele escapes labels and, with links and images off, emits neither anchors nor
 * images; this pass holds the same rules on the markup itself, whichever
 * renderer produced it. Anchors are unwrapped — an SVG `<a>` positions nothing, so
 * its children draw the same either way — every off-document URL attribute and
 * event handler is dropped, and scripts go with them. `DOMParser` builds an
 * inert document: nothing in the markup runs or loads while it is inspected.
 */
export function sanitizeDiagramSvg(markup: string, namespace: string): string {
  const { body } = new DOMParser().parseFromString(markup, "text/html");
  for (const script of body.querySelectorAll(
    "script, foreignObject, image, img, iframe, object, embed, video, audio, source, animate, set",
  ))
    script.remove();
  for (const anchor of body.querySelectorAll("a")) anchor.replaceWith(...anchor.childNodes);
  const ids = new Map(
    [...body.querySelectorAll("[id]")].map((element, index) => [
      element.id,
      `${namespace}-${index}`,
    ]),
  );
  const rootId = body.querySelector("svg")?.id;
  for (const element of body.querySelectorAll("*")) {
    if (element.id) element.id = ids.get(element.id) ?? element.id;
    for (const name of element.getAttributeNames()) {
      const lowered = name.toLowerCase();
      const value = element.getAttribute(name) ?? "";
      if (lowered.startsWith("on")) {
        element.removeAttribute(name);
        continue;
      }
      if (URL_ATTRIBUTES.has(lowered)) {
        const linked = value.startsWith("#") ? ids.get(value.slice(1)) : undefined;
        if (linked === undefined) element.removeAttribute(name);
        else element.setAttribute(name, `#${linked}`);
        continue;
      }
      if (name === "aria-labelledby" || name === "aria-describedby") {
        element.setAttribute(
          name,
          value
            .split(/\s+/)
            .flatMap((id) => ids.get(id) ?? [])
            .join(" "),
        );
        continue;
      }
      element.setAttribute(name, localUrls(value, ids));
    }
    if (element.tagName.toLowerCase() === "style") {
      let css = localUrls(element.textContent ?? "", ids);
      if (rootId) css = css.replaceAll(`#${rootId}`, `#${ids.get(rootId)}`);
      element.textContent = css;
    }
  }
  return body.innerHTML;
}

function localUrls(value: string, ids: ReadonlyMap<string, string>): string {
  return value.replace(/url\(\s*["']?([^)'"\s]*)["']?\s*\)/gi, (_match, reference: string) => {
    const target = reference.startsWith("#") ? ids.get(reference.slice(1)) : undefined;
    return target === undefined ? "none" : `url(#${target})`;
  });
}

/** Injectable SVG for `source`, or a typed failure the caller turns into the source view. */
export const renderDiagram = Effect.fn("Mermaid.renderDiagram")(
  (renderer: MermaidRenderer, id: string, source: string, font: DiagramFont) =>
    Effect.tryPromise({
      try: () => renderer.render(id, source, font),
      catch: (cause) => new MermaidRenderFailed({ cause }),
    }).pipe(Effect.map((svg) => sanitizeDiagramSvg(svg, id))),
);

export const logMermaidFailure = (error: MermaidRenderFailed): Effect.Effect<void> =>
  Effect.logWarning("balade: a mermaid diagram could not be rendered; showing its source.", error);
