export interface McpToolDef {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
}
/**
 * Strictly 4 non-overlapping tools (zero duplication with native file/edit/shell tools).
 * Total serialized schema budget is kept <= 1,600 chars (~400 tokens).
 */
export declare const MCP_TOOLS: readonly McpToolDef[];
export interface JsonRpcRequest {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
}
export interface JsonRpcResponse {
    jsonrpc: "2.0";
    id: string | number | null;
    result?: unknown;
    error?: {
        code: number;
        message: string;
        data?: unknown;
    };
}
export declare function handleToolCall(name: string, rawArgs: unknown, defaultCwd: string): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
    isError?: boolean;
}>;
export declare function handleJsonRpcMessage(req: JsonRpcRequest, options: {
    defaultCwd: string;
    version: string;
}): Promise<JsonRpcResponse | null>;
export declare function startStdioMcpServer(options: {
    defaultCwd: string;
    version: string;
}): Promise<void>;
