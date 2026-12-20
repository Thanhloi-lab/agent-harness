import type { AgentId } from "../core/types.js";
import { type InstallAction } from "./skill-installer.js";
export declare function validateHooksDocument(doc: unknown): string[];
export declare function installProjectHooks(options: {
    projectRoot: string;
    agents: AgentId[];
    dryRun?: boolean;
    pkgSpec?: string;
}): InstallAction[];
/**
 * Surgically remove only agent-harness guard hook entries from `.claude/settings.json`
 * and `.codex/hooks.json`, preserving any user-defined hooks and settings.
 */
export declare function removeProjectHooks(options: {
    projectRoot: string;
    agents?: AgentId[];
    dryRun?: boolean;
}): InstallAction[];
export interface HookEventPayload {
    hook_event_name?: string;
    event?: string;
    session_id?: string;
    tool_name?: string;
    tool_input?: unknown;
    tool_response?: unknown;
    is_error?: boolean;
}
/**
 * Process one stdin JSON lifecycle event from Claude Code or Codex hooks.
 * Advisory only: returns `{}` on normal calls or `{ systemMessage / additionalContext }`
 * at thresholds [3, 5, 8]. Never blocks a tool call.
 */
export declare function handleHookEvent(agent: "claude" | "codex", rawStdin: string, projectRoot: string, nowMs?: number): {
    stdoutJson: Record<string, unknown>;
    reminder?: string;
};
