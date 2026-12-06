/**
 * Tag bodies to payload blocks. Everything here is a pure function of the AST
 * plus the resolved PR context; git access happens through `ResolveContext`.
 */

import type { Node, Scalar } from "@markdoc/markdoc";
import { Option, Predicate } from "effect";
import type {
  Block,
  CardItem,
  CheckDiagnostic,
  CodeBlock,
  ErrorCard,
  FieldRow,
  FileEntry,
  FileGroup,
  I18nRow,
  Inline,
  PatternItem,
  RangeEcho,
  TestItem,
} from "../contract/types.js";
import type { MacroApi, Preset } from "../preset/types.js";
import { presetOfTag } from "../preset/registry.js";
import type { BlockContext, SubmoduleUnreadable } from "../contract/context.js";
import { countEntries, isGettext, poLanguage } from "./gettext.js";
import { matchesGlob } from "./glob.js";
import { langOf } from "../contract/lang.js";
import { CHILD_TAGS, FILE_STATUSES, statusList } from "./tags.js";
import { diagramBlock } from "../contract/diagram.js";
import { bodyInline, inlineOf, mdNodesOf, paragraphsOf, plainText } from "./inline.js";

export interface CompileEnv {
  /** Repo-relative path of the walkthrough file. */
  readonly file: string;
  readonly ctx: BlockContext;
  readonly preset: Preset | undefined;
  /** The PR's entry for a path, from the map the compiler already keeps. */
  fileEntry(path: string): { lang?: string } | undefined;
  report(diagnostic: CheckDiagnostic): void;
  echo(range: RangeEcho): void;
  card(error: ErrorCard): void;
  /** Records a path a block resolves, for the staleness overlap rule. */
  markReferenced(path: string): void;
  /** Links a changed file to the section that presents it. */
  fileRef(path: string, sectionId: string): void;
  fileWhy(path: string, why: Inline): void;
}

export function lineOf(node: Node): number {
  return (node.lines[0] ?? 0) + 1;
}

function attrString(node: Node, name: string): string | undefined {
  const value = node.attributes[name];
  return Predicate.isString(value) ? value : undefined;
}

export function attrStrings(node: Node, name: string): string[] {
  const value = node.attributes[name];
  return Array.isArray(value) ? value.map((item) => String(item)) : [];
}

/** `mark="12-14,20"` or `mark=[12, 13]` — absolute line numbers to highlight. */
export function parseMark(value: Scalar | undefined): number[] {
  const out: number[] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      const n = Number(item);
      if (Number.isInteger(n)) out.push(n);
    }
    return out;
  }
  if (!Predicate.isString(value)) return out;
  for (const part of value.split(",")) {
    const piece = part.trim();
    if (piece === "") continue;
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(piece);
    if (range !== null) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      for (let n = from; n <= to; n++) out.push(n);
      continue;
    }
    const single = Number(piece);
    if (Number.isInteger(single)) out.push(single);
  }
  return out;
}

/** A top-level fence becomes a block: ```mermaid draws a diagram, any other language renders as read-only text. */
function fenceBlockOf(node: Node): Block {
  const language = node.attributes["language"];
  const lang = Predicate.isString(language) ? language.trim().toLowerCase() : "";
  const content = node.attributes["content"];
  const source = Predicate.isString(content) ? content.trim() : "";
  return lang === "mermaid" ? { b: "mermaid", source } : { b: "fence", lang, source };
}

/** Markdown flow between tags collapses into `md` blocks. */
export function compileBlocks(
  children: readonly Node[],
  env: CompileEnv,
  sectionId: string,
): Block[] {
  const blocks: Block[] = [];
  let flow: Node[] = [];

  const flushFlow = (): void => {
    if (flow.length === 0) return;
    const { nodes, fences } = mdNodesOf(flow);
    for (const fence of fences) {
      env.report({
        code: "fence-unsupported",
        level: "warning",
        file: env.file,
        line: lineOf(fence),
        message: "Fenced code blocks are only supported at the top level of a section.",
        hint: "Move the fence out of the blockquote or list. A ```mermaid fence renders as a diagram; any other fence renders as read-only text.",
      });
    }
    if (nodes.length > 0) blocks.push({ b: "md", nodes });
    flow = [];
  };

  for (const child of children) {
    if (child.type === "fence") {
      flushFlow();
      blocks.push(fenceBlockOf(child));
      continue;
    }
    if (child.type !== "tag" && child.type !== "table") {
      flow.push(child);
      continue;
    }
    if (child.type === "table") {
      flushFlow();
      blocks.push(tableBlock(child));
      continue;
    }
    flushFlow();
    blocks.push(...compileTag(child, env, sectionId));
  }
  flushFlow();
  return blocks;
}

