import { parseArgs } from "node:util";
import { resolveProjectRoot } from "../../core/paths.js";
import { startStdioMcpServer } from "../../mcp/server.js";

export async function runMcpCommand(
  argv: string[],
  version: string,
): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      cwd: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    console.log(
      "Usage: agent-harness mcp [--cwd <dir>]   (runs JSON-RPC 2.0 Micro-MCP over stdio)",
    );
    return 0;
  }

  const defaultCwd = resolveProjectRoot(values.cwd);
  await startStdioMcpServer({ defaultCwd, version });
  return 0;
}
