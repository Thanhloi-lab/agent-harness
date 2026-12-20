import { type AgentId } from "../core/types.js";
import { type InstallAction } from "./skill-installer.js";
export interface McpServerEntry {
    command: string;
    args: string[];
}
export declare function buildMcpServerEntry(options?: {
    useNpx?: boolean;
    packageName?: string;
}): McpServerEntry;
export declare function formatCodexTomlSnippet(entry: McpServerEntry): string;
export declare function setupMcpConfigs(options: {
    agents: AgentId[];
    projectRoot: string;
    dryRun?: boolean;
    useNpx?: boolean;
    packageName?: string;
    homeDir?: string;
}): {
    entry: McpServerEntry;
    actions: InstallAction[];
    manualSnippets: {
        agent: AgentId;
        target: string;
        snippet: string;
    }[];
};
/**
 * Surgically remove ONLY the `"agent-harness"` Micro-MCP entry from agent configs,
 * preserving all other configured MCP servers.
 */
export declare function removeMcpConfigs(options: {
    agents?: AgentId[];
    projectRoot: string;
    dryRun?: boolean;
    homeDir?: string;
}): {
    actions: InstallAction[];
};