/** Reports a preset tag in a file that does not activate its preset; true when it may expand. */
function presetActive(node: Node, owner: Preset, env: CompileEnv, fallback: string): boolean {
  if (env.preset?.name === owner.name) return true;
  env.report({
    code: "preset-tag-inactive",
    level: "error",
    file: env.file,
    line: lineOf(node),
    message: `The tag \`${node.tag ?? ""}\` belongs to the \`${owner.name}\` preset, which this file does not activate.`,
    hint: `Add \`preset: ${owner.name}\` to the frontmatter, or use ${fallback} instead.`,
  });
  return false;
}

type CalloutFacets = { tone?: "key" | "warn" };
type MethodFacets = { decorator?: string; chips?: readonly string[] };

function compileTag(node: Node, env: CompileEnv, sectionId: string): Block[] {
  const tag = node.tag ?? "";

  const owner = presetOfTag(tag);
  if (owner !== undefined) {
    if (!presetActive(node, owner, env, "the core tag")) return [];
    const macro = owner.tags[tag];
    if (macro !== undefined && macro.slot === "block") {
      return macro.expand(node, macroApi(env, node));
    }
    env.report({
      code: "preset-tag-misplaced",
      level: "error",
      file: env.file,
      line: lineOf(node),
      message: `The tag \`${tag}\` must be inside a parent tag.`,
      hint: `Put it inside its parent tag (for example \`field\` inside \`fields\`).`,
    });
    return [];
  }

  switch (tag) {
    case "callout": {
      const tone = attrString(node, "tone");
      const facets: CalloutFacets = {};
      if (tone === "key" || tone === "warn") facets.tone = tone;
      return [{ b: "callout", body: bodyInline(node), ...facets }];
    }
    case "fields":
      return [{ b: "fields", rows: fieldRows(node, env) }];
    case "method": {
      const decorator = attrString(node, "decorator");
      const declared = attrStrings(node, "chips");
      const chips = declared.length > 0 ? declared : env.preset?.methodChips(decorator);
      const facets: MethodFacets = {};
      if (decorator !== undefined) facets.decorator = decorator;
      if (chips !== undefined && chips.length > 0) facets.chips = chips;
      return [
        { b: "method", sig: attrString(node, "sig") ?? "", body: bodyInline(node), ...facets },
      ];
    }
    case "tests":
      return [{ b: "tests", items: childTags(node, "tests", env).map(testItem) }];
    case "matrix":
      return [matrixBlock(node, env)];
    case "table":
      return [tableBlock(tableSource(node) ?? node)];
    case "cards": {
      const cols = node.attributes["cols"];
      return [
        {
          b: "cards",
          cols: cols === 1 || cols === 3 ? cols : 2,
          items: childTags(node, "cards", env).map(cardItem),
        },
      ];
    }
    case "patterns":
      return [{ b: "patterns", items: childTags(node, "patterns", env).map(patternItem) }];
    case "attrs":
      return [{ b: "attrs", items: attrStrings(node, "items") }];
    case "diagram":
      return [diagramBlock(node)];
    case "files":
      return [filesBlock(node, env, sectionId)];
    case "i18n":
      return [i18nBlock(env, sectionId)];
    case "code":
      return codeBlock(node, env, sectionId);
    default:
      /* An unknown tag already produced a Markdoc `tag-undefined` error. */
      return [];
  }
}

function macroApi(env: CompileEnv, node: Node): MacroApi {
  return {
    ctx: env.ctx,
    inline: bodyInline,
    paragraphs: paragraphsOf,
    report: (diagnostic) => {
      env.report({ ...diagnostic, file: env.file, line: lineOf(node) });
    },
  };
}

