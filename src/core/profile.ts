import fs from "node:fs";
import path from "node:path";
import { atomicWriteFileSync } from "./paths.js";
import { detectSecrets } from "./redact.js";
import {
  POINTER_MAX_CHARS,
  PROFILE_MAX_CHARS,
  PROFILE_SECTIONS,
  type ProfileSection,
} from "./types.js";

export const PROFILE_REL = ".agents/HARNESS_PROFILE.md";
export const POINTER_START = "<!-- agent-harness:start -->";
export const POINTER_END = "<!-- agent-harness:end -->";

export const DEFAULT_PROFILE_TEMPLATE = `# Harness Profile

## Workspace
- Build / test: (fill in verified commands after first run)

## Invariant
- Run \`ahar verify --record\` after meaningful edits before reporting done.

## Domain
- (add verified project-specific invariants only)

## Triggers
- When starting a task, checking past fixes, or finishing a milestone, load the \`agent-harness\` skill.
`;

const JINJA_BRACE_RE = /\{\{|\{%|\{#/;

export interface ProfileValidationResult {
  ok: boolean;
  chars: number;
  maxChars: number;
  errors: string[];
  warnings: string[];
  sections: ProfileSection[];
}

export function renderPointerBlock(): string {
  const block = [
    POINTER_START,
    "- Project harness profile: read `.agents/HARNESS_PROFILE.md` before major edits.",
    "- When verifying builds/tests, querying fix history, or reflecting after work, load the `agent-harness` skill (`ahar`).",
    POINTER_END,
  ].join("\n");
  if (block.length > POINTER_MAX_CHARS) {
    throw new Error(
      `Internal error: pointer block (${block.length}) exceeds ${POINTER_MAX_CHARS} chars`,
    );
  }
  return block;
}

export function renderCursorMdcRule(): string {
  return [
    "---",
    "description: Use project harness profile and agent-harness CLI for bounded history, spill-safe verification, and reflection.",
    "alwaysApply: false",
    "---",
    "",
    renderPointerBlock(),
    "",
  ].join("\n");
}

/**
 * Idempotently insert or replace a marked pointer block inside an existing rule file
 * without disturbing surrounding user instructions.
 */
export function upsertMarkedBlock(
  existing: string,
  block: string,
): { content: string; changed: boolean } {
  const normalizedExisting = existing.replace(/\r\n/g, "\n");
  const startIdx = normalizedExisting.indexOf(POINTER_START);
  const endIdx = normalizedExisting.indexOf(POINTER_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = normalizedExisting.slice(0, startIdx);
    const after = normalizedExisting.slice(endIdx + POINTER_END.length);
    const next = `${before}${block}${after}`;
    const finalContent = next.endsWith("\n") ? next : `${next}\n`;
    return {
      content: finalContent,
      changed: finalContent !== normalizedExisting,
    };
  }

  const trimmed = normalizedExisting.trimEnd();
  const next = trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`;
  return {
    content: next,
    changed: next !== normalizedExisting,
  };
}

/**
 * Cleanly remove only the marked agent-harness pointer block from a rule file,
 * preserving all surrounding user content untouched.
 */
export function removeMarkedBlock(existing: string): {
  content: string;
  changed: boolean;
  isEmpty: boolean;
} {
  const normalized = existing.replace(/\r\n/g, "\n");
  const startIdx = normalized.indexOf(POINTER_START);
  const endIdx = normalized.indexOf(POINTER_END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return {
      content: normalized,
      changed: false,
      isEmpty: normalized.trim().length === 0,
    };
  }
  const before = normalized.slice(0, startIdx).trimEnd();
  const after = normalized.slice(endIdx + POINTER_END.length).trimStart();
  let next = "";
  if (before && after) next = `${before}\n\n${after}`;
  else if (before) next = `${before}\n`;
  else if (after) next = after.endsWith("\n") ? after : `${after}\n`;
  return {
    content: next,
    changed: true,
    isEmpty: next.trim().length === 0,
  };
}

export function parseProfileSections(content: string): ProfileSection[] {
  const found: ProfileSection[] = [];
  for (const section of PROFILE_SECTIONS) {
    const rx = new RegExp(`^##\\s+${section}\\b`, "m");
    if (rx.test(content)) found.push(section);
  }
  return found;
}

function discoverProjectSkills(projectRoot: string): string[] {
  const skillsDir = path.join(projectRoot, ".agents", "skills");
  if (!fs.existsSync(skillsDir)) return [];
  const names: string[] = [];
  for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (fs.existsSync(path.join(skillsDir, entry.name, "SKILL.md"))) {
      names.push(entry.name);
    }
  }
  return names.sort();
}

export function validateProfileContent(
  content: string,
  options: { maxChars?: number; projectRoot?: string } = {},
): ProfileValidationResult {
  const maxChars = options.maxChars ?? PROFILE_MAX_CHARS;
  const normalized = content.replace(/\r\n/g, "\n");
  const chars = normalized.length;
  const errors: string[] = [];
  const warnings: string[] = [];
  const sections = parseProfileSections(normalized);

  if (!normalized.trim()) {
    errors.push("HARNESS_PROFILE.md must not be empty");
  }
  if (chars > maxChars) {
    const excess = chars - maxChars;
    errors.push(
      `HARNESS_PROFILE.md is ${chars} chars, exceeding the ${maxChars}-char budget by ${excess} chars; trim stale lines to pay for new rules`,
    );
  }
  const braceMatch = JINJA_BRACE_RE.exec(normalized);
  if (braceMatch) {
    errors.push(
      `HARNESS_PROFILE.md contains template brace sequence ${JSON.stringify(braceMatch[0])}; avoid double braces in always-on profiles`,
    );
  }

  const secrets = detectSecrets(normalized);
  if (secrets.length > 0) {
    const kinds = [...new Set(secrets.map((s) => s.kind))].join(", ");
    errors.push(
      `HARNESS_PROFILE.md appears to contain secret material (${kinds}); remove credentials before saving`,
    );
  }

  for (const required of PROFILE_SECTIONS) {
    if (!sections.includes(required)) {
      warnings.push(`Missing recommended section "## ${required}"`);
    }
  }

  if (options.projectRoot) {
    const skills = discoverProjectSkills(options.projectRoot);
    for (const skill of skills) {
      if (!normalized.includes(skill)) {
        warnings.push(
          `Project skill "${skill}" under .agents/skills/${skill}/SKILL.md is not referenced in HARNESS_PROFILE.md (untriggered skill may be dead weight)`,
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    chars,
    maxChars,
    errors,
    warnings,
    sections,
  };
}

export function readProfile(projectRoot: string): {
  exists: boolean;
  filePath: string;
  content: string;
  validation: ProfileValidationResult;
} {
  const filePath = path.join(projectRoot, PROFILE_REL);
  if (!fs.existsSync(filePath)) {
    return {
      exists: false,
      filePath,
      content: "",
      validation: {
        ok: false,
        chars: 0,
        maxChars: PROFILE_MAX_CHARS,
        errors: [`${PROFILE_REL} does not exist (run \`ahar init --project\`)`],
        warnings: [],
        sections: [],
      },
    };
  }
  const content = fs.readFileSync(filePath, "utf8");
  return {
    exists: true,
    filePath,
    content,
    validation: validateProfileContent(content, { projectRoot }),
  };
}

export function writeProfile(
  projectRoot: string,
  content: string,
  options: { maxChars?: number; backup?: boolean } = {},
): ProfileValidationResult {
  const normalized = content.replace(/\r\n/g, "\n");
  const validation = validateProfileContent(normalized, {
    maxChars: options.maxChars,
    projectRoot,
  });
  if (!validation.ok) {
    throw new Error(validation.errors.join("; "));
  }
  const filePath = path.join(projectRoot, PROFILE_REL);
  const out = normalized.endsWith("\n") ? normalized : `${normalized}\n`;
  atomicWriteFileSync(filePath, out, { backup: options.backup });
  return validation;
}

/**
 * Compute an updated profile string inserting `newLine` under `section`
 * (optionally replacing `replaceLine`) and validate the resulting budget.
 */
export function applyProfileLineUpdate(
  existing: string,
  section: ProfileSection,
  newLine: string,
  replaceLine?: string,
): {
  nextContent: string;
  validation: ProfileValidationResult;
  changed: boolean;
} {
  const normalized = existing.replace(/\r\n/g, "\n");
  const cleanNew = newLine.trim().startsWith("-")
    ? newLine.trim()
    : `- ${newLine.trim()}`;

  let working = normalized;
  if (replaceLine && replaceLine.trim()) {
    const target = replaceLine.trim();
    const lines = working.split("\n");
    const idx = lines.findIndex((ln) => ln.trim() === target);
    if (idx === -1) {
      throw new Error(
        `replaceLine not found in HARNESS_PROFILE.md: ${JSON.stringify(target)}`,
      );
    }
    lines[idx] = cleanNew;
    working = lines.join("\n");
  } else {
    const lines = working.split("\n");
    if (lines.some((ln) => ln.trim() === cleanNew)) {
      return {
        nextContent: normalized,
        validation: validateProfileContent(normalized),
        changed: false,
      };
    }
    const headingRx = new RegExp(`^##\\s+${section}\\s*$`);
    const headingIdx = lines.findIndex((ln) => headingRx.test(ln.trim()));
    if (headingIdx === -1) {
      working = `${working.trimEnd()}\n\n## ${section}\n${cleanNew}\n`;
    } else {
      let insertAt = headingIdx + 1;
      while (
        insertAt < lines.length &&
        !/^##\s+/.test(lines[insertAt]!.trim())
      ) {
        insertAt++;
      }
      // Step back over trailing blank lines inside the section.
      while (insertAt > headingIdx + 1 && !lines[insertAt - 1]!.trim()) {
        insertAt--;
      }
      lines.splice(insertAt, 0, cleanNew);
      working = lines.join("\n");
    }
  }

  const finalContent = working.endsWith("\n") ? working : `${working}\n`;
  const validation = validateProfileContent(finalContent);
  return {
    nextContent: finalContent,
    validation,
    changed: finalContent !== normalized,
  };
}
