import { type AgentId, type SurfaceSpec } from "../core/types.js";
export declare function buildSurfaceRegistry(homeDir?: string): Record<AgentId, SurfaceSpec>;
export declare function parseAgentList(raw?: string): AgentId[];
export declare function detectInstalledAgents(homeDir?: string): AgentId[];