/**
 * Direct tag children, looking through the paragraph wrapper Markdoc adds when
 * child tags sit on adjacent lines.
 */
function tagChildren(node: Node): Node[] {
  const out: Node[] = [];
  for (const child of node.children) {
    if (child.type === "tag") out.push(child);
    else if (child.type === "paragraph" || child.type === "inline") out.push(...tagChildren(child));
  }
  return out;
}

/** Child tags of a family, with a diagnostic for anything unexpected. */
function childTags(node: Node, family: string, env: CompileEnv): Node[] {
  const allowed = CHILD_TAGS.get(family) ?? [];
  const out: Node[] = [];
  for (const child of tagChildren(node)) {
    if (child.type !== "tag") continue;
    const tag = child.tag ?? "";
    const owner = presetOfTag(tag);
    if (allowed.includes(tag) || (owner !== undefined && owner.tags[tag]?.slot === "field")) {
      out.push(child);
      continue;
    }
    env.report({
      code: "child-invalid",
      level: "error",
      file: env.file,
      line: lineOf(child),
      message: `\`${tag}\` is not allowed inside \`${family}\`.`,
      hint: `Use ${allowed.map((name) => `\`${name}\``).join(" or ")} inside \`${family}\`.`,
    });
  }
  return out;
}

type FieldRowFacets = { badges?: readonly string[]; tags?: readonly string[] };

function fieldRows(node: Node, env: CompileEnv): FieldRow[] {
  const rows: FieldRow[] = [];
  for (const child of childTags(node, "fields", env)) {
    const tag = child.tag ?? "";
    const owner = presetOfTag(tag);
    if (owner !== undefined) {
      if (!presetActive(child, owner, env, "`field`")) continue;
      const macro = owner.tags[tag];
      if (macro !== undefined && macro.slot === "field") {
        rows.push(...macro.expand(child, macroApi(env, child)));
      }
      continue;
    }
    const badges = attrStrings(child, "badges");
    const tags = attrStrings(child, "tags");
    const facets: FieldRowFacets = {};
    if (badges.length > 0) facets.badges = badges;
    if (tags.length > 0) facets.tags = tags;
    rows.push({
      name: attrString(child, "name") ?? "",
      kind: attrString(child, "kind") ?? "",
      note: bodyInline(child),
      ...facets,
    });
  }
  return rows;
}

type TestItemFacets = { ref?: string };

function testItem(node: Node): TestItem {
  const kind = attrString(node, "kind");
  const ref = attrString(node, "ref");
  const facets: TestItemFacets = {};
  if (ref !== undefined) facets.ref = ref;
  return {
    name: attrString(node, "name") ?? "",
    kind: kind === "tour" || kind === "http" ? kind : "unit",
    scenario: bodyInline(node),
    asserts: attrStrings(node, "asserts").map((text) => [text]),
    ...facets,
  };
}

type CardItemFacets = { icon?: string; title?: string };

function cardItem(node: Node): CardItem {
  const facets: CardItemFacets = {};
  const icon = attrString(node, "icon");
  if (icon !== undefined) facets.icon = icon;
  const title = attrString(node, "title");
  if (title !== undefined) facets.title = title;
  return { body: paragraphsOf(node), ...facets };
}

type PatternItemFacets = { icon?: string; ref?: string };

function patternItem(node: Node): PatternItem {
  const facets: PatternItemFacets = {};
  const icon = attrString(node, "icon");
  if (icon !== undefined) facets.icon = icon;
  const ref = attrString(node, "ref");
  if (ref !== undefined) facets.ref = ref;
  return { term: attrString(node, "term") ?? "", body: bodyInline(node), ...facets };
}

function innerTable(node: Node): Node | undefined {
  return node.children.find((child) => child.type === "table");
}

/** The markdown table beneath a tag, unwrapping one `{% table %}` wrapper when present. */
function tableSource(node: Node): Node | undefined {
  const direct = innerTable(node);
  if (direct !== undefined) return direct;
  const wrapper = node.children.find(
    (child) => child.tag === "table" && innerTable(child) !== undefined,
  );
  return wrapper === undefined ? undefined : innerTable(wrapper);
}

