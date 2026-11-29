/**
 * The second rendering of the authoring package: generated SKILL.md files
 * that teach an external coding agent to author walkthroughs by hand — one
 * for a pull request, one for writing a spec session down as a document.
 * `balade skills install` materializes them; `balade check` reads their
 * frontmatter stamp back. A skill is generated output, never a source — the
 * Markdown beside this module carries its prose, and the typed data and
 * shared guidance in this module's siblings stay the single authority.
 */

import { documentTagCatalogText, iconVocabulary } from "./catalog.js";
import { sharedGuidance } from "./guidance.js";
import {
  AUTHORING_META_KEY,
  AUTHORING_PACKAGE_VERSION,
  AUTHORING_WALKTHROUGH_SCHEMA_VERSION,
} from "./package.js";
import { proseTemplate, renderProse } from "./prose.js";

/** Directory name of the pull-request authoring skill inside each agent's skills folder. */
export const SKILL_NAME = "balade-authoring";

/** Directory name of the spec skill: the session written down as a document walkthrough. */
export const SPEC_SKILL_NAME = "balade-spec";

/**
 * The shared skills convention most agents read (Codex, opencode, Cursor, and
 * recent Claude Code among them); install always writes it.
 */
export const SHARED_SKILL_LOCATION = ".agents/skills";

/**
 * Claude Code's own layout; install writes it only when `.claude/` already
 * exists, so a repository that never uses Claude Code never grows the folder.
 */
export const CLAUDE_SKILL_LOCATION = ".claude/skills";

/** Repo-relative skills directories `check` scans for a stamped skill. */
export const SKILL_LOCATIONS = [CLAUDE_SKILL_LOCATION, SHARED_SKILL_LOCATION] as const;

/** The complete generated SKILL.md, stamped with the authoring version. */
export function skillMd(): string {
  return renderProse(proseTemplate(import.meta.url, "skill.md"), {
    "skill-name": SKILL_NAME,
    "meta-key": AUTHORING_META_KEY,
    "package-version": AUTHORING_PACKAGE_VERSION,
    "schema-version": String(AUTHORING_WALKTHROUGH_SCHEMA_VERSION),
    "shared-guidance": sharedGuidance("markdown"),
  });
}

/** The complete generated spec SKILL.md, stamped with the authoring version. */
export function specSkillMd(): string {
  return renderProse(proseTemplate(import.meta.url, "spec-skill.md"), {
    "skill-name": SPEC_SKILL_NAME,
    "meta-key": AUTHORING_META_KEY,
    "package-version": AUTHORING_PACKAGE_VERSION,
    "schema-version": String(AUTHORING_WALKTHROUGH_SCHEMA_VERSION),
    "icon-vocabulary": iconVocabulary,
    "tag-catalog": documentTagCatalogText,
  });
}

/** Every skill `skills install` writes, in the order it writes them. */
export const SKILLS: readonly { readonly name: string; readonly render: () => string }[] = [
  { name: SKILL_NAME, render: skillMd },
  { name: SPEC_SKILL_NAME, render: specSkillMd },
];
