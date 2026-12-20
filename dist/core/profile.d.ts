import { type ProfileSection } from "./types.js";
export declare const PROFILE_REL = ".agents/HARNESS_PROFILE.md";
export declare const POINTER_START = "<!-- agent-harness:start -->";
export declare const POINTER_END = "<!-- agent-harness:end -->";
export declare const DEFAULT_PROFILE_TEMPLATE = "# Harness Profile\n\n## Workspace\n- Build / test: (fill in verified commands after first run)\n\n## Invariant\n- Run `ahar verify --record` after meaningful edits before reporting done.\n\n## Domain\n- (add verified project-specific invariants only)\n\n## Triggers\n- When starting a task, checking past fixes, or finishing a milestone, load the `agent-harness` skill.\n";
export interface ProfileValidationResult {
    ok: boolean;
    chars: number;
    maxChars: number;
    errors: string[];
    warnings: string[];
    sections: ProfileSection[];
}
export declare function renderPointerBlock(): string;
export declare function renderCursorMdcRule(): string;
/**
 * Idempotently insert or replace a marked pointer block inside an existing rule file
 * without disturbing surrounding user instructions.
 */
export declare function upsertMarkedBlock(existing: string, block: string): {
    content: string;
    changed: boolean;
};
/**
 * Cleanly remove only the marked agent-harness pointer block from a rule file,
 * preserving all surrounding user content untouched.
 */
export declare function removeMarkedBlock(existing: string): {
    content: string;
    changed: boolean;
    isEmpty: boolean;
};
export declare function parseProfileSections(content: string): ProfileSection[];
export declare function validateProfileContent(content: string, options?: {
    maxChars?: number;
    projectRoot?: string;
}): ProfileValidationResult;
export declare function readProfile(projectRoot: string): {
    exists: boolean;
    filePath: string;
    content: string;
    validation: ProfileValidationResult;
};
export declare function writeProfile(projectRoot: string, content: string, options?: {
    maxChars?: number;
    backup?: boolean;
}): ProfileValidationResult;
/**
 * Compute an updated profile string inserting `newLine` under `section`
 * (optionally replacing `replaceLine`) and validate the resulting budget.
 */
export declare function applyProfileLineUpdate(existing: string, section: ProfileSection, newLine: string, replaceLine?: string): {
    nextContent: string;
    validation: ProfileValidationResult;
    changed: boolean;
};