interface TableData {
  head: Inline[][];
  rows: Inline[][][];
}

function tableData(node: Node): TableData {
  const head: Inline[][] = [];
  const rows: Inline[][][] = [];
  for (const part of node.children) {
    const isHead = part.type === "thead";
    for (const row of part.children) {
      if (row.type !== "tr") continue;
      const cells = row.children
        .filter((cell) => cell.type === "td" || cell.type === "th")
        .map((cell) => inlineOf(cell.children));
      if (isHead && head.length === 0) head.push(...cells);
      else rows.push(cells);
    }
  }
  /* `{% table %}` puts its header row in the body when the tokenizer cannot tell. */
  if (head.length === 0 && rows.length > 0) {
    const first = rows.shift();
    if (first !== undefined) head.push(...first);
  }
  return { head, rows };
}

type TableFacets = { firstColMono?: boolean };

function tableBlock(node: Node): Block {
  const { head, rows } = tableData(node);
  const firstColMono = rows.every((row) => {
    const cell = row[0];
    return cell !== undefined && cell.length === 1 && Predicate.isObject(cell[0]) && "c" in cell[0];
  });
  const facets: TableFacets = {};
  if (rows.length > 0 && firstColMono) facets.firstColMono = true;
  return { b: "table", head, rows, ...facets };
}

const TRUE_CELLS = ["✓", "✔", "x", "X", "yes", "true", "✅"];

function matrixBlock(node: Node, env: CompileEnv): Block {
  const source = tableSource(node);
  if (source === undefined) {
    env.report({
      code: "matrix-empty",
      level: "error",
      file: env.file,
      line: lineOf(node),
      message: "`matrix` contains no table.",
      hint: "Put a markdown table inside `matrix` — the first column is the row label.",
    });
    return { b: "matrix", head: [], rows: [] };
  }
  const { head, rows } = tableData(source);
  return {
    b: "matrix",
    head: head.map((cell) => plainText(cell)),
    rows: rows.map((row) => ({
      label: plainText(row[0] ?? []),
      cells: row.slice(1).map((cell) => TRUE_CELLS.includes(plainText(cell).trim())),
    })),
  };
}

/** The `only`/`status` pair of a `files` or `filegroup` tag: the filter, and its own words. */
interface FileFilter {
  keeps(entry: FileEntry): boolean;
  /** The authored filter, for a diagnostic hint. */
  readonly text: string;
}

function fileFilter(node: Node): FileFilter {
  const only = attrString(node, "only");
  const status = attrString(node, "status");
  const wanted = status === undefined ? null : new Set(statusList(status));
  return {
    keeps: (entry) =>
      (only === undefined || matchesGlob(entry.path, only)) &&
      (wanted === null || wanted.has(entry.status)),
    text: `${only === undefined ? "no glob" : `only="${only}"`}${status === undefined ? "" : `, status="${status}"`}`,
  };
}

type FilesFacets = { groups?: readonly FileGroup[] };

