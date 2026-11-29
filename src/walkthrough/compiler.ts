/**
 * Document to payload. The compiler is a pure function of the parsed document
 * and the resolved PR context, so a server can call it once per request.
 *
 * Both modes share this one pass: `check` reads `diagnostics`, `open`
 * reads `payload.errors` — unresolvable references become error cards and the
 * payload still builds.
 */

import type { Node } from "@markdoc/markdoc";
import { Option, Predicate } from "effect";
import type {
  Lang,
  Block,
  CheckDiagnostic,
  ErrorCard,
  FileEntry,
  FileStatus,
  NavNode,
  Payload,
  PullRequest,
  RangeEcho,
  Section,
} from "../contract/types.js";
import type { ResolveContext } from "../contract/context.js";
import { sha256 } from "../contract/hash.js";
import { PAYLOAD_FORMAT, langOfMeta } from "../contract/schema.js";
import { fileName } from "../contract/paths.js";
import { frontmatterLine } from "./frontmatter.js";
import { SECTION_ID } from "./tags.js";
import { attrStrings, compileBlocks, lineOf, short, type CompileEnv } from "./blocks.js";
import type { ValidDocument } from "./document.js";

type SectionFacets = {
  icon?: string;
  badge?: NonNullable<Section["badge"]>;
  file?: string;
  related?: readonly string[];
};
type NavFacets = { icon?: string };
type PayloadFacets = { preset?: string; pr?: PullRequest };

export interface CompileInput {
  doc: ValidDocument;
  ctx: ResolveContext;
  /** Repo-relative path of the walkthrough file. */
  sourcePath: string;
  /** `--lang` override; otherwise `meta.lang`, otherwise `en`. */
  lang?: Lang;
}

export interface CompileResult {
  payload: Payload;
  diagnostics: CheckDiagnostic[];
  ranges: RangeEcho[];
}

/** Files whose stamped blobs the pure compiler may inspect. */
export function referencedFiles(doc: ValidDocument): string[] {
  const paths = new Set<string>();
  const walk = (nodes: readonly Node[]): void => {
    for (const node of nodes) {
      if (node.type === "tag" && (node.tag === "section" || node.tag === "code")) {
        const path = node.attributes["file"];
        if (Predicate.isString(path) && path !== "") paths.add(path);
      }
      walk(node.children);
    }
  };
  walk(doc.ast.children);
  return [...paths].sort();
}

