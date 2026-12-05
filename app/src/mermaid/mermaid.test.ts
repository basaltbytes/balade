// @vitest-environment jsdom

/* Real pele over an adversarial diagram source. Pele lays a diagram out from
   its own text measurements and returns a string, so nothing here stands in
   for it. */

import { describe, expect, it } from "vitest";
import { DEFAULT_DIAGRAM_FONT, lazyMermaidRenderer, sanitizeDiagramSvg } from "./mermaid";

const render = (id: string, source: string): Promise<string> =>
  lazyMermaidRenderer.render(id, source, DEFAULT_DIAGRAM_FONT);

const hasAnchor = (markup: string): boolean => /<a[\s>]/i.test(markup);

describe("pele over an untrusted diagram source", () => {
  it("keeps markers and accessible labels inside their own diagram namespace", () => {
    const markup =
      '<svg id="diagram" aria-labelledby="title" aria-describedby="host-secret"><title id="title">Review</title><defs><marker id="arrow" /></defs><path marker-end="url(#arrow)" fill="url(#host-secret)" /><use href="#host-secret" /></svg>';
    const container = document.createElement("div");
    container.innerHTML =
      sanitizeDiagramSvg(markup, "first") + sanitizeDiagramSvg(markup, "second");
    const ids = [...container.querySelectorAll("[id]")].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const svg of container.querySelectorAll("svg")) {
      expect(svg.getAttribute("aria-labelledby")).toBe(svg.querySelector("title")?.id);
      expect(svg.getAttribute("aria-describedby")).toBe("");
      expect(svg.querySelector("path")?.getAttribute("marker-end")).toBe(
        `url(#${svg.querySelector("marker")?.id})`,
      );
      expect(svg.querySelector("path")?.getAttribute("fill")).toBe("none");
      expect(svg.querySelector("use")?.hasAttribute("href")).toBe(false);
    }
  });

  it("keeps a script out of a label and a link out of the injected markup", async () => {
    const svg = await render(
      "test-strict",
      [
        "graph TD",
        '  a["<script>globalThis.pwned = true;</script>"] --> b',
        '  click a href "https://evil.example/"',
        "  click b call pwned()",
      ].join("\n"),
    );

    for (const markup of [svg, sanitizeDiagramSvg(svg, "test-scoped")]) {
      expect(hasAnchor(markup)).toBe(false);
      expect(markup).not.toContain("evil.example");
      expect(markup).not.toMatch(/<script/i);
      expect(markup).not.toMatch(/\son[a-z]+=/i);
    }
  });

  it("ignores a directive that asks for a loose security level or HTML labels", async () => {
    const svg = await render(
      "test-directive",
      [
        '%%{init: {"securityLevel": "loose", "htmlLabels": true, "flowchart": {"htmlLabels": true}}}%%',
        "graph TD",
        '  a["<script>globalThis.pwned = true;</script>label"] --> b',
        '  click a href "javascript:globalThis.pwned = true"',
      ].join("\n"),
    );

    expect(svg).not.toContain("javascript:");
    expect(svg).not.toMatch(/<script/i);
    expect(svg).not.toMatch(/foreignObject/i);
    expect(svg).toMatch(/<tspan[^>]*>[^<]*label<\/tspan>/);
  });

  /* Each of these either draws without the resource or fails to parse, which
     the widget shows as the source; none may put a loadable URL in the markup. */
  it.each([
    'graph TD\n a@{ img: "https://evil.example/pixel" }',
    'graph TD\n a@{ img: "/pixel", label: "L" }',
    "graph TD\n a[\"<img src='https://evil.example/pixel'>\"]",
    "graph TD\n a[bad]\n style a fill:url(https://evil.example/pixel)",
    "graph TD\n a[bad]\n style a fill:u/*comment*/rl(/pixel)",
    'stateDiagram-v2\n state a <<choice>>\n a --> b: <img src="/pixel">',
    "sequenceDiagram\n Alice->>John: hi\n link Alice: Dash @ https://evil.example/d",
  ])("draws no image, link or CSS resource for: %s", async (source) => {
    const svg = await render("test-resource", source).catch(() => "");

    expect(svg).not.toMatch(/<image|<img|<a[\s>]|<foreignObject/i);
    expect(svg).not.toMatch(/url\(|evil\.example|\/pixel/i);
  });

  it("draws line breaks, entities and state stereotypes as text", async () => {
    const flow = await render("test-text", "graph TD\n a[Read<br/>twice &amp; again] --> b");
    expect(flow).toMatch(/<tspan[^>]*>Read<\/tspan>/);
    expect(flow).toContain("twice &amp; again");

    const state = await render(
      "test-state",
      "stateDiagram-v2\n state verdict <<choice>>\n state split <<fork>>\n state merge <<join>>\n Review --> verdict",
    );
    expect(state).toContain("Review");
  });
});