function filesBlock(node: Node, env: CompileEnv, sectionId: string): Block {
  const filter = fileFilter(node);
  const why = node.attributes["why"];
  const whyMap = Predicate.isObject(why) ? why : {};

  const children = childTags(node, "files", env);
  const groupPathsByLabel = new Map<string, string[]>();
  let pool = env.ctx.files.filter((entry) => filter.keeps(entry));

  for (const child of children) {
    const childFilter = fileFilter(child);
    const claimed: string[] = [];
    const rest: FileEntry[] = [];
    /* First match wins: a claimed file leaves the pool the later groups draw from. */
    for (const entry of pool) {
      if (childFilter.keeps(entry)) claimed.push(entry.path);
      else rest.push(entry);
    }
    pool = rest;

    const label = attrString(child, "label") ?? "";
    /* Record even an empty first contributor so a later duplicate keeps this authored position. */
    const priorClaims = groupPathsByLabel.get(label);
    if (priorClaims === undefined) groupPathsByLabel.set(label, claimed);
    else priorClaims.push(...claimed);

    if (claimed.length === 0) {
      env.report({
        code: "filegroup-empty",
        level: "warning",
        file: env.file,
        line: lineOf(child),
        message: `The \`filegroup\` \`${label}\` matches no file.`,
        hint: `Check the filter: ${childFilter.text}. Files already taken by an earlier \`filegroup\` are not available again. Statuses are ${FILE_STATUSES.join(", ")}.`,
      });
    }
  }

  const groups: readonly FileGroup[] = Array.from(groupPathsByLabel, ([label, paths]) => ({
    label,
    paths,
  })).filter((group) => group.paths.length > 0);
  const paths = pool.map((entry) => entry.path);
  /* Grouping partitions the list: every held path still refs its section. */
  const heldPaths = [...groups.flatMap((group) => group.paths), ...paths];
  const held = new Set(heldPaths);

  for (const path of heldPaths) env.fileRef(path, sectionId);

  for (const [path, text] of Object.entries(whyMap)) {
    if (!held.has(path)) {
      env.report({
        code: "file-unresolvable",
        level: "error",
        file: env.file,
        line: lineOf(node),
        message: `\`why\` references \`${path}\`, which is not in this file list.`,
        hint: "Use a path the PR changed that also matches the `only`/`status` filter.",
      });
      continue;
    }
    env.fileWhy(path, String(text));
  }

  if (heldPaths.length === 0) {
    env.report({
      code: "files-empty",
      level: "warning",
      file: env.file,
      line: lineOf(node),
      message: "The `files` filter matches no changed file.",
      hint: `Check the filter: ${filter.text}. Statuses are ${FILE_STATUSES.join(", ")}.`,
    });
  }
  const facets: FilesFacets = {};
  if (children.length > 0) facets.groups = groups;
  return { b: "files", paths, ...facets };
}

type I18nRowFacets = { lang?: string };

function i18nBlock(env: CompileEnv, sectionId: string): Block {
  const rows: I18nRow[] = [];
  for (const entry of env.ctx.files) {
    if (!isGettext(entry.path)) continue;
    env.fileRef(entry.path, sectionId);
    const lang = poLanguage(entry.path);
    const facets: I18nRowFacets = {};
    if (lang !== null) facets.lang = lang;
    rows.push({
      path: entry.path,
      status: entry.status,
      additions: entry.additions,
      deletions: entry.deletions,
      entries: Option.match(env.ctx.changedContent(entry.path), {
        onNone: () => countEntries(null, null),
        onSome: (sides) => countEntries(sides.old, sides.new),
      }),
      ...facets,
    });
  }
  return { b: "i18n", rows };
}

type CodeFacets = {
  collapsed?: boolean;
  mark?: readonly number[];
  expect?: NonNullable<CodeBlock["expect"]>;
};

/** What stops a file inside a submodule from being read here, and the command that fixes it. */
function submoduleUnreadableText(
  file: string,
  { submodule, commit, reason }: SubmoduleUnreadable,
): { message: string; hint: string } {
  return reason === "not-initialized"
    ? {
        message: `\`${file}\` is inside the submodule \`${submodule}\`, which is not initialized in this clone.`,
        hint: `Run \`git submodule update --init ${submodule}\`.`,
      }
    : {
        message: `\`${file}\` is inside the submodule \`${submodule}\`, whose clone does not have the commit ${short(commit)}.`,
        hint: `Fetch it with \`git -C ${submodule} fetch\`, or correct the commit under \`submodules\` in the frontmatter.`,
      };
}