export function compileDocument(input: CompileInput): CompileResult {
  const { doc, ctx, sourcePath } = input;
  const frontmatter = doc.frontmatter;

  const diagnostics: CheckDiagnostic[] = [];
  const ranges: RangeEcho[] = [];
  const errors: ErrorCard[] = [];
  const referenced = new Set<string>();
  const sourceLines = doc.source.split("\n");

  const files = new Map<string, FileEntry>();
  for (const entry of ctx.files) files.set(entry.path, { ...entry });

  const env: CompileEnv = {
    file: sourcePath,
    ctx,
    preset: doc.preset,
    fileEntry: (path) => files.get(path),
    report: (diagnostic) => diagnostics.push(diagnostic),
    echo: (range) => ranges.push(range),
    card: (error) => errors.push(error),
    markReferenced: (path) => referenced.add(path),
    fileRef: (path, sectionId) => {
      const entry = files.get(path);
      if (entry !== undefined && entry.ref === undefined) {
        files.set(path, { ...entry, ref: sectionId });
      }
    },
    fileWhy: (path, why) => {
      const entry = files.get(path);
      if (entry !== undefined) files.set(path, { ...entry, why });
    },
  };

  const sections: Section[] = [];
  const seen = new Map<string, number>();
  const relatedRefs: { ids: readonly string[]; line: number }[] = [];
  let closingSection: Node | undefined;
  let openingSection: Node | undefined;
  const groupLabels = new Map<string, number>();

  const sectionOf = (node: Node): NavNode | null => {
    const id = String(node.attributes["id"] ?? "");
    const title = String(node.attributes["title"] ?? "");
    const line = lineOf(node);

    if (id === "" || !SECTION_ID.test(id)) return null; /* the schema already reported it */
    const first = seen.get(id);
    if (first !== undefined) {
      diagnostics.push({
        code: "section-id-duplicate",
        level: "error",
        file: sourcePath,
        line,
        message: `The section id \`${id}\` is already used on line ${first}.`,
        hint: "Section ids identify the review state; give this one a unique kebab-case id.",
      });
    }
    seen.set(id, line);
    const duplicate = first !== undefined;

    /* A duplicate still reports — one pass — but it leaves no error card: no
       rendered section would own one, and the app keys cards by section id. */
    const sectionEnv: CompileEnv = duplicate ? { ...env, card: () => {} } : env;

    const filePath = optionalString(node, "file");
    let status: FileStatus = "M";
    if (filePath !== undefined) {
      env.markReferenced(filePath);
      env.fileRef(filePath, id);
      const entry = files.get(filePath);
      if (entry !== undefined) {
        status = entry.status;
      } else if (Option.isNone(ctx.blob(filePath))) {
        diagnostics.push({
          code: "file-unresolvable",
          level: "error",
          file: sourcePath,
          line,
          message: `The section file \`${filePath}\` does not exist at ${short(ctx.pin)}.`,
          hint: "Use a path relative to the repository root, as git reports it.",
        });
        sectionEnv.card({
          code: "file-unresolvable",
          message: `\`${filePath}\` does not exist at ${short(ctx.pin)}.`,
          reference: filePath,
          sectionId: id,
          line,
        });
      } else {
        diagnostics.push({
          code: "file-not-in-pr",
          level: "warning",
          file: sourcePath,
          line,
          message: `The section file \`${filePath}\` is not part of this PR.`,
          hint: "A file section is for a changed file; use a plain section for context files.",
        });
      }
    }

    const blocks: Block[] = compileBlocks(node.children, sectionEnv, id);
    const start = node.lines[0] ?? 0;
    const end = node.lines[node.lines.length - 1] ?? start;
    const icon = optionalString(node, "icon");
    const badge = optionalString(node, "badge");
    const badgeTone = optionalString(node, "badgeTone");
    const related = attrStrings(node, "related");
    /* `related` may point forward; every id is checked after the full walk. */
    if (related.length > 0) relatedRefs.push({ ids: related, line });

    if (duplicate) return null;

    const facets: SectionFacets = {};
    if (icon !== undefined) facets.icon = icon;
    if (badge !== undefined) {
      facets.badge = { label: badge, tone: toneOf(badgeTone, status, filePath !== undefined) };
    }
    if (filePath !== undefined) facets.file = filePath;
    if (related.length > 0) facets.related = related;
    sections.push({
      id,
      title,
      hash: sha256(sourceLines.slice(start, end + 1).join("\n")),
      blocks,
      ...facets,
    });

    const label =
      optionalString(node, "nav") ?? (filePath !== undefined ? fileName(filePath) : title);
    if (filePath !== undefined) return { kind: "file", label, ref: id, status };
    const navFacets: NavFacets = {};
    if (icon !== undefined) navFacets.icon = icon;
    return { kind: "section", label, ref: id, ...navFacets };
  };

  const walk = (nodes: readonly Node[]): NavNode[] => {
    const nav: NavNode[] = [];
    for (const node of nodes) {
      if (node.type === "tag" && node.tag === "group") {
        const label = String(node.attributes["label"] ?? "");
        const first = groupLabels.get(label);
        if (first === undefined) {
          groupLabels.set(label, lineOf(node));
        } else {
          diagnostics.push({
            code: "group-label-duplicate",
            level: "error",
            file: sourcePath,
            line: lineOf(node),
            message: `The group label \`${label}\` is already used on line ${first}.`,
            hint: "Each group is one subject: move these sections into the existing group, or rename this label.",
          });
        }
        nav.push({
          kind: "group",
          label,
          children: walk(node.children),
        });
        continue;
      }
      if (node.type === "tag" && node.tag === "section") {
        openingSection ??= node;
        closingSection = node;
        const entry = sectionOf(node);
        if (entry !== null) nav.push(entry);
        continue;
      }
      if (node.type === "tag") {
        diagnostics.push({
          code: "tag-outside-section",
          level: "error",
          file: sourcePath,
          line: lineOf(node),
          message: `The tag \`${node.tag ?? ""}\` is outside a section.`,
          hint: "Only sections and groups are allowed at the top level; move the tag inside a `section`.",
        });
        continue;
      }
      if (hasContent(node)) {
        diagnostics.push({
          code: "content-outside-section",
          level: "warning",
          file: sourcePath,
          line: lineOf(node),
          message: "Text outside a section is ignored.",
          hint: "Move it into a `section`; only sections and groups are allowed at the top level.",
        });
      }
    }
    return nav;
  };

  const nav = walk(doc.ast.children);

  /* The opening overview and the closing full diff are review structure: they
     frame a pull request. A document walkthrough orders its sections freely
     and has no diff for a `files` block to list. */
  if (Option.isSome(ctx.pr)) {
    if (
      closingSection === undefined ||
      !closingSection.children.some(
        (node) =>
          node.type === "tag" && node.tag === "files" && Object.keys(node.attributes).length === 0,
      )
    ) {
      diagnostics.push({
        code: "closing-files-missing",
        level: "error",
        file: sourcePath,
        line: closingSection === undefined ? 1 : lineOf(closingSection),
        message: "The last section must contain a bare `{% files /%}` block.",
        hint: "End the walkthrough with an unfiltered full-PR diff block that has no attributes.",
      });
    }

    if (
      openingSection !== undefined &&
      String(openingSection.attributes["id"] ?? "") !== "overview"
    ) {
      diagnostics.push({
        code: "overview-section-missing",
        level: "error",
        file: sourcePath,
        line: lineOf(openingSection),
        message: 'The first section must be the overview, with `id="overview"`.',
        hint: "The first section introduces the change to the reviewer.",
      });
    }

    const firstNav = nav[0];
    if (
      openingSection !== undefined &&
      String(openingSection.attributes["id"] ?? "") === "overview" &&
      !(
        firstNav !== undefined &&
        firstNav.kind === "group" &&
        firstNav.children.length === 1 &&
        firstNav.children[0]?.kind !== "group" &&
        firstNav.children[0]?.ref === "overview"
      )
    ) {
      diagnostics.push({
        code: "overview-group-shared",
        level: "error",
        file: sourcePath,
        line: lineOf(openingSection),
        message: "The walkthrough must start with a group containing only the overview section.",
        hint: "Wrap the overview in its own group; the thematic groups come after it.",
      });
    }
  } else {
    for (const node of filesTags(doc.ast.children)) {
      diagnostics.push({
        code: "files-without-pull",
        level: "error",
        file: sourcePath,
        line: lineOf(node),
        message: "A `files` block lists a pull request's diff, and this walkthrough names none.",
        hint: "Remove the block, or add `pr: <number>` to the frontmatter when the walkthrough reviews a pull request.",
      });
    }
  }

  for (const pending of relatedRefs) {
    for (const id of pending.ids) {
      if (!seen.has(id)) {
        diagnostics.push({
          code: "related-section-unknown",
          level: "error",
          file: sourcePath,
          line: pending.line,
          message: `\`related\` references \`${id}\`, but no section in this file has that id.`,
          hint: "Each `related` entry is a section id; its chip jumps to that section.",
        });
      }
    }
  }

  if (ctx.headDistance > 0) {
    const overlap = [...referenced].filter((path) => ctx.touched.has(path)).sort();
    const line = frontmatterLine(doc.raw, "commit");
    if (overlap.length > 0) {
      diagnostics.push({
        code: "stale-overlap",
        level: "error",
        file: sourcePath,
        line,
        message: `The PR head is ${ctx.headDistance} commit${ctx.headDistance === 1 ? "" : "s"} ahead of the stamped commit and changes ${overlap.join(", ")}.`,
        hint: `Re-read the changed files, update the ranges, then re-stamp: commit: ${short(ctx.headSha)}.`,
      });
    } else {
      diagnostics.push({
        code: "stale",
        level: "warning",
        file: sourcePath,
        line,
        message: `The PR head is ${ctx.headDistance} commit${ctx.headDistance === 1 ? "" : "s"} ahead of the stamped commit, but changes no file shown in this walkthrough.`,
        hint: `Re-stamp when convenient: commit: ${short(ctx.headSha)}.`,
      });
    }
  }

  const lang = input.lang ?? langOfMeta(frontmatter.meta["lang"]);
  const payloadFacets: PayloadFacets = {};
  if (doc.preset !== undefined) payloadFacets.preset = doc.preset.name;
  if (Option.isSome(ctx.pr)) payloadFacets.pr = ctx.pr.value;
  const payload: Payload = {
    format: PAYLOAD_FORMAT,
    walkthrough: 1,
    title: frontmatter.title,
    commit: ctx.pin,
    headDistance: ctx.headDistance,
    lang,
    meta: frontmatter.meta,
    files: [...files.values()],
    nav,
    sections,
    errors,
    sourcePath,
    ...payloadFacets,
  };

  return { payload, diagnostics, ranges };
}

function filesTags(nodes: readonly Node[]): Node[] {
  return nodes.flatMap((node) =>
    node.type === "tag" && node.tag === "files" ? [node] : filesTags(node.children),
  );
}

function optionalString(node: Node, name: string): string | undefined {
  const value = node.attributes[name];
  return Predicate.isString(value) && value !== "" ? value : undefined;
}

function toneOf(
  declared: string | undefined,
  status: FileStatus,
  isFile: boolean,
): "new" | "mod" | "del" {
  if (declared === "new" || declared === "mod" || declared === "del") return declared;
  if (!isFile) return "mod";
  if (status === "A") return "new";
  if (status === "D") return "del";
  return "mod";
}

function hasContent(node: Node): boolean {
  if (node.type === "text") return String(node.attributes["content"] ?? "").trim() !== "";
  if (
    node.type === "paragraph" ||
    node.type === "heading" ||
    node.type === "list" ||
    node.type === "fence" ||
    node.type === "table"
  )
    return true;
  return node.children.some(hasContent);
}