function codeBlock(node: Node, env: CompileEnv, sectionId: string): Block[] {
  const file = attrString(node, "file") ?? "";
  const from = Number(node.attributes["from"]);
  const to = Number(node.attributes["to"]);
  const reference = `${file}:${from}-${to}`;
  const line = lineOf(node);
  env.markReferenced(file);

  const blob = env.ctx.blob(file);
  const unreadable = env.ctx.submoduleUnreadable.get(file);
  if (Option.isNone(blob) && unreadable !== undefined) {
    const { message, hint } = submoduleUnreadableText(file, unreadable);
    env.report({
      code: "submodule-unresolvable",
      level: "error",
      file: env.file,
      line,
      message,
      hint,
    });
    env.card({ code: "submodule-unresolvable", message, reference, sectionId, line });
    return [];
  }
  if (Option.isNone(blob)) {
    env.report({
      code: "file-unresolvable",
      level: "error",
      file: env.file,
      line,
      message: `\`${file}\` does not exist at the stamped commit ${short(env.ctx.pin)}.`,
      hint: "Check the path (relative to the repository root), or re-stamp the walkthrough against a commit that contains the file.",
    });
    env.card({
      code: "file-unresolvable",
      message: `\`${file}\` does not exist at ${short(env.ctx.pin)}.`,
      reference,
      sectionId,
      line,
    });
    return [];
  }

  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 1 ||
    to < from ||
    to > blob.value.length
  ) {
    env.report({
      code: "range-unresolvable",
      level: "error",
      file: env.file,
      line,
      message: `Lines ${from}-${to} are out of range: \`${file}\` has ${blob.value.length} lines at ${short(env.ctx.pin)}.`,
      hint: `Use a range inside 1-${blob.value.length}.`,
    });
    env.card({
      code: "range-unresolvable",
      message: `Lines ${from}-${to} are out of range: \`${file}\` has ${blob.value.length} lines.`,
      reference,
      sectionId,
      line,
    });
    return [];
  }

  env.fileRef(file, sectionId);

  const lines = blob.value.slice(from - 1, to);
  const first = lines[0] ?? "";
  const last = lines[lines.length - 1] ?? "";
  env.echo({ file, from, to, firstLine: first, lastLine: last, atLine: line });

  const changedAll = env.ctx.changed.get(file);
  const changed: number[] = [];
  if (changedAll !== undefined) {
    for (let n = from; n <= to; n++) if (changedAll.has(n)) changed.push(n);
  }

  const mark = parseMark(node.attributes["mark"]);
  const outside = mark.filter((n) => n < from || n > to);
  if (outside.length > 0) {
    env.report({
      code: "mark-outside-range",
      level: "warning",
      file: env.file,
      line,
      message: `\`mark\` lists ${outside.join(", ")}, outside the range ${from}-${to}.`,
      hint: `Mark lines are absolute file line numbers; keep them inside ${from}-${to}.`,
    });
  }

  const view = attrString(node, "view");
  const collapsed = node.attributes["collapsed"] === true;
  const expected = attrString(node, "expect");
  let expect: CodeBlock["expect"];
  if (expected === undefined) {
    env.report({
      code: "expect-missing",
      level: "warning",
      file: env.file,
      line,
      message: `The code reference \`${reference}\` has no \`expect\` attribute.`,
      hint: `Add expect="${quoteFragment(first)}", a literal fragment of line ${from}, so a wrong range is reported as an error.`,
    });
  } else if (first.includes(expected)) {
    expect = { value: expected, status: "ok" };
  } else {
    expect = { value: expected, status: "mismatch" };
    env.report({
      code: "expect-mismatch",
      level: "error",
      file: env.file,
      line,
      message: `Line ${from} of \`${file}\` does not contain the expected fragment.`,
      hint: "Recount the range, then quote a fragment of its first line.",
      expected,
      actual: first,
    });
  }

  /* Two facet spreads keep the serialized key order of the old literal, so a
     rebuilt export stays byte-stable. */
  const collapsedFacet: CodeFacets = {};
  if (collapsed) collapsedFacet.collapsed = collapsed;
  const evidenceFacets: CodeFacets = {};
  if (mark.length > 0) evidenceFacets.mark = mark;
  if (expect !== undefined) evidenceFacets.expect = expect;
  const block: CodeBlock = {
    b: "code",
    file,
    from,
    to,
    lang: env.fileEntry(file)?.lang ?? langOf(file),
    view: view === "plain" || view === "diff" ? view : "change",
    ...collapsedFacet,
    lines: [...lines],
    changed,
    ...evidenceFacets,
  };
  return [block];
}

export function short(sha: string): string {
  return sha.slice(0, 7);
}

/** A safe `expect=` suggestion: the first words of the line, without quotes. */
function quoteFragment(line: string): string {
  const trimmed = line.trim().replace(/"/g, "");
  return trimmed.length <= 40 ? trimmed : trimmed.slice(0, 40).trimEnd();
}
